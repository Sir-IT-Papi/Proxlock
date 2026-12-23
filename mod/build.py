"""Builds pak90_dir.vpk. Usage: python3 build.py <DeadlockMCP templates dir> <hud_playerintents.xml> <out>"""
import re, struct, sys, zlib, pathlib
T, XML, OUT = map(pathlib.Path, sys.argv[1:])
here = pathlib.Path(__file__).parent

def blocks(b):
    _, _, tv, off, n = struct.unpack_from('<IHHII', b, 0)
    r = {}
    for i in range(n):
        a = 8 + off + i*12
        t, o, z = struct.unpack_from('<4sII', b, a)
        r[t] = b[a+4+o:a+4+o+z]
    return tv, r

def resource(tv, bl):
    al = lambda n: (n+15) & ~15
    cur = al(16+12*len(bl)); at = []
    for _, d in bl: at.append(cur); end = cur+len(d); cur = al(end)
    out = bytearray(end)
    struct.pack_into('<IHHII', out, 0, end, 12, tv, 8, len(bl))
    for i, (t, d) in enumerate(bl):
        o = 16+12*i
        struct.pack_into('<4sII', out, o, t, at[i]-(o+4), len(d))
        out[at[i]:at[i]+len(d)] = d
    return bytes(out)

js = (here/'proxlock.js').read_bytes()
tv, b = blocks((T/'script.vjs_c').read_bytes())
vjs = resource(tv, [(b'RED2', b[b'RED2']), (b'DATA', js)])

xml = re.sub(r'^\s*<!--.*?-->\s*', '', XML.read_text(), flags=re.S)
assert xml.count('</styles>') == 1 and '<scripts>' not in xml
xml = xml.replace('</styles>', '</styles>\n\t<scripts>\n\t\t<include src="s2r://panorama/scripts/proxlock.vjs_c" />\n\t</scripts>').encode()
tv, b = blocks((T/'inbox.vxml_c').read_bytes())
vxml = resource(tv, [(b'RED2', b[b'RED2']), (b'DATA', struct.pack('<IH', zlib.crc32(xml), 0)+xml)])

tree = body = b''
for ext, d, name, data in (('vjs_c','panorama/scripts','proxlock',vjs), ('vxml_c','panorama/layout','hud_playerintents',vxml)):
    tree += f'{ext}\0{d}\0{name}\0'.encode()+struct.pack('<IHHIIH', zlib.crc32(data), 0, 0x7FFF, len(body), len(data), 0xFFFF)+b'\0\0'
    body += data
tree += b'\0'
OUT.write_bytes(struct.pack('<7I', 0x55AA1234, 2, len(tree), len(body), 0, 0, 0)+tree+body)
