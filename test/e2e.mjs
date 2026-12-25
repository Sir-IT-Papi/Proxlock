// Two simulated Deadlock players with the real mod file, real browsers, fake microphones and a local relay.
// OLDMOD=file gives the second player an older mod that should still work.
// HIDDEN=1 slows page timers the way Chrome does for hidden tabs.
import http from 'http'; import fs from 'fs'; import path from 'path'; import vm from 'vm'
import { Aedes } from 'aedes'; import { WebSocketServer, createWebSocketStream } from 'ws'; import { chromium } from 'playwright-core'
const broker = await Aedes.createBroker()
new WebSocketServer({ port: 9001, handleProtocols: p => p.has('mqtt') ? 'mqtt' : false }).on('connection', (w, r) => broker.handle(createWebSocketStream(w), r))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.gif': 'image/gif' }
http.createServer((q, r) => { const f = path.join('docs', decodeURIComponent(q.url.split('?')[0]).replace(/^\/pc\//, '')); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end() } if (f.endsWith('.html')) d = String(d).replace('connect-src ', 'connect-src ws://localhost:9001 '); r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d) }) }).listen(8080)
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=document-user-activation-required'] })
const Q = '?broker=ws://localhost:9001'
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
    const cg = window.AudioContext.prototype.createGain; window.AudioContext.prototype.createGain = function () { const n = cg.call(this); (window.__g ||= []).push(n); if (window.__g.length > 6) window.__g.shift(); return n }
    const g = navigator.mediaDevices?.getUserMedia.bind(navigator.mediaDevices); if (g) navigator.mediaDevices.getUserMedia = async c => { const s = await g(c); (window.__m ||= []).push(...s.getTracks()); return s }
    window.close = () => { window.__closed = true }
  })
  const w = { name, ctx, voice: null, opens: 0, gen: 0, logs: [], events: {}, copied: '' }
  const hud = w.hud = new P('CitadelHud', 'Hud'), root = new P('Panel', 'x', hud); hud.actuallayoutwidth = 1920; hud.actuallayoutheight = 1080; w.esc = new P('E', 'EscapeMenu', hud); w.esc.actuallayoutwidth = 1920; w.esc.actuallayoutheight = 1080
  const map = new P('M', 'hud_minimap', hud); map.actuallayoutwidth = map.actuallayoutheight = 360; w.icons = {}
  for (const n in HERO) { const i = new P('Panel', '', map); ['map_button', 'player', 'active'].forEach(c => i.cl.add(c)); i.actuallayoutwidth = i.actuallayoutheight = 20; if (n === name) i.cl.add('localplayer'); else i.cl.add((['Amy', 'Zed'].includes(n) ? 0 : 1) === team ? 'friend' : 'enemy'); w.icons[n] = i }
  for (const [t, x, y] of [['friend', .5, .85], ['enemy', .5, .15]]) { const b = new P('Panel', '', map); ['map_button', 'boss', 'active', t].forEach(c => b.cl.add(c)); b.actuallayoutwidth = b.actuallayoutheight = 20; b.actualxoffset = x * 360 - 10; b.actualyoffset = y * 360 - 10 }
  const tb = w.top = new P('Panel', 'TopBar', hud); [['TeamFriendly', ['Amy', 'Zed']], ['TeamEnemy', ['Bob', 'Cat']]].forEach(([t, l]) => { const c = new P('Panel', 'PlayersContainer', new P('Panel', t, tb)); l.forEach(n => { const p = new P('Panel', '', c); if (n === name) p.cl.add('IsLocalPlayer'); new P('B', 'HeroBadge', p).heroid = HERO[n]; const x = new P('Label', '', p); x.cl.add('PlayerName'); x.text = name === 'Amy' && n === 'Bob' ? 'Bobby' : name === 'Bob' && n === 'Amy' ? 'AMY' : n; const hn = new P('Label', '', p); hn.cl.add('HeroName'); hn.text = 'H-' + n }) })
  new P('Panel', 'StretBrawlContainer', tb); tb.cl.add('gamemode_streetbrawl')
  w.move = (n, x, y) => { w.icons[n].actualxoffset = x * 360 - 10; w.icons[n].actualyoffset = y * 360 - 10 }
  hud.cl.add('InHideout')
  const bridge = await ctx.newPage()
  const dl = await ctx.newPage(); await dl.goto('http://localhost:8080/pc/index.html' + Q); const [d] = await Promise.all([dl.waitForEvent('download'), dl.click('#download')]); const vpk = fs.readFileSync(await d.path()); await dl.close()
  const a = vpk.indexOf('// ProxLock 2.1')
  let src = vpk.subarray(a, vpk.indexOf('})();\n', a) + 6).toString()
  if (process.env.OLDMOD && name === 'Bob') src = fs.readFileSync(process.env.OLDMOD, 'latin1').replace(/PROXLOCK_SITE_~+/, 'http://localhost:8080/pc/')
  class GameDate extends Date { static now () { return Date.now() + skew } }
  const $ = { GetContextPanel: () => root, Msg: m => w.logs.push(m), Schedule: (t, f) => { const g = w.gen; setTimeout(() => { if (g === w.gen) f() }, t * 1000) },
    CreatePanel: (t, p, i) => { const n = new P(t, i, p); if (t === 'CitadelHTMLPanel') n.url = ''; n.GetPositionWithinWindow = () => n.at || { x: 0, y: 0 }; n.SetDraggable = () => {}; if (t === 'CitadelHudRankedPlayerSummary') { w.made = (w.made || 0) + 1; new P('S', 'HeroScenePanelBacker', n); for (const [k, ids] of [['Team1Players', [111, 222]], ['Team2Players', [333, 444]]]) { const b = new P('Panel', k, n); for (const a of w.bots ? [0, 0] : name === 'Bob' ? ids.slice().reverse() : ids) new P('CitadelUserName', 'UserName', new P('Panel', '', b)).accountid = a } } if (t === 'CitadelHeroImage') n.SetHeroID = h => { n.hero = h }; n.SetFocus = n.SelectAll = () => {}; if (t === 'CitadelHTMLPanel') n.SetURL = u => { n.url = u; if (/fun\.html/.test(u)) return; bridge.evaluate(x => { location.hash = x }, u.split('#')[1] || '').catch(() => {}); if (!u.includes('#')) bridge.goto(u + Q.replace('?', '&')) }; return n },
    RegisterEventHandler: (e, p, f) => { const g = w.gen; if (e === 'HTMLTitle') setInterval(async () => { if (g === w.gen) try { f(p, await bridge.title()) } catch (x) {} }, 150); else w.events[e] = f },
    DispatchEvent: (e, u) => { if (e === 'CopyStringToClipboard') throw new Error('Invalid number of arguments'); if (e === 'TextEntryCopyToClipboard') { w.copied = u.text; return true } w.opens++; w.opened = u; (async () => { const p = await ctx.newPage(); w.voice = p; p.on('pageerror', x => w.logs.push('voice error ' + x)); p.on('console', m => { if (/Content Security|Refused/.test(m.text())) w.logs.push('error csp ' + m.text()) }); const [b, h] = u.split('#'); await p.goto(b + Q + '#' + h) })() } }
  w.esc.GetPositionWithinWindow = hud.GetPositionWithinWindow = () => ({ x: 0, y: 0 })
  bridge.on('pageerror', x => w.logs.push('bridge error ' + x))
  const run = () => vm.runInNewContext(src, { $, Date: GameDate, Math, JSON, console }); run()
  // Starts the mod again. again = the game was closed for a while, otherwise only the interface loads again.
  w.launch = async again => { w.gen++; hud.all().filter(p => /^Prox/.test(p.id)).forEach(p => p.DeleteAsync()); if (again) await bridge.evaluate(() => localStorage.setItem('proxlock.alive', '1')); run() }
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
for (const w of all) check(w.name + ' mod starts', await until(() => /2\.[01]: Voice page is not open/.test(w.pill())), w.pill())

const w1 = w => w.logs.some(x => /room ready from heroes/.test(x))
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
check('voice quality is shown', await until(async () => { await A.voice.evaluate(() => { document.getElementById('more').open = true }); return /Bob: lost 0\.0%, longest gap \d+ ms/.test(await A.voice.textContent('#details')) }))
check('nickname is shown, not refused', await until(async () => /Shown as Bobby in your game/.test(await A.voice.innerText('#enemy')))); check('capitals do not matter', await until(async () => /Name confirmed/.test(await B.voice.innerText('#enemy'))))
check('close = full volume', await until(async () => (await A.vol())[0] === 1)); await sleep(1200)
{ const l = [await A.loud(), await B.loud()]; check('real sound on both PCs', l[0] > .01 && l[1] > .01, l.join(' ')) }
check('portraits load', await until(() => A.voice.evaluate(() => [...document.querySelectorAll('.card img')].filter(i => !i.hidden).length === 2)))
check('talking ring lights up', await until(() => A.voice.evaluate(() => !!document.querySelector('#enemy .talk'))) && await until(() => A.voice.evaluate(() => !!document.querySelector('#friend .talk'))))
await A.voice.evaluate(() => { document.getElementById('more').open = false }); await A.voice.screenshot({ path: '/tmp/match.png' })
check('voice matched to the right icon', await until(async () => /Bob \(shown as Bobby\): enemy, icon [1-9]/.test(await A.voice.evaluate(async () => { document.getElementById('more').open = true; await new Promise(r => (window.__T || setTimeout)(r, 1200)); return document.getElementById('details').textContent })), 40000))
pos.Bob = [.95, .5]; pos.Cat = [.5, .52]; check('another enemy nearby does not carry the voice', await until(async () => (await A.vol())[0] === 0)); pos.Cat = [.1, .1]; await sleep(2500)
{ const l = await A.loud(); check('far = no sound at all', l < .001, l) }
check('no ring for an enemy out of range', !(await A.voice.evaluate(() => !!document.querySelector('#enemy .talk'))))
on('StreetBrawlBuyPhase'); check('buying phase: everyone hears everyone', await until(async () => (await A.vol())[0] === 1) && /Buying phase/.test(await A.voice.textContent('#phase'))); no('StreetBrawlBuyPhase'); check('round starts: distance again', await until(async () => (await A.vol())[0] === 0))
wiggle = false; pos.Bob = [.531, .5]; check('side by side (3.1% apart) = 100%', await until(async () => (await A.vol())[0] === 1), JSON.stringify(await A.vol()))
{ const v = []; let took = 0; for (const d of [4, 5, 6, 7, 8, 9]) { const want = Math.max(.05, ((10 - d) / 6.8) ** 2), t = Date.now(); pos.Bob = [.5 + d / 100, .5]; await until(async () => Math.abs((await A.vol())[0] - want) < .025, 4000); v.push((await A.vol())[0]); took = Math.max(took, Date.now() - t) } check('every step closer is louder', v.every((x, i) => !i || x < v[i - 1]) && Math.abs(v[0] - .78) < .03 && v[5] === .05, v.join(' ') + ', slowest update on the page ' + took + ' ms') }
pos.Bob = [.56, .5]; check('mid distance fades', await until(async () => { const v = (await A.vol())[0]; return v > .15 && v < .45 }), JSON.stringify(await A.vol()))
pos.Bob = [.51, .5]; await until(async () => (await A.vol())[0] === 1); { const vis = v => A.icons.Bob.cl[v ? 'add' : 'delete']('active'), V = async () => (await A.vol())[0]
  pos.Bob = [.55, .5]; await until(async () => Math.abs(await V() - .54) < .03); const was = await V(); vis(0); pos.Bob = [.505, .5]; await sleep(1200); check('out of sight: last volume is held and frozen', await V() === was, was + ' -> ' + await V())
  vis(1); await sleep(900); check('seen again: back to the real distance', await V() === 1); vis(0); await sleep(1200); vis(1); await sleep(300); vis(0); await sleep(1400); check('the 2 seconds start again each time', await V() === 1); check('then silent', await until(async () => await V() === 0, 3000)); vis(1)
  pos.Bob = [.59, .5]; await sleep(1200); pos.Bob = [.61, .5]; await sleep(1100); check('left the range: faint for a moment', await V() === .05, await V()); check('then silent', await until(async () => await V() === 0, 3000))
  pos.Bob = [.51, .5]; await until(async () => await V() === 1); const old = A.icons.Bob; old.dead = true; old.par.c = old.par.c.filter(x => x !== old); const n = new P('Panel', '', old.par); ['map_button', 'player', 'active', 'enemy'].forEach(c => n.cl.add(c)); n.actuallayoutwidth = n.actuallayoutheight = 20; A.icons.Bob = n; await sleep(200); pos.Bob = [.51, .5]; await sleep(1500); check('new map icon after a death takes over', await V() === 1, await V()) }
{ // volume glides instead of jumping: watch the real gain
  const g = () => A.voice.evaluate(async () => { const o = []; for (let i = 0; i < 24; i++) { o.push(Math.max(...(window.__g || []).map(x => x.gain.value))); await new Promise(r => (window.__T || setTimeout)(r, 50)) } return o })
  pos.Bob = [.58, .5]; await sleep(2500); const p = g(); await sleep(50); pos.Bob = [.51, .5]; const v = await p, step = Math.max(...v.slice(1).map((x, i) => x - v[i])); check('volume glides', v.at(-1) > .95 && step < .65, 'biggest step in 50 ms: ' + step.toFixed(2)); await sleep(800) }

// ---- room code ----
{ await A.voice.evaluate(() => { document.getElementById('more').open = true }); const f = w => (w.box().match(/Room: ([0-9A-F-]{19} from accounts)/) || [])[1]; all.forEach(w => w.click('ProxDetails')); await sleep(900); check('same code from Steam accounts on both PCs', f(A) && f(A) === f(B), f(A)); check('account numbers are never shown', !/\b(111|222|333|444)\b/.test(A.box()) && !all.some(w => w.id('ProxLockAccounts'))); all.forEach(w => w.click('ProxDetails')) }
check('dev tools are hidden at first', !A.id('ProxDevBox').visible); A.click('ProxDev'); check('dev tools open', A.id('ProxDevBox').visible); A.click('ProxDev')

// ---- shared mute, leave, window, copy ----
B.menu(1); await sleep(400); B.click('ProxMute'); check('mute in game shows on the page', await until(async () => (await B.voice.textContent('#mute')) === 'Unmute me')); await sleep(1500); { const l = await A.loud(); check('muted = silence', l < .001, l) }
await B.voice.click('#mute'); check('unmute on the page shows in game', await until(() => /mic live/.test(B.box()) && B.box().includes('Mute mic'))); check('sound is back', await until(async () => await A.loud() > .01))
B.click('ProxLeave'); check('leave in game: mic off, gone for others', await until(async () => !(await B.micOn())) && await until(async () => (await A.vol()).length === 0)); check('game says so', /You left voice/.test(B.box()))
await B.voice.click('#leave'); check('rejoin on the page', await until(async () => (await A.vol()).length === 1) && await until(() => /1 in proximity/.test(B.box())))
{ const box = B.id('ProxLock'), info = {}; box.at = { x: 1400, y: 300 }; check('drag starts', B.events.DragStart(null, info)); const px = info.displayPanel; await sleep(60); px.at = { x: 1500, y: 310 }; await sleep(80); px.at = { x: 900, y: 510 }; await sleep(80); B.events.DragEnd(); check('window follows the mouse', box.style.position === '800px 500px 0px', box.style.position) }
B.click('ProxSettings'); check('settings open', B.id('ProxSettingsBox').visible); B.click('ProxTheme'); B.click('ProxTheme'); await sleep(500); check('theme changes in game', /Theme: Brass/.test(B.box()) && B.id('ProxLock').style.backgroundColor === '#1d150eee'); check('theme changes on the page', await until(() => B.voice.evaluate(() => document.documentElement.dataset.theme === 'brass'))); await B.voice.screenshot({ path: '/tmp/brass.png' }); check('window keeps its place after a theme change', B.id('ProxLock').style.position === '800px 500px 0px')
B.click('ProxCopy'); check('copy details in game', /Room: [0-9A-F-]{19}.*AMY\/84/.test(B.copied), B.copied.slice(0, 90)); await A.voice.evaluate(() => { document.getElementById('more').open = true }); await A.voice.click('#copy'); check('copy details on the page', /Match: .*Bobby\/13\/enemy/.test(await A.voice.evaluate(() => navigator.clipboard.readText()))); B.menu(0)
A.hud.cl.add('gScoreboardOpen'); await sleep(500); check('Tab shows who has it', A.id('ProxLock').visible && !A.id('ProxMenu').visible && /Bob \| H-Bob, shown as Bobby \| 100%/.test(A.box()), A.box())
const heroes = () => A.id('ProxPeople').all().filter(x => x.paneltype === 'CitadelHeroImage' && x.par.par.visible).map(x => x.hero).join(); check('Tab panel shows portraits', heroes() === '84,13', heroes())
check('portrait glows in game while talking', await until(() => A.id('ProxPerson1').c[0].style.boxShadow !== 'none' && /#8ff0c0/.test(A.id('ProxPerson1').c[0].style.border), 8000)); A.hud.cl.delete('gScoreboardOpen')

// ---- new in 2.0: label, Escape button, notes, themes, range ----
const box = (w, i) => w.id(i).visible
check('label fades while all is well', await until(() => A.id('ProxLockPill').style.opacity === '0', 8000)); check('label returns for a problem', await (async () => { await A.voice.evaluate(() => { document.getElementById('leave').click() }); const back = await until(() => A.id('ProxLockPill').style.opacity === '1', 5000); await A.voice.evaluate(() => { document.getElementById('leave').click() }); return back && await until(() => /1 in proximity/.test(A.pill()), 20000) })())
A.menu(1); await sleep(500); check('Escape shows only the button', !box(A, 'ProxLock') && A.id('ProxLockButton') && A.id('ProxLockButton').par === A.esc); A.click('ProxLockButton'); check('button opens the window', box(A, 'ProxLock') && box(A, 'ProxMenu')); A.click('ProxLockButton'); check('button closes it', !box(A, 'ProxLock')); A.click('ProxLockButton')
{ const n = () => A.box(); A.id('ProxGhost').onmouseover(); check('hover note', /Only works while you are dead/.test(n())); A.id('ProxGhost').onmouseout(); check('hover note goes away', !/Only works while/.test(n())) }
for (const i of ['ProxTeam', 'ProxAuto', 'ProxGhost', 'ProxTheme', 'ProxReset', 'ProxDev', 'ProxLess', 'ProxMore', 'ProxDetails', 'ProxCopy', 'ProxFunButton', 'ProxRemind']) if (!A.id(i).onmouseover) check('note for ' + i, false)
for (let i = 0; i < 20; i++) A.click('ProxMore'); check('range stops at 15%', /15% of map/.test(A.box())); for (let i = 0; i < 20; i++) A.click('ProxLess'); check('range stops at 3%', /\| 3% of map/.test(A.box())); for (let i = 0; i < 7; i++) A.click('ProxMore'); check('10% is the default', /10% of map \(default\)/.test(A.box()))
{ const seen = new Set(), names = []; let same = true; const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2] }, ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) }; let low = 99
  for (let i = 0; i < 12; i++) { A.click('ProxThemeNext'); await sleep(500); const st = A.id('ProxLock').style, name = A.box().match(/Theme: ([^|]+) \|/)[1]; names.push(name); const css = await until(async () => { const v = await A.voice.evaluate(() => { const c = getComputedStyle(document.documentElement); return ['theme', '--go', '--card', '--soft', '--bg', '--enemy', '--on'].map(k => k === 'theme' ? document.documentElement.dataset.theme : c.getPropertyValue(k).trim()) }); if (seen.has(v[0])) return false; seen.add(v[0]); const f = h => h.length === 4 ? '#' + [...h.slice(1)].map(x => x + x).join('') : h; low = Math.min(low, ratio(f(v[1]), f(v[2])), ratio(f(v[3]), f(v[2])), ratio(f(v[5]), f(v[2])), ratio(f(v[1]), f(v[6]))); return true }, 5000); same = same && css }
  check('12 themes, game and page agree', same && seen.size === 12 && new Set(names).size === 12, names.join()); check('themes are readable', low >= 4.5, 'lowest contrast ' + low.toFixed(1)); check('no hero themes', !A.id('ProxBackdrop') && !/Vyper|Abrams|Geist/.test(names)) }

// ---- new in 2.0: Fun-EEE ----
check('fun mode is off by default', /Fun-EEE mode: off/.test(A.box()) && !A.id('ProxParty')); A.click('ProxFunButton'); A.menu(0); await sleep(700)
check('ready but unseen for people already here', A.id('ProxParty') && A.id('ProxParty').style.opacity === '0')
pos.Zed = [.9, .9]; const Z = await player('Zed', 0); Z.hud.cl.delete('InHideout'); await until(() => /Voice page is not open/.test(Z.pill())); Z.menu(1); await sleep(400); check('window opens by itself when it needs you', box(Z, 'ProxLock')); Z.click('ProxOpen'); await until(() => Z.voice && Z.voice.isVisible('#linkYes')); await Z.voice.click('#linkYes'); Z.menu(0); all.push(Z)
check('party when someone joins', await until(() => A.id('ProxParty').visible && A.id('ProxParty').style.opacity === '1', 40000)); { const p = A.id('ProxParty'), at = Date.now(), spots = new Set(), colors = new Set(); let inside = true; while (p.visible && Date.now() - at < 9000) { const f = A.id('ProxPartyFly'); spots.add(f.style.position); colors.add(A.id('ProxPartyFrame').style.border); const [x, y] = f.style.position.match(/-?\d+/g).map(Number); inside = inside && x >= 0 && y >= 0 && x <= 1420 && y <= 950; await sleep(40) } const s = (Date.now() - at) / 1000
  check('it bounces, changes color and stops', spots.size > 50 && colors.size > 50 && inside && s > 3.5 && s < 6, s.toFixed(1) + ' s'); check('words above the picture and moving around', ['ProxPartyText', 'ProxPartyFly'].every(i => A.id(i).text === 'OMFGGGGGG!!! Another PROXLOCKKKKK USERRRR') && A.id('ProxPartyMiddle').c[0].id === 'ProxPartyText' && A.id('ProxPartyMiddle').c[1].id === 'ProxPartyFrame' && !A.id('ProxPartyMiddle').style.position); check('gif page is used', p.all().some(x => /fun\.html/.test(x.url || ''))); check('clicks go through', p.hittest === false && p.hittestchildren === false) }
check('no party for the others', !B.id('ProxParty') && !Z.id('ProxParty'))

// ---- new in 2.0: ghost chat ----
const die = (n, on) => all.forEach(w => { const i = ['Amy', 'Zed', 'Bob', 'Cat'].indexOf(n), t = w.top.FindChildTraverse(i < 2 ? 'TeamFriendly' : 'TeamEnemy').c[0].c[i % 2]; t.cl[on ? 'add' : 'delete']('Dead') })
const hears = (w, n) => w.voice.evaluate(n => { const c = [...document.querySelectorAll('#board .card')].find(c => c.querySelector('strong').textContent === n); if (!c) return null; const x = c.querySelector('.state').textContent; return /Volume/.test(x) ? parseInt(x.slice(7)) / 100 : 0 }, n)
const is = (w, n, v, ms = 4500) => until(async () => await hears(w, n) === v, ms)
wiggle = true; await sleep(9000); wiggle = false; pos.Amy = [.5, .5]; pos.Bob = [.51, .5]; pos.Zed = [.9, .9]
check('alive: near enemy 100%, far teammate silent', await is(A, 'Bob', 1, 20000) && await is(A, 'Zed', 0) && await is(B, 'Amy', 1, 20000))
die('Bob', 1); await sleep(1300); check('last words: still heard after 1 second', await hears(A, 'Bob') === 1); check('then the living stop hearing the dead', await is(A, 'Bob', 0, 2500)); await sleep(700); { const l = await A.loud(); check('real silence', l < .001, l) } check('tag on the page', await A.voice.evaluate(() => !!document.querySelector('#enemy .dead .ghost')))
check('the dead stop hearing living enemies', await is(B, 'Amy', 0)); check('page says ghost chat', /Ghost chat: you hear other dead players and your team/.test(await B.voice.textContent('#phase')))
die('Amy', 1); check('two ghosts hear each other, both teams', await is(A, 'Bob', 1) && await is(B, 'Amy', 1)); { const l = await A.loud(); check('real ghost sound', l > .01, l) }
check('living teammate at 50% anywhere on the map', await is(A, 'Zed', .5)); await A.voice.screenshot({ path: '/tmp/ghost.png' }); check('living teammate does not hear the ghost', await is(Z, 'Amy', 0))
A.click('ProxGhost'); check('whole team 100%', await is(A, 'Zed', 1)); A.click('ProxGhost'); check('whole team off', await is(A, 'Zed', 0) && await hears(A, 'Bob') === 1); A.click('ProxGhost'); check('back to 50%', await is(A, 'Zed', .5))
die('Zed', 1); check('dead teammate joins ghost chat at 100%', await is(A, 'Zed', 1) && await is(Z, 'Bob', 1)); die('Zed', 0); check('teammate respawns: 50%', await is(A, 'Zed', .5))
A.click('ProxTeam'); check('teammates off stays off', await is(A, 'Zed', 0)); A.click('ProxTeam')
on('StreetBrawlBuyPhase'); check('buying phase wins over death', await is(A, 'Zed', 1) && await is(Z, 'Amy', 1)); no('StreetBrawlBuyPhase')
die('Amy', 0); die('Bob', 0); check('respawned: distance again', await is(A, 'Bob', 1) && await is(A, 'Zed', 0) && await is(B, 'Amy', 1)); check('no ghosts left', await until(() => A.voice.evaluate(() => !document.querySelector('.dead')), 3000))
Z.click('ProxLeave'); await until(async () => (await A.vol()).length === 1); all.pop(); await Z.ctx.close()

// ---- new in 2.0: live counter ----
{ const say = n => { for (let i = 0; i < n; i++) broker.publish({ topic: 'proxlock-online/1', payload: Buffer.from('0000000000000' + String(100 + i), 'hex').subarray(0, 8), qos: 0, retain: false, cmd: 'publish' }, () => {}) }
  const V = await (await browser.newContext()).newPage(); await V.goto('http://localhost:8080/pc/index.html' + Q); await sleep(2500); say(8); await sleep(1500); check('counter hidden below 10', !(await V.isVisible('#online'))); say(25); check('counter shows', await until(() => V.isVisible('#online'), 4000), await V.textContent('#online')); check('goal is on the page', /encourage Valve to add it officially/.test(await V.innerText('main'))); await V.screenshot({ path: '/tmp/visitor.png' }); check('no counter during a match', !(await A.voice.isVisible('#online'))); await V.context().close() }

// ---- new in 2.1: turning ProxLock off ----
const op = w => (w.id('ProxLockPill') || { style: { opacity: '0' } }).style.opacity, quietFor = async (w, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (op(w) !== '0') return false; await sleep(50) } return true }
A.menu(1); await sleep(400); if (!box(A, 'ProxLock')) A.click('ProxLockButton'); A.click('ProxPower'); check('off: only the switch and settings stay', !box(A, 'ProxMain') && /Turn on ProxLock/.test(A.box())); A.menu(0)
check('off: mic off, gone for others', await until(async () => !(await A.micOn())) && await until(async () => (await B.vol()).length === 0)); check('off: page says so', await until(async () => /turned off in the game/.test(await A.voice.textContent('#status')), 5000)); check('off: no label', await quietFor(A, 3000))
A.hud.cl.add('gScoreboardOpen'); await sleep(500); check('off: no Tab list', !box(A, 'ProxLock')); A.hud.cl.delete('gScoreboardOpen'); await sleep(500)
await A.launch(false); check('off: no reminder when only the interface loads again', await quietFor(A, 9000)); check('still off', /ProxLock is off/.test(A.pill()))
await A.launch(true); check('off: one reminder at game start', await until(() => op(A) === '1' && /^ProxLock is off\. Press Escape to turn it on\.$/.test(A.pill()), 9000)); { const t = Date.now(); await until(() => op(A) === '0', 14000); const n = (Date.now() - t) / 1000; check('it fades after 10 seconds', n > 8.5 && n < 11.5, n.toFixed(1) + ' s') }
on('InHideout'); await sleep(1000); no('InHideout'); check('no second reminder in the next match', await quietFor(A, 4000)); check('voice page is not opened while off', A.opens === 1, A.opens)
A.menu(1); await sleep(400); check('window stays closed until asked', !box(A, 'ProxLock')); A.click('ProxLockButton'); A.click('ProxRemind'); check('reminder can be turned off', /Off reminder: off/.test(A.box())); A.menu(0); await sleep(1500)
await A.launch(true); check('then nothing at game start', await quietFor(A, 12000))
A.menu(1); await sleep(400); A.click('ProxLockButton'); A.click('ProxRemind'); A.click('ProxPower'); A.menu(0); check('on again: joins this match by itself', await until(() => /1 in proximity/.test(A.pill()), 60000) && await until(async () => (await B.vol()).length === 1)); check('settings are kept', /Hear whole friendly team: 50%/.test(A.box()) && /Theme: ProxLock/.test(A.box()))
check('up to date: no update notice', !(await A.voice.isVisible('#newer')) && !A.id('ProxLock').all().some(x => x.visible && /^Update available/.test(x.text)))

// ---- end of the match ----
all.forEach(w => { w.top.cl.add('leftscore2'); w.top.cl.add('rightscore1') }); check('score on the page', await until(async () => (await A.voice.textContent('#score')) === 'Round 4, 2 - 1'), await A.voice.textContent('#score')); check('2 wins: voice stays on', !/Match over/.test(A.pill()))
on('Team1Victory'); await sleep(1500); check('round victory screen does not end voice', !/Match over/.test(A.pill())); no('Team1Victory')
const t3 = Date.now(); all.forEach(w => { w.top.cl.delete('leftscore2'); w.top.cl.add('leftscore3') }); check('3 wins: countdown', await until(() => /Match over, voice ends in 1\d s/.test(A.pill()), 3000), A.pill())
check('countdown on the page, open to all', await until(async () => /Voice ends in/.test(await A.voice.textContent('#status')), 4000) && (await A.vol())[0] === 1)
for (const w of all) check(w.name + ': mic off and room closed', await until(async () => !(await w.micOn()) && !(await w.voice.isVisible('#board')), 20000), ((Date.now() - t3) / 1000).toFixed(1) + ' s')
await sleep(7000); check('stays closed on the results screen', !(await A.micOn()) && !(await B.micOn()))
on('InHideout'); all.forEach(w => { w.top.cl.delete('leftscore3'); w.top.cl.delete('rightscore1') }); await sleep(1500); no('InHideout'); check('next match joins again', await until(() => /1 in proximity room/.test(A.pill())))
{ const u = await A.voice.url(); await A.voice.goto('about:blank'); check('page closed during a call: warning stays', await until(() => /not open|opened/.test(A.pill()), 15000) && !(await until(() => op(A) === '0', 13000))); on('InHideout'); await sleep(500); no('InHideout'); await sleep(600); check('next match: warning shows', op(A) === '1' && /Voice page/.test(A.pill()), A.pill()); check('and fades', await until(() => op(A) === '0', 12000)); await A.voice.goto(u.split('#')[0]); check('page is back, others hear you again', await until(() => A.micOn(), 60000) && await until(async () => (await B.loud()) > .05, 30000) && await until(() => /1 in proximity room/.test(A.pill()))) }
on('InHideout'); const t4 = Date.now(); check('leaving early cuts voice at once', await until(async () => !(await A.micOn()), 4000), ((Date.now() - t4) / 1000).toFixed(1) + ' s')
all.forEach(w => { w.bots = true }); await sleep(1000); no('InHideout'); check('accounts not readable: waits, then uses heroes', !(await until(() => /in proximity/.test(A.pill()), 15000)) && await until(() => /1 in proximity room/.test(A.pill()) && w1(A), 30000)); on('InHideout')
check('version on page and in game', (await A.voice.textContent('#version')) === 'Version 2.1' && /2\.1/.test(A.pill()))
const errs = all.flatMap(w => w.logs.filter(x => /error|failed|can't/.test(x))); check('no errors', !errs.length, JSON.stringify(errs).slice(0, 600))
console.log(fail.length ? 'FAILED: ' + fail : 'ALL PASSED'); process.exit(0)
