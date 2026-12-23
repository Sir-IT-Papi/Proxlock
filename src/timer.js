// Browsers slow down timers in hidden tabs, and this tab is always behind the game.
// Timers inside a worker keep normal speed.
const url = URL.createObjectURL(new Blob([`const t = {}
onmessage = ({ data: [id, ms, repeat] }) => {
  if (ms < 0) { clearInterval(t[id]); clearTimeout(t[id]); delete t[id] }
  else t[id] = repeat ? setInterval(() => postMessage(id), ms) : setTimeout(() => { delete t[id]; postMessage(id) }, ms)
}`], { type: 'text/javascript' }))
const worker = new Worker(url), jobs = new Map()
let last = 0
worker.onmessage = ({ data }) => { const j = jobs.get(data); if (!j) return; if (!j.repeat) jobs.delete(data); j.fn() }
function add (fn, ms, repeat) { const id = ++last; jobs.set(id, { fn, repeat }); worker.postMessage([id, ms, repeat]); return () => { jobs.delete(id); worker.postMessage([id, -1]) } }
export const every = (ms, fn) => add(fn, ms, true)
export const sleep = ms => new Promise(resolve => add(resolve, ms, false))
