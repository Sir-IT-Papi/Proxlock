// One match room. Everything between players goes through a relay, so nobody sees another player's IP address.
//  - Public MQTT relays: finding each other, small messages, and backup voice. Always on.
//  - Open Relay (TURN): faster voice. Used for a player as soon as it connects.
import { BROKERS, connect, enc, dec, hash, hex, local, randomKey } from './link.js'
import { every, sleep } from './timer.js'
import { sender, supported, Receiver } from './audio.js'

// Open Relay's login is public by design: https://www.metered.ca/tools/openrelay/
async function relayServers () {
  const test = local && new URLSearchParams(location.search).get('turn')
  if (test) return test === 'off' ? [] : [{ urls: test, username: 'test', credential: 'test' }]
  const username = String(Math.floor(Date.now() / 1000) + 12 * 3600)
  const key = await crypto.subtle.importKey('raw', enc.encode('openrelayprojectsecret'), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const credential = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(username)))))
  const host = 'staticauth.openrelay.metered.ca'
  return [{ urls: [`turn:${host}:80`, `turn:${host}:443?transport=tcp`, `turns:${host}:443?transport=tcp`], username, credential }]
}
// Removes every address that isn't the relay's own.
export const cleanSdp = sdp => sdp.split('\r\n')
  .filter(l => !l.startsWith('a=candidate:') || / typ relay /.test(l))
  .map(l => l.replace(/ raddr \S+ rport \d+/, ' raddr 0.0.0.0 rport 0')).join('\r\n')
const relayOnly = sdp => !/^a=candidate:(?!.* typ relay )/m.test(sdp)

const TAG = /^[0-9a-f]{16}$/, GONE = 14000, RETRY = [0, 20000, 60000]

export async function openRoom (code, mic, me, onChange, fast = true) {
  const tag = randomKey().slice(0, 16)
  const key = await crypto.subtle.importKey('raw', await hash('proxlock2-key|' + code), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const base = 'proxlock2/' + hex(await hash('proxlock2-room|' + code)).slice(0, 32) + '/'
  const servers = fast ? await relayServers() : []
  const peers = new Map(), seen = new Set(), rtt = BROKERS.map(() => null)
  let closed = false, seq = 0, stopVoice = null, speeds = [], fastRelay = servers.length ? 'not connected' : 'off'

  async function seal (body) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, body))
    const out = new Uint8Array(12 + data.length); out.set(iv); out.set(data, 12)
    return out
  }
  const up = () => clients.map((c, i) => c.connected ? i : -1).filter(i => i >= 0)
  async function say (m, only) {
    const n = randomKey().slice(0, 12), at = Date.now()
    for (const i of only || up()) if (clients[i].connected) clients[i].publish(base + 'c', await seal(enc.encode(JSON.stringify({ ...m, from: tag, n, at, b: i }))))
  }
  const hello = () => say({ k: 'hi', ...me(), up: up() })

  const clients = BROKERS.map((url, i) => {
    const c = connect(url)
    c.on('connect', () => { c.subscribe([base + 'c', base + 'v']); if (!closed) hello() })
    c.on('message', async (topic, data) => {
      try {
        const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)))
        if (closed) return
        if (topic.endsWith('v')) return hear(raw)
        const m = JSON.parse(dec.decode(raw))
        if (m.from === tag) { if (m.b === i) rtt[i] = Date.now() - m.at; return }
        if (!TAG.test(m.from) || seen.has(m.from + m.n)) return
        seen.add(m.from + m.n); if (seen.size > 3000) seen.delete(seen.values().next().value)
        await handle(m)
      } catch (e) {}
    })
    return c
  })

  function peer (id) {
    let p = peers.get(id)
    if (!p && peers.size < 24) {
      peers.set(id, p = { id, name: '', hero: '', up: [], at: Date.now(), first: Date.now(), rx: supported() ? new Receiver() : null, pc: null, fast: false, el: null, tries: 0, tryAt: 0, vol: 0 })
      hello(); onChange()
    }
    return p
  }
  async function handle (m) {
    if (m.k === 'bye') return drop(m.from)
    const p = peer(m.from)
    if (!p) return
    p.at = Date.now()
    if (m.k === 'hi') { p.name = m.name; p.hero = m.hero; p.test = m.test === true; p.up = Array.isArray(m.up) ? m.up : []; onChange() }
    if (m.k === 'sp' && Array.isArray(m.v)) p.onSpeed && p.onSpeed(m.v.slice(0, 12))
    if (m.to !== tag || typeof m.sdp !== 'string' || !relayOnly(m.sdp) || !servers.length) return
    if (m.k === 'offer') {
      const pc = fresh(p, m.id)
      await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp })
      await pc.setLocalDescription(await pc.createAnswer())
      const sdp = await gathered(pc)
      if (sdp && p.pc === pc) say({ k: 'answer', to: p.id, id: m.id, sdp })
    }
    if (m.k === 'answer' && p.pc && p.callId === m.id && p.pc.signalingState === 'have-local-offer') await p.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp })
  }

  // ---- faster voice through Open Relay ----
  function fresh (p, id) {
    if (p.pc) p.pc.close()
    p.fast = false; p.callId = id
    const pc = p.pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: 'relay' })
    mic.getAudioTracks().forEach(t => pc.addTrack(t, mic))
    pc.ontrack = e => { p.el = p.el || new Audio(); p.el.autoplay = true; p.el.volume = 0; p.el.srcObject = e.streams[0] || new MediaStream([e.track]); onChange() }
    pc.onconnectionstatechange = () => {
      if (p.pc !== pc) return
      p.fast = pc.connectionState === 'connected'
      if (p.fast) fastRelay = 'working'
      onChange()
    }
    return pc
  }
  async function gathered (pc) {
    const end = Date.now() + 5000
    while (pc.iceGatheringState !== 'complete' && Date.now() < end) await sleep(100)
    if (pc.signalingState === 'closed') return null
    const sdp = cleanSdp(pc.localDescription.sdp)
    if (/^a=candidate:/m.test(sdp)) return sdp
    fastRelay = 'not available'
    return null
  }
  async function call (p) {
    p.tries++; p.tryAt = Date.now()
    try {
      const id = randomKey().slice(0, 12), pc = fresh(p, id)
      await pc.setLocalDescription(await pc.createOffer())
      const sdp = await gathered(pc)
      if (sdp && p.pc === pc) say({ k: 'offer', to: p.id, id, sdp })
    } catch (e) { console.warn('ProxLock fast relay', e) }
  }

  // ---- backup voice through the MQTT relays ----
  const needBackup = () => [...peers.values()].filter(p => !p.fast)
  // The quickest server that everyone who needs it is on. If there isn't one, use all of them.
  function routes () {
    const list = needBackup(), mine = up().sort((a, b) => (rtt[a] ?? 9e9) - (rtt[b] ?? 9e9))
    const shared = mine.filter(i => list.every(p => p.up.includes(i)))
    return shared.length ? [shared[0]] : mine
  }
  async function speak (frames) {
    const size = frames.reduce((n, f) => n + 2 + f.length, 0), body = new Uint8Array(12 + size), v = new DataView(body.buffer)
    for (let i = 0; i < 8; i++) body[i] = parseInt(tag.slice(i * 2, i * 2 + 2), 16)
    v.setUint32(8, seq++)
    let o = 12
    for (const f of frames) { v.setUint16(o, f.length); body.set(f, o + 2); o += 2 + f.length }
    const sealed = await seal(body)
    for (const i of routes()) if (clients[i].connected) clients[i].publish(base + 'v', sealed)
  }
  function hear (raw) {
    const p = peers.get(hex(raw.slice(0, 8)))
    if (!p || p.fast || !p.rx) return
    const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), frames = []
    for (let o = 12; o + 2 <= raw.length;) { const n = v.getUint16(o); if (!n || o + 2 + n > raw.length) return; frames.push(raw.slice(o + 2, o + 2 + n)); o += 2 + n }
    p.rx.push(v.getUint32(8), frames.slice(0, 6))
  }

  function drop (id) {
    const p = peers.get(id)
    if (!p) return
    peers.delete(id)
    if (p.pc) p.pc.close()
    if (p.rx) p.rx.close()
    if (p.el) { p.el.pause(); p.el.srcObject = null }
    onChange()
  }
  if (supported()) stopVoice = await sender(mic, () => needBackup().length > 0 && mic.getAudioTracks().some(t => t.enabled), speak).catch(e => { console.warn('ProxLock voice', e); return null })

  let beat = 0
  const stopTimer = every(1000, () => {
    const now = Date.now()
    if (++beat % 3 === 0) hello()
    if (speeds.length) { say({ k: 'sp', v: speeds.map(([t, x]) => [now - t, x]) }, routes().slice(0, 1)); speeds = [] }
    for (const p of [...peers.values()]) {
      if (now - p.at > GONE) { drop(p.id); continue }
      // The player with the lower tag starts the call, so both don't call at once.
      if (servers.length && !p.fast && tag < p.id && p.tries < RETRY.length && now - (p.tryAt || p.first) >= RETRY[p.tries] && p.name !== undefined) call(p)
    }
  })

  return {
    peers,
    pace (speed) { if (peers.size && speeds.length < 12) speeds.push([Date.now(), speed]) },
    hello,
    info () {
      const list = [...peers.values()]
      return (list.length ? list.map(p => (p.name || 'player') + ': ' + (p.fast ? 'fast relay' : p.rx ? 'backup relay' : 'no voice')).join(', ') : 'alone') +
        '. Fast relay ' + fastRelay + '. Backup ' + up().map(i => (rtt[i] ?? '?') + ' ms').join(', ')
    },
    async close () {
      if (closed) return
      await say({ k: 'bye' }).catch(() => {})
      closed = true
      stopTimer()
      if (stopVoice) stopVoice()
      ;[...peers.keys()].forEach(drop)
      clients.forEach(c => c.end())
    }
  }
}
