// Each player gets fresh keys for every match. Their tag is a fingerprint of the signing key,
// so nobody can send messages or voice in someone else's name.
import { enc, hash, hex } from './link.js'

const SIGN = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' }, DH = { name: 'ECDH', namedCurve: 'P-256' }
const S = crypto.subtle
export const b64 = b => btoa(String.fromCharCode(...b))
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))
export const join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o }
const tagOf = async raw => hex(new Uint8Array(await S.digest('SHA-256', raw))).slice(0, 16)

export async function identity () {
  const sign = await S.generateKey(SIGN, false, ['sign', 'verify']), dh = await S.generateKey(DH, false, ['deriveKey'])
  const signPub = new Uint8Array(await S.exportKey('raw', sign.publicKey)), dhPub = new Uint8Array(await S.exportKey('raw', dh.publicKey))
  return {
    tag: await tagOf(signPub), signPub: b64(signPub), dhPub: b64(dhPub),
    sign: async data => new Uint8Array(await S.sign(SIG, sign.privateKey, data)),
    // A secret only the two of us can compute.
    pairKey: async pub => S.deriveKey({ name: 'ECDH', public: await S.importKey('raw', unb64(pub), DH, false, []) }, dh.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  }
}
export async function openIdentity (tag, signPub) {
  const raw = unb64(signPub)
  if (await tagOf(raw) !== tag) throw new Error('tag does not belong to this key')
  const key = await S.importKey('raw', raw, SIGN, false, ['verify'])
  return (sig, data) => S.verify(SIG, key, sig, data)
}
export const roomKey = async code => S.importKey('raw', await hash('proxlock4-key|' + code), 'AES-GCM', false, ['encrypt', 'decrypt'])
export async function seal (key, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return join(iv, new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, key, data)))
}
export const unseal = async (key, d) => new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12) }, key, d.slice(12)))
export async function voiceKey (raw) { return S.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']) }
export const text = s => enc.encode(s)
