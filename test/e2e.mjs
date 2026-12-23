import http from 'http'; import fs from 'fs'; import path from 'path'; import vm from 'vm'
import { Aedes } from 'aedes'; import { WebSocketServer, createWebSocketStream } from 'ws'; import { chromium } from 'playwright-core'
const broker = await Aedes.createBroker()
const wss = new WebSocketServer({ port: 9001, handleProtocols: p => p.has('mqtt') ? 'mqtt' : false }); wss.on('connection', (w, r) => broker.handle(createWebSocketStream(w), r))
const types = { '.html': 'text/html', '.js': 'text/javascript' }
http.createServer((q, r) => { const f = path.join('docs', decodeURIComponent(q.url.split('?')[0]).replace(/^\/pc\//, '').replace(/^$/, 'index.html')); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d) }) }).listen(8080)
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=' + (process.env.AP || 'document-user-activation-required') + ''] })
const FAST = process.env.FAST === '1'
if (FAST) { const { default: Turn } = await import('node-turn'); new Turn({ authMech: 'long-term', credentials: { test: 'test' }, listeningPort: 3479, listeningIps: ['127.0.0.1'], relayIps: ['127.0.0.1'], debugLevel: 'OFF' }).start() }
const Q = '?broker=ws://localhost:9001&turn=' + (FAST ? 'turn:127.0.0.1:3479' : 'off')
const fail = []; const check = (n, ok, x = '') => { console.log(ok ? 'PASS' : 'FAIL', n, x); if (!ok) fail.push(n) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (f, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch (e) {} await sleep(200) } return false }

class P { constructor (t, id, par) { Object.assign(this, { paneltype: t, id, c: [], cl: new Set(), style: {}, text: '', visible: true, par: null, dead: false, actualxoffset: 0, actualyoffset: 0, actuallayoutwidth: 0, actuallayoutheight: 0 }); if (par) this.SetParent(par) }
  IsValid () { return !this.dead } SetParent (p) { if (this.par) this.par.c = this.par.c.filter(x => x !== this); this.par = p; p.c.push(this) } GetParent () { return this.par } Children () { return this.c }
  BHasClass (c) { return this.cl.has(c) } all () { return this.c.flatMap(x => [x, ...x.all()]) } FindChildTraverse (i) { return this.all().find(x => x.id === i) || null } FindChildrenWithClassTraverse (c) { return this.all().filter(x => x.cl.has(c)) }
  GetAttributeString (k, d) { return d } SetPanelEvent (e, f) { this[e] = f } DeleteAsync () { this.dead = true; this.par.c = this.par.c.filter(x => x !== this) } }
const HERO = { Amy: 84, Zed: 7, Bob: 13, Cat: 25 }
async function player (name, team) {
  const ctx = await browser.newContext({ acceptDownloads: true, permissions: ['microphone'] })
  if (process.env.HIDDEN) await ctx.addInitScript(() => { if (!location.pathname.includes('index')) return; const T = window.__T = window.setTimeout.bind(window), I = window.setInterval; window.setTimeout = (f, ms, ...x) => T(f, Math.max(ms || 0, 60000), ...x); window.setInterval = (f, ms, ...x) => I(f, Math.max(ms, 60000), ...x) })
  await ctx.addInitScript(() => { const A = window.Audio; window.__a = []; window.Audio = function () { const a = new A(); window.__a.push(a); return a }; const R = window.RTCPeerConnection; window.__p = []; window.RTCPeerConnection = class extends R { constructor (...x) { super(...x); window.__p.push(this) } }
    // Measure what reaches the speakers from the backup path, after the volume.
    const C = window.AudioContext; window.AudioContext = class extends C { createGain () { const g = super.createGain(), an = this.createAnalyser(); g.connect(an); (window.__g ||= []).push([g, an]); return g } } })
  const w = { name, ctx, voice: null, opens: 0, logs: [] }
  const hud = w.hud = new P('CitadelHud', 'Hud'), root = new P('Panel', 'x', hud); w.esc = new P('E', 'EscapeMenu', hud)
  const map = new P('M', 'hud_minimap', hud); map.actuallayoutwidth = map.actuallayoutheight = 360; w.icons = {}
  for (const n in HERO) { const i = new P('Panel', '', map); ['map_button', 'player', 'active'].forEach(c => i.cl.add(c)); i.actuallayoutwidth = i.actuallayoutheight = 20; if (n === name) i.cl.add('localplayer'); else i.cl.add((['Amy', 'Zed'].includes(n) ? 0 : 1) === team ? 'friend' : 'enemy'); w.icons[n] = i }
  const tb = new P('Panel', 'TopBar', hud); [['TeamFriendly', ['Amy', 'Zed']], ['TeamEnemy', ['Bob', 'Cat']]].forEach(([t, l]) => { const c = new P('Panel', 'PlayersContainer', new P('Panel', t, tb)); l.forEach(n => { const p = new P('Panel', '', c); if (n === name) p.cl.add('IsLocalPlayer'); new P('B', 'HeroBadge', p).heroid = HERO[n]; const x = new P('Label', '', p); x.cl.add('PlayerName'); x.text = n }) })
  w.move = (n, x, y) => { w.icons[n].actualxoffset = x * 360 - 10; w.icons[n].actualyoffset = y * 360 - 10 }
  hud.cl.add('InHideout')
  const bridgePage = await ctx.newPage()
  // get the mod the way a user does
  const dl = await ctx.newPage(); await dl.goto('http://localhost:8080/pc/index.html' + Q); const [d] = await Promise.all([dl.waitForEvent('download'), dl.click('#download')]); const vpk = fs.readFileSync(await d.path()); await dl.close()
  const a = vpk.indexOf('// ProxLock 1.2'), src = vpk.subarray(a, vpk.indexOf('})();\n', a) + 6).toString()
  const $ = { GetContextPanel: () => root, Msg: m => w.logs.push(m), Schedule: (t, f) => setTimeout(f, t * 1000), CreatePanel: (t, p, i) => { const n = new P(t, i, p); if (t === 'CitadelHTMLPanel') n.SetURL = u => { w.url = u; bridgePage.evaluate(x => { location.hash = x }, u.split('#')[1] || '').catch(() => {}); if (!u.includes('#')) bridgePage.goto(u + Q.replace('?', '&')) }; return n },
    RegisterEventHandler: (e, p, f) => { setInterval(async () => { try { f(p, await bridgePage.title()) } catch (x) {} }, 150) },
    DispatchEvent: async (e, u) => { w.opens++; w.opened = u; const p = await ctx.newPage(); w.voice ||= p; w.last = p; p.on('pageerror', x => w.logs.push('voice error ' + x)); const [b, h] = u.split('#'); await p.goto(b + Q + '#' + h) } }
  bridgePage.on('pageerror', x => w.logs.push('bridge error ' + x))
  vm.runInNewContext(src, { $, Date, Math, JSON, console })
  w.click = id => hud.FindChildTraverse(id).onactivate(); w.pill = () => hud.FindChildTraverse('ProxLockPill').text
  w.vol = () => w.voice.evaluate(() => [...document.querySelectorAll('#peers meter')].map(x => +(x.value / 100).toFixed(2)))
  // Loudest sample over about a second, from whichever path is in use.
  w.loud = () => w.voice.evaluate(async fast => {
    let top = 0
    for (let i = 0; i < 50; i++) {
      if (fast) { for (const p of window.__p) if (p.connectionState === 'connected') (await p.getStats()).forEach(s => { if (s.type === 'inbound-rtp' && s.kind === 'audio') top = Math.max(top, (s.audioLevel || 0) * Math.max(0, ...window.__a.map(a => a.paused ? 0 : a.volume))) }) }
      else for (const [, an] of window.__g || []) { const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); for (const x of d) top = Math.max(top, Math.abs(x)) }
      await new Promise(resolve => (window.__T || setTimeout)(resolve, 25))
    }
    return +top.toFixed(4)
  }, FAST)
  return w
}
const A = await player('Amy', 0), B = await player('Bob', 1), all = [A, B]
for (const w of all) { check(w.name + ' link page up', await until(() => /Voice page is not open/.test(w.pill())), w.pill()) }
check('first time does not open a page by itself', A.opens === 0)
for (const w of all) { w.hud.cl.add('ShowEscapeMenu'); await sleep(400); w.click('ProxOpen'); w.hud.cl.delete('ShowEscapeMenu') }
for (const w of all) check(w.name + ' linked in Hideout', await until(() => /Ready, waiting/.test(w.pill())), w.pill())
check('mic is off in Hideout', await A.voice.evaluate(() => document.getElementById('live').textContent) === 'Microphone off')
await A.voice.screenshot({ path: '/tmp/idle.png' })
// Everyone moves with their own rhythm; both enemies (Bob and Cat) are always on the map.
const pos = { Amy: [.5, .5], Zed: [.9, .9], Bob: [.51, .5], Cat: [.1, .1] }
let wiggle = true
setInterval(() => { const t = Date.now() / 1000; Object.entries(pos).forEach(([n, [x, y]], k) => { const m = wiggle ? .008 * Math.sin(t * (1.1 + k * .5) + k) * (Math.sin(t * .5 + 2 * k) > 0 ? 1 : .2) : 0; all.forEach(w => w.move(n, x + m, y)) }) }, 100)
const near = x => { pos.Bob = [x, .5] }
near(.51); all.forEach(w => w.hud.cl.delete('InHideout')); const t0 = Date.now()
for (const w of all) check(w.name + ' auto-joined with 1 peer', await until(() => /^ProxLock: 1 in proximity room, mic live/.test(w.pill())), w.pill() + ' ' + ((Date.now() - t0) / 1000).toFixed(1) + 's')
check('close = full volume', await until(async () => (await A.vol())[0] === 1), JSON.stringify(await A.vol()))
check(FAST ? 'moves to the fast relay' : 'uses the backup relay', await until(async () => (await A.voice.textContent('#route')).includes(FAST ? 'Bob: fast relay' : 'Bob: backup relay')), await A.voice.textContent('#route'))
await sleep(1500); { const l = [await A.loud(), await B.loud()]; check('real sound comes out on both PCs', l[0] > .01 && l[1] > .01, l.join(' ')) }
if (FAST) { const c = await A.voice.evaluate(() => window.__p.flatMap(p => p.remoteDescription?.sdp.match(/a=candidate:.*/g) || [])); check('players only get relay addresses', c.length > 0 && c.every(x => / typ relay raddr 0\.0\.0\.0 rport 0/.test(x)), c[0]) }
await A.voice.screenshot({ path: '/tmp/match.png' })
check('voice matched to the right icon', await until(async () => /= Bob/.test(await (async () => { A.hud.cl.add('ShowEscapeMenu'); await sleep(300); if (!A.d) { A.d = 1; A.click('ProxDetails') } await sleep(500); return A.hud.FindChildTraverse('ProxLock').c.at(-1).text })()), 45000)); console.log(A.hud.FindChildTraverse('ProxLock').c.at(-1).text); A.hud.cl.delete('ShowEscapeMenu')
{ const rows = A.hud.FindChildTraverse('ProxLock').c.at(-1).text.split('\n').filter(l => /= Bob/.test(l)); check('...and it is the near one', rows.length === 1 && parseFloat(rows[0].split(': ')[1]) < 5, rows[0]) }
pos.Cat = [.5, .52]; near(.95); check('another enemy nearby does not carry the voice', await until(async () => (await A.vol())[0] === 0), JSON.stringify(await A.vol())); pos.Cat = [.1, .1]; wiggle = false
near(.56); check('mid distance fades', await until(async () => { const v = (await A.vol())[0]; return v > .15 && v < .45 }), JSON.stringify(await A.vol()))
near(.8); check('far = silent', await until(async () => (await A.vol())[0] === 0)); await sleep(1200); { const l = await A.loud(); check('far = no sound at all', l < .001, l) }
near(.51); await until(async () => (await A.vol())[0] === 1); A.icons.Bob.cl.delete('active')
check('hidden enemy = silent for Amy only', await until(async () => (await A.vol())[0] === 0) && (await B.vol())[0] === 1, JSON.stringify([await A.vol(), await B.vol()])); A.icons.Bob.cl.add('active')
near(.8); all.forEach(w => w.hud.cl.add('GameStatePreGame')); check('before the round = everyone heard', await until(async () => (await A.vol())[0] === 1)); all.forEach(w => w.hud.cl.delete('GameStatePreGame'))
near(.51); B.hud.cl.add('ShowEscapeMenu'); await sleep(400); B.click('ProxMute'); check('mute from game', await until(() => /mic muted/.test(B.hud.FindChildTraverse('ProxLock').c[1].text)))
await sleep(2000); { const l = await A.loud(); check('muted mic sends silence', l < .001, l) } B.click('ProxMute')
B.click('ProxDetails'); await sleep(500); console.log(B.hud.FindChildTraverse('ProxLock').c.map(x => x.text).filter(Boolean).join('\n')); B.hud.cl.delete('ShowEscapeMenu')
A.hud.cl.add('gScoreboardOpen'); await sleep(500); check('Tab shows who has it', A.hud.FindChildTraverse('ProxLock').visible && /Bob/.test(A.hud.FindChildTraverse('ProxLock').c[2].text), A.hud.FindChildTraverse('ProxLock').c[2].text); A.hud.cl.delete('gScoreboardOpen')
{ const code = (await A.voice.textContent('#code')).replace('Room ', ''), c = await browser.newContext({ permissions: ['microphone'] }), p = await c.newPage(); await p.goto('http://localhost:8080/pc/test.html' + Q); await p.fill('#name', 'Phone'); await p.fill('#room', code.toLowerCase()); await p.click('#join')
check('test page joins a real match', await until(async () => /Phone \(test page\)/.test(await A.voice.innerText('#peers')) && (await A.vol()).length === 2), (await A.voice.innerText('#peers')).replace(/\n/g, ' '))
check('match player hears the test page at full volume', await until(async () => (await A.vol())[1] === 1), JSON.stringify(await A.vol())); check('test page hears the match', await until(async () => /Amy[^\n]*\s+Sound arriving/.test(await p.innerText('#peers'))), (await p.innerText('#peers')).replace(/\n/g, ' ')); await c.close() }
const dup = await A.ctx.newPage(); await dup.goto(A.opened.replace('#', Q + '#')); await sleep(800); check('second tab stands down', await dup.isVisible('#double')); await dup.close()
all.forEach(w => w.hud.cl.add('GameStatePostGame')); for (const w of all) check(w.name + ' room closes after match', await until(async () => (await w.voice.textContent('#live')) === 'Microphone off'))
check('no errors', !all.some(w => w.logs.some(x => /error|failed/.test(x))), JSON.stringify(all.flatMap(w => w.logs.filter(x => /error|failed/.test(x)))).slice(0, 500))
check('page shows its version', (await A.voice.textContent('#version')) === 'Version 1.2')
check('no version warning when they match', !(await A.voice.isVisible('#oldMod')))
console.log(fail.length ? 'FAILED: ' + fail : 'ALL PASSED'); process.exit(0)
