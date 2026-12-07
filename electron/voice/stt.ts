import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { whisperExe, whisperModel } from './installer'
import type { VoicePaths } from './paths'

const run = promisify(execFile)

export class SttError extends Error {
  constructor(
    readonly provider: string,
    readonly kind: 'not_installed' | 'auth' | 'rate_limited' | 'failed' | 'no_speech',
    message: string
  ) {
    super(message)
  }
}

export interface SttProvider {
  id: 'whisper' | 'sarvam'
  isConfigured(): boolean | Promise<boolean>
  /** wav = 16 kHz mono PCM WAV. Returns text, or throws SttError. */
  transcribe(wav: Buffer): Promise<string>
}

/** Strip whisper's non-speech markers: [BLANK_AUDIO], (music), *sigh*, ♪ ... */
export function cleanWhisperText(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Biases whisper toward Roman-script Hinglish instead of Devanagari. */
const HINGLISH_PROMPT = 'Hinglish baatcheet: kya haal hai yaar, main theek hoon. Aaj office mein kaam bahut tha, kal interview hai.'

/** Local whisper.cpp. Runs one transcription at a time. */
export class WhisperProvider implements SttProvider {
  readonly id = 'whisper' as const
  private busy: Promise<unknown> = Promise.resolve()

  constructor(private readonly paths: VoicePaths) {}

  isConfigured(): boolean {
    return whisperExe(this.paths) !== null && existsSync(whisperModel(this.paths))
  }

  transcribe(wav: Buffer): Promise<string> {
    const job = this.busy.then(() => this.run(wav))
    this.busy = job.catch(() => undefined)
    return job
  }

  private async run(wav: Buffer): Promise<string> {
    const exe = whisperExe(this.paths)
    if (!exe || !existsSync(whisperModel(this.paths))) throw new SttError(this.id, 'not_installed', 'whisper.cpp or its model is not installed')
    mkdirSync(join(this.paths.root, 'tmp'), { recursive: true })
    const file = join(this.paths.root, 'tmp', `rec-${Date.now()}.wav`)
    writeFileSync(file, wav)
    try {
      const { stdout } = await run(
        exe,
        ['-m', whisperModel(this.paths), '-f', file, '-l', 'auto', '-nt', '-np', '-t', String(Math.min(8, cpus().length)), '--prompt', HINGLISH_PROMPT],
        { windowsHide: true, timeout: 60_000, maxBuffer: 4_000_000, cwd: join(exe, '..') }
      )
      const text = cleanWhisperText(stdout)
      if (!text) throw new SttError(this.id, 'no_speech', 'No speech detected')
      return text
    } catch (e) {
      if (e instanceof SttError) throw e
      throw new SttError(this.id, 'failed', `whisper failed: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`)
    } finally {
      rmSync(file, { force: true })
    }
  }
}

/** Optional cloud STT (bring-your-own key). `translit` mode returns Roman-script text, ideal for Hinglish. */
export class SarvamSttProvider implements SttProvider {
  readonly id = 'sarvam' as const
  constructor(private readonly getKey: () => Promise<string | null>) {}

  async isConfigured(): Promise<boolean> {
    return Boolean(await this.getKey())
  }

  async transcribe(wav: Buffer): Promise<string> {
    const key = await this.getKey()
    if (!key) throw new SttError(this.id, 'auth', 'No Sarvam API key')
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav')
    form.append('model', 'saaras:v4')
    form.append('mode', 'translit')
    form.append('language_code', 'unknown')

    let res: Response
    try {
      res = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: { 'api-subscription-key': key },
        body: form,
        signal: AbortSignal.timeout(30_000)
      })
    } catch {
      throw new SttError(this.id, 'failed', 'Sarvam is not reachable')
    }
    if (res.status === 401 || res.status === 403) throw new SttError(this.id, 'auth', 'Sarvam key rejected')
    if (res.status === 429) throw new SttError(this.id, 'rate_limited', 'Sarvam rate limit')
    if (!res.ok) throw new SttError(this.id, 'failed', `Sarvam STT HTTP ${res.status}`)
    const text = ((await res.json()) as { transcript?: string }).transcript?.trim()
    if (!text) throw new SttError(this.id, 'no_speech', 'No speech detected')
    return text
  }
}

/** Tries providers in the user's order. */
export async function transcribeWithFallback(providers: SttProvider[], wav: Buffer): Promise<{ text: string; provider: string }> {
  let last: SttError | null = null
  for (const p of providers) {
    if (!(await p.isConfigured())) continue
    try {
      return { text: await p.transcribe(wav), provider: p.id }
    } catch (e) {
      last = e instanceof SttError ? e : new SttError(p.id, 'failed', String(e))
      if (last.kind === 'no_speech') throw last // another engine won't hear what wasn't there
    }
  }
  throw last ?? new SttError('none', 'not_installed', 'No speech-to-text engine is set up')
}
