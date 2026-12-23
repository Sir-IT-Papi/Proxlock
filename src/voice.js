import { openLink, validKey } from './link.js'
import { openRoom } from './room.js'
import { context } from './audio.js'
import { every, sleep } from './timer.js'
import { Track, assign } from './match.js'
import { patchMod } from './patch.js'
import { VERSION } from './version.js'

const $ = id => document.getElementById(id)
const store = {
  get (k) { try { return localStorage.getItem('proxlock.' + k) } catch (e) { return null } },
  set (k, v) { try { localStorage.setItem('proxlock.' + k, v) } catch (e) {} }
}
const AUDIO = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
let pair = null, link = null, online = 0
let game = null, gameAt = 0            // newest message from the mod
let room = null, roomCode = '', mic = null, busy = false
let micState = 'ask'                   // ask, ready, live, blocked
let selfMute = false
const peers = () => room ? Array.from(room.peers.values()) : []
const icons = new Map()                // minimap icon number -> { side, track, vol, at }

const clean = s => String(s || '').replace(/[\u0000-\u001f]/g, '').slice(0, 32)
const isHero = h => /^[1-9]\d{0,5}$/.test(h || '')
const gameAlive = () => !!game && Date.now() - gameAt < 15000
// Mods before 1.2 don't send a version, so no version also means old.
const oldMod = () => gameAlive() && game.ver !== VERSION

// An icon that is known to be this player gives the exact volume. Until then, use the loudest icon on
// their team that nobody else has claimed, so you only hear them when someone it could be is near you.
function volumeOf (p) {
  if (!game || p.muted) return 0
  if (game.pre || p.test) return 1 // p.test: someone on the test page, who isn't in the match
  if (p.icon) { const i = icons.get(p.icon); return i ? i.vol : 0 }
  const taken = new Set(peers().map(x => x.icon))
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
  for (const p of peers()) p.side = (game && game.heroes && isHero(p.hero) && game.heroes[p.hero]) || ''
  return count
}
function applyVolumes () {
  for (const p of peers()) {
    p.vol = Math.min(1, volumeOf(p))
    if (p.el) p.el.volume = p.fast ? p.vol : 0
    if (p.rx) p.rx.volume(p.fast ? 0 : p.vol)
  }
}
const muted = () => selfMute || !!(game && game.muted)
function applyMute () { if (mic) mic.getAudioTracks().forEach(t => { t.enabled = !muted() }) }
const myHello = () => ({ hero: isHero(game && game.hero) ? game.hero : '', name: clean(game && game.name) })

async function enter (code) {
  busy = true
  try {
    mic = await navigator.mediaDevices.getUserMedia(AUDIO)
    micState = 'live'
    applyMute()
    context().resume().catch(() => {})
    roomCode = code
    room = await openRoom(code, mic, myHello, changed)
    changed()
  } catch (e) {
    console.warn('ProxLock', e)
    micState = e && e.name === 'NotAllowedError' ? 'blocked' : 'ready'
    await leave()
  }
  busy = false
}
function changed () {
  for (const p of peers()) {
    p.name = clean(p.name); p.hero = isHero(p.hero) ? p.hero : ''
    if (!p.track) {
      p.track = new Track(); p.icon = 0; p.side = ''; p.muted = false
      p.onSpeed = list => { for (const x of list) if (Array.isArray(x)) p.track.add(x[1], x[0]) }
    }
  }
  sides(); applyVolumes(); playAll(); draw()
}
// Browsers normally allow sound while the page uses the microphone. If not, keep trying and ask for one click.
let soundBlocked = false
async function playAll () {
  let blocked = false
  for (const p of peers()) if (p.fast && p.el && p.el.paused) await p.el.play().catch(e => { if (e.name === 'NotAllowedError') blocked = true })
  if (room && context().state !== 'running') {
    context().resume().catch(() => {})
    await sleep(200)
    if (context().state !== 'running') blocked = true
  }
  soundBlocked = blocked
  $('sound').hidden = !blocked
}
async function leave () {
  const r = room
  room = null; roomCode = ''; icons.clear()
  if (r) await r.close().catch(() => {})
  if (mic) { mic.getTracks().forEach(t => t.stop()); mic = null }
  if (micState === 'live') micState = 'ready'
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
  if (room && typeof d.speed === 'number') room.pace(d.speed)
  applyVolumes(); applyMute()
  if (room && JSON.stringify(myHello()) !== before) room.hello()
  follow()
}
function tell () {
  if (!link) return
  link.send({ ver: VERSION, mic: micState, snd: !soundBlocked, muted: muted(), room: roomCode, info: room ? room.info() : 'not in a room', peers: peers().map(p => ({ n: p.name, i: p.icon, v: Math.round(p.vol * 100) })) })
}
async function setPair (k) {
  if (!validKey(k) || k === pair) return
  pair = k; store.set('pair', k)
  if (link) link.close()
  link = await openLink(k, 'tab', 'game', onGame, n => { online = n; draw() })
}

function draw () {
  const list = peers()
  $('setup').hidden = !!pair
  $('oldMod').hidden = !oldMod()
  $('micCard').hidden = micState === 'ready' || micState === 'live'
  $('blocked').hidden = micState !== 'blocked'
  $('status').textContent = !pair ? 'Not linked to Deadlock yet'
    : room ? (list.length ? list.length + (list.length === 1 ? ' other player' : ' other players') + ' in your room' : 'In the room. Waiting for other players')
      : !online ? 'Connecting...'
        : !gameAlive() ? 'Waiting for Deadlock'
          : micState === 'blocked' || micState === 'ask' ? 'Allow the microphone to join automatically' : 'Ready. You will join when a match starts'
  $('live').textContent = room ? (muted() ? 'Microphone muted' : 'Microphone live') : 'Microphone off'
  $('live').className = 'live' + (room && !muted() ? ' on' : '')
  $('mute').textContent = selfMute ? 'Unmute me' : 'Mute me'
  $('code').textContent = roomCode ? 'Room ' + roomCode : ''
  $('route').textContent = room ? room.info() : ''
  $('peers').replaceChildren(...list.map(p => {
    const li = document.createElement('li'), name = document.createElement('span'), bar = document.createElement('meter'), b = document.createElement('button')
    name.textContent = (p.name || 'Player') + (p.test ? ' (test page)' : '')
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
$('download').onclick = $('download2').onclick = async () => {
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
  every(1000, () => { follow(); const count = sides(); assign(peers(), icons, count); applyVolumes(); playAll(); draw(); tell() })
  draw()
}
$('version').textContent = 'Version ' + VERSION
start()
