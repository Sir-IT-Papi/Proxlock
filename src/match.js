// Works out which minimap icon belongs to which player, using only the team and the speed of movement.
// Every player shares just one number, their own speed. That identifies an icon you can already see,
// but says nothing about where a hidden player is.
const STEP = 250, KEEP = 80, NEED = 24, LAG = 5
const slot = () => Math.floor(Date.now() / STEP)

export class Track {
  constructor () { this.data = new Map() }
  add (speed, age = 0) {
    if (typeof speed !== 'number' || !isFinite(speed) || !(age >= 0 && age < 5000)) return
    const now = slot()
    this.data.set(Math.floor((Date.now() - age) / STEP), speed)
    for (const k of this.data.keys()) if (now - k > KEEP) this.data.delete(k); else break
  }
}
// 0 = moves exactly the same, 1 or more = unrelated. null = not enough movement yet.
export function difference (a, b) {
  let best = null
  for (let lag = -LAG; lag <= LAG; lag++) {
    const pairs = []
    for (const [k, x] of a.data) { const y = b.data.get(k + lag); if (y !== undefined) pairs.push([x, y]) }
    if (pairs.length < NEED) continue
    const mean = pairs.reduce((s, p) => s + p[0], 0) / pairs.length
    const change = pairs.reduce((s, p) => s + Math.abs(p[0] - mean), 0) / pairs.length
    if (change < 0.15) continue // standing still or running at one steady speed proves nothing
    const d = pairs.reduce((s, p) => s + Math.abs(p[0] - p[1]), 0) / pairs.length / change
    if (best === null || d < best) best = d
  }
  return best
}
// peers: [{ id, side, track, icon }], icons: Map number -> { side, track }. Sets peer.icon.
export function assign (peers, icons, count) {
  const options = p => [...icons].filter(([, i]) => !p.side || !i.side || i.side === p.side).map(([n]) => n)
  for (const p of peers) {
    if (p.icon && !icons.has(p.icon)) p.icon = 0
    // Only one player on that side in the whole match: no need to compare.
    if (p.side && count[p.side] === 1) { const o = options(p); p.icon = o.length === 1 ? o[0] : 0; continue }
    const scores = options(p).map(n => [difference(p.track, icons.get(n).track), n]).filter(x => x[0] !== null).sort((x, y) => x[0] - y[0])
    if (!scores.length) continue
    const [d, n] = scores[0], second = scores[1] ? scores[1][0] : 1
    if (d < 0.6 && second > d * 1.5) p.icon = n
  }
  // An icon can belong to one player only.
  const seen = new Set()
  for (const p of peers) if (p.icon) { if (seen.has(p.icon)) p.icon = 0; else seen.add(p.icon) }
}
