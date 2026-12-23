// Writes this site's address into the mod file, then fixes the checksum so the game accepts it.
export const SLOT = 'PROXLOCK_SITE_' + '~'.repeat(186)
function crc32 (b) {
  let c = -1
  for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1 }
  return ~c >>> 0
}
export function patchMod (vpk, site) {
  if (!/^https?:\/\/[A-Za-z0-9.:/_~%-]+$/.test(site) || site.length > SLOT.length) throw new Error('unsupported site address')
  const out = vpk.slice(), v = new DataView(out.buffer), start = 28 + v.getUint32(8, true)
  const find = (bytes, from, to) => { for (let i = from; i <= to - bytes.length; i++) if (bytes.every((x, j) => out[i + j] === x)) return i; return -1 }
  const at = find(Array.from(SLOT, c => c.charCodeAt(0)), start, out.length)
  if (at < 0) throw new Error('address slot not found')
  // Walk the file list to find the entry that holds the slot.
  let p = 28, entry = null
  const str = () => { const s = p; while (out[p]) p++; return p++ - s }
  while (str()) while (str()) while (str()) {
    const off = start + v.getUint32(p + 8, true), len = v.getUint32(p + 12, true)
    if (at >= off && at < off + len) entry = { p, off, len }
    p += 18 + v.getUint16(p + 4, true)
  }
  if (!entry) throw new Error('mod file is damaged')
  for (let i = 0; i < SLOT.length; i++) out[at + i] = i < site.length ? site.charCodeAt(i) : 32
  v.setUint32(entry.p, crc32(out.subarray(entry.off, entry.off + entry.len)), true)
  return out
}
