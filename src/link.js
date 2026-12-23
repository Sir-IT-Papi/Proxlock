// Encrypted link between the in-game page and the voice page of the same person.
// It passes through public MQTT brokers, which only see random-looking topics and encrypted data.
import mqtt from 'mqtt'

const local = ['localhost', '127.0.0.1'].includes(location.hostname)
const override = local && new URLSearchParams(location.search).get('broker')
export const BROKERS = override ? [override] : [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt'
]
const enc = new TextEncoder(), dec = new TextDecoder()
const hash = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
export const randomKey = () => hex(crypto.getRandomValues(new Uint8Array(16)))
export const validKey = k => /^[0-9a-f]{32}$/.test(k || '')

export async function openLink (pair, me, other, onMessage, onOnline) {
  const key = await crypto.subtle.importKey('raw', await hash('proxlock-key|' + pair), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const base = 'proxlock1/' + hex(await hash('proxlock-topic|' + pair)).slice(0, 32) + '/'
  const session = randomKey().slice(0, 12)
  let seq = 0, seen = { s: '', n: 0, at: 0 }
  const clients = BROKERS.map(url => {
    const c = mqtt.connect(url, { reconnectPeriod: 5000, connectTimeout: 10000, clean: true, clientId: 'px' + randomKey().slice(0, 18) })
    c.on('connect', () => { c.subscribe(base + other); onOnline(online()) })
    c.on('close', () => onOnline(online()))
    c.on('error', () => {})
    c.on('message', async (_, data) => {
      try {
        const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12))
        const m = JSON.parse(dec.decode(raw))
        // Each message arrives once per broker, so keep only the newest.
        if (m.s === seen.s ? m.n <= seen.n : m.at < seen.at) return
        seen = { s: m.s, n: m.n, at: m.at }
        onMessage(m.d)
      } catch (e) {}
    })
    return c
  })
  const online = () => clients.filter(c => c.connected).length
  return {
    online,
    async send (d) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ s: session, n: ++seq, at: Date.now(), d }))))
      const out = new Uint8Array(12 + body.length)
      out.set(iv); out.set(body, 12)
      for (const c of clients) if (c.connected) c.publish(base + me, out)
    },
    close () { clients.forEach(c => c.end(true)) }
  }
}

// Says "I'm in this room" through the relays, separately from the voice connection. That way ProxLock can tell
// "nobody is here" apart from "someone is here but the direct connection failed".
export async function openBeacon (code, id, name, onSeen) {
  const key = await crypto.subtle.importKey('raw', await hash('proxlock-room-key|' + code), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const base = 'proxlock1/room/' + hex(await hash('proxlock-room-topic|' + code)).slice(0, 32) + '/'
  const clients = BROKERS.map(url => {
    const c = mqtt.connect(url, { reconnectPeriod: 5000, connectTimeout: 10000, clean: true, clientId: 'px' + randomKey().slice(0, 18) })
    c.on('connect', () => { c.subscribe(base + '+'); say() })
    c.on('error', () => {})
    c.on('message', async (_, data) => {
      try {
        const m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12))))
        if (m.id !== id) onSeen(String(m.id), m.name)
      } catch (e) {}
    })
    return c
  })
  async function say () {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ id, name: name() }))))
    const out = new Uint8Array(12 + body.length)
    out.set(iv); out.set(body, 12)
    for (const c of clients) if (c.connected) c.publish(base + id, out)
  }
  const timer = setInterval(say, 4000)
  return () => { clearInterval(timer); clients.forEach(c => c.end(true)) }
}
