// Tries to break in: stranger's link, hidden listener, forged messages, seat theft, replay, framing. Also page shutdown.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { buildSync } from 'esbuild'
import { Aedes } from 'aedes'; import { WebSocketServer, createWebSocketStream } from 'ws'; import { chromium } from 'playwright-core'
const broker = await Aedes.createBroker(), seenRaw = []
broker.on('publish', p => { if (/^proxlock3/.test(p.topic)) seenRaw.push([p.topic, Buffer.from(p.payload)]) })
new WebSocketServer({ port: 9001, handleProtocols: p => p.has('mqtt') ? 'mqtt' : false }).on('connection', (w, r) => broker.handle(createWebSocketStream(w), r))
const evilJs = buildSync({ stdin: { contents: "export * from './src/crypto.js'; export * as L from './src/link.js'; export {openRoom} from './src/room.js'", resolveDir: '.' }, bundle: true, format: 'iife', globalName: 'X', write: false }).outputFiles[0].text
http.createServer((q, r) => { const f = path.join('docs', q.url.split('?')[0]); if (q.url.startsWith('/evil.js')) { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end(evilJs) } if (q.url.startsWith('/evil.html')) { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<script src=evil.js></script><iframe id=f allow=microphone width=900 height=700></iframe>') } fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end() } if (f.endsWith('.html')) d = String(d).replace('connect-src ', 'connect-src ws://localhost:9001 '); r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d) }) }).listen(8080)
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? 'PASS' : 'FAIL', n, x); if (!ok) bad++ }
const sleep = ms => new Promise(r => setTimeout(r, ms)), until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await sleep(150) } return false }
const Q = '?broker=ws://localhost:9001&turn=off', room = 'AAAA-BBBB-CCCC-DDDD', roster = [{ n: 'Amy', h: '84', s: 'friend' }, { n: 'Bob', h: '13', s: 'enemy' }, { n: 'Cat', h: '25', s: 'enemy' }]
const page = async (url, fast) => { const c = await b.newContext({ permissions: ['microphone'] }); await c.route('https://api.deadlock-api.com/**', r => r.abort()); if (fast) await c.addInitScript(() => { window.close = () => { window.__closed = 1 }; const n = Date.now; window.__skip = 0; Date.now = () => n() + window.__skip }); const p = await c.newPage(); await p.goto('http://localhost:8080/' + url); return p }
const evil = await page('evil.html' + Q)
// A game link that the attacker (or a real mod) controls.
const drive = (p, pair, state) => p.evaluate(async ([pair, state]) => { window.__st = state; if (window.__l) return; window.__l = await X.L.openLink(pair, 'game', 'tab', d => { window.__tab = d }, () => {}); setInterval(() => window.__st && window.__l.send(window.__st), 400) }, [pair, state])
const base = { ver: '1.3', room, muted: false, left: false, hero: '84', name: 'Amy', heroes: { 84: 'friend', 13: 'enemy', 25: 'enemy' }, roster, icons: [], speed: 0, open: true, end: null, score: null }

const bad1 = 'b'.repeat(32); const v = await page('index.html' + Q + '#pair=' + bad1, true); await drive(evil, bad1, base); await sleep(4000)
check("stranger's link: mic stays off, page asks", (await v.textContent('#live')) === 'Microphone off' && await v.isVisible('#linkCard'))
await v.click('#linkNo'); await sleep(1500); check("don't link: stays unlinked", /Not linked/.test(await v.textContent('#status')))
await evil.evaluate(u => { document.getElementById('f').src = u }, 'index.html' + Q + '#pair=' + bad1); await sleep(1500); check('refuses to run inside another site', await evil.frames()[1].isVisible('#framed') && !(await evil.frames()[1].isVisible('#app')))

// Two honest players.
const game = await page('evil.html' + Q), good = 'c'.repeat(32), good2 = 'd'.repeat(32), w = await page('index.html' + Q, true)
await v.evaluate(k => new BroadcastChannel('proxlock').postMessage(k), good); await v.click('#linkYes'); await drive(game, good, base)
const game2 = await page('evil.html' + Q); await w.evaluate(k => new BroadcastChannel('proxlock').postMessage(k), good2); await w.click('#linkYes'); await drive(game2, good2, { ...base, name: 'Bob', hero: '13', heroes: { 84: 'enemy', 13: 'friend', 25: 'friend' } })
const names = p => p.evaluate(() => [...document.querySelectorAll('.card strong')].map(x => x.textContent).join(','))
check('honest players meet', await until(async () => /Bob/.test(await names(v)) && /Amy/.test(await names(w))), await names(v))

const openAs = (who, hero, slot = 'r') => evil.evaluate(async ([room, who, hero, slot]) => { const mic = await navigator.mediaDevices.getUserMedia({ audio: true }); window[slot] = await X.openRoom(room, mic, () => ({ name: who, hero }), p => p.id, () => {}) }, [room, who, hero, slot])
await openAs('Stranger', '1'); await sleep(5000)
check('name that is not in the match is refused', !/Stranger/.test(await names(v)) && /refused/.test(await v.textContent('#refused')), await v.textContent('#refused'))
const heardBy = slot => evil.evaluate(slot => [...window[slot].peers.values()].map(p => p.voice.size + ':' + (p.rx && p.rx.heard ? 1 : 0)).join(), slot)
check('refused person gets no voice key and hears nothing', /^(0:0,?)+$/.test(await heardBy('r')), await heardBy('r')); await evil.evaluate(() => window.r.close())
await openAs('Bob', '13'); await sleep(5000); check('taken seat can not be stolen', (await names(v)).split('Bob').length === 2 && /^(0:0,?)+$/.test(await heardBy('r')), await heardBy('r')); await evil.evaluate(() => window.r.close())

// Someone with the room code who only listens.
const spied = await evil.evaluate(async ([room, raw]) => { const k = await X.roomKey(room); let control = 0, voice = 0; for (const [t, d] of raw) { const u = Uint8Array.from(d); if (t.endsWith('/c')) { try { await X.unseal(k, u); control++ } catch (e) {} } else { for (const body of [u, u.slice(13, -64)]) try { await X.unseal(k, body); voice++ } catch (e) {} } } return { control, voice, packets: raw.filter(x => x[0].endsWith('/v')).length } }, [room, seenRaw.slice(-150).map(([t, d]) => [t, [...d]])])
check('hidden listener with the room code decodes no voice', spied.packets > 20 && spied.voice === 0 && spied.control > 0, JSON.stringify(spied))

// Forged and replayed messages.
const topicC = seenRaw.find(x => x[0].endsWith('/c'))[0]
const forged = await evil.evaluate(async ([room, topic, raws]) => { const k = await X.roomKey(room), me = await X.identity(); let tag = ''; for (const d of raws) { try { const m = JSON.parse(JSON.parse(new TextDecoder().decode(await X.unseal(k, Uint8Array.from(d)))).p); if (m.k === 'hi' && m.name === 'Bob' && m.up) tag = m.from } catch (e) {} } const c = X.L.connect(X.L.BROKERS[0]); await new Promise(r => c.on('connect', r)); window.c = c; for (let i = 0; i < 15; i++) { const p = JSON.stringify({ k: 'bye', from: tag, q: 100000 + i }), s = X.b64(await me.sign(X.text(p))); c.publish(topic, await X.seal(k, X.text(JSON.stringify({ p, s, b: 0 })))) } return tag }, [room, topicC, seenRaw.filter(x => x[0].endsWith('/c')).slice(-40).map(x => [...x[1]])])
await sleep(1500); check('forged goodbye does nothing', forged.length === 16 && /Bob/.test(await names(v)))
await evil.evaluate(async ([list]) => { for (const [t, d] of list) window.c.publish(t, Uint8Array.from(d)) }, [seenRaw.slice(-300).map(([t, d]) => [t, [...d]])]); await sleep(1500)
check('replaying old traffic does nothing', /Bob/.test(await names(v)) && (await names(v)).split(',').length === 2, await names(v))

// Script in a name.
await game.evaluate(() => { const x = '<img src=x onerror=window.pwned=1>'; window.__st = { ...window.__st, roster: [...window.__st.roster, { n: x, h: '5', s: 'enemy' }] } }); await openAs('<img src=x onerror=window.pwned=1>', '5'); await until(async () => /onerror/.test(await names(v))); check('script in a name is only text', /onerror/.test(await names(v)) && !(await v.evaluate(() => window.pwned))); await evil.evaluate(() => window.r.close())

// Test page needs permission.
const t = await page('test.html' + Q); await t.fill('#name', 'Phone'); await t.fill('#room', room); await t.click('#join'); await sleep(5000); check('test page is refused by default', !/Phone/.test(await names(v)))
await v.evaluate(() => { document.getElementById('more').open = true }); await v.check('#allowTest'); check('test page works once allowed', await until(async () => /Phone/.test(await names(v)) && /Amy[^\n]*\s+Sound arriving/.test(await t.innerText('#peers'))), (await t.innerText('#peers')).replace(/\n/g, ' '))

// Deadlock closes.
await game.evaluate(() => { window.__st = null }); await sleep(600); await v.evaluate(() => { window.__skip = 16000 }); check('game gone 15 s: mic and voice off', await until(async () => (await v.textContent('#live')) === 'Microphone off', 5000)); check('page still waiting', !(await v.evaluate(() => window.__closed)))
await v.evaluate(() => { window.__skip = 125000 }); check('game gone 2 min: page is off', await until(async () => /off\.html/.test(v.url()), 6000), v.url()); check('nothing connected on the off page', (await v.evaluate(() => document.scripts.length)) === 0)
check('other player is unaffected', /Bob/.test(await names(w)))
console.log(bad ? 'FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0)
