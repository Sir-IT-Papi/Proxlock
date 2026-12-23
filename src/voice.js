import { joinRoom } from '@trystero-p2p/mqtt'
import { openLink, validKey, BROKERS } from './link.js'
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
const peers = new Map()                // peerId -> { keys, name, el, vol, muted }

const clean = s => String(s || '').replace(/[\u0000-\u001f]/g, '').slice(0, 32)
const cleanKeys = a => (Array.isArray(a) ? a : []).filter(k => typeof k === 'string').slice(0, 6).map(k => k.slice(0, 64))

function volumeOf (p) {
  if (!game || p.muted) return 0
  if (game.pre || game.noid || !p.keys.length) return 1
  return Math.max(0, ...p.keys.map(k => Number(game.vol && game.vol[k]) || 0))
}
function applyVolumes () {
  for (const p of peers.values()) {
    p.vol = Math.min(1, volumeOf(p))
    if (p.el) p.el.volume = p.vol
  }
}
const muted = () => selfMute || !!(game && game.muted)
function applyMute () { if (mic) mic.getAudioTracks().forEach(t => { t.enabled = !muted() }) }
const myHello = () => ({ keys: cleanKeys(game && game.me), name: clean(game && game.name) })

async function enter (code) {
  busy = true
  try {
    mic = await navigator.mediaDevices.getUserMedia(AUDIO)
    micState = 'live'
    applyMute()
    roomCode = code
    const r = room = joinRoom({ appId: 'proxlock-deadlock-1', password: code, relayConfig: { urls: BROKERS, redundancy: BROKERS.length } }, code)
    const h = r.makeAction('hello')
    hello = to => h.send(myHello(), to ? { target: to } : undefined).catch(() => {})
    const get = id => { if (!peers.has(id)) peers.set(id, { keys: [], name: '', el: null, vol: 0, muted: false }); return peers.get(id) }
    h.onMessage((d, { peerId }) => { const p = get(peerId); p.keys = cleanKeys(d && d.keys); p.name = clean(d && d.name); p.known = true; applyVolumes(); draw() })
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
    r.onError(e => { if (e.code !== 'relay-failed') console.warn('ProxLock', e.code, e.message) })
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
  room = null; roomCode = ''; hello = null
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
  applyVolumes(); applyMute()
  if (hello && JSON.stringify(myHello()) !== before) hello()
  follow()
}
function tell () {
  if (!link) return
  link.send({ mic: micState, snd: !soundBlocked, muted: muted(), room: roomCode, peers: Array.from(peers.values(), p => ({ k: p.keys, n: p.name, v: Math.round(p.vol * 100) })) })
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
    : room ? (peers.size ? peers.size + (peers.size === 1 ? ' other player' : ' other players') + ' in your room' : 'In the room. Waiting for other players')
      : !online ? 'Connecting...'
        : !alive ? 'Waiting for Deadlock'
          : micState === 'blocked' || micState === 'ask' ? 'Allow the microphone to join automatically' : 'Ready. You will join when a match starts'
  $('live').textContent = room ? (muted() ? 'Microphone muted' : 'Microphone live') : 'Microphone off'
  $('live').className = 'live' + (room && !muted() ? ' on' : '')
  $('mute').textContent = selfMute ? 'Unmute me' : 'Mute me'
  $('note').hidden = !(room && game && game.noid)
  $('code').textContent = roomCode ? 'Room ' + roomCode : ''
  $('peers').replaceChildren(...Array.from(peers, ([id, p]) => {
    const li = document.createElement('li'), name = document.createElement('span'), bar = document.createElement('meter'), b = document.createElement('button')
    name.textContent = p.name || p.keys[0] || 'Player'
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
  setInterval(() => { follow(); applyVolumes(); playAll(); draw(); tell() }, 1000)
  draw()
}
start()
