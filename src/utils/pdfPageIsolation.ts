/**
 * Page isolation for exports that must not carry content of other pages.
 *
 * pdf-lib's `copyPages` follows every reference reachable from the copied page. An internal
 * link (`/Annots` -> Link -> `/Dest [pageRef ...]` or `/A /D`), a popup, an article bead or a
 * form widget whose field also has widgets on other pages therefore makes it copy those other
 * page dictionaries, with their original content streams, as objects outside the page tree:
 * invisible in a viewer, readable with qpdf or mutool. When the other page is a redacted page
 * (or a page the user removed), its text survives in the exported file.
 *
 * Before a page is copied, `detachPageReferences` rewrites the graph reachable from it:
 * - a reference to a page dictionary becomes a placeholder string carrying a key, resolved once
 *   every output page exists (`resolvePagePlaceholders`) so internal links keep working;
 * - a reference to the page tree or the catalog is removed (it would pull in every page);
 * - a reference to an annotation that belongs to another page is removed (form fields spanning
 *   pages, popups or replies pointing across pages).
 * The source document is mutated: always call this on a document loaded for the export only.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFObject,
  PDFPageLeaf,
  PDFRef,
  PDFStream,
  PDFString,
} from 'pdf-lib';

const PLACEHOLDER_PREFIX = 'KaonaDetachedPageRef:';
const TYPE = PDFName.of('Type');
const PARENT = PDFName.of('Parent');
const ANNOTS = PDFName.of('Annots');

function isPageDict(obj: PDFObject | undefined): boolean {
  if (!obj) return false;
  if (obj instanceof PDFPageLeaf) return true;
  return obj instanceof PDFDict && obj.get(TYPE) === PDFName.of('Page');
}

function isTreeOrCatalog(obj: PDFObject | undefined): boolean {
  if (!(obj instanceof PDFDict)) return false;
  const type = obj.get(TYPE);
  return type === PDFName.of('Pages') || type === PDFName.of('Catalog');
}

const ownersCache = new WeakMap<PDFDocument, Map<PDFRef, number>>();

/**
 * Map of every annotation reference to the index of the page whose /Annots lists it. Computed once
 * per document: detaching never edits a page's own /Annots list, so the map stays valid.
 */
function annotationOwners(doc: PDFDocument): Map<PDFRef, number> {
  const cached = ownersCache.get(doc);
  if (cached) return cached;
  const owners = new Map<PDFRef, number>();
  ownersCache.set(doc, owners);
  doc.getPages().forEach((page, index) => {
    const annots = page.node.lookup(ANNOTS);
    if (!(annots instanceof PDFArray)) return;
    for (let i = 0; i < annots.size(); i++) {
      const entry = annots.get(i);
      if (entry instanceof PDFRef && !owners.has(entry)) owners.set(entry, index);
    }
  });
  return owners;
}

export type PageKeyFor = (pageRef: PDFRef) => string | null;

/**
 * Rewrites, in the object graph reachable from page `pageIndex` of `doc` (its /Parent excluded),
 * every reference that would make `copyPages` copy another page. See the module comment.
 * `keyFor` names the target of a page reference; `null` means the target is not exported and the
 * placeholder will resolve to nothing.
 */
export function detachPageReferences(doc: PDFDocument, pageIndex: number, keyFor: PageKeyFor): void {
  const page = doc.getPage(pageIndex);
  const owners = annotationOwners(doc);
  const ownAnnots = new Set<PDFRef>();
  const pageAnnots = page.node.lookup(ANNOTS);
  if (pageAnnots instanceof PDFArray) {
    for (let i = 0; i < pageAnnots.size(); i++) {
      const entry = pageAnnots.get(i);
      if (entry instanceof PDFRef) ownAnnots.add(entry);
    }
  }
  const placeholder = (ref: PDFRef) => PDFString.of(PLACEHOLDER_PREFIX + (keyFor(ref) ?? ''));

  // Returns the replacement for `value`, `undefined` to keep it, or `null` to drop it.
  const replacementFor = (value: PDFObject): PDFObject | null | undefined => {
    if (!(value instanceof PDFRef)) return undefined;
    const target = doc.context.lookup(value);
    if (isPageDict(target)) return placeholder(value);
    if (isTreeOrCatalog(target)) return null;
    if (owners.has(value) && !ownAnnots.has(value)) return null;
    return undefined;
  };

  const visited = new Set<PDFObject>();
  const stack: PDFObject[] = [];
  const pushChild = (value: PDFObject) => {
    const target = value instanceof PDFRef ? doc.context.lookup(value) : value;
    if (!target || visited.has(target)) return;
    if (target instanceof PDFDict || target instanceof PDFArray || target instanceof PDFStream) {
      visited.add(target);
      stack.push(target);
    }
  };

  // The page itself: walk every entry but /Parent, which copyPages drops anyway.
  visited.add(page.node);
  for (const [key, value] of page.node.entries()) {
    if (key === PARENT) continue;
    const replacement = replacementFor(value);
    if (replacement === null) page.node.delete(key);
    else if (replacement) page.node.set(key, replacement);
    else pushChild(value);
  }

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current instanceof PDFArray) {
      for (let i = current.size() - 1; i >= 0; i--) {
        const value = current.get(i);
        const replacement = replacementFor(value);
        if (replacement === null) current.remove(i);
        else if (replacement) current.set(i, replacement);
        else pushChild(value);
      }
      continue;
    }
    const dict = current instanceof PDFStream ? current.dict : (current as PDFDict);
    for (const [key, value] of dict.entries()) {
      const replacement = replacementFor(value);
      if (replacement === null) dict.delete(key);
      else if (replacement) dict.set(key, replacement);
      else pushChild(value);
    }
  }
}

/**
 * Replaces every placeholder left by `detachPageReferences` in the pages of `doc` by the page
 * reference `resolve` returns for its key, or by null when the target page was not exported.
 */
export function resolvePagePlaceholders(doc: PDFDocument, resolve: (key: string) => PDFRef | null): void {
  const visited = new Set<PDFObject>();
  const resolved = (value: PDFObject): PDFObject | undefined => {
    if (!(value instanceof PDFString)) return undefined;
    const text = value.asString();
    if (!text.startsWith(PLACEHOLDER_PREFIX)) return undefined;
    const key = text.slice(PLACEHOLDER_PREFIX.length);
    return (key && resolve(key)) || PDFNull;
  };
  const stack: PDFObject[] = [];
  const pushChild = (value: PDFObject) => {
    const target = value instanceof PDFRef ? doc.context.lookup(value) : value;
    if (!target || visited.has(target)) return;
    // Never walk into another page from here: each page is visited from the loop below.
    if (isPageDict(target) || isTreeOrCatalog(target)) return;
    if (target instanceof PDFDict || target instanceof PDFArray || target instanceof PDFStream) {
      visited.add(target);
      stack.push(target);
    }
  };
  for (const page of doc.getPages()) {
    visited.add(page.node);
    for (const [key, value] of page.node.entries()) {
      if (key === PARENT) continue;
      const r = resolved(value);
      if (r) page.node.set(key, r);
      else pushChild(value);
    }
  }
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current instanceof PDFArray) {
      for (let i = 0; i < current.size(); i++) {
        const r = resolved(current.get(i));
        if (r) current.set(i, r);
        else pushChild(current.get(i));
      }
      continue;
    }
    const dict = current instanceof PDFStream ? current.dict : (current as PDFDict);
    for (const [key, value] of dict.entries()) {
      const r = resolved(value);
      if (r) dict.set(key, r);
      else pushChild(value);
    }
  }
}

/**
 * Copies page `pageIndex` of `src` into `dest` (not added) after detaching its references to
 * other pages. Placeholders must be resolved with `resolvePagePlaceholders` once all pages exist.
 */
export async function copyPageDetached(
  dest: PDFDocument,
  src: PDFDocument,
  pageIndex: number,
  keyFor: PageKeyFor
) {
  detachPageReferences(src, pageIndex, keyFor);
  const [copied] = await dest.copyPages(src, [pageIndex]);
  return copied;
}

/** Key function for a document whose pages are named by their index in its page tree. */
export function pageIndexKeyFor(doc: PDFDocument, prefix = ''): PageKeyFor {
  const indexByRef = new Map<PDFRef, number>();
  doc.getPages().forEach((p, i) => indexByRef.set(p.ref, i));
  return (ref) => {
    const index = indexByRef.get(ref);
    return index === undefined ? null : `${prefix}${index}`;
  };
}

/** Number of page dictionaries stored in the file that are not reachable from its page tree. */
export async function countDetachedPageObjects(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const inTree = new Set<PDFRef>(doc.getPages().map((p) => p.ref));
  let detached = 0;
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (isPageDict(obj) && !inTree.has(ref)) detached++;
  }
  return detached;
}

/**
 * Builds the burnt-in output of a redaction: every page not in `redacted` is copied (detached from
 * other pages), every redacted page is produced by `drawRedactedPage`, which must add exactly one
 * page to `out` (a flat image of the page). Internal links are re-pointed to the output pages, so a
 * link to a redacted page lands on its image.
 */
export async function assembleRedactedPdf(
  srcVector: PDFDocument,
  out: PDFDocument,
  redacted: Set<number>,
  drawRedactedPage: (pageIndex: number) => Promise<void>
): Promise<void> {
  const keyFor = pageIndexKeyFor(srcVector);
  const count = srcVector.getPageCount();
  for (let i = 0; i < count; i++) {
    if (!redacted.has(i)) {
      out.addPage(await copyPageDetached(out, srcVector, i, keyFor));
      continue;
    }
    const before = out.getPageCount();
    await drawRedactedPage(i);
    if (out.getPageCount() !== before + 1) {
      throw new Error('Caviardage : une page caviardée n’a pas été produite.');
    }
  }
  resolvePagePlaceholders(out, (key) => {
    const index = Number(key);
    return Number.isInteger(index) && index >= 0 && index < out.getPageCount() ? out.getPage(index).ref : null;
  });
}

/** Throws when the saved file still holds a page dictionary outside its page tree. */
export async function assertNoDetachedPages(bytes: Uint8Array): Promise<void> {
  if ((await countDetachedPageObjects(bytes)) > 0) {
    throw new Error(
      'Export annulé : le fichier contiendrait encore le contenu d’une page caviardée ou retirée. Aucun fichier n’a été produit.'
    );
  }
}
