import { joinRoom } from '@trystero-p2p/mqtt'
import { openLink, openBeacon, randomKey, validKey, BROKERS } from './link.js'
import { Track, assign } from './match.js'
import { patchMod } from './patch.js'

const $ = id => document.getElementById(id)
const store = {
  get (k) { try { return localStorage.getItem('proxlock.' + k) } catch (e) { return null } },
  set (k, v) { try { localStorage.setItem('proxlock.' + k, v) } catch (e) {} }
}
const AUDIO = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
let pair = null, link = null, online = 0
let game = null, gameAt = 0            // newest message from the mod
let room = null, roomCode = '', mic = null, hello = null, busy = false
let micState = 'ask'                   // ask, ready, live, blocked
let selfMute = false
const peers = new Map()                // peerId -> { name, hero, side, track, icon, el, vol, muted, tag }
const icons = new Map()                // minimap icon number -> { side, track, vol, at }
let tag = '', stopBeacon = null, pace = null, joinedAt = 0, lastError = ''
const found = new Map()                // people seen in the room: tag -> { name, first, at }

const clean = s => String(s || '').replace(/[\u0000-\u001f]/g, '').slice(0, 32)
const isHero = h => /^[1-9]\d{0,5}$/.test(h || '')

// An icon that is known to be this player gives the exact volume. Until then, use the loudest icon on
// their team that nobody else has claimed, so you only hear them when someone it could be is near you.
function volumeOf (p) {
  if (!game || p.muted) return 0
  if (game.pre) return 1
  if (p.icon) { const i = icons.get(p.icon); return i ? i.vol : 0 }
  const taken = new Set(Array.from(peers.values(), x => x.icon))
  let v = 0
  for (const [n, i] of icons) if (!taken.has(n) && (!p.side || !i.side || i.side === p.side)) v = Math.max(v, i.vol)
  return v
}
function readIcons () {
  const now = Date.now()
  for (const x of Array.isArray(game.icons) ? game.icons.slice(0, 24) : []) {
    let i = icons.get(x.n)
    if (!i) icons.set(x.n, i = { track: new Track() })
    i.side = x.t; i.vol = Math.min(1, Math.max(0, Number(x.v) || 0)); i.at = now
    i.track.add(x.s)
  }
  // Out of sight: silent at once, but remember whose icon it was.
  for (const [n, i] of icons) { if (i.at !== now) i.vol = 0; if (now - i.at > 180000) icons.delete(n) }
}
function sides () {
  const list = Object.values((game && game.heroes) || {}), count = { friend: 0, enemy: 0 }
  for (const x of list) if (x in count) count[x]++
  count.friend-- // yourself
  for (const p of peers.values()) p.side = (game && game.heroes && isHero(p.hero) && game.heroes[p.hero]) || ''
  return count
}
function applyVolumes () {
  for (const p of peers.values()) {
    p.vol = Math.min(1, volumeOf(p))
    if (p.el) p.el.volume = p.vol
  }
}
const muted = () => selfMute || !!(game && game.muted)
function applyMute () { if (mic) mic.getAudioTracks().forEach(t => { t.enabled = !muted() }) }
const myHello = () => ({ tag, hero: isHero(game && game.hero) ? game.hero : '', name: clean(game && game.name) })

async function enter (code) {
  busy = true
  try {
    mic = await navigator.mediaDevices.getUserMedia(AUDIO)
    micState = 'live'
    applyMute()
    roomCode = code; joinedAt = Date.now(); lastError = ''; tag = randomKey().slice(0, 16)
    openBeacon(code, tag, () => clean(game && game.name), (t, name) => {
      if (!/^[0-9a-f]{16}$/.test(t)) return
      const f = found.get(t) || { first: Date.now() }
      f.name = clean(name) || 'a player'; f.at = Date.now(); found.set(t, f)
    }).then(stop => { if (roomCode === code) stopBeacon = stop; else stop() })
    const r = room = joinRoom({ appId: 'proxlock-deadlock-1', password: code, relayConfig: { urls: BROKERS, redundancy: BROKERS.length } }, code)
    const h = r.makeAction('hello')
    hello = to => h.send(myHello(), to ? { target: to } : undefined).catch(() => {})
    const get = id => { if (!peers.has(id)) peers.set(id, { name: '', hero: '', side: '', tag: '', track: new Track(), icon: 0, el: null, vol: 0, muted: false }); return peers.get(id) }
    h.onMessage((d, { peerId }) => { const p = get(peerId); p.name = clean(d && d.name); p.hero = isHero(d && d.hero) ? d.hero : ''; p.tag = String((d && d.tag) || ''); applyVolumes(); draw() })
    const s = r.makeAction('speed')
    pace = v => s.send(v).catch(() => {})
    s.onMessage((v, { peerId }) => { get(peerId).track.add(v) })
    r.onPeerJoin(({ peerId }) => { get(peerId); hello(peerId); r.addStream(mic, { target: peerId }).catch(() => {}); draw() })
    r.onPeerStream((stream, { peerId }) => {
      const p = get(peerId)
      if (!p.el) { p.el = new Audio(); p.el.autoplay = true }
      p.el.volume = 0
      p.el.srcObject = stream
      playAll()
      applyVolumes(); draw()
    })
    r.onPeerLeave(({ peerId }) => { drop(peerId); draw() })
    r.onError(e => { if (e.code !== 'relay-failed') { lastError = e.code; console.warn('ProxLock', e.code, e.message) } })
  } catch (e) {
    console.warn('ProxLock', e)
    micState = e && e.name === 'NotAllowedError' ? 'blocked' : 'ask'
    await leave()
  }
  busy = false
}
// Browsers normally allow sound while the page uses the microphone. If not, keep trying and ask for one click.
let soundBlocked = false
async function playAll () {
  let blocked = false
  for (const p of peers.values()) if (p.el && p.el.srcObject && p.el.paused) await p.el.play().catch(e => { if (e.name === 'NotAllowedError') blocked = true })
  soundBlocked = blocked
  $('sound').hidden = !blocked
}
function drop (id) {
  const p = peers.get(id)
  if (p && p.el) { p.el.pause(); p.el.srcObject = null }
  peers.delete(id)
}
async function leave () {
  const r = room
  room = null; roomCode = ''; hello = null; pace = null
  if (stopBeacon) stopBeacon()
  stopBeacon = null; found.clear(); icons.clear()
  Array.from(peers.keys()).forEach(drop)
  if (mic) { mic.getTracks().forEach(t => t.stop()); mic = null }
  if (micState === 'live') micState = 'ready'
  if (r) await r.leave().catch(() => {})
}
// The room follows the game: join when the mod names one, leave when it stops or the game closes.
async function follow () {
  if (busy) return
  const alive = game && Date.now() - gameAt < 15000
  const want = alive && /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/.test(game.room || '') ? game.room : ''
  if (want === roomCode) return
  if (room) { busy = true; await leave(); busy = false }
  if (want && micState === 'ready') await enter(want)
  draw()
}
function onGame (d) {
  const before = JSON.stringify(myHello())
  game = d; gameAt = Date.now()
  readIcons()
  if (pace && peers.size && typeof d.speed === 'number') pace(d.speed)
  applyVolumes(); applyMute()
  if (hello && JSON.stringify(myHello()) !== before) hello()
  follow()
}
// People who are in the room but not connected to you yet.
function waiting () {
  const now = Date.now(), have = new Set(Array.from(peers.values(), p => p.tag))
  return Array.from(found).filter(([t, f]) => now - f.at < 13000 && !have.has(t)).map(([, f]) => f)
}
const stuck = () => waiting().some(f => Date.now() - f.first > 25000)
const info = () => !room ? 'not in a room' : 'found ' + (waiting().length + peers.size) + ', connected ' + peers.size + (lastError ? ', last problem: ' + lastError : '')
function tell () {
  if (!link) return
  link.send({ mic: micState, snd: !soundBlocked, muted: muted(), room: roomCode, info: info(), found: waiting().map(f => f.name).slice(0, 3), stuck: stuck(), peers: Array.from(peers.values(), p => ({ n: p.name, i: p.icon, v: Math.round(p.vol * 100) })) })
}
async function setPair (k) {
  if (!validKey(k) || k === pair) return
  pair = k; store.set('pair', k)
  if (link) link.close()
  link = await openLink(k, 'tab', 'game', onGame, n => { online = n; draw() })
}

function draw () {
  const alive = game && Date.now() - gameAt < 15000
  $('setup').hidden = !!pair
  $('micCard').hidden = micState === 'ready' || micState === 'live'
  $('blocked').hidden = micState !== 'blocked'
  $('status').textContent = !pair ? 'Not linked to Deadlock yet'
    : room ? (peers.size ? peers.size + (peers.size === 1 ? ' other player' : ' other players') + ' in your room' : waiting().length ? 'Found ' + waiting()[0].name + ', connecting...' : 'In the room. Waiting for other players')
      : !online ? 'Connecting...'
        : !alive ? 'Waiting for Deadlock'
          : micState === 'blocked' || micState === 'ask' ? 'Allow the microphone to join automatically' : 'Ready. You will join when a match starts'
  $('live').textContent = room ? (muted() ? 'Microphone muted' : 'Microphone live') : 'Microphone off'
  $('live').className = 'live' + (room && !muted() ? ' on' : '')
  $('mute').textContent = selfMute ? 'Unmute me' : 'Mute me'
  $('note').hidden = !(room && !peers.size && stuck())
  $('code').textContent = roomCode ? 'Room ' + roomCode : ''
  $('peers').replaceChildren(...Array.from(peers, ([id, p]) => {
    const li = document.createElement('li'), name = document.createElement('span'), bar = document.createElement('meter'), b = document.createElement('button')
    name.textContent = p.name || 'Player'
    bar.max = 100; bar.value = Math.round(p.vol * 100); bar.title = 'Volume ' + bar.value + '%'
    b.textContent = p.muted ? 'Unmute' : 'Mute'
    b.onclick = () => { p.muted = !p.muted; applyVolumes(); draw() }
    li.append(name, bar, b)
    return li
  }))
}

$('allow').onclick = async () => {
  try {
    const s = await navigator.mediaDevices.getUserMedia(AUDIO)
    s.getTracks().forEach(t => t.stop())
    micState = 'ready'; store.set('mic', '1')
  } catch (e) { micState = 'blocked' }
  draw(); follow()
}
$('mute').onclick = () => { selfMute = !selfMute; applyMute(); draw(); tell() }
addEventListener('click', playAll)
$('download').onclick = async () => {
  try {
    const src = new Uint8Array(await (await fetch('proxlock-mod.bin')).arrayBuffer())
    const site = new URL('.', location.href.split(/[?#]/)[0]).href
    const url = URL.createObjectURL(new Blob([patchMod(src, site)], { type: 'application/octet-stream' }))
    const a = document.createElement('a'); a.href = url; a.download = 'pak90_dir.vpk'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (e) { $('dlError').textContent = 'The mod could not be prepared: ' + e.message }
}

async function start () {
  const fromUrl = new URLSearchParams(location.hash.slice(1)).get('pair')
  if (fromUrl) history.replaceState(null, '', location.pathname + location.search)
  const channel = new BroadcastChannel('proxlock')
  // Only one tab may run, otherwise other players would hear you twice.
  await new Promise(resolve => {
    navigator.locks.request('proxlock-tab', { ifAvailable: true }, lock => {
      if (!lock) {
        if (validKey(fromUrl)) channel.postMessage(fromUrl)
        $('app').hidden = true; $('double').hidden = false
        return
      }
      resolve()
      return new Promise(() => {})
    })
  })
  channel.onmessage = e => setPair(e.data)
  let state = store.get('mic') ? 'prompt' : 'ask'
  try { state = (await navigator.permissions.query({ name: 'microphone' })).state } catch (e) {}
  micState = state === 'granted' ? 'ready' : state === 'denied' ? 'blocked' : 'ask'
  await setPair(validKey(fromUrl) ? fromUrl : store.get('pair'))
  setInterval(() => { follow(); const count = sides(); assign(Array.from(peers.values()), icons, count); applyVolumes(); playAll(); draw(); tell() }, 1000)
  draw()
}
start()
