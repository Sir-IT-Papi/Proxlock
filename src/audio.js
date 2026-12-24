// Small Opus packets, sent only while you speak.
const RATE = 48000, FRAME = 960, PACK = 5
const WORKLET = `registerProcessor('px-mic', class extends AudioWorkletProcessor {
  constructor () { super(); this.b = new Float32Array(${FRAME}); this.n = 0 }
  process (inputs) {
    const c = inputs[0][0]
    if (c) for (let i = 0; i < c.length; i++) { this.b[this.n++] = c[i]; if (this.n === ${FRAME}) { this.port.postMessage(this.b.slice()); this.n = 0 } }
    return true
  }
})`
let ctx = null
export const supported = () => typeof AudioEncoder === 'function' && typeof AudioDecoder === 'function' && typeof AudioWorkletNode === 'function'
export function context () { return ctx || (ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' })) }

// onPacket(frames) gets up to 100 ms of voice. onPause() is called when the speaker goes quiet. active() says whether anyone needs it.
export async function sender (stream, active, onPacket, onPause) {
  const c = context(), url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  try { await c.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
  let frames = [], quiet = 999, time = 0, floor = 0.002, closed = false, talking = false
  const before = [] // the last moments before someone speaks, so the first sound isn't cut off
  const encoder = new AudioEncoder({
    output: chunk => {
      const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); frames.push(b)
      if (frames.length >= PACK) { onPacket(frames); frames = [] }
    },
    error: e => console.warn('ProxLock voice', e)
  })
  encoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 20000 })
  const source = c.createMediaStreamSource(stream), node = new AudioWorkletNode(c, 'px-mic', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
  node.port.onmessage = ({ data }) => {
    if (closed || encoder.state !== 'configured') return
    let sum = 0
    for (const x of data) sum += x * x
    const level = Math.sqrt(sum / data.length)
    // Learn the background noise only while nobody talks, so the limit can't creep up during a long sentence.
    const limit = Math.min(0.012, Math.max(0.0025, floor * 1.6))
    floor = level < floor ? level * 0.2 + floor * 0.8 : level < limit ? floor * 0.98 + level * 0.02 : Math.min(0.02, floor * 1.0005)
    quiet = level > limit ? 0 : quiet + 1
    if (!active() || quiet > 75) { // 1.5 seconds of quiet
      if (frames.length) { onPacket(frames); frames = [] }
      if (talking) { talking = false; onPause() }
      before.push(data); if (before.length > 3) before.shift()
      return
    }
    talking = true
    for (const x of [...before.splice(0), data]) encode(x)
  }
  function encode (data) {
    const a = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: FRAME, numberOfChannels: 1, timestamp: time, data })
    time += 20000
    encoder.encode(a); a.close()
  }
  source.connect(node)
  return () => { closed = true; source.disconnect(); node.disconnect(); node.port.close(); if (encoder.state !== 'closed') encoder.close() }
}

export class Receiver {
  constructor () {
    const c = context()
    this.gain = c.createGain(); this.gain.gain.value = 0; this.gain.connect(c.destination)
    this.next = 0; this.time = 0; this.seq = -1; this.heard = 0
    this.got = 0; this.lost = 0; this.gap = 0 // voice quality, shown in Details
    this.make()
  }
  make () {
    this.decoder = new AudioDecoder({ output: a => this.play(a), error: () => {} })
    this.decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 })
  }
  // Each packet repeats the one before it. old = how many of its frames are that repeat.
  push (seq, frames, old) {
    if (seq <= this.seq) return // the same packet from the second relay, or too late
    const missed = this.seq < 0 ? 0 : seq - this.seq - 1
    this.got++; if (missed) this.lost += old ? missed - 1 : missed
    this.first = !old // first packet after a pause
    if (!missed || this.seq < 0) frames = frames.slice(old)
    this.seq = seq
    if (this.decoder.state === 'closed') this.make()
    for (const data of frames) { this.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: this.time, data })); this.time += 20000 }
    this.heard = Date.now()
  }
  play (a) {
    const c = context(), n = a.numberOfFrames, buf = c.createBuffer(1, n, a.sampleRate)
    a.copyTo(buf.getChannelData(0), { planeIndex: 0, format: 'f32-planar' }); a.close()
    if (c.state !== 'running') return
    if (!this.first && this.next && this.next < c.currentTime) this.gap = Math.max(this.gap, c.currentTime - this.next)
    this.first = false
    // Hold a little sound back to cover uneven delivery. Drop some if it ever piles up.
    if (this.next < c.currentTime + 0.02) this.next = c.currentTime + 0.2
    if (this.next > c.currentTime + 0.7) return
    const s = c.createBufferSource(); s.buffer = buf; s.connect(this.gain); s.start(this.next)
    this.next += buf.duration
  }
  close () { if (this.decoder.state !== 'closed') this.decoder.close(); this.gain.disconnect() }
  quality () { return 'lost ' + (100 * this.lost / Math.max(1, this.got + this.lost)).toFixed(1) + '%, longest gap ' + Math.round(this.gap * 1000) + ' ms' }
  // Follows a new volume in about 0.2 seconds, without a click. Mute is instant.
  volume (v, now) { this.gain.gain.setTargetAtTime(v, context().currentTime, now ? 0.02 : 0.07) }
}
