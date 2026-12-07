/** PCM16 <-> WAV helpers. Everything the speech engines get is 16 kHz mono. */

export function pcm16ToWav(pcm: Int16Array, sampleRate: number): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16) // fmt chunk size
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28) // byte rate
  header.writeUInt16LE(2, 32) // block align
  header.writeUInt16LE(16, 34) // bits per sample
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

/** Linear resample (only used if the renderer could not capture at 16 kHz). */
export function resampleLinear(pcm: Int16Array, from: number, to: number): Int16Array {
  if (from === to || pcm.length === 0) return pcm
  const n = Math.max(1, Math.round((pcm.length * to) / from))
  const out = new Int16Array(n)
  const ratio = (pcm.length - 1) / Math.max(1, n - 1)
  for (let i = 0; i < n; i++) {
    const pos = i * ratio
    const i0 = Math.floor(pos)
    const frac = pos - i0
    out[i] = Math.round((pcm[i0] ?? 0) * (1 - frac) + (pcm[Math.min(i0 + 1, pcm.length - 1)] ?? 0) * frac)
  }
  return out
}

/** RMS level 0..1. Used to skip near-silent clips (whisper hallucinates on silence). */
export function rms(pcm: Int16Array): number {
  if (!pcm.length) return 0
  let sum = 0
  for (const v of pcm) sum += (v / 32768) ** 2
  return Math.sqrt(sum / pcm.length)
}
