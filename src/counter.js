// Live counter: about how many people have ProxLock and Deadlock running. It is separate from voice on purpose, with
// its own connection, so a problem here can't touch a call. Each page sends one random number a minute, nothing else.
import { BROKERS, connect, hex } from './link.js'
import { every } from './timer.js'

const TOPIC = 'proxlock-online/1', MINUTE = 60000, FULL = 500
// playing() -> Deadlock is connected. busy() -> in a match, so don't listen now. show(number or null)
export function counter (playing, busy, show) {
  const id = crypto.getRandomValues(new Uint8Array(8)), seen = new Map()
  let listening = false, sentAt = 0, full = false
  const c = connect(BROKERS[0])
  c.on('close', () => { listening = false; seen.clear() })
  c.on('message', (_, d) => { if (d.length === 8 && seen.size < FULL) seen.set(hex(d), Date.now()) })
  const stop = every(1000, () => {
    try {
      const now = Date.now(), want = !busy() && !full
      if (c.connected && want !== listening) { listening = want; if (want) c.subscribe(TOPIC); else c.unsubscribe(TOPIC) }
      if (c.connected && playing() && now - sentAt > MINUTE) { sentAt = now; c.publish(TOPIC, id) }
      for (const [k, at] of seen) if (now - at > MINUTE * 2.5) seen.delete(k)
      full = seen.size >= FULL || (full && seen.size > 0) // very busy: stop listening until the list is old
      show(busy() || !c.connected ? null : seen.size)
    } catch (e) {}
  })
  return () => { stop(); c.end(true); show(null) }
}
