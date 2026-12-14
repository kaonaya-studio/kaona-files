'use strict';

// EPUB metadata (Calibre series fields included), without dependencies. An EPUB is a ZIP: the package file
// (OPF) holds the metadata. Reading parses its <metadata> block; writing edits only the
// fields asked, then rewrites the archive with every other entry copied byte for byte
// (electron/zip.cjs rewriteZip), "mimetype" first and stored. The result is read again and
// must show the new values before it replaces the book.
//
// The package file comes from the book, so it is read in single passes (indexOf, and regular
// expressions that cannot backtrack over the whole text): a book made of one opening tag
// repeated thousands of times must cost milliseconds, not minutes, in the main process.

const fs = require('fs');
const path = require('path');
const zip = require('./zip.cjs');

class EpubError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const fail = (code) => {
  throw new EpubError(code);
};

// ---------------------------------------------------------------------------
// Text of an element or of an attribute
// ---------------------------------------------------------------------------

/** Replaces each <![CDATA[…]]> by its content (an unclosed one is left as it is). */
function unwrapCdata(s) {
  if (!s.includes('<![CDATA[')) return s;
  const parts = [];
  let i = 0;
  for (;;) {
    const open = s.indexOf('<![CDATA[', i);
    const close = open < 0 ? -1 : s.indexOf(']]>', open + 9);
    if (close < 0) break;
    parts.push(s.slice(i, open), s.slice(open + 9, close));
    i = close + 3;
  }
  parts.push(s.slice(i));
  return parts.join('');
}

/** Removes the tags (a "<" without its ">" is text). */
function stripTags(s) {
  if (!s.includes('<')) return s;
  const parts = [];
  let i = 0;
  for (;;) {
    const lt = s.indexOf('<', i);
    const gt = lt < 0 ? -1 : s.indexOf('>', lt + 1);
    if (gt < 0) break;
    // "<>" is not a tag.
    parts.push(s.slice(i, gt === lt + 1 ? gt + 1 : lt));
    i = gt + 1;
  }
  parts.push(s.slice(i));
  return parts.join('');
}

const codePoint = (n) => (Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');

const decode = (s) =>
  stripTags(unwrapCdata(String(s)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => codePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => codePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
    .trim();
const encode = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? decode(m[2] ?? m[3]) : null;
};

// ---------------------------------------------------------------------------
// Tags, in one pass
// ---------------------------------------------------------------------------

const isTagNameEnd = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 47; // space, tab, LF, CR, "/"

/**
 * The start tags of `xml`, in order: { name, start, end, selfClosed } (`end` is the index
 * after ">"). Comments, CDATA sections and processing instructions are stepped over. A "<"
 * without its ">" ends the walk.
 */
function* startTags(xml) {
  let i = 0;
  for (;;) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) return;
    const c = xml.charCodeAt(lt + 1);
    if (c === 33 || c === 63) {
      // "<!--", "<![CDATA[", "<!DOCTYPE", "<?xml"
      const closer = c === 63 ? '?>' : xml.startsWith('<!--', lt) ? '-->' : xml.startsWith('<![CDATA[', lt) ? ']]>' : '>';
      const end = xml.indexOf(closer, lt + 2);
      if (end < 0) return;
      i = end + closer.length;
      continue;
    }
    const gt = xml.indexOf('>', lt + 1);
    if (gt < 0) return;
    if (c !== 47) {
      let n = lt + 1;
      while (n < gt && !isTagNameEnd(xml.charCodeAt(n))) n += 1;
      if (n > lt + 1) yield { name: xml.slice(lt + 1, n), start: lt, end: gt + 1, selfClosed: xml.charCodeAt(gt - 1) === 47 };
    }
    i = gt + 1;
  }
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A search for the closing tag of `name` from `from`: { index, end } or null. */
function findClose(xml, name, from) {
  const re = new RegExp(`</${escapeRe(name)}\\s*>`, 'gi');
  re.lastIndex = from;
  const m = re.exec(xml);
  return m ? { index: m.index, end: m.index + m[0].length } : null;
}

/**
 * The elements named `name` (case does not matter) in `xml`, not nested:
 * [{ start, end, attrs, inner }]. An empty element (<name/>) has an empty `inner`.
 */
function elements(xml, name) {
  const wanted = name.toLowerCase();
  const out = [];
  let past = 0;
  for (const tag of startTags(xml)) {
    if (tag.start < past || tag.name.toLowerCase() !== wanted) continue;
    const attrs = xml.slice(tag.start + 1 + tag.name.length, tag.end - (tag.selfClosed ? 2 : 1));
    if (tag.selfClosed) {
      out.push({ start: tag.start, end: tag.end, attrs, inner: '' });
      continue;
    }
    const close = findClose(xml, name, tag.end);
    // No closing tag from here on: the same search from a later tag cannot find one either.
    if (!close) break;
    out.push({ start: tag.start, end: close.end, attrs, inner: xml.slice(tag.end, close.index) });
    past = close.end;
  }
  return out;
}

/** The start tags named `name`, as text. */
function tagsNamed(xml, name) {
  const out = [];
  for (const tag of startTags(xml)) if (tag.name.toLowerCase() === name) out.push({ ...tag, text: xml.slice(tag.start, tag.end) });
  return out;
}

/** `text` without the [start, end) ranges (sorted, not overlapping). */
function withoutRanges(text, ranges) {
  if (!ranges.length) return text;
  const parts = [];
  let i = 0;
  for (const r of ranges) {
    parts.push(text.slice(i, r.start));
    i = r.end;
  }
  parts.push(text.slice(i));
  return parts.join('');
}

const isSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13;
/** `at` moved back over the whitespace before it, but not before `floor`. */
function backOverSpace(text, at, floor) {
  let i = at;
  while (i > floor && isSpace(text.charCodeAt(i - 1))) i -= 1;
  return i;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** The path of the package file, from META-INF/container.xml. */
function rootfilePath(container) {
  for (const tag of tagsNamed(container, 'rootfile')) {
    const p = attr(tag.text, 'full-path');
    if (p) return p;
  }
  return fail('epub-corrupt');
}

async function opfLocation(filePath) {
  return rootfilePath((await zip.readEntry(filePath, 'META-INF/container.xml', 1024 * 1024)).toString('utf8'));
}

function metadataBlock(opf) {
  // A few names may be tried (a stray <metadata> before the real <opf:metadata>), never many.
  const unclosed = new Set();
  for (const tag of startTags(opf)) {
    if (tag.selfClosed || !/^(?:\w+:)?metadata$/i.test(tag.name)) continue;
    const key = tag.name.toLowerCase();
    if (unclosed.has(key)) continue;
    const close = findClose(opf, tag.name, tag.end);
    if (close) return { tag: tag.name, tagStart: tag.start, start: tag.end, end: close.index, inner: opf.slice(tag.end, close.index) };
    unclosed.add(key);
    if (unclosed.size >= 4) break;
  }
  return fail('epub-corrupt');
}

function readFields(opf) {
  const { inner } = metadataBlock(opf);
  const all = (name) => elements(inner, `dc:${name}`).map((e) => ({ attrs: e.attrs, text: decode(e.inner) }));
  const one = (name) => (all(name)[0] || {}).text || '';
  const metas = tagsNamed(inner, 'meta');
  const meta = (name) => {
    const tag = metas.find((t) => (attr(t.text, 'name') || '').toLowerCase() === name);
    return tag ? attr(tag.text, 'content') || '' : '';
  };
  let series = meta('calibre:series');
  const seriesIndex = meta('calibre:series_index');
  if (!series) {
    const tag = metas.find((t) => !t.selfClosed && attr(t.text, 'property') === 'belongs-to-collection');
    const close = tag ? findClose(inner, 'meta', tag.end) : null;
    if (close) series = decode(inner.slice(tag.end, close.index));
  }
  return {
    title: one('title'),
    authors: all('creator').map((c) => c.text).filter(Boolean),
    language: one('language'),
    publisher: one('publisher'),
    date: one('date'),
    description: one('description'),
    subjects: all('subject').map((c) => c.text).filter(Boolean),
    identifier: one('identifier'),
    series,
    seriesIndex,
  };
}

/** The cover image entry (EPUB 2 meta name="cover" or EPUB 3 properties="cover-image"). */
function coverOf(opf, opfDir) {
  const items = [];
  let coverId = null;
  let coverMetaSeen = false;
  for (const tag of startTags(opf)) {
    const name = tag.name.toLowerCase();
    if (name === 'item') items.push(opf.slice(tag.start, tag.end));
    else if (name === 'meta' && !coverMetaSeen) {
      const text = opf.slice(tag.start, tag.end);
      if ((attr(text, 'name') || '').toLowerCase() === 'cover') {
        coverMetaSeen = true;
        coverId = attr(text, 'content');
      }
    }
  }
  const item =
    items.find((t) => /properties\s*=\s*"[^"]*\bcover-image\b/i.test(t)) || (coverId ? items.find((t) => attr(t, 'id') === coverId) : null);
  if (!item) return null;
  const href = attr(item, 'href');
  if (!href) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(href);
  } catch {
    return null;
  }
  const name = path.posix.normalize(path.posix.join(opfDir, decoded));
  return { name, mime: attr(item, 'media-type') || '', tag: item };
}

async function readEpub(filePath) {
  const opfName = await opfLocation(filePath);
  const opf = (await zip.readEntry(filePath, opfName, 8 * 1024 * 1024)).toString('utf8');
  const fields = readFields(opf);
  const cover = coverOf(opf, path.posix.dirname(opfName));
  return { opfName, opf, fields, cover };
}

/** Cover as a data URL (small books only; null when none or too big). */
async function coverDataUrl(filePath) {
  const { cover } = await readEpub(filePath);
  if (!cover || !/^image\/(jpeg|png|gif|webp)$/i.test(cover.mime)) return null;
  try {
    const data = await zip.readEntry(filePath, cover.name, 12 * 1024 * 1024);
    return `data:${cover.mime};base64,${data.toString('base64')}`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

function setDc(inner, name, values) {
  const list = Array.isArray(values) ? values : [values];
  const found = elements(inner, `dc:${name}`);
  // Keep the attributes of the first element (opf:role, xml:lang…), drop the others.
  const firstAttrs = found[0] ? found[0].attrs.replace(/\sid\s*=\s*"[^"]*"/i, '') : '';
  const removedIds = new Set(found.map((e) => attr(e.attrs, 'id')).filter(Boolean).map((id) => `#${id}`));
  let out = withoutRanges(inner, found);
  if (removedIds.size) {
    // EPUB 3 refinements of removed elements (role, file-as) go too. The id comes from the
    // book: it is compared as text, never put into a regular expression.
    const ranges = [];
    let floor = 0;
    for (const tag of tagsNamed(out, 'meta')) {
      if (tag.start < floor || tag.selfClosed || !removedIds.has(attr(tag.text, 'refines'))) continue;
      const close = findClose(out, 'meta', tag.end);
      if (!close) break;
      ranges.push({ start: backOverSpace(out, tag.start, floor), end: close.end });
      floor = close.end;
    }
    out = withoutRanges(out, ranges);
  }
  const add = list
    .filter((v) => String(v).trim())
    .map((v) => `<dc:${name}${name === 'creator' && !/role/.test(firstAttrs) ? ' opf:role="aut"' : ''}${firstAttrs}>${encode(String(v).trim())}</dc:${name}>`)
    .join('\n    ');
  return add ? `${out.trimEnd()}\n    ${add}\n  ` : out;
}

const CLOSE_META_NEXT = /\s*<\/meta\s*>/iy;

function setCalibreMeta(inner, name, value) {
  const ranges = [];
  let floor = 0;
  for (const tag of tagsNamed(inner, 'meta')) {
    if ((attr(tag.text, 'name') || '').toLowerCase() !== name) continue;
    let end = tag.end;
    // <meta …></meta>: the closing tag goes with it.
    CLOSE_META_NEXT.lastIndex = end;
    if (!tag.selfClosed && CLOSE_META_NEXT.test(inner)) end = CLOSE_META_NEXT.lastIndex;
    ranges.push({ start: backOverSpace(inner, tag.start, floor), end });
    floor = end;
  }
  let out = withoutRanges(inner, ranges);
  if (String(value).trim()) out = `${out.trimEnd()}\n    <meta name="${name}" content="${encode(String(value).trim())}"/>\n  `;
  return out;
}

/** New OPF text with the fields of `patch` applied (only those present). */
function applyPatch(opf, patch) {
  const block = metadataBlock(opf);
  let inner = block.inner;
  const map = { title: 'title', language: 'language', publisher: 'publisher', date: 'date', description: 'description' };
  for (const [key, dc] of Object.entries(map)) if (patch[key] !== undefined) inner = setDc(inner, dc, patch[key]);
  if (patch.authors !== undefined) inner = setDc(inner, 'creator', patch.authors);
  if (patch.subjects !== undefined) inner = setDc(inner, 'subject', patch.subjects);
  if (patch.series !== undefined) inner = setCalibreMeta(inner, 'calibre:series', patch.series);
  if (patch.seriesIndex !== undefined) inner = setCalibreMeta(inner, 'calibre:series_index', patch.seriesIndex);
  let head = opf.slice(0, block.start);
  if (/opf:role/.test(inner) && !/xmlns:opf\s*=/.test(opf)) {
    // EPUB 3 packages may lack the opf prefix used by opf:role: declared on the metadata tag itself.
    const at = block.tagStart + 1 + block.tag.length;
    head = `${opf.slice(0, at)} xmlns:opf="http://www.idpf.org/2007/opf"${opf.slice(at, block.start)}`;
  }
  return head + inner + opf.slice(block.end);
}

function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'image/png';
  return null;
}

/**
 * Writes new metadata (and optionally a new cover: { data }) into the book in place:
 * temp file next to it, read again, then renamed over the original.
 */
async function writeEpub(filePath, patch = {}, cover = null) {
  const before = await readEpub(filePath);
  let opf = applyPatch(before.opf, patch);
  const replace = new Map([[before.opfName, Buffer.from(opf, 'utf8')]]);
  if (cover && cover.data) {
    const data = Buffer.from(cover.data);
    const mime = sniffImage(data);
    if (!mime || data.length > 15 * 1024 * 1024) fail('bad-cover');
    if (!before.cover) fail('no-cover-slot');
    if (mime !== before.cover.mime) {
      const tag = before.cover.tag.replace(/media-type\s*=\s*"[^"]*"/i, `media-type="${mime}"`);
      opf = opf.replace(before.cover.tag, () => tag);
      replace.set(before.opfName, Buffer.from(opf, 'utf8'));
    }
    replace.set(before.cover.name, data);
  }
  const dir = path.dirname(filePath);
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}-${Date.now()}.kaona-tmp`);
  try {
    await zip.rewriteZip(filePath, tmp, { replace, first: 'mimetype' });
    // Read the new book back: same entries, new values.
    const [a, b] = await Promise.all([zip.listZip(filePath), zip.listZip(tmp)]);
    if (a.length !== b.length || b[0].name !== 'mimetype' && a.some((e) => e.name === 'mimetype')) fail('verify-failed');
    const byName = new Map(b.map((e) => [e.name, e]));
    for (const e of a) {
      const n = byName.get(e.name);
      if (!n) fail('verify-failed');
      if (!replace.has(e.name) && (n.crc !== e.crc || n.size !== e.size)) fail('verify-failed');
    }
    const after = await readEpub(tmp);
    for (const key of Object.keys(patch)) {
      const want = Array.isArray(patch[key]) ? patch[key].map((s) => String(s).trim()).filter(Boolean) : String(patch[key]).trim();
      const got = after.fields[key];
      if (JSON.stringify(got) !== JSON.stringify(want)) fail('verify-failed');
    }
    const st = await fs.promises.stat(filePath);
    await fs.promises.utimes(tmp, st.atime, st.mtime);
    await fs.promises.rename(tmp, filePath);
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  return (await readEpub(filePath)).fields;
}

module.exports = { readEpub, writeEpub, coverDataUrl, applyPatch, readFields, coverOf, rootfilePath, EpubError };
