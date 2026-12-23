import fs from 'fs'; import http from 'http'; import path from 'path'; import assert from 'assert'
import { chromium } from 'playwright-core'; import { enableMods } from '../src/gameinfo.js'
const real = `"GameInfo"\n{\n\tFileSystem\n\t{\n\t\tSearchPaths\n\t\t{\n\t\t\t// Game citadel is explained here\n\t\t\tGame_LowViolence\tcitadel_lv\n\n\t\t\tGame\t\t\t\tcitadel\n\t\t\tGame\t\t\t\tcore\n\t\t}\n\t}\n\tOther { }\n}\n`
const src = process.argv[2] ? fs.readFileSync(process.argv[2], 'latin1') : real
const a = enableMods(src); assert.equal(a.state, 'fixed')
const added = a.text.split('\n').filter(l => !src.split('\n').includes(l)); assert.equal(a.text.split('\n').length, src.split('\n').length + 3)
assert.deepEqual(added.map(l => l.trim().split(/\s+/).join(' ')), ['Game citadel/addons', 'Mod citadel', 'Write citadel'])
const L = a.text.split('\n'), i = L.findIndex(l => /citadel\/addons/.test(l)); assert.match(L[i + 3], /^\t+Game\s+citadel$/)
assert.equal(a.text.replace(added.join('\n') + '\n', ''), src)                                   // nothing else changed
assert.equal(enableMods(a.text).state, 'ready')                                                 // safe to run twice
const crlf = enableMods(src.replace(/\n/g, '\r\n')).text; assert.ok(!/[^\r]\n/.test(crlf))       // Windows line ends
assert.equal(enableMods(src.replace(/Game(\t+)citadel\n/, '"Game"$1"citadel"\n')).state, 'fixed') // quoted
assert.equal(enableMods(src.replace(/(\t+)Game\t+citadel\n/, '$1//Game citadel/addons\n$&')).state, 'fixed') // commented out doesn't count
for (const bad of ['', 'hello', src.replace('SearchPaths', 'X'), src.slice(0, src.indexOf('core'))]) assert.throws(() => enableMods(bad))
const s = http.createServer((q, r) => fs.readFile(path.join('docs', q.url.split('?')[0]), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': q.url.includes('.js') ? 'text/javascript' : 'text/html' }); r.end(d) })).listen(8081)
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' }), p = await b.newPage({ viewport: { width: 900, height: 1500 } })
await p.goto('http://localhost:8081/index.html'); await p.click('#first > summary')
const [d] = await Promise.all([p.waitForEvent('download'), p.setInputFiles('#giFile', { name: 'gameinfo.gi', mimeType: '', buffer: Buffer.from(src, 'latin1') })])
assert.equal(d.suggestedFilename(), 'gameinfo.gi'); assert.equal(fs.readFileSync(await d.path(), 'latin1'), a.text)
await p.screenshot({ path: '/tmp/first.png' })
await p.setInputFiles('#giFile', { name: 'gameinfo.gi', mimeType: '', buffer: Buffer.from(a.text, 'latin1') }); await p.waitForFunction(() => /already/.test(document.getElementById('giResult').textContent))
await p.setInputFiles('#giFile', { name: 'x.gi', mimeType: '', buffer: Buffer.from('nope') }); await p.waitForFunction(() => /not a Deadlock/.test(document.getElementById('giResult').textContent))
await b.close(); s.close(); console.log('ALL PASSED')
