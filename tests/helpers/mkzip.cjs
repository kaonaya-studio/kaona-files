// Minimal builder of odd ZIP archives for the tests (names kept as given, sizes that lie,
// several entries pointing at the same data). Not part of the app.
const zlib = require('zlib');

function crc32(buf) {
  return zlib.crc32(buf, 0) >>> 0;
}

/**
 * entries: [{ name (string|Buffer), data (Buffer), method (0|8), declaredSize?, declaredCompressed?, shareWith? (index), flags? }]
 * shareWith: this central entry points at the local header of another entry (overlap bomb).
 */
function buildZip(entries, { centralOnly } = {}) {
  const parts = [];
  let pos = 0;
  const locals = [];
  entries.forEach((e, i) => {
    const name = Buffer.isBuffer(e.name) ? e.name : Buffer.from(e.name, 'utf8');
    if (e.shareWith !== undefined) {
      locals.push({ ...locals[e.shareWith], name });
      return;
    }
    const method = e.method ?? 8;
    const comp = method === 8 ? zlib.deflateRawSync(e.data, { level: 9 }) : e.data;
    const crc = crc32(e.data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(e.flags ?? 0x800, 6);
    h.writeUInt16LE(method, 8);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18);
    h.writeUInt32LE(e.data.length, 22);
    h.writeUInt16LE(name.length, 26);
    locals.push({ name, method, crc, comp: comp.length, size: e.declaredSize ?? e.data.length, declComp: e.declaredCompressed ?? comp.length, offset: pos, flags: e.flags ?? 0x800 });
    parts.push(h, name, comp);
    pos += 30 + name.length + comp.length;
  });
  const cdStart = pos;
  for (const l of locals) {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(20, 6);
    h.writeUInt16LE(l.flags, 8);
    h.writeUInt16LE(l.method, 10);
    h.writeUInt32LE(l.crc, 16);
    h.writeUInt32LE(l.declComp >>> 0, 20);
    h.writeUInt32LE(l.size >>> 0, 24);
    h.writeUInt16LE(l.name.length, 28);
    h.writeUInt32LE(l.offset, 42);
    parts.push(h, l.name);
    pos += 46 + l.name.length;
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Math.min(locals.length, 0xffff), 8);
  eocd.writeUInt16LE(Math.min(locals.length, 0xffff), 10);
  eocd.writeUInt32LE(pos - cdStart, 12);
  eocd.writeUInt32LE(cdStart, 16);
  parts.push(eocd);
  return Buffer.concat(parts);
}

module.exports = { buildZip, crc32 };
