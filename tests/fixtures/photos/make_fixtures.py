# Generates the photo fixtures used by tests/photo-metadata.test.mjs.
# Every location here is FAKE (0.5 N, 0.25 E, "Testville"). Run: python -I make_fixtures.py
import io, os, struct
from PIL import Image, ImageDraw
from PIL.TiffImagePlugin import IFDRational

here = os.path.dirname(os.path.abspath(__file__))


def picture(w=96, h=64, color=(200, 80, 40)):
    im = Image.new('RGB', (w, h), color)
    d = ImageDraw.Draw(im)
    d.rectangle([8, 8, w - 8, h // 2], fill=(20, 120, 200))
    d.ellipse([w // 2, h // 3, w - 4, h - 4], fill=(240, 240, 30))
    return im


def exif_with_gps():
    exif = Image.Exif()
    exif[0x010F] = 'FakeCam'
    exif[0x0110] = 'Model X'
    exif[0x0112] = 6
    exif[0x0132] = '2026:11:30 12:00:00'
    exif.get_ifd(0x8769)[0x9003] = '2026:11:30 11:59:58'
    gps = exif.get_ifd(0x8825)
    gps[1] = 'N'
    gps[2] = (IFDRational(0, 1), IFDRational(30, 1), IFDRational(0, 1))
    gps[3] = 'E'
    gps[4] = (IFDRational(0, 1), IFDRational(15, 1), IFDRational(0, 1))
    gps[29] = '2026:11:30'
    return exif


XMP = (
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>'
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    '<rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" '
    'xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" '
    'exif:GPSLatitude="0,30.0N" exif:GPSLongitude="0,15.0E" xmp:Rating="4">'
    '<photoshop:City>Testville</photoshop:City>'
    '</rdf:Description></rdf:RDF></x:xmpmeta>' + ' ' * 200 + '<?xpacket end="w"?>'
)


def iptc_app13():
    def ds(rec, num, value):
        b = value.encode('latin1')
        return bytes([0x1C, rec, num]) + struct.pack('>H', len(b)) + b
    iim = ds(2, 0, '\x00\x04') + ds(2, 90, 'Testville') + ds(2, 101, 'Nowhere') + ds(2, 5, 'Fake title')
    res = b'8BIM' + struct.pack('>H', 0x0404) + b'\x00\x00' + struct.pack('>I', len(iim)) + iim
    if len(iim) % 2:
        res += b'\x00'
    payload = b'Photoshop 3.0\x00' + res
    return b'\xFF\xED' + struct.pack('>H', len(payload) + 2) + payload


def insert_after_app1(jpeg, segment):
    # Insert after SOI and any APPn segments at the start.
    p = 2
    while jpeg[p] == 0xFF and 0xE0 <= jpeg[p + 1] <= 0xEF:
        p += 2 + struct.unpack('>H', jpeg[p + 2:p + 4])[0]
    return jpeg[:p] + segment + jpeg[p:]


def com(text):
    b = text.encode('latin1')
    return b'\xFF\xFE' + struct.pack('>H', len(b) + 2) + b


# JPEG with EXIF GPS + XMP + IPTC + comment
buf = io.BytesIO()
picture().save(buf, 'JPEG', quality=90, exif=exif_with_gps(), xmp=XMP.encode('utf8'))
jpeg = insert_after_app1(buf.getvalue(), iptc_app13() + com('shot at Testville'))
open(os.path.join(here, 'gps.jpg'), 'wb').write(jpeg)

# MPO: two frames, each with GPS
buf = io.BytesIO()
a = picture()
b = picture(color=(10, 200, 90))
a.save(buf, 'MPO', save_all=True, append_images=[b], exif=exif_with_gps())
open(os.path.join(here, 'gps-mpo.jpg'), 'wb').write(buf.getvalue())

# JPEG followed by a fake motion-photo video: must be refused
buf = io.BytesIO()
picture().save(buf, 'JPEG', exif=exif_with_gps())
open(os.path.join(here, 'trailer.jpg'), 'wb').write(buf.getvalue() + b'\x00\x00\x00\x18ftypmp42' + b'\x00' * 64)

# PNG with eXIf, a text comment and XMP
from PIL import PngImagePlugin
info = PngImagePlugin.PngInfo()
info.add_text('Comment', 'shot at Testville')
info.add_itxt('XML:com.adobe.xmp', XMP)
buf = io.BytesIO()
picture().save(buf, 'PNG', exif=exif_with_gps(), pnginfo=info)
open(os.path.join(here, 'gps.png'), 'wb').write(buf.getvalue())

# WebP with EXIF and XMP
buf = io.BytesIO()
picture().save(buf, 'WEBP', lossless=True, exif=exif_with_gps(), xmp=XMP.encode('utf8'))
open(os.path.join(here, 'gps.webp'), 'wb').write(buf.getvalue())


# HEIC (structure only, the image item holds dummy bytes): ftyp + meta(iinf, iloc) + mdat
def box(t, payload):
    return struct.pack('>I', 8 + len(payload)) + t + payload


def fullbox(t, v, payload):
    return box(t, bytes([v, 0, 0, 0]) + payload)


exif_bytes = exif_with_gps().tobytes()
if exif_bytes.startswith(b'Exif\x00\x00'):
    exif_bytes = exif_bytes[6:]  # keep the TIFF header only
exif_item = struct.pack('>I', 6) + b'Exif\x00\x00' + exif_bytes
xmp_item = XMP.encode('utf8')
image_item = b'\x00\x00\x00\x10fake-hevc-data!!' * 4


def infe(item_id, item_type, extra=b''):
    return fullbox(b'infe', 2, struct.pack('>HH', item_id, 0) + item_type + b'\x00' + extra)


iinf = fullbox(b'iinf', 0, struct.pack('>H', 3) + infe(1, b'hvc1') + infe(2, b'Exif') + infe(3, b'mime', b'application/rdf+xml\x00'))
ftyp = box(b'ftyp', b'heic' + struct.pack('>I', 0) + b'mif1heic')


def build(offsets):
    entries = b''
    for item_id, off, length in offsets:
        entries += struct.pack('>HHHIHII', item_id, 0, 0, 0, 1, 0, 0)[:0]
        entries += struct.pack('>H', item_id) + struct.pack('>H', 0) + struct.pack('>H', 1) + struct.pack('>II', off, length)
    # iloc v1: offset_size=4, length_size=4, base_offset_size=0, index_size=0
    iloc = fullbox(b'iloc', 1, bytes([0x44, 0x00]) + struct.pack('>H', len(offsets)) + b''.join(
        struct.pack('>HHH', i, 0, 0) + struct.pack('>H', 1) + struct.pack('>II', o, l) for i, o, l in offsets))
    pitm = fullbox(b'pitm', 0, struct.pack('>H', 1))
    hdlr = fullbox(b'hdlr', 0, b'\x00' * 4 + b'pict' + b'\x00' * 12 + b'\x00')
    meta = fullbox(b'meta', 0, hdlr + pitm + iinf + iloc)
    return meta


meta = build([(1, 0, len(image_item)), (2, 0, len(exif_item)), (3, 0, len(xmp_item))])
mdat_start = len(ftyp) + len(meta) + 8
o1 = mdat_start
o2 = o1 + len(image_item)
o3 = o2 + len(exif_item)
meta = build([(1, o1, len(image_item)), (2, o2, len(exif_item)), (3, o3, len(xmp_item))])
mdat = box(b'mdat', image_item + exif_item + xmp_item)
open(os.path.join(here, 'gps.heic'), 'wb').write(ftyp + meta + mdat)

print('ok')
