// One match room. Everything between players goes through a relay, so nobody sees another player's IP address.
//  - Public MQTT relays: finding each other, small messages, and backup voice. Always on.
//  - Open Relay (TURN): faster voice. Used for a player as soon as it connects.
// Every message is signed. Voice can only be decoded by players who hold a seat, and seat holders are always shown.
import { BROKERS, connect, enc, dec, hash, hex, local, randomKey } from './link.js'
import { b64, unb64, identity, join, openIdentity, roomKey, seal, text, unseal, voiceKey } from './crypto.js'
import { every, sleep } from './timer.js'
import { sender, supported, Output, Receiver } from './audio.js'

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

const TAG = /^[0-9a-f]{16}$/, GONE = 14000, RETRY = [0, 20000, 60000], MAX_WAITING = 12

// me() -> { name, hero }. seatOf(claim) -> the seat a player may take, or '' to refuse them.
export async function openRoom (code, mic, me, seatOf, onChange, fast = true) {
  const self = await identity(), tag = self.tag, key = await roomKey(code)
  const base = 'proxlock3/' + hex(await hash('proxlock3-room|' + code)).slice(0, 32) + '/'
  const servers = fast ? await relayServers() : []
  const known = new Map()              // everyone who said hello, seated or not
  const peers = new Map()              // seat holders only
  const history = new Map()            // tag -> message numbers already used, kept so old messages can't be replayed
  const rtt = BROKERS.map(() => null), sent = new Map()
  let closed = false, count = 0, seq = 0, stopVoice = null, speeds = [], fastRelay = servers.length ? 'not connected' : 'off'
  let voice = null, voiceId = 0

  const up = () => clients.map((c, i) => c.connected ? i : -1).filter(i => i >= 0)
  async function say (m, only) {
    const q = ++count, p = JSON.stringify({ ...m, from: tag, q }), s = b64(await self.sign(text(p)))
    sent.set(q, Date.now()); if (sent.size > 50) sent.delete(sent.keys().next().value)
    for (const i of only || up()) if (clients[i].connected) clients[i].publish(base + 'c', await seal(key, text(JSON.stringify({ p, s, b: i }))))
  }
  const have = () => Object.fromEntries([...peers.values()].filter(p => p.voice.size).map(p => [p.id, Math.max(...p.voice.keys())]))
  const hello = () => say({ k: 'hi', ...me(), sp: self.signPub, dp: self.dhPub, up: up(), have: have() })

  const clients = BROKERS.map((url, i) => {
    const c = connect(url)
    c.on('connect', () => { c.subscribe([base + 'c', base + 'v']); if (!closed) hello() })
    c.on('message', async (topic, data) => {
      if (closed || data.length > 20000) return
      try {
        if (topic.endsWith('v')) return await hear(new Uint8Array(data))
        const { p: body, s, b } = JSON.parse(dec.decode(await unseal(key, data))), m = JSON.parse(body)
        if (m.from === tag) { if (b === i && sent.has(m.q)) rtt[i] = Date.now() - sent.get(m.q); return }
        if (!TAG.test(m.from) || !fresh(m.from, m.q, true)) return
        let p = known.get(m.from)
        const check = p ? p.verify : m.k === 'hi' ? await openIdentity(m.from, m.sp) : null
        if (!check || !await check(unb64(s), text(body)) || closed || !fresh(m.from, m.q)) return
        p = known.get(m.from)
        if (!p) p = await meet(m, check)
        if (p) await handle(p, m)
      } catch (e) {}
    })
    return c
  })
  // Each message number counts once. Slightly late ones are fine, because relays differ in speed.
  function fresh (id, q, peek) {
    if (!Number.isInteger(q) || q < 1) return false
    const h = history.get(id) || { max: 0, seen: new Set(), left: false }
    if (h.left || q <= h.max - 200 || h.seen.has(q)) return false
    if (peek) return true
    h.seen.add(q); h.max = Math.max(h.max, q)
    if (h.seen.size > 400) for (const x of h.seen) if (x <= h.max - 200) h.seen.delete(x)
    history.set(id, h); if (history.size > 500) history.delete(history.keys().next().value)
    return true
  }
  async function meet (m, verify) {
    if (known.size - peers.size >= MAX_WAITING) {
      const old = [...known.values()].filter(p => !p.seat)[0]
      if (old) known.delete(old.id)
    }
    const p = { id: m.from, verify, pair: await self.pairKey(m.dp), name: '', hero: '', test: false, up: [], have: {}, seat: '', at: Date.now(), first: Date.now(), voice: new Map(), rx: null, pc: null, fast: false, el: null, tries: 0, tryAt: 0, keyAt: 0, vol: 0 }
    known.set(p.id, p)
    return p
  }

  async function handle (p, m) {
    p.at = Date.now()
    if (m.k === 'bye') { const h = history.get(p.id); if (h) h.left = true; return forget(p) }
    if (m.k === 'hi') {
      const isNew = !p.name
      p.name = String(m.name || ''); p.hero = String(m.hero || ''); p.test = m.test === true
      p.up = Array.isArray(m.up) ? m.up : []; p.have = m.have && typeof m.have === 'object' ? m.have : {}
      seats(); if (isNew) hello()
      return
    }
    if (!p.seat) return
    if (m.k === 'sp' && Array.isArray(m.v)) return p.onSpeed && p.onSpeed(m.v.slice(0, 12))
    if (m.to !== tag) return
    if (m.k === 'vk') {
      const id = m.id, raw = await unseal(p.pair, unb64(m.box))
      if (Number.isInteger(id) && raw.length === 32) { p.voice.set(id, await voiceKey(raw)); if (p.voice.size > 2) p.voice.delete(Math.min(...p.voice.keys())) }
      return
    }
    if (typeof m.sdp !== 'string' || !relayOnly(m.sdp) || !servers.length) return
    if (m.k === 'offer') {
      const pc = dial(p, m.id)
      await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp })
      await pc.setLocalDescription(await pc.createAnswer())
      const sdp = await gathered(pc)
      if (sdp && p.pc === pc) say({ k: 'answer', to: p.id, id: m.id, sdp })
    }
    if (m.k === 'answer' && p.pc && p.callId === m.id && p.pc.signalingState === 'have-local-offer') await p.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp })
  }

  // ---- seats: one person per player in the match, first come first served ----
  function seats () {
    let changed = false
    for (const p of [...peers.values()]) if (seatOf(p) !== p.seat) { stand(p); changed = true }
    const taken = new Set([...peers.values()].map(p => p.seat))
    for (const p of [...known.values()].sort((a, b) => a.first - b.first)) {
      if (p.seat || !p.name) continue
      const s = seatOf(p)
      if (!s || taken.has(s)) continue
      taken.add(s); p.seat = s; p.tries = 0; p.tryAt = 0; p.sat = Date.now()
      p.out = new Output(); p.rx = supported() ? new Receiver(p.out.backup) : null
      peers.set(p.id, p); shareKey(p); changed = true
    }
    if (changed) onChange()
  }
  function stand (p) {
    peers.delete(p.id); p.seat = ''; p.fast = false; p.voice.clear()
    if (p.pc) p.pc.close()
    if (p.rx) p.rx.close()
    if (p.el) { p.el.pause(); p.el.srcObject = null }
    if (p.out) p.out.close()
    p.pc = p.rx = p.el = p.out = null
    newVoiceKey() // whoever left can't decode what is said next
  }
  function forget (p) { known.delete(p.id); if (p.seat) { stand(p); onChange() } }

  // ---- voice key: made by the speaker, given to each seat holder separately ----
  async function newVoiceKey () {
    const raw = crypto.getRandomValues(new Uint8Array(32)), id = voiceId = voiceId % 250 + 1
    const k = await voiceKey(raw)
    if (id !== voiceId) return
    voice = { id, raw, key: k }
    for (const p of peers.values()) shareKey(p)
  }
  async function shareKey (p) {
    if (!voice || !p.seat) return
    p.keyAt = Date.now()
    const v = voice
    say({ k: 'vk', to: p.id, id: v.id, box: b64(await seal(p.pair, v.raw)) })
  }

  // ---- faster voice through Open Relay ----
  function dial (p, id) {
    if (p.pc) p.pc.close()
    p.fast = false; p.callId = id
    const pc = p.pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: 'relay' })
    mic.getAudioTracks().forEach(t => pc.addTrack(t, mic))
    pc.ontrack = e => { p.el = p.el || new Audio(); p.el.autoplay = true; p.el.muted = true; const ms = e.streams[0] || new MediaStream([e.track]); p.el.srcObject = ms; p.el.play().catch(() => {}); if (p.out) p.out.stream(ms); p.receiver = e.receiver; onChange() }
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
      const id = randomKey().slice(0, 12), pc = dial(p, id)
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
  // Packet: sender tag 8, key number 1, packet number 4, sealed sound, signature 64.
  async function speak (frames) {
    if (!voice || closed) return
    const v = voice, inner = new Uint8Array(frames.reduce((n, f) => n + 2 + f.length, 0)), iv = new DataView(inner.buffer)
    let o = 0
    for (const f of frames) { iv.setUint16(o, f.length); inner.set(f, o + 2); o += 2 + f.length }
    const headBytes = new Uint8Array(13), hv = new DataView(headBytes.buffer)
    for (let i = 0; i < 8; i++) headBytes[i] = parseInt(tag.slice(i * 2, i * 2 + 2), 16)
    headBytes[8] = v.id; hv.setUint32(9, ++seq)
    const body = join(headBytes, await seal(v.key, inner)), packet = join(body, await self.sign(body))
    for (const i of routes()) if (clients[i].connected) clients[i].publish(base + 'v', packet)
  }
  async function hear (d) {
    if (d.length < 13 + 28 + 64) return
    const p = peers.get(hex(d.slice(0, 8)))
    if (!p || p.fast || !p.rx) return
    const k = p.voice.get(d[8]), n = new DataView(d.buffer, d.byteOffset).getUint32(9), body = d.slice(0, -64)
    if (!k || n <= p.rx.seq || !await p.verify(d.slice(-64), body)) return
    const raw = await unseal(k, body.slice(13)), v = new DataView(raw.buffer), frames = []
    for (let o = 0; o + 2 <= raw.length;) { const l = v.getUint16(o); if (!l || o + 2 + l > raw.length) return; frames.push(raw.slice(o + 2, o + 2 + l)); o += 2 + l }
    if (p.rx) p.rx.push(n, frames.slice(0, 6))
  }

  await newVoiceKey()
  if (supported()) stopVoice = await sender(mic, () => needBackup().length > 0 && mic.getAudioTracks().some(t => t.enabled), speak).catch(e => { console.warn('ProxLock voice', e); return null })

  let beat = 0
  const stopTimer = every(1000, () => {
    const now = Date.now()
    if (++beat % 3 === 0) hello()
    if (speeds.length) { say({ k: 'sp', v: speeds.map(([t, x]) => [now - t, x]) }, routes().slice(0, 1)); speeds = [] }
    for (const p of [...known.values()]) if (now - p.at > GONE) forget(p)
    seats()
    for (const p of peers.values()) {
      if (voice && p.have[tag] !== voice.id && now - p.keyAt > 2500) shareKey(p)
      // The player with the lower tag starts the call, so both don't call at once.
      if (servers.length && !p.fast && tag < p.id && p.tries < RETRY.length && now - (p.tryAt || p.sat) >= RETRY[p.tries]) call(p)
    }
  })

  return {
    peers,
    refused: () => [...known.values()].filter(p => p.name && !p.seat && Date.now() - p.first > 2000).length,
    pace (speed) { if (peers.size && speeds.length < 12) speeds.push([Date.now(), speed]) },
    hello, seats,
    info () {
      const list = [...peers.values()]
      return (list.length ? list.map(p => p.name + ': ' + (p.fast ? 'fast relay' : p.rx ? 'backup relay' : 'no voice')).join(', ') : 'alone') +
        '. Fast relay ' + fastRelay + '. Backup ' + (up().map(i => (rtt[i] ?? '?') + ' ms').join(', ') || 'offline')
    },
    async close () {
      if (closed) return
      closed = true
      stopTimer()
      if (stopVoice) stopVoice()
      const bye = say({ k: 'bye' }).catch(() => {})
      for (const p of [...peers.values()]) { peers.delete(p.id); if (p.pc) p.pc.close(); if (p.rx) p.rx.close(); if (p.el) { p.el.pause(); p.el.srcObject = null } if (p.out) p.out.close() }
      known.clear(); voice = null
      await Promise.race([bye, sleep(1000)])
      clients.forEach(c => c.end())
    }
  }
}
