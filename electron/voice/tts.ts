import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { VoiceStyle } from '../../shared/constants'
import { piperExe, piperVoiceFile } from './installer'
import type { VoicePaths } from './paths'
import type { TranslitMode } from './transliterate'


export class TtsError extends Error {
  constructor(
    readonly provider: string,
    readonly kind: 'not_installed' | 'auth' | 'rate_limited' | 'failed',
    message: string
  ) {
    super(message)
  }
}

export interface TtsProvider {
  id: 'gemini' | 'sarvam' | 'piper'
  /** Which script this engine wants (see transliterate.ts). */
  textMode: TranslitMode
  isConfigured(): boolean | Promise<boolean>
  /** Returns a WAV file. */
  synthesize(text: string, style: VoiceStyle): Promise<Buffer>
}

/** Voice style -> delivery. pace: 1 = normal. */
export const STYLE: Record<VoiceStyle, { pace: number; pitch: number; loudness: number }> = {
  neutral: { pace: 1.0, pitch: 0, loudness: 1.0 },
  happy: { pace: 1.05, pitch: 0.05, loudness: 1.05 },
  soft: { pace: 0.92, pitch: -0.05, loudness: 0.85 },
  excited: { pace: 1.15, pitch: 0.1, loudness: 1.15 },
  sad: { pace: 0.9, pitch: -0.1, loudness: 0.9 }
}

export class SarvamTtsProvider implements TtsProvider {
  readonly id = 'sarvam' as const
  readonly textMode = 'mixed' as const

  constructor(
    private readonly getKey: () => Promise<string | null>,
    private readonly getSpeaker: () => string
  ) {}

  async isConfigured(): Promise<boolean> {
    return Boolean(await this.getKey())
  }

  async synthesize(text: string, style: VoiceStyle): Promise<Buffer> {
    const key = await this.getKey()
    if (!key) throw new TtsError(this.id, 'auth', 'No Sarvam API key')
    const s = STYLE[style]
    let res: Response
    try {
      res = await fetch('https://api.sarvam.ai/text-to-speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-subscription-key': key },
        body: JSON.stringify({
          text: text.slice(0, 2500),
          language_code: 'hi-IN',
          model: 'bulbul:v3',
          speaker: this.getSpeaker(),
          pace: s.pace,
          pitch: s.pitch,
          loudness: s.loudness,
          speech_sample_rate: 24000
        }),
        signal: AbortSignal.timeout(30_000)
      })
    } catch {
      throw new TtsError(this.id, 'failed', 'Sarvam is not reachable')
    }
    if (res.status === 401 || res.status === 403) throw new TtsError(this.id, 'auth', 'Sarvam key rejected')
    if (res.status === 429) throw new TtsError(this.id, 'rate_limited', 'Sarvam rate limit')
    if (!res.ok) throw new TtsError(this.id, 'failed', `Sarvam TTS HTTP ${res.status}`)
    const b64 = ((await res.json()) as { audios?: string[] }).audios?.[0]
    if (!b64) throw new TtsError(this.id, 'failed', 'Sarvam returned no audio')
    return Buffer.from(b64, 'base64')
  }
}

/** How each voice style should sound; Gemini takes this as a natural-language direction. */
const GEMINI_STYLE: Record<VoiceStyle, string> = {
  neutral: 'warm, calm and friendly, relaxed and natural, like a close friend chatting',
  happy: 'bright and cheerful, smiling while speaking',
  soft: 'soft, gentle and reassuring, close to the mic',
  excited: 'upbeat and energetic, a little faster',
  sad: 'gentle, caring and a little sad, slow and soft'
}

/** Google Gemini speech (free tier with an AI Studio key). Returns a 24 kHz mono WAV. */
export class GeminiTtsProvider implements TtsProvider {
  readonly id = 'gemini' as const
  readonly textMode = 'mixed' as const

  constructor(
    private readonly getKey: () => Promise<string | null>,
    private readonly getVoice: () => string
  ) {}

  async isConfigured(): Promise<boolean> {
    return Boolean(await this.getKey())
  }

  async synthesize(text: string, style: VoiceStyle): Promise<Buffer> {
    const key = await this.getKey()
    if (!key) throw new TtsError(this.id, 'auth', 'No Gemini API key')
    let res: Response
    try {
      res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          model: 'gemini-3.8-flash-tts',
          input: [{ type: 'user_input', content: [{ type: 'text', text: text.slice(0, 1500), annotations: [{ type: 'speech_metadata', style: GEMINI_STYLE[style] }] }] }],
          response_format: { type: 'audio', mime_type: 'audio/wav' },
          generation_config: { speech_config: [{ voice: this.getVoice() }] }
        }),
        signal: AbortSignal.timeout(30_000)
      })
    } catch {
      throw new TtsError(this.id, 'failed', 'Gemini is not reachable')
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new TtsError(this.id, 'auth', `Gemini rejected the request (${res.status})`)
    if (res.status === 429) throw new TtsError(this.id, 'rate_limited', 'Gemini free limit reached')
    if (!res.ok) throw new TtsError(this.id, 'failed', `Gemini TTS HTTP ${res.status}`)
    const body = (await res.json()) as { steps?: { type?: string; content?: { type?: string; data?: string }[] }[] }
    const audio = (body.steps ?? [])
      .filter((s) => s.type === 'model_output')
      .flatMap((s) => s.content ?? [])
      .filter((c) => c.type === 'audio' && c.data)
      .pop()
    if (!audio?.data) throw new TtsError(this.id, 'failed', 'Gemini returned no audio')
    return Buffer.from(audio.data, 'base64')
  }
}

/** ~+8% pitch (about 1.3 semitones): lighter, more feminine without the chipmunk effect. */
export const PITCH_UP = 1.08

/** Rewrites the sample rate in a PCM WAV header so it plays `factor` times faster (= higher pitch). */
export function raisePitch(wav: Buffer, factor: number): Buffer {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF') return wav
  const out = Buffer.from(wav)
  const rate = Math.round(out.readUInt32LE(24) * factor)
  out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(Math.round(out.readUInt32LE(28) * factor), 28)
  return out
}

/** Free offline fallback. Piper runs on CPU; one synthesis at a time. */
export class PiperTtsProvider implements TtsProvider {
  readonly id = 'piper' as const
  readonly textMode = 'full' as const
  private busy: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly paths: VoicePaths,
    private readonly getVoice: () => string
  ) {}

  isConfigured(): boolean {
    return piperExe(this.paths) !== null && existsSync(piperVoiceFile(this.paths, this.getVoice()))
  }

  synthesize(text: string, style: VoiceStyle): Promise<Buffer> {
    const job = this.busy.then(() => this.run(text, style))
    this.busy = job.catch(() => undefined)
    return job
  }

  private run(text: string, style: VoiceStyle): Promise<Buffer> {
    const exe = piperExe(this.paths)
    const model = piperVoiceFile(this.paths, this.getVoice())
    if (!exe || !existsSync(model)) throw new TtsError(this.id, 'not_installed', 'Piper or its voice is not installed')
    mkdirSync(join(this.paths.root, 'tmp'), { recursive: true })
    const out = join(this.paths.root, 'tmp', `tts-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`)
    // Piper has no pitch control. Raising the WAV's declared sample rate by PITCH_UP raises pitch and speed
    // together, so the speed is pre-compensated with a longer length_scale: net effect = higher, more feminine voice.
    const lengthScale = ((PITCH_UP / STYLE[style].pace)).toFixed(2)

    return new Promise<Buffer>((resolve, reject) => {
      const child = spawn(exe, ['--model', model, '--output_file', out, '--length_scale', lengthScale, '--noise_scale', '0.5', '--noise_w', '0.6', '--sentence_silence', '0.15'], { cwd: join(exe, '..'), windowsHide: true })
      const timer = setTimeout(() => child.kill(), 40_000)
      let stderr = ''
      child.stderr.on('data', (d: Buffer) => (stderr += d.toString()))
      child.on('error', (e) => reject(new TtsError(this.id, 'failed', `piper failed to start: ${e.message}`)))
      child.on('close', (code) => {
        clearTimeout(timer)
        try {
          if (code !== 0 || !existsSync(out)) return reject(new TtsError(this.id, 'failed', `piper exited ${code}: ${stderr.slice(-200)}`))
          resolve(raisePitch(readFileSync(out), PITCH_UP))
        } finally {
          rmSync(out, { force: true })
        }
      })
      child.stdin.end(text.replace(/\s+/g, ' ').trim() + '\n', 'utf8')
    })
  }
}

/** Tries engines in the user's order. Returns null if none can speak (renderer then uses the browser voice). */
export async function synthesizeWithFallback(
  providers: TtsProvider[],
  speakable: (p: TtsProvider) => Promise<string>,
  style: VoiceStyle
): Promise<{ wav: Buffer; provider: string } | null> {
  for (const p of providers) {
    if (!(await p.isConfigured())) continue
    try {
      const text = await speakable(p)
      if (!text) continue
      return { wav: await p.synthesize(text, style), provider: p.id }
    } catch {
      /* try the next engine */
    }
  }
  return null
}
