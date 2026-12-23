// Small Opus packets, sent only while you speak.
const RATE = 48000, FRAME = 960, PACK = 3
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

// onPacket(frames) gets up to 60 ms of voice. active() says whether anyone needs it.
export async function sender (stream, active, onPacket) {
  const c = context(), url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  try { await c.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
  let frames = [], quiet = 0, time = 0, floor = 0.002, closed = false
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
    // Follow the background noise, so a constant hum doesn't count as talking.
    floor = level < floor ? level * 0.2 + floor * 0.8 : Math.min(0.02, floor * 1.002 + 1e-6)
    quiet = level > Math.max(0.004, floor * 2.5) ? 0 : quiet + 1
    if (!active() || quiet > 25) { if (frames.length) { onPacket(frames); frames = [] } return }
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
    this.make()
  }
  make () {
    this.decoder = new AudioDecoder({ output: a => this.play(a), error: () => {} })
    this.decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 })
  }
  push (seq, frames) {
    if (seq <= this.seq) return // repeated or too late
    this.seq = seq
    if (this.decoder.state === 'closed') this.make()
    for (const data of frames) { this.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: this.time, data })); this.time += 20000 }
    this.heard = Date.now()
  }
  play (a) {
    const c = context(), n = a.numberOfFrames, buf = c.createBuffer(1, n, a.sampleRate)
    a.copyTo(buf.getChannelData(0), { planeIndex: 0, format: 'f32-planar' }); a.close()
    if (c.state !== 'running') return
    // Hold a little sound back to cover uneven delivery. Drop some if it ever piles up.
    if (this.next < c.currentTime + 0.02) this.next = c.currentTime + 0.16
    if (this.next > c.currentTime + 0.7) return
    const s = c.createBufferSource(); s.buffer = buf; s.connect(this.gain); s.start(this.next)
    this.next += buf.duration
  }
  close () { if (this.decoder.state !== 'closed') this.decoder.close(); this.gain.disconnect() }
  // Glides between steps, because distances arrive a few times a second.
  volume (v) { this.gain.gain.setTargetAtTime(v, context().currentTime, 0.12) }
}
