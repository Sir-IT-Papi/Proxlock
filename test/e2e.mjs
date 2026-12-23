// Two simulated Deadlock players with the real mod file, real browsers, fake microphones and a local relay.
// FAST=1 also runs a local TURN server. HIDDEN=1 slows page timers the way Chrome does for hidden tabs.
import http from 'http'; import fs from 'fs'; import path from 'path'; import vm from 'vm'
import { Aedes } from 'aedes'; import { WebSocketServer, createWebSocketStream } from 'ws'; import { chromium } from 'playwright-core'
const broker = await Aedes.createBroker()
new WebSocketServer({ port: 9001, handleProtocols: p => p.has('mqtt') ? 'mqtt' : false }).on('connection', (w, r) => broker.handle(createWebSocketStream(w), r))
const FAST = process.env.FAST === '1'
if (FAST) { const { default: Turn } = await import('node-turn'); new Turn({ authMech: 'long-term', credentials: { test: 'test' }, listeningPort: 3479, listeningIps: ['127.0.0.1'], relayIps: ['127.0.0.1'], debugLevel: 'OFF' }).start() }
const types = { '.html': 'text/html', '.js': 'text/javascript' }
http.createServer((q, r) => { const f = path.join('docs', decodeURIComponent(q.url.split('?')[0]).replace(/^\/pc\//, '')); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end() } if (f.endsWith('.html')) d = String(d).replace('connect-src ', 'connect-src ws://localhost:9001 '); r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d) }) }).listen(8080)
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=document-user-activation-required'] })
const Q = '?broker=ws://localhost:9001&turn=' + (FAST ? 'turn:127.0.0.1:3479' : 'off')
const fail = []; const check = (n, ok, x = '') => { console.log(ok ? 'PASS' : 'FAIL', n, x); if (!ok) fail.push(n) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch (e) {} await sleep(150) } return false }
let skew = 0 // moves the clock of the simulated games forward

class P { constructor (t, id, par) { Object.assign(this, { paneltype: t, id, c: [], cl: new Set(), style: {}, text: '', visible: true, par: null, dead: false, actualxoffset: 0, actualyoffset: 0, actuallayoutwidth: 0, actuallayoutheight: 0 }); if (par) this.SetParent(par) }
  IsValid () { return !this.dead } SetParent (p) { if (this.par) this.par.c = this.par.c.filter(x => x !== this); this.par = p; p.c.push(this) } GetParent () { return this.par } Children () { return this.c }
  BHasClass (c) { return this.cl.has(c) } all () { return this.c.flatMap(x => [x, ...x.all()]) } FindChildTraverse (i) { return this.all().find(x => x.id === i) || null } FindChildrenWithClassTraverse (c) { return this.all().filter(x => x.cl.has(c)) }
  GetAttributeString (k, d) { return d } SetPanelEvent (e, f) { this[e] = f } DeleteAsync () { this.dead = true; this.par.c = this.par.c.filter(x => x !== this) } }
const HERO = { Amy: 84, Zed: 7, Bob: 13, Cat: 25 }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
async function player (name, team) {
  const ctx = await browser.newContext({ acceptDownloads: true, permissions: ['microphone', 'clipboard-write', 'clipboard-read'], viewport: { width: 1100, height: 900 } })
  await ctx.route('https://api.deadlock-api.com/**', r => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: Object.entries({ 84: 'Rat King', 7: 'Wraith', 13: 'Haze', 25: 'Warden' }).map(([id, n]) => ({ id: +id, name: n, images: { icon_hero_card_webp: id === '25' ? 'https://evil.example/x.png' : 'https://assets-bucket.deadlock-api.com/' + id + '.webp' } })) }))
  await ctx.route('https://assets-bucket.deadlock-api.com/**', r => r.fulfill({ contentType: 'image/png', body: PNG }))
  if (process.env.HIDDEN) await ctx.addInitScript(() => { if (!location.pathname.includes('index')) return; const T = window.__T = window.setTimeout.bind(window), I = window.setInterval; window.setTimeout = (f, ms, ...x) => T(f, Math.max(ms || 0, 60000), ...x); window.setInterval = (f, ms, ...x) => I(f, Math.max(ms, 60000), ...x) })
  await ctx.addInitScript(() => {
    const A = window.Audio; window.__a = []; window.Audio = function () { const a = new A(); window.__a.push(a); return a }
    const R = window.RTCPeerConnection; window.__p = []; window.RTCPeerConnection = class extends R { constructor (...x) { super(...x); window.__p.push(this) } }
    // Listen to exactly what goes to the speakers, one meter per ear.
    const con = AudioNode.prototype.connect; AudioNode.prototype.connect = function (d, ...x) { if (d instanceof AudioDestinationNode) { const c = this.context; if (!c.__ears) { const s = c.createChannelSplitter(2), up = new GainNode(c, { channelCount: 2, channelCountMode: 'explicit' }); con.call(up, s); c.__ears = up; window.__ears = [0, 1].map(i => { const a = c.createAnalyser(); a.fftSize = 2048; con.call(s, a, i); return a }) } con.call(this, c.__ears) } return con.call(this, d, ...x) }
    const g = navigator.mediaDevices?.getUserMedia.bind(navigator.mediaDevices); if (g) navigator.mediaDevices.getUserMedia = async c => { const s = await g(c); (window.__m ||= []).push(...s.getTracks()); return s }
    window.close = () => { window.__closed = true }
  })
  const w = { name, ctx, voice: null, opens: 0, logs: [], events: {}, copied: '' }
  const hud = w.hud = new P('CitadelHud', 'Hud'), root = new P('Panel', 'x', hud); hud.actuallayoutwidth = 1920; hud.actuallayoutheight = 1080; w.esc = new P('E', 'EscapeMenu', hud); w.esc.actuallayoutwidth = 1920; w.esc.actuallayoutheight = 1080
  const map = new P('M', 'hud_minimap', hud); map.actuallayoutwidth = map.actuallayoutheight = 360; w.icons = {}
  for (const n in HERO) { const i = new P('Panel', '', map); ['map_button', 'player', 'active'].forEach(c => i.cl.add(c)); i.actuallayoutwidth = i.actuallayoutheight = 20; if (n === name) i.cl.add('localplayer'); else i.cl.add((['Amy', 'Zed'].includes(n) ? 0 : 1) === team ? 'friend' : 'enemy'); w.icons[n] = i }
  // View cone. The simulated game counts the other way round and from the right, so the mod has to learn it.
  const cone = new P('Panel', '', map); cone.cl.add('client_cone_fov'); cone.cl.add('player'); cone.actuallayoutwidth = cone.actuallayoutheight = 234
  w.face = a => { cone.style.transform = `translate3d(0px,0px,0px) rotateZ( ${(-a + 90).toFixed(1)}deg )`; cone.actualxoffset = w.icons[name].actualxoffset - 107; cone.actualyoffset = w.icons[name].actualyoffset - 107 }; w.face(0)
  for (const [t, x, y] of [['friend', .5, .85], ['enemy', .5, .15]]) { const b = new P('Panel', '', map); ['map_button', 'boss', 'active', t].forEach(c => b.cl.add(c)); b.actuallayoutwidth = b.actuallayoutheight = 20; b.actualxoffset = x * 360 - 10; b.actualyoffset = y * 360 - 10 }
  const tb = w.top = new P('Panel', 'TopBar', hud); [['TeamFriendly', ['Amy', 'Zed']], ['TeamEnemy', ['Bob', 'Cat']]].forEach(([t, l]) => { const c = new P('Panel', 'PlayersContainer', new P('Panel', t, tb)); l.forEach(n => { const p = new P('Panel', '', c); if (n === name) p.cl.add('IsLocalPlayer'); new P('B', 'HeroBadge', p).heroid = HERO[n]; const x = new P('Label', '', p); x.cl.add('PlayerName'); x.text = name === 'Amy' && n === 'Bob' ? 'Bobby' : name === 'Bob' && n === 'Amy' ? 'AMY' : n; const hn = new P('Label', '', p); hn.cl.add('HeroName'); hn.text = 'H-' + n }) })
  new P('Panel', 'StretBrawlContainer', tb); tb.cl.add('gamemode_streetbrawl')
  w.move = (n, x, y) => { w.icons[n].actualxoffset = x * 360 - 10; w.icons[n].actualyoffset = y * 360 - 10 }
  hud.cl.add('InHideout')
  const bridge = await ctx.newPage()
  const dl = await ctx.newPage(); await dl.goto('http://localhost:8080/pc/index.html' + Q); const [d] = await Promise.all([dl.waitForEvent('download'), dl.click('#download')]); const vpk = fs.readFileSync(await d.path()); await dl.close()
  const a = vpk.indexOf('// ProxLock 1.6'), src = vpk.subarray(a, vpk.indexOf('})();\n', a) + 6).toString()
  class GameDate extends Date { static now () { return Date.now() + skew } }
  const $ = { GetContextPanel: () => root, Msg: m => w.logs.push(m), Schedule: (t, f) => setTimeout(f, t * 1000),
    CreatePanel: (t, p, i) => { const n = new P(t, i, p); n.GetPositionWithinWindow = () => n.at || { x: 0, y: 0 }; n.SetDraggable = () => {}; if (t === 'CitadelHudRankedPlayerSummary') { w.made = (w.made || 0) + 1; new P('S', 'HeroScenePanelBacker', n); for (const [k, ids] of [['Team1Players', [111, 222]], ['Team2Players', [333, 444]]]) { const b = new P('Panel', k, n); for (const a of name === 'Bob' ? ids.slice().reverse() : ids) new P('CitadelUserName', 'UserName', new P('Panel', '', b)).accountid = a } } if (t === 'CitadelHeroImage') n.SetHeroID = h => { n.hero = h }; n.SetFocus = n.SelectAll = () => {}; if (t === 'CitadelHTMLPanel') n.SetURL = u => { bridge.evaluate(x => { location.hash = x }, u.split('#')[1] || '').catch(() => {}); if (!u.includes('#')) bridge.goto(u + Q.replace('?', '&')) }; return n },
    RegisterEventHandler: (e, p, f) => { if (e === 'HTMLTitle') setInterval(async () => { try { f(p, await bridge.title()) } catch (x) {} }, 150); else w.events[e] = f },
    DispatchEvent: (e, u) => { if (e === 'CopyStringToClipboard') throw new Error('Invalid number of arguments'); if (e === 'TextEntryCopyToClipboard') { w.copied = u.text; return true } w.opens++; w.opened = u; (async () => { const p = await ctx.newPage(); w.voice = p; p.on('pageerror', x => w.logs.push('voice error ' + x)); p.on('console', m => { if (/Content Security|Refused/.test(m.text())) w.logs.push('error csp ' + m.text()) }); const [b, h] = u.split('#'); await p.goto(b + Q + '#' + h) })() } }
  w.esc.GetPositionWithinWindow = hud.GetPositionWithinWindow = () => ({ x: 0, y: 0 })
  bridge.on('pageerror', x => w.logs.push('bridge error ' + x))
  vm.runInNewContext(src, { $, Date: GameDate, Math, JSON, console })
  w.id = i => hud.FindChildTraverse(i); w.click = i => w.id(i).onactivate(); w.pill = () => w.id('ProxLockPill').text; w.box = () => w.id('ProxLock').all().map(x => x.text).filter(Boolean).join(' | ')
  w.menu = on => hud.cl[on ? 'add' : 'delete']('ShowEscapeMenu')
  w.vol = () => w.voice.evaluate(() => { const s = [...document.querySelectorAll('#board .card')].filter(c => c.querySelector('button')).map(c => c.querySelector('.state').textContent); return s.map(x => /Volume/.test(x) ? parseInt(x.slice(7)) / 100 : 0) })
  w.ears = () => w.voice.evaluate(async () => {
    const top = [0, 0], sum = [0, 0]
    for (let i = 0; i < 40; i++) { (window.__ears || []).forEach((a, e) => { const d = new Float32Array(a.fftSize); a.getFloatTimeDomainData(d); for (const x of d) { top[e] = Math.max(top[e], Math.abs(x)); sum[e] += x * x } }); await new Promise(resolve => (window.__T || setTimeout)(resolve, 25)) }
    return { top: Math.max(...top), l: Math.sqrt(sum[0]), r: Math.sqrt(sum[1]) }
  })
  w.loud = async () => +(await w.ears()).top.toFixed(4)
  w.micOn = () => w.voice.evaluate(() => (window.__m || []).some(t => t.readyState === 'live'))
  return w
}
const A = await player('Amy', 0), B = await player('Bob', 1), all = [A, B], on = c => all.forEach(w => w.hud.cl.add(c)), no = c => all.forEach(w => w.hud.cl.delete(c))
for (const w of all) check(w.name + ' mod starts', await until(() => /1\.6: Voice page is not open/.test(w.pill())), w.pill())

// ---- linking ----
for (const w of all) { w.menu(1); await sleep(400); w.click('ProxOpen') }
check('page asks before linking', await until(() => A.voice.isVisible('#linkCard')) && !(await A.voice.isVisible('#board')))
await sleep(1500); const shown = await A.voice.textContent('#linkCode'); check('code matches the game', A.box().includes('code is ' + shown), shown)
for (const w of all) { await until(() => w.voice.isVisible('#linkYes')); await w.voice.click('#linkYes'); w.menu(0) }
for (const w of all) check(w.name + ' linked', await until(() => /Ready, waiting/.test(w.pill())), w.pill())
check('mic is off in the Hideout', !(await A.micOn()))

// ---- match ----
const pos = { Amy: [.5, .5], Zed: [.9, .9], Bob: [.51, .5], Cat: [.1, .1] }; let wiggle = true
setInterval(() => { const t = Date.now() / 1000; Object.entries(pos).forEach(([n, [x, y]], k) => { const m = wiggle ? .008 * Math.sin(t * (1.1 + k * .5) + k) * (Math.sin(t * .5 + 2 * k) > 0 ? 1 : .2) : 0; all.forEach(w => w.move(n, x + m, y)) }) }, 100)
no('InHideout'); const t0 = Date.now()
for (const w of all) check(w.name + ' joins by itself', await until(() => /1 in proximity room, mic live/.test(w.pill())), ((Date.now() - t0) / 1000).toFixed(1) + ' s')
check(FAST ? 'fast relay' : 'backup relay', await until(async () => { await A.voice.evaluate(() => { document.getElementById('more').open = true }); await sleep(1200); return (await A.voice.textContent('#details')).includes(FAST ? 'Bob: fast relay' : 'Bob: backup relay') }))
check('nickname is shown, not refused', await until(async () => /Shown as Bobby in your game/.test(await A.voice.innerText('#enemy')))); check('capitals do not matter', await until(async () => /Name confirmed/.test(await B.voice.innerText('#enemy'))))
check('close = full volume', await until(async () => (await A.vol())[0] === 1)); await sleep(1200)
{ const l = [await A.loud(), await B.loud()]; check('real sound on both PCs', l[0] > .01 && l[1] > .01, l.join(' ')) }
if (FAST) { const c = await A.voice.evaluate(() => window.__p.flatMap(p => p.remoteDescription?.sdp.match(/a=candidate:.*/g) || [])); check('only relay addresses are shared', c.length > 0 && c.every(x => / typ relay raddr 0\.0\.0\.0 rport 0/.test(x))) }
check('portraits load', await until(() => A.voice.evaluate(() => [...document.querySelectorAll('.card img')].filter(i => !i.hidden).length === 2)))
check('talking ring lights up', await until(() => A.voice.evaluate(() => !!document.querySelector('#enemy .talk'))) && await until(() => A.voice.evaluate(() => !!document.querySelector('#friend .talk'))))
await A.voice.evaluate(() => { document.getElementById('more').open = false }); await A.voice.screenshot({ path: '/tmp/match.png' })
check('voice matched to the right icon', await until(async () => /Bob \(shown as Bobby\): enemy, icon [1-9]/.test(await A.voice.evaluate(async () => { document.getElementById('more').open = true; await new Promise(r => (window.__T || setTimeout)(r, 1200)); return document.getElementById('details').textContent })), 40000))
pos.Bob = [.95, .5]; pos.Cat = [.5, .52]; check('another enemy nearby does not carry the voice', await until(async () => (await A.vol())[0] === 0)); pos.Cat = [.1, .1]; await sleep(1000)
{ const l = await A.loud(); check('far = no sound at all', l < .001, l) }
check('no ring for an enemy out of range', !(await A.voice.evaluate(() => !!document.querySelector('#enemy .talk'))))
on('StreetBrawlBuyPhase'); check('buying phase: everyone hears everyone', await until(async () => (await A.vol())[0] === 1) && /Buying phase/.test(await A.voice.textContent('#phase'))); no('StreetBrawlBuyPhase'); check('round starts: distance again', await until(async () => (await A.vol())[0] === 0))
wiggle = false; pos.Bob = [.531, .5]; check('side by side (3.1% apart) = 100%', await until(async () => (await A.vol())[0] === 1), JSON.stringify(await A.vol()))
A.icons.Bob.cl.add('arrowUp'); check('someone above you is half as loud', await until(async () => (await A.vol())[0] === .5)); A.icons.Amy.cl.add('arrowUp'); check('both on the same level: full again', await until(async () => (await A.vol())[0] === 1)); A.icons.Bob.cl.delete('arrowUp'); A.icons.Amy.cl.delete('arrowUp')
pos.Bob = [.565, .5]; check('mid distance fades', await until(async () => { const v = (await A.vol())[0]; return v > .15 && v < .45 }), JSON.stringify(await A.vol()))
pos.Bob = [.51, .5]; await until(async () => (await A.vol())[0] === 1); A.icons.Bob.cl.delete('active'); check('hidden enemy is silent', await until(async () => (await A.vol())[0] === 0)); A.icons.Bob.cl.add('active')

// ---- 3D voice ----
check('3D voice waits until it knows the angle', /3D voice: on, learning/.test(A.box())); { const e = await A.ears(); check('same in both ears until then', Math.abs(e.l / e.r - 1) < .05, [e.l, e.r].join(' ')) }
{ const t = Date.now(); while (Date.now() - t < 20000 && !/3D voice: on(?!,)/.test(A.box())) { const a = (Date.now() - t) / 9000 * 2 * Math.PI; pos.Amy = [.5 + .03 * Math.cos(a), .5 + .03 * Math.sin(a)]; A.move('Amy', ...pos.Amy); A.face((a * 180 / Math.PI + 180 + 25 * Math.sin(a * 5)) % 360); await sleep(50) } check('learns the angle by running around', /3D voice: on(?!,)/.test(A.box()), ((Date.now() - t) / 1000).toFixed(1) + ' s') }
pos.Amy = [.5, .5]; pos.Bob = [.525, .5]; A.click('ProxDetails'); B.click('ProxDetails'); await sleep(700)
{ const f = w => (w.box().match(/Steam accounts: (.*), tries/) || [])[1]; check('account check is the same on both PCs', /^4 of 4 readable, rows 4, check [0-9A-F]{4}$/.test(f(A)) && f(A) === f(B), f(A)); check('account numbers are never shown', !/\b(111|222|333|444)\b/.test(A.box()) && !A.id('ProxLockAccounts')) } check('cone details', /Cone: found 1 on the map, 1 in total \{player at [\d.]+,[\d.]+ size 234 turn translate3d/.test(A.box()), (A.box().match(/Cone: .*/) || [])[0]); B.click('ProxDetails')
const side = async (a, name, good) => { A.face(a); await sleep(1500); const e = await A.ears(), t = A.box(); check(name, good(e), 'left ' + e.l.toFixed(1) + ' right ' + e.r.toFixed(1)); return t }
check('facing in words', /Facing: enemy side/.test(await side(0, 'Bob is east, I look at the enemy side: right ear', e => e.r > e.l * 1.5)))
check('facing in words, turned round', /Facing: your side.*on your left/s.test(await side(180, 'I turn round: left ear', e => e.l > e.r * 1.5)))
check('in front', /in front/.test(await side(90, 'looking at him: both ears', e => Math.abs(e.l / e.r - 1) < .15))); check('behind', /behind you/.test(await side(270, 'back to him: both ears', e => Math.abs(e.l / e.r - 1) < .15)))
A.face(0); on('StreetBrawlBuyPhase'); await sleep(1500); { const e = await A.ears(); check('buying phase: normal sound', Math.abs(e.l / e.r - 1) < .05) } no('StreetBrawlBuyPhase')
A.click('ProxSpatial'); await sleep(1500); { const e = await A.ears(); check('3D voice can be turned off', Math.abs(e.l / e.r - 1) < .05 && e.top > .01) } A.click('ProxSpatial'); A.click('ProxDetails')
A.click('ProxDev'); check('dev tools can be hidden', !A.id('ProxDevBox').visible && A.id('ProxSpatial').par.visible); A.click('ProxDev'); pos.Bob = [.51, .5]

// ---- shared mute, leave, window, copy ----
B.menu(1); await sleep(400); B.click('ProxMute'); check('mute in game shows on the page', await until(async () => (await B.voice.textContent('#mute')) === 'Unmute me')); await sleep(1500); { const l = await A.loud(); check('muted = silence', l < .001, l) }
await B.voice.click('#mute'); check('unmute on the page shows in game', await until(() => /mic live/.test(B.box()) && B.box().includes('Mute mic'))); check('sound is back', await until(async () => await A.loud() > .01))
B.click('ProxLeave'); check('leave in game: mic off, gone for others', await until(async () => !(await B.micOn())) && await until(async () => (await A.vol()).length === 0)); check('game says so', /You left voice/.test(B.box()))
await B.voice.click('#leave'); check('rejoin on the page', await until(async () => (await A.vol()).length === 1) && await until(() => /1 in proximity/.test(B.box())))
{ const box = B.id('ProxLock'), info = {}; box.at = { x: 1400, y: 300 }; check('drag starts', B.events.DragStart(null, info)); const px = info.displayPanel; await sleep(60); px.at = { x: 1500, y: 310 }; await sleep(80); px.at = { x: 900, y: 510 }; await sleep(80); B.events.DragEnd(); check('window follows the mouse', box.style.position === '800px 500px 0px', box.style.position) }
B.click('ProxSettings'); check('settings open', B.id('ProxSettingsBox').visible); B.click('ProxTheme'); B.click('ProxTheme'); await sleep(500); check('theme changes in game', /Theme: Brass/.test(B.box()) && B.id('ProxLock').style.backgroundColor === '#1d150eee'); check('theme changes on the page', await until(() => B.voice.evaluate(() => document.documentElement.dataset.theme === 'brass'))); await B.voice.screenshot({ path: '/tmp/brass.png' }); check('window keeps its place after a theme change', B.id('ProxLock').style.position === '800px 500px 0px')
B.click('ProxCopy'); check('copy details in game', /Room: [0-9A-F-]{19}.*AMY\/84/.test(B.copied), B.copied.slice(0, 90)); await A.voice.click('#copy'); check('copy details on the page', /Match: .*Bobby\/13\/enemy/.test(await A.voice.evaluate(() => navigator.clipboard.readText()))); B.menu(0)
A.hud.cl.add('gScoreboardOpen'); await sleep(500); check('Tab shows who has it', A.id('ProxLock').visible && !A.id('ProxMenu').visible && /Bob \| H-Bob, shown as Bobby \| 100%/.test(A.box()), A.box())
const heroes = () => A.id('ProxPeople').all().filter(x => x.paneltype === 'CitadelHeroImage' && x.par.par.visible).map(x => x.hero).join(); check('Tab panel shows portraits', heroes() === '84,13', heroes())
check('portrait glows in game while talking', await until(() => A.id('ProxPerson1').c[0].style.boxShadow !== 'none' && /#8ff0c0/.test(A.id('ProxPerson1').c[0].style.border), 8000)); A.hud.cl.delete('gScoreboardOpen')

// ---- end of the match ----
all.forEach(w => { w.top.cl.add('leftscore2'); w.top.cl.add('rightscore1') }); check('score on the page', await until(async () => (await A.voice.textContent('#score')) === 'Round 4, 2 - 1'), await A.voice.textContent('#score')); check('2 wins: voice stays on', !/Match over/.test(A.pill()))
on('Team1Victory'); await sleep(1500); check('round victory screen does not end voice', !/Match over/.test(A.pill())); no('Team1Victory')
const t3 = Date.now(); all.forEach(w => { w.top.cl.delete('leftscore2'); w.top.cl.add('leftscore3') }); check('3 wins: countdown', await until(() => /Match over, voice ends in 1\d s/.test(A.pill()), 3000), A.pill())
check('countdown on the page, open to all', await until(async () => /Voice ends in/.test(await A.voice.textContent('#status')), 4000) && (await A.vol())[0] === 1)
for (const w of all) check(w.name + ': mic off and room closed', await until(async () => !(await w.micOn()) && !(await w.voice.isVisible('#board')), 20000), ((Date.now() - t3) / 1000).toFixed(1) + ' s')
check('no live voice connections', await A.voice.evaluate(() => window.__p.every(p => p.connectionState === 'closed'))); await sleep(7000); check('stays closed on the results screen', !(await A.micOn()) && !(await B.micOn()))
on('InHideout'); all.forEach(w => { w.top.cl.delete('leftscore3'); w.top.cl.delete('rightscore1') }); await sleep(1500); no('InHideout'); check('next match joins again', await until(() => /1 in proximity room/.test(A.pill())))
on('InHideout'); const t4 = Date.now(); check('leaving early cuts voice at once', await until(async () => !(await A.micOn()), 4000), ((Date.now() - t4) / 1000).toFixed(1) + ' s')
check('version on page and in game', (await A.voice.textContent('#version')) === 'Version 1.6' && /1\.6/.test(A.pill()))
const errs = all.flatMap(w => w.logs.filter(x => /error|failed|can't/.test(x))); check('no errors', !errs.length, JSON.stringify(errs).slice(0, 600))
console.log(fail.length ? 'FAILED: ' + fail : 'ALL PASSED'); process.exit(0)
