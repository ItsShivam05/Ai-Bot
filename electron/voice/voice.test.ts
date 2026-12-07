import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findFile, piperVoiceUrls } from './installer'
import { SarvamSttProvider, SttError, cleanWhisperText, transcribeWithFallback, type SttProvider } from './stt'
import { SarvamTtsProvider, synthesizeWithFallback, type TtsProvider } from './tts'
import { Transliterator, stripEmoji } from './transliterate'
import { pcm16ToWav, resampleLinear, rms } from './wav'
import { AmplitudeLipSync } from '../../src/avatar/lipsync'

afterEach(() => vi.unstubAllGlobals())

describe('wav helpers', () => {
  it('writes a valid 16 kHz mono PCM header', () => {
    const wav = pcm16ToWav(Int16Array.from([1, -1, 2]), 16000)
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF')
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE')
    expect(wav.readUInt32LE(24)).toBe(16000)
    expect(wav.readUInt16LE(22)).toBe(1)
    expect(wav.readUInt32LE(40)).toBe(6)
    expect(wav.length).toBe(44 + 6)
  })
  it('resamples to the requested length and is a no-op at the same rate', () => {
    const pcm = Int16Array.from({ length: 480 }, (_, i) => i)
    expect(resampleLinear(pcm, 48000, 16000)).toHaveLength(160)
    expect(resampleLinear(pcm, 16000, 16000)).toBe(pcm)
  })
  it('measures loudness', () => {
    expect(rms(new Int16Array(100))).toBe(0)
    expect(rms(Int16Array.from([32767, -32767]))).toBeGreaterThan(0.99)
  })
})

describe('cleanWhisperText', () => {
  it('strips non-speech markers', () => {
    expect(cleanWhisperText(' [BLANK_AUDIO] ')).toBe('')
    expect(cleanWhisperText('kya haal hai (music) yaar ♪')).toBe('kya haal hai yaar')
  })
})

const stt = (id: SttProvider['id'], result: string | SttError, configured = true): SttProvider => ({
  id,
  isConfigured: () => configured,
  transcribe: async () => {
    if (result instanceof Error) throw result
    return result
  }
})

describe('STT fallback', () => {
  it('uses the first working engine', async () => {
    expect((await transcribeWithFallback([stt('whisper', 'hello'), stt('sarvam', 'x')], Buffer.alloc(0))).provider).toBe('whisper')
  })
  it('skips unconfigured engines and falls through failures', async () => {
    const r = await transcribeWithFallback([stt('sarvam', 'x', false), stt('whisper', new SttError('whisper', 'failed', 'boom')), stt('sarvam', 'ok')], Buffer.alloc(0))
    expect(r).toEqual({ text: 'ok', provider: 'sarvam' })
  })
  it('stops on no_speech and reports when nothing is set up', async () => {
    await expect(transcribeWithFallback([stt('whisper', new SttError('whisper', 'no_speech', 'x')), stt('sarvam', 'late')], Buffer.alloc(0))).rejects.toMatchObject({ kind: 'no_speech' })
    await expect(transcribeWithFallback([], Buffer.alloc(0))).rejects.toMatchObject({ kind: 'not_installed' })
  })
})

const tts = (id: TtsProvider['id'], ok: boolean, configured = true): TtsProvider => ({
  id,
  textMode: id === 'sarvam' ? 'mixed' : 'full',
  isConfigured: () => configured,
  synthesize: async () => {
    if (!ok) throw new Error('fail')
    return Buffer.from(id)
  }
})

describe('TTS fallback', () => {
  const speak = async (p: TtsProvider): Promise<string> => `text for ${p.id}`
  it('falls from a failing engine to the next one', async () => {
    expect((await synthesizeWithFallback([tts('sarvam', false), tts('piper', true)], speak, 'neutral'))?.provider).toBe('piper')
  })
  it('returns null when nothing can speak (renderer uses the browser voice)', async () => {
    expect(await synthesizeWithFallback([tts('sarvam', true, false), tts('piper', false)], speak, 'neutral')).toBeNull()
  })
})

describe('Sarvam providers (mocked fetch)', () => {
  it('TTS sends the key header and decodes base64 audio', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ audios: [Buffer.from('WAVDATA').toString('base64')] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const out = await new SarvamTtsProvider(async () => 'KEY', () => 'priya').synthesize('नमस्ते', 'happy')
    expect(out.toString()).toBe('WAVDATA')
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect((init.headers as Record<string, string>)['api-subscription-key']).toBe('KEY')
  })
  it('TTS and STT map auth failures and require a key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 403 })))
    await expect(new SarvamTtsProvider(async () => 'K', () => 'priya').synthesize('hi', 'neutral')).rejects.toMatchObject({ kind: 'auth' })
    await expect(new SarvamSttProvider(async () => 'K').transcribe(Buffer.alloc(4))).rejects.toMatchObject({ kind: 'auth' })
    expect(await new SarvamSttProvider(async () => null).isConfigured()).toBe(false)
  })
  it('STT returns the transcript and flags empty ones as no_speech', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ transcript: ' kya haal hai ' }), { status: 200 })))
    expect(await new SarvamSttProvider(async () => 'K').transcribe(Buffer.alloc(4))).toBe('kya haal hai')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ transcript: '' }), { status: 200 })))
    await expect(new SarvamSttProvider(async () => 'K').transcribe(Buffer.alloc(4))).rejects.toMatchObject({ kind: 'no_speech' })
  })
})

describe('Transliterator', () => {
  const reply = (text: string) => async () => ({ text: JSON.stringify({ text }), provider: 'x', model: 'm' })
  it('converts once and caches', async () => {
    const chat = vi.fn(reply('तुम कैसे हो'))
    const t = new Transliterator(chat)
    expect(await t.convert('tum kaise ho 😊', 'full')).toBe('तुम कैसे हो')
    await t.convert('tum kaise ho 😊', 'full')
    expect(chat).toHaveBeenCalledTimes(1)
  })
  it('falls back to the original text when the LLM fails, and skips pure-Devanagari', async () => {
    const failing = vi.fn(async () => {
      throw new Error('down')
    })
    expect(await new Transliterator(failing).convert('hello yaar', 'mixed')).toBe('hello yaar')
    const t = new Transliterator(failing)
    expect(await t.convert('नमस्ते', 'full')).toBe('नमस्ते')
    expect(failing).toHaveBeenCalledTimes(1)
  })
  it('strips emoji', () => {
    expect(stripEmoji('hi 😊 there')).not.toMatch(/😊/u)
  })
})

describe('installer helpers', () => {
  it('builds Piper voice URLs and rejects bad names', () => {
    expect(piperVoiceUrls('hi_IN-priyamvada-medium').onnx).toMatch(/hi\/hi_IN\/priyamvada\/medium\/hi_IN-priyamvada-medium\.onnx$/)
    expect(() => piperVoiceUrls('../evil')).toThrow()
  })
  it('finds a file in nested directories, case-insensitively', () => {
    const dir = mkdtempSync(join(tmpdir(), 'saathi-find-'))
    try {
      mkdirSync(join(dir, 'a', 'b'), { recursive: true })
      writeFileSync(join(dir, 'a', 'b', 'Whisper-CLI.exe'), '')
      expect(findFile(dir, 'whisper-cli.exe')).toMatch(/Whisper-CLI\.exe$/)
      expect(findFile(dir, 'nope.exe')).toBeNull()
      expect(findFile(join(dir, 'missing'), 'x')).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('AmplitudeLipSync', () => {
  it('opens fast, releases slower, and ignores quiet noise', () => {
    let level = 0.5
    const lip = new AmplitudeLipSync(() => level)
    const open = lip.update(1 / 60).aa ?? 0
    expect(open).toBeGreaterThan(0.2)
    for (let i = 0; i < 30; i++) lip.update(1 / 60)
    const full = lip.update(1 / 60).aa ?? 0
    expect(full).toBeLessThanOrEqual(1)
    level = 0
    const after = lip.update(1 / 60).aa ?? 0
    expect(after).toBeGreaterThan(0) // not instantly shut
    expect(after).toBeLessThan(full)
    for (let i = 0; i < 60; i++) lip.update(1 / 60)
    expect(lip.update(1 / 60).aa).toBe(0)
    level = 0.01 // room noise
    expect(new AmplitudeLipSync(() => 0.01).update(0.1).aa).toBe(0)
  })
})

import { PITCH_UP, raisePitch } from './tts'
describe('raisePitch', () => {
  it('raises the declared sample rate and leaves audio data alone', () => {
    const wav = pcm16ToWav(Int16Array.from([1, 2, 3]), 22050)
    const out = raisePitch(wav, PITCH_UP)
    expect(out.readUInt32LE(24)).toBe(Math.round(22050 * PITCH_UP))
    expect(out.subarray(44).equals(wav.subarray(44))).toBe(true)
    expect(raisePitch(Buffer.from('nope'), 2).toString()).toBe('nope')
  })
})

import { GeminiTtsProvider } from './tts'
describe('GeminiTtsProvider (mocked fetch)', () => {
  it('sends key, voice and style, and returns the last audio part', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.from('WAV1').toString('base64') }] }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const out = await new GeminiTtsProvider(async () => 'K', () => 'Leda').synthesize('hello', 'soft')
    expect(out.toString()).toBe('WAV1')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('/interactions')
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('K')
    expect(String(init.body)).toContain('"voice":"Leda"')
  })
  it('maps rate limits and missing audio to errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 429 })))
    await expect(new GeminiTtsProvider(async () => 'K', () => 'Leda').synthesize('hi', 'neutral')).rejects.toMatchObject({ kind: 'rate_limited' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ steps: [] }), { status: 200 })))
    await expect(new GeminiTtsProvider(async () => 'K', () => 'Leda').synthesize('hi', 'neutral')).rejects.toMatchObject({ kind: 'failed' })
    expect(await new GeminiTtsProvider(async () => null, () => 'Leda').isConfigured()).toBe(false)
  })
})
