import { openLink, validKey, hash, hex } from './link.js'
import { openRoom } from './room.js'
import { context } from './audio.js'
import { every, sleep } from './timer.js'
import { Track, assign } from './match.js'
import { hero as heroInfo, loadHeroes } from './heroes.js'
import { patchMod } from './patch.js'
import { enableMods } from './gameinfo.js'
import { counter } from './counter.js'
import { VERSION, STILL_WORKS } from './version.js'

const $ = id => document.getElementById(id)
const store = {
  get (k) { try { return localStorage.getItem('proxlock.' + k) } catch (e) { return null } },
  set (k, v) { try { localStorage.setItem('proxlock.' + k, v) } catch (e) {} }
}
const AUDIO = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
const VOICE_OFF = 15000, PAGE_OFF = 120000, NEVER_LINKED = 900000
let pair = null, asked = null, link = null, online = 0
let game = null, gameAt = 0            // newest message from the mod
let room = null, roomCode = '', mic = null, busy = false, ended = '', endAt = 0
let micState = 'ask'                   // ask, ready, live, blocked
let cmd = null                         // { n, mute?, leave? } until the mod confirms it
let meDeadAt = 0                        // when you died, or 0 while you are alive
let meter = null, talking = false, talkAt = 0, off = false
const openedAt = Date.now()
const peers = () => room ? Array.from(room.peers.values()) : []
const icons = new Map()                // minimap icon number -> { side, track, vol, at }

const clean = s => String(s || '').normalize('NFC').replace(/[\u0000-\u001f]/g, '').slice(0, 32)
const isHero = h => /^[1-9]\d{0,5}$/.test(h || '')
const gameAlive = () => !!game && Date.now() - gameAt < VOICE_OFF
// Mods before 1.2 don't send a version, so no version also means old.
const oldMod = () => gameAlive() && game.ver !== VERSION && !STILL_WORKS.includes(game.ver)
const updatable = () => gameAlive() && STILL_WORKS.includes(game.ver)
const muted = () => cmd && 'mute' in cmd ? cmd.mute : !!(game && game.muted)
const left = () => cmd && 'leave' in cmd ? cmd.leave : !!(game && game.left)

// ---- who may sit where: one seat per hero in the match ----
const roster = () => (game && Array.isArray(game.roster) ? game.roster : []).slice(0, 24).map(x => ({ h: isHero(x && x.h) ? x.h : '', n: clean(x && x.n), s: x && x.s }))
function seatOf (p) {
  const h = p.hero, list = roster().filter(x => x.h === h), mine = (game && game.hero) || ''
  if (!isHero(h) || !clean(p.name) || !list.length) return ''
  if (list.length === 1) return h === mine ? '' : h
  // The same hero twice in one match: tell those players apart by name.
  const n = fold(p.name)
  return n === fold(game && game.name) && h === mine ? '' : list.length > (h === mine ? 1 : 0) ? h + '|' + n : ''
}
// Deadlock shows Steam nicknames, so a different name is normal between friends. It is shown, not refused.
const fold = s => clean(s).toUpperCase()
function shownAs (p) {
  const list = roster().filter(x => x.h === p.hero)
  return !list.length || list.some(x => fold(x.n) === fold(p.name)) ? '' : list[0].n
}

// An icon that is known to be this player gives the exact volume. Until then, use the loudest icon on
// their team that nobody else has claimed, so you only hear them when someone it could be is near you.
function volumeOf (p) {
  if (!game || p.muted) return 0
  if (game.open) return 1
  if (!meDeadAt && !p.deadAt) return nearVolume(p)
  // Ghost chat. The dead hear each other, and their living teammates more quietly. The living don't hear the dead.
  const now = Date.now(), friend = p.side === 'friend'
  if (friend && game.team === false) return 0
  if (meDeadAt && p.deadAt) return 1
  if (meDeadAt && friend) return ghostVolume()
  return now - (meDeadAt || p.deadAt) < HOLD ? nearVolume(p) : 0 // last words
}
const ghostVolume = () => [0, 50, 100].includes(game.ghost) ? game.ghost / 100 : 0.5
// The game marks dead players in its top bar. Nobody has to send it.
function isDead (p) {
  const all = (Array.isArray(game && game.roster) ? game.roster : []).slice(0, 24).filter(x => x && x.h === p.hero)
  const list = all.filter(x => !(x.h === game.hero && fold(x.n) === fold(game.name)))
  const x = list.length === 1 ? list[0] : list.find(y => fold(y.n) === fold(p.name))
  return !!(x && x.d)
}
function readDeaths () {
  const now = Date.now(), dead = !!(game && game.dead)
  if (dead !== !!meDeadAt) meDeadAt = dead ? now : 0
  for (const p of peers()) { const d = !!game && isDead(p); if (d !== !!p.deadAt) p.deadAt = d ? now : 0 }
}
function nearVolume (p) {
  if (p.icon) { const i = icons.get(p.icon); return i ? i.vol : 0 }
  const taken = new Set(peers().map(x => x.icon))
  let v = 0
  for (const [n, i] of icons) if (!taken.has(n) && (!p.side || !i.side || i.side === p.side)) v = Math.max(v, i.vol)
  return v
}
const HOLD = 2000, FAINT = 0.05
function readIcons () {
  const now = Date.now(), all = Array.isArray(game.all) ? game.all : null, seen = new Set()
  for (const x of Array.isArray(game.icons) ? game.icons.slice(0, 24) : []) {
    let i = icons.get(x.n)
    if (!i) icons.set(x.n, i = { track: new Track(), born: now, vol: 0, last: 0, live: 0, lost: 0 })
    seen.add(x.n)
    i.side = x.t; i.at = now; i.track.add(x.s)
    const v = Math.min(1, Number(x.v) || 0)
    if (v > 0) { i.live = i.last = v; i.lost = 0; continue }
    if (v < 0) i.last = 0 // teammates are switched off: no hold
    // Just left the range: stay faint for a moment, in case they come back.
    if (!i.lost) { i.lost = now; i.last = Math.min(i.last, FAINT) }
    i.live = 0
  }
  for (const [n, i] of icons) {
    if (seen.has(n)) continue
    // Out of sight: keep the last volume for a moment. It stays frozen, so it can't be used to follow someone.
    if (!i.lost) i.lost = now
    i.live = 0
    // The game threw this icon away, for example after a death. A newer one on the same team takes over at once.
    if (all && !all.includes(n) && (now - i.lost > HOLD || [...icons].some(([m, j]) => seen.has(m) && j.side === i.side && j.born > i.born && j.born >= i.at))) icons.delete(n)
    else if (now - i.at > 180000) icons.delete(n)
  }
  holdIcons()
}
function holdIcons () { const now = Date.now(); for (const i of icons.values()) i.vol = i.live || (i.lost && now - i.lost < HOLD ? i.last : 0) }
function sides () {
  const list = Object.values((game && game.heroes) || {}), count = { friend: 0, enemy: 0 }
  for (const x of list) if (x in count) count[x]++
  count.friend-- // yourself
  for (const p of peers()) p.side = (game && game.heroes && isHero(p.hero) && game.heroes[p.hero]) || ''
  return count
}
function applyVolumes () {
  readDeaths()
  for (const p of peers()) {
    p.vol = Math.min(1, volumeOf(p))
    if (p.rx) p.rx.volume(p.vol, p.muted)
  }
}
function applyMute () { if (mic) mic.getAudioTracks().forEach(t => { t.enabled = !muted() }) }
const myHello = () => ({ hero: isHero(game && game.hero) ? game.hero : '', name: clean(game && game.name), range: Number(game && game.range) || 0 })

async function enter (code) {
  busy = true
  try {
    mic = await navigator.mediaDevices.getUserMedia(AUDIO)
    micState = 'live'
    applyMute()
    const c = context(); c.resume().catch(() => {})
    const an = c.createAnalyser(), src = c.createMediaStreamSource(mic), d = new Float32Array(an.fftSize)
    src.connect(an)
    meter = () => { an.getFloatTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); return m }
    meter.stop = () => src.disconnect()
    roomCode = code
    room = await openRoom(code, mic, myHello, seatOf, changed)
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
    p.name = clean(p.name)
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
  if (mic) { mic.getTracks().forEach(t => t.stop()); mic = null } // microphone first, always
  if (meter) { meter.stop(); meter = null }
  talking = false
  if (micState === 'live') micState = 'ready'
  if (r) await r.close().catch(() => {})
}
// The room follows the game: join when the mod names one, leave when it stops, the match ends or the game closes.
async function follow () {
  // The mod counts down after the match. The page keeps its own clock too, so voice ends even if the mod gets stuck.
  if (game && typeof game.end === 'number') {
    if (!endAt) endAt = Date.now() + Math.min(15, Math.max(0, game.end)) * 1000 + 1500
    if (Date.now() > endAt) ended = game.room || ended
  } else if (gameAlive()) { endAt = 0; if (game.room !== ended) ended = '' }
  if (busy) return
  const code = gameAlive() && !oldMod() && !left() && /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/.test(game.room || '') ? game.room : ''
  const want = code === ended ? '' : code
  if (want === roomCode) return
  if (room) { busy = true; await leave(); busy = false }
  if (want && micState === 'ready') await enter(want)
  draw()
}
function onGame (d) {
  const before = JSON.stringify([myHello(), roster()])
  game = d; gameAt = Date.now()
  if (cmd && d.ack === cmd.n) cmd = null
  setTheme(d.theme)
  readIcons()
  if (room && typeof d.speed === 'number') room.pace(d.speed)
  applyVolumes(); applyMute()
  if (room && JSON.stringify([myHello(), roster()]) !== before) { room.seats(); room.hello() }
  follow()
}
// The theme is chosen in the game. Remember it, so the page looks right before Deadlock connects.
const RENAMED = { abrams: 'ocean', infernus: 'ember', seven: 'amber', geist: 'emerald', vyper: 'violet', mina: 'crimson', billy: 'bubblegum', paige: 'ice' } // the hero themes of 2.0
function setTheme (t) {
  t = Object.hasOwn(RENAMED, t || '') ? RENAMED[t] : t
  if (!['proxlock', 'midnight', 'brass', 'contrast', 'ocean', 'ember', 'amber', 'emerald', 'violet', 'crimson', 'bubblegum', 'ice'].includes(t) || document.documentElement.dataset.theme === t) return
  document.documentElement.dataset.theme = t; store.set('theme', t)
}
let toldAt = 0, toldTalk = ''
function tell () {
  if (!link || !game) return // the answer depends on the version of the mod
  toldAt = Date.now()
  link.send({
    ver: STILL_WORKS.includes(game.ver) ? game.ver : VERSION, latest: VERSION, mic: micState, snd: !soundBlocked, muted: muted(), room: roomCode, cmd, talking,
    info: (room ? room.info() : 'not in a room').slice(0, 500), refused: room ? room.refused() : 0,
    peers: peers().slice(0, 12).map(p => ({ n: p.name, r: p.range, i: p.icon, v: Math.round(p.vol * 100), t: !!p.talking, h: p.hero, s: p.side, m: p.muted, q: shownAs(p), ...(p.deadAt ? { d: 1 } : meDeadAt ? { a: 1 } : {}) }))
  })
}
// Mute and leave are shared: the page shows the change at once and the mod confirms it.
function command (c) { cmd = { n: hex(crypto.getRandomValues(new Uint8Array(4))), ...c }; applyMute(); follow(); draw(); tell() }

async function setPair (k) {
  if (!validKey(k) || k === pair) return
  pair = k; asked = null; game = null; store.set('linked', k)
  if (link) link.close()
  link = await openLink(k, 'tab', 'game', onGame, n => { online = n; draw() })
}
// A link may come from anyone, so a new game is only linked after a click on this page.
async function askPair (k) {
  if (!validKey(k) || k === pair) return
  asked = k
  $('linkCode').textContent = hex(await hash('proxlock-check|' + k)).slice(0, 4).toUpperCase()
  draw()
}

let stopCounter = null
function showOnline (n) {
  $('online').hidden = !(n >= 10) // a small number would only put people off
  $('online').textContent = n >= 500 ? 'More than 500 people are using ProxLock right now' : 'About ' + n + ' people are using ProxLock right now'
}

// ---- shutting down after Deadlock closes ----
async function shutDown () {
  if (off) return
  off = true
  await leave()
  if (stopCounter) stopCounter()
  if (link) link.close()
  window.close()
  await sleep(400)
  location.replace('off.html') // the browser kept the tab, so show a page with nothing running
}

// ---- who is talking ----
function voices () {
  holdIcons(); applyVolumes()
  const now = Date.now()
  if (meter && !muted() && meter() > 0.02) talkAt = now
  talking = !!room && !muted() && now - talkAt < 350
  for (const p of peers()) {
    const loud = p.rx && now - p.rx.heard < 250
    if (loud) p.loudAt = now
    // Only people you can hear light up. Otherwise the page would reveal enemies who are out of range.
    p.talking = p.vol > 0 && now - (p.loudAt || 0) < 350
    const c = cards.get(p.id); if (c) c.el.classList.toggle('talk', p.talking)
  }
  // Tell the game quickly when someone starts or stops talking, so its glow keeps up.
  const talk = (talking ? 'me,' : '') + peers().filter(p => p.talking).map(p => p.id).join()
  if (talk !== toldTalk && now - toldAt > 350) { toldTalk = talk; tell() }
  const me = cards.get('me'); if (me) me.el.classList.toggle('talk', talking)
}

// ---- drawing ----
const cards = new Map()
function node (tag, cls, parent) { const n = document.createElement(tag); if (cls) n.className = cls; if (parent) parent.append(n); return n }
function card (id) {
  let c = cards.get(id)
  if (c) return c
  const el = node('li', 'card new'), pic = node('div', 'pic', el), ghost = node('span', 'ghost', pic)
  ghost.textContent = 'Ghost'
  c = { el, initials: node('span', '', pic), img: node('img', '', pic), name: node('strong', '', el), alias: node('span', 'alias', el), hero: node('span', 'soft', el), state: node('span', 'state', el), btn: null }
  c.img.alt = ''; c.img.hidden = true; c.img.referrerPolicy = 'no-referrer'
  c.img.onload = () => { c.img.hidden = false }; c.img.onerror = () => { c.img.hidden = true }
  if (id !== 'me') { c.btn = node('button', '', el); c.btn.onclick = () => { const p = room && room.peers.get(id); if (p) { p.muted = !p.muted; applyVolumes(); draw() } } }
  cards.set(id, c)
  setTimeout(() => el.classList.remove('new'), 500)
  return c
}
function fill (c, name, heroId, state, vol, dead) {
  c.el.classList.toggle('dead', !!dead)
  const h = heroInfo(heroId)
  c.name.textContent = name || 'Player'
  c.hero.textContent = h.name || (heroId ? 'Hero ' + heroId : '')
  c.initials.textContent = (h.name || name || '?').slice(0, 2)
  if (h.img && c.src !== h.img) { c.src = h.img; c.img.src = h.img }
  c.state.textContent = state
  c.el.style.setProperty('--near', String(0.4 + 0.6 * vol))
}
function drawCards () {
  const live = new Set(), groups = { friend: [], enemy: [] }
  if (room) {
    const me = card('me'); live.add('me'); groups.friend.push(me)
    fill(me, (clean(game && game.name) || 'You') + ' (you)', game && game.hero, muted() ? 'Muted' : 'Mic live', 1, meDeadAt)
    for (const p of peers()) {
      const c = card(p.id); live.add(p.id); (p.side === 'friend' ? groups.friend : groups.enemy).push(c)
      const alias = shownAs(p)
      c.alias.textContent = alias ? 'Shown as ' + alias + ' in your game' : '✓ Name confirmed'; c.alias.className = alias ? 'alias odd' : 'alias'
      fill(c, p.name, p.hero, p.muted ? 'Muted by you' : p.vol > 0 ? 'Volume ' + Math.round(p.vol * 100) + '%' : p.deadAt ? 'In ghost chat' : meDeadAt ? "Alive, can't hear them" : 'Out of range', p.vol, p.deadAt)
      c.btn.textContent = p.muted ? 'Unmute' : 'Mute'; c.btn.setAttribute('aria-label', c.btn.textContent + ' ' + p.name)
    }
  }
  for (const [id, c] of cards) if (!live.has(id)) { cards.delete(id); c.el.remove() }
  for (const side of ['friend', 'enemy']) {
    groups[side].forEach((c, i) => { const ul = $(side); if (ul.children[i] !== c.el) ul.insertBefore(c.el, ul.children[i] || null) })
    $(side + 'Empty').hidden = groups[side].length > (side === 'friend' ? 1 : 0)
  }
}
function details () {
  const g = gameAlive() ? game : null
  return ['ProxLock page ' + VERSION + ', mod ' + (g ? g.ver || 'older than 1.2' : 'not connected') + ', ' + new Date().toISOString(),
    'Room: ' + (roomCode || 'none') + (ended ? ' (ended)' : '') + ', mic: ' + micState + (muted() ? ' muted' : ''),
    'Link servers: ' + online + '/3', 'Voice: ' + (room ? room.info() + '. Refused ' + room.refused() : 'off'),
    'Me: ' + (g ? (g.name || 'no name') + ', hero ' + (g.hero || '?') + ', range ' + (g.range || '?') + '%' : '-'),
    'Match: ' + (g ? roster().map(x => x.n + '/' + (x.h || '?') + '/' + (x.s || '?')).join(', ') || 'none' : '-'),
    'Dead: ' + ((g && g.dead ? ['you'] : []).concat(peers().filter(p => p.deadAt).map(p => p.name)).join(', ') || 'nobody') + ', living teammates while dead: ' + (g ? Math.round(ghostVolume() * 100) + '%' : '?'),
    'Score: ' + (g && g.score ? g.score.join('-') : 'none') + ', open voice: ' + !!(g && g.open) + ', ending: ' + (g && typeof g.end === 'number' ? g.end + ' s' : 'no'),
    ...peers().map(p => '  ' + p.name + (shownAs(p) ? ' (shown as ' + shownAs(p) + ')' : ' (name confirmed)') + ': ' + (p.side || 'unknown') + ', icon ' + (p.icon || 'not matched') + ', volume ' + Math.round(p.vol * 100) + '%, their range ' + (p.range || '?') + '%'),
    'Icons: ' + ([...icons].map(([n, i]) => n + '/' + i.side + '/' + Math.round(i.vol * 100) + '%').join(', ') || 'none'), navigator.userAgent].join('\n')
}
function draw () {
  const list = peers(), g = gameAlive() ? game : null, ending = room && g && typeof g.end === 'number'
  $('setup').hidden = !!pair || !!asked
  $('linkCard').hidden = !asked
  $('oldMod').hidden = !oldMod()
  $('newer').hidden = !updatable()
  $('newerText').textContent = 'You have ' + (g ? g.ver : '') + '. Voice still works, so you can update after your match.'
  $('micCard').hidden = micState === 'ready' || micState === 'live' || !pair
  $('blocked').hidden = micState !== 'blocked'
  $('status').textContent = !pair ? (asked ? 'Link to your game to start' : 'Not linked to Deadlock yet')
    : ending ? 'Match over. Voice ends in ' + Math.max(0, Math.ceil(g.end)) + ' s'
      : room ? (list.length ? list.length + (list.length === 1 ? ' other player' : ' other players') + ' connected' : 'In the room. Waiting for other players')
        : !online ? 'Connecting...'
          : !g ? 'Waiting for Deadlock'
            : micState === 'blocked' || micState === 'ask' ? 'Allow the microphone to join automatically'
              : g.off ? 'ProxLock is turned off in the game'
                : left() ? 'You left voice for this match' : 'Ready. You will join when a match starts'
  $('phase').textContent = ending ? 'Everyone can hear each other' : room && g && g.open ? 'Buying phase: everyone can hear each other'
    : room && g && meDeadAt ? 'Ghost chat: you hear other dead players' + (game.team !== false && ghostVolume() ? ' and your team' : '') + '. The living can\'t hear you.' : ''
  $('score').textContent = g && g.score ? 'Round ' + (g.score[0] + g.score[1] + (Math.max(...g.score) < 3 ? 1 : 0)) + ', ' + g.score[0] + ' - ' + g.score[1] : ''
  $('live').textContent = room ? (muted() ? 'Microphone muted' : 'Microphone live') : 'Microphone off'
  $('live').className = 'live' + (room && !muted() ? ' on' : '')
  $('mute').textContent = muted() ? 'Unmute me' : 'Mute me'; $('mute').disabled = !g
  $('leave').textContent = left() ? 'Rejoin voice' : 'Leave voice'; $('leave').hidden = !(room || left())
  $('board').hidden = !room
  $('refused').textContent = room && room.refused() ? room.refused() + (room.refused() === 1 ? ' connection was' : ' connections were') + ' refused because they don\'t match a player in this match.' : ''
  $('details').textContent = $('more').open ? details() : ''
  drawCards()
}

$('linkYes').onclick = async () => { const k = asked; await setPair(k); draw() }
$('linkNo').onclick = () => { asked = null; draw() }
$('allow').onclick = async () => {
  try {
    const s = await navigator.mediaDevices.getUserMedia(AUDIO)
    s.getTracks().forEach(t => t.stop())
    micState = 'ready'; store.set('mic', '1')
  } catch (e) { micState = 'blocked' }
  draw(); follow()
}
$('mute').onclick = () => command({ mute: !muted() })
$('leave').onclick = () => command({ leave: !left() })
$('more').ontoggle = draw
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(details()); $('copy').textContent = 'Copied' } catch (e) { $('more').open = true; draw(); getSelection().selectAllChildren($('details')); $('copy').textContent = 'Press Ctrl+C' }
  await sleep(2500); $('copy').textContent = 'Copy details'
}
addEventListener('click', playAll)
$('download').onclick = $('download2').onclick = $('download3').onclick = async () => {
  try {
    const src = new Uint8Array(await (await fetch('proxlock-mod.bin')).arrayBuffer())
    const site = new URL('.', location.href.split(/[?#]/)[0]).href
    const url = URL.createObjectURL(new Blob([patchMod(src, site)], { type: 'application/octet-stream' }))
    const a = document.createElement('a'); a.href = url; a.download = 'pak90_dir.vpk'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (e) { $('dlError').textContent = 'The mod could not be prepared: ' + e.message }
}

// The chosen file is read and changed in this browser. It is never uploaded.
$('giPick').onclick = () => $('giFile').click()
$('giFile').onchange = async e => {
  const f = e.target.files[0], out = $('giResult')
  e.target.value = ''
  if (!f) return
  try {
    if (f.size > 1000000) throw new Error('This is not a Deadlock gameinfo.gi file.')
    // One character per byte, so nothing else in the file can change.
    const bytes = new Uint8Array(await f.arrayBuffer()), text = Array.from(bytes, b => String.fromCharCode(b)).join('')
    const r = enableMods(text)
    if (r.state === 'ready') { out.textContent = 'Mods are already turned on in this file. You can skip to step 5.'; return }
    const url = URL.createObjectURL(new Blob([Uint8Array.from(r.text, c => c.charCodeAt(0))], { type: 'application/octet-stream' }))
    const a = document.createElement('a'); a.href = url; a.download = 'gameinfo.gi'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    out.textContent = 'Your fixed gameinfo.gi was downloaded. Continue with step 4.'
  } catch (x) { out.textContent = x.message }
}

async function start () {
  $('version').textContent = 'Version ' + VERSION
  setTheme(store.get('theme'))
  // Never run inside another website, where a click could be tricked out of someone.
  if (window.top !== window) { $('app').hidden = true; $('framed').hidden = false; return }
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
  channel.onmessage = e => askPair(e.data)
  let state = store.get('mic') ? 'prompt' : 'ask'
  try { state = (await navigator.permissions.query({ name: 'microphone' })).state } catch (e) {}
  micState = state === 'granted' ? 'ready' : state === 'denied' ? 'blocked' : 'ask'
  await setPair(store.get('linked'))
  await askPair(fromUrl)
  loadHeroes(store, draw)
  try { stopCounter = counter(gameAlive, () => !!room || busy, showOnline) } catch (e) { console.warn('ProxLock counter', e) }
  every(120, voices)
  every(1000, () => {
    if (off) return
    const now = Date.now()
    // Not while our own connection is down: then it isn't Deadlock that went away.
    if (online && (gameAt ? now - gameAt > PAGE_OFF : !asked && pair && now - openedAt > NEVER_LINKED)) return shutDown()
    follow(); assign(peers(), icons, sides()); applyVolumes(); playAll(); draw(); tell()
  })
  draw()
}
start()
