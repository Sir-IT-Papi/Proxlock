// Runs inside Deadlock. Mod -> page: URL fragment. Page -> mod: document title.
import { openLink, randomKey, validKey, hash, hex } from './link.js'

const store = {
  get (k) { try { return localStorage.getItem('proxlock.' + k) } catch (e) { return null } },
  set (k, v) { try { localStorage.setItem('proxlock.' + k, v) } catch (e) {} }
}
let pair = store.get('pair')
if (!validKey(pair)) { pair = randomKey(); store.set('pair', pair) }
let check = ''
hash('proxlock-check|' + pair).then(h => { check = hex(h).slice(0, 4).toUpperCase() })
let settings = {}, seenAt = 0
try { settings = JSON.parse(store.get('settings')) || {} } catch (e) {}
// Has the game just been started? Not when it was running in the last 3 minutes and only loaded its interface again.
const fresh = !(Date.now() - Number(store.get('alive')) < 180000), stillAlive = () => store.set('alive', String(Date.now()))
stillAlive(); setInterval(stillAlive, 30000)
let link = null, online = 0, last = null, sentAt = 0, sentText = '', tab = null, tabAt = 0, beat = 0

function pump () {
  if (!link || !last) return
  const text = JSON.stringify(last), now = Date.now()
  if (text !== sentText ? now - sentAt >= 240 : now - sentAt >= 3000) { sentAt = now; sentText = text; link.send(last) }
}
function report () {
  const alive = tab && Date.now() - tabAt < 8000
  document.title = 'PX|' + JSON.stringify({ b: ++beat, pair, check, online, settings, fresh, opened: Number(store.get('opened')) || 0, seen: Number(store.get('seen')) || 0, tab: alive ? tab : null })
}
function read () {
  let m
  try { m = JSON.parse(decodeURIComponent(location.hash.slice(1))) } catch (e) { return }
  if (m.settings) { settings = m.settings; store.set('settings', JSON.stringify(settings)) }
  if (m.opened) store.set('opened', String(Date.now()))
  if (m.state) { last = m.state; pump() }
}
addEventListener('hashchange', read)
read()
setInterval(pump, 120)
setInterval(report, 1000)
report()
openLink(pair, 'game', 'tab', d => { tab = d; tabAt = Date.now(); if (tabAt - seenAt > 5000) { seenAt = tabAt; store.set('seen', String(tabAt)) } report() }, n => { online = n }).then(l => { link = l })
