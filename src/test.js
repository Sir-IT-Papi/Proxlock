// Temporary test page: join a room by hand, without Deadlock. To remove it, see README.
import { openRoom } from './room.js'
import { context, supported } from './audio.js'
import { every } from './timer.js'
import { VERSION } from './version.js'

const $ = id => document.getElementById(id)
let room = null, mic = null, busy = false, volume = 1, muted = false, meter = null, micLevel = 0, wake = null
const clean = s => String(s || '').replace(/[\u0000-\u001f]/g, '').slice(0, 32)

function apply () {
  for (const p of room ? room.peers.values() : []) {
    if (p.el) { p.el.volume = p.fast ? volume : 0; if (p.fast && p.el.paused) p.el.play().catch(() => {}) }
    if (p.rx) p.rx.volume(p.fast ? 0 : volume)
  }
}
async function join () {
  if (busy || room) return
  const code = $('room').value.trim().toUpperCase()
  if (code.length < 4) { $('error').textContent = 'Enter a room code or a word with at least 4 characters.'; return }
  $('error').textContent = ''
  busy = true; draw()
  try {
    // Phones only allow sound that starts from a tap, so wake it up right away.
    context().resume().catch(() => {})
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    const an = context().createAnalyser(); context().createMediaStreamSource(mic).connect(an)
    const d = new Float32Array(an.fftSize); meter = () => { an.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)) }
    const name = clean($('name').value) || 'Tester'
    room = await openRoom(code, mic, () => ({ name, hero: '', test: true }), p => p.id, () => { apply(); draw() }, $('route').value !== 'backup')
    muted = false; apply()
    try { wake = await navigator.wakeLock.request('screen') } catch (e) {}
  } catch (e) {
    $('error').textContent = e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this site and try again.' : 'Could not join: ' + e.message
    await leave()
  }
  busy = false; draw()
}
async function leave () {
  const r = room; room = null; meter = null
  if (r) await r.close().catch(() => {})
  if (mic) mic.getTracks().forEach(t => t.stop())
  mic = null
  if (wake) wake.release().catch(() => {})
  wake = null; draw()
}
// Is sound arriving from this player right now?
async function level (p) {
  if (!p.fast) return p.rx && Date.now() - p.rx.heard < 700
  let l = 0
  ;(await p.pc.getStats()).forEach(s => { if (s.type === 'inbound-rtp' && s.kind === 'audio') l = s.audioLevel || 0 })
  return l > 0.005
}
function draw () {
  $('form').hidden = !!room; $('inside').hidden = !room
  $('join').disabled = busy; $('join').textContent = busy ? 'Joining...' : 'Join room'
  if (!room) return
  const list = [...room.peers.values()]
  $('status').textContent = list.length ? 'Connected to ' + list.length + (list.length === 1 ? ' other' : ' others') : 'In the room. Waiting for someone else'
  $('mute').textContent = muted ? 'Unmute me' : 'Mute me'
  $('micState').textContent = muted ? 'Microphone muted' : micLevel > 0.02 ? 'Microphone picks up sound' : 'Microphone live, but quiet'
  $('info').textContent = room.info()
  $('peers').replaceChildren(...list.map(p => {
    const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('strong')
    a.textContent = (clean(p.name) || 'Player') + (p.fast ? ' - fast relay' : p.rx ? ' - backup relay' : ' - no voice yet')
    b.textContent = p.sound ? 'Sound arriving' : 'Silent'; b.className = p.sound ? 'on' : ''
    li.append(a, b); return li
  }))
}
$('join').onclick = join
$('leave').onclick = leave
$('mute').onclick = () => { muted = !muted; mic.getAudioTracks().forEach(t => { t.enabled = !muted }); draw() }
$('volume').oninput = e => { volume = e.target.value / 100; apply() }
addEventListener('click', () => { if (room) { context().resume().catch(() => {}); apply() } })
addEventListener('pagehide', leave)
document.addEventListener('visibilitychange', async () => { if (room && !document.hidden) try { wake = await navigator.wakeLock.request('screen') } catch (e) {} })
every(400, async () => {
  if (!room) return
  micLevel = meter ? meter() : 0
  for (const p of room.peers.values()) p.sound = await level(p).catch(() => false)
  draw()
})
$('version').textContent = 'Version ' + VERSION
$('old').hidden = supported()
draw()
