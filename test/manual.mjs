// Test page: PC tab + phone + third device, then a phone joining the real page's kind of room.
import http from 'http'; import fs from 'fs'; import path from 'path'
import { Aedes } from 'aedes'; import { WebSocketServer, createWebSocketStream } from 'ws'; import { chromium, devices } from 'playwright-core'
const broker = await Aedes.createBroker()
new WebSocketServer({ port: 9001, handleProtocols: p => p.has('mqtt') ? 'mqtt' : false }).on('connection', (w, r) => broker.handle(createWebSocketStream(w), r))
const types = { '.html': 'text/html', '.js': 'text/javascript' }
http.createServer((q, r) => fs.readFile(path.join('docs', q.url.split('?')[0]), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(q.url.split('?')[0])] || 'text/plain' }); r.end(d) })).listen(8080)
const { default: Turn } = await import('node-turn'); new Turn({ authMech: 'long-term', credentials: { test: 'test' }, listeningPort: 3479, listeningIps: ['127.0.0.1'], relayIps: ['127.0.0.1'], debugLevel: 'OFF' }).start()
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=document-user-activation-required'] })
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? 'PASS' : 'FAIL', n, x); if (!ok) bad++ }
const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise(r => setTimeout(r, 200)) } return false }
async function device (name, opts, room, route, turn = 'turn:127.0.0.1:3479') {
  const c = await browser.newContext({ ...opts, permissions: ['microphone'] }), p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(String(e)))
  await p.goto('http://localhost:8080/test.html?broker=ws://localhost:9001&turn=' + turn); await p.fill('#name', name); await p.fill('#room', room); await p.selectOption('#route', route); await p.click('#join'); return p
}
const text = p => p.innerText('#peers')
const pc = await device('PC', {}, 'kitchen', 'auto'), phone = await device('Phone', devices['Pixel 7'], 'KITCHEN ', 'auto')
check('phone and PC on the fast relay with sound', await until(async () => /Phone - fast relay\s+Sound arriving/.test(await text(pc)) && /PC - fast relay\s+Sound arriving/.test(await text(phone))), JSON.stringify([await text(pc), await text(phone)]))
const third = await device('Tablet', devices['Pixel 7'], 'kitchen', 'backup')
check('third device on the backup relay with sound', await until(async () => /Tablet - backup relay\s+Sound arriving/.test(await text(pc)) && /PC - backup relay\s+Sound arriving/.test(await text(third)) && /Phone - backup relay\s+Sound arriving/.test(await text(third))), JSON.stringify(await text(third)))
check('three people see each other', /2 others/.test(await pc.innerText('#status')))
await phone.screenshot({ path: '/tmp/phone.png', fullPage: true })
await phone.click('#mute'); check('muted phone is silent for others', await until(async () => /Phone - fast relay\s+Silent/.test(await text(pc))), await text(pc))
await third.click('#leave'); check('leaving is noticed at once', await until(async () => !/Tablet/.test(await text(pc)), 4000))
const other = await device('Stranger', {}, 'garage', 'auto'); await new Promise(r => setTimeout(r, 4000)); check('different code stays separate', /Waiting/.test(await other.innerText('#status')) && !/Stranger/.test(await text(pc)))
check('no page errors', ![pc, phone, third, other].some(p => p.errs.length), JSON.stringify([pc, phone, third, other].flatMap(p => p.errs)))
console.log(bad ? 'FAILED' : 'ALL PASSED'); process.exit(bad)
