// Voice for the backup relay: small Opus packets, sent only while you speak.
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

// Where one player's voice comes out: volume, plus a direction for 3D voice. Only you hear this. Nothing is sent.
export class Output {
  constructor () {
    const c = context(), g = v => { const n = c.createGain(); n.gain.value = v; return n }
    this.backup = g(1); this.fast = g(0); this.level = g(0); this.flat = g(1); this.around = g(0)
    this.dull = c.createBiquadFilter(); this.dull.type = 'lowpass'; this.dull.frequency.value = 18000
    this.panner = new PannerNode(c, { panningModel: 'HRTF', distanceModel: 'linear', rolloffFactor: 0, positionX: 0, positionY: 0, positionZ: -1 })
    this.backup.connect(this.level); this.fast.connect(this.level)
    this.level.connect(this.flat).connect(c.destination)
    this.level.connect(this.dull).connect(this.panner).connect(this.around).connect(c.destination)
    this.source = null; this.angle = null; this.goal = null
  }
  // Chrome only passes a call's sound along while an element is also playing it, so the element is muted.
  stream (s) { if (this.source) this.source.disconnect(); this.source = context().createMediaStreamSource(s); this.source.connect(this.fast) }
  set (volume, useFast, angle = null) {
    const t = context().currentTime
    this.fast.gain.setTargetAtTime(useFast ? 1 : 0, t, 0.03); this.backup.gain.setTargetAtTime(useFast ? 0 : 1, t, 0.03)
    this.level.gain.setTargetAtTime(volume, t, 0.05)
    this.goal = angle
    this.flat.gain.setTargetAtTime(angle === null ? 1 : 0, t, 0.08); this.around.gain.setTargetAtTime(angle === null ? 0 : 1, t, 0.08)
  }
  // Called several times a second: glides the short way round instead of jumping.
  move () {
    if (this.goal === null) { this.angle = null; return }
    const d = this.angle === null ? 0 : ((this.goal - this.angle + 540) % 360) - 180
    this.angle = this.angle === null ? this.goal : (this.angle + d * 0.6 + 360) % 360
    const a = this.angle * Math.PI / 180, t = context().currentTime
    this.panner.positionX.setTargetAtTime(Math.sin(a), t, 0.04); this.panner.positionZ.setTargetAtTime(-Math.cos(a), t, 0.04)
    // A little duller from behind, which makes front and back easier to tell apart.
    this.dull.frequency.setTargetAtTime(18000 * Math.pow(0.22, Math.max(0, -Math.cos(a))), t, 0.05)
  }
  close () { if (this.source) this.source.disconnect(); this.level.disconnect(); this.flat.disconnect(); this.around.disconnect() }
}

export class Receiver {
  constructor (target) {
    this.target = target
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
    const s = c.createBufferSource(); s.buffer = buf; s.connect(this.target); s.start(this.next)
    this.next += buf.duration
  }
  close () { if (this.decoder.state !== 'closed') this.decoder.close() }
}
