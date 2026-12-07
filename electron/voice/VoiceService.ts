import type { VoiceStyle } from '../../shared/constants'
import type { SpeakResult, TranscribeResult, VoiceSettings } from '../../shared/types'
import type { ChatRequest, ChatResponse } from '../llm/provider'
import { rms, pcm16ToWav, resampleLinear } from './wav'
import { SarvamSttProvider, SttError, WhisperProvider, transcribeWithFallback, type SttProvider } from './stt'
import { GeminiTtsProvider, PiperTtsProvider, SarvamTtsProvider, synthesizeWithFallback, type TtsProvider } from './tts'
import { Transliterator } from './transliterate'
import type { VoicePaths } from './paths'

export interface VoiceDeps {
  paths: VoicePaths
  getSettings: () => VoiceSettings
  getSarvamKey: () => Promise<string | null>
  getGeminiKey: () => Promise<string | null>
  /** LLM access for the Roman -> Devanagari step. */
  chat: (req: ChatRequest) => Promise<ChatResponse>
}

const TARGET_RATE = 16000
const MIN_SAMPLES = TARGET_RATE * 0.4 // ignore taps shorter than 0.4 s
const SILENCE_RMS = 0.004

/** Friendly Hinglish text for every STT failure. */
const sttMessage = (e: SttError): string => {
  switch (e.kind) {
    case 'no_speech': return 'Kuch sunai nahi diya, ek baar phir bolo? 🎤'
    case 'not_installed': return 'Voice engine install nahi hai. ⚙ Settings → Voice mein download karo.'
    case 'auth': return 'Sarvam ki key galat lag rahi hai. Settings → Voice mein dobara daalo.'
    case 'rate_limited': return 'Sarvam ne thodi der ke liye rok diya, ek minute baad try karo.'
    default: return 'Awaaz samajh nahi paayi, dobara try karo.'
  }
}

export class VoiceService {
  private readonly transliterator: Transliterator

  constructor(private readonly deps: VoiceDeps) {
    this.transliterator = new Transliterator(deps.chat)
  }

  private sttProviders(): SttProvider[] {
    const all: Record<SttProvider['id'], SttProvider> = {
      whisper: new WhisperProvider(this.deps.paths),
      sarvam: new SarvamSttProvider(this.deps.getSarvamKey)
    }
    return this.deps.getSettings().sttOrder.map((id) => all[id])
  }

  private ttsProviders(): TtsProvider[] {
    const s = this.deps.getSettings()
    const all: Record<TtsProvider['id'], TtsProvider> = {
      gemini: new GeminiTtsProvider(this.deps.getGeminiKey, () => s.geminiVoice),
      sarvam: new SarvamTtsProvider(this.deps.getSarvamKey, () => s.sarvamSpeaker),
      piper: new PiperTtsProvider(this.deps.paths, () => this.deps.getSettings().piperVoice)
    }
    return s.ttsOrder.map((id) => all[id])
  }

  async transcribe(pcmBytes: ArrayBuffer, sampleRate: number): Promise<TranscribeResult> {
    let pcm: Int16Array = new Int16Array(pcmBytes.slice(0, pcmBytes.byteLength - (pcmBytes.byteLength % 2)))
    if (sampleRate !== TARGET_RATE) pcm = resampleLinear(pcm, sampleRate, TARGET_RATE)
    if (pcm.length < MIN_SAMPLES || rms(pcm) < SILENCE_RMS) return { ok: false, message: sttMessage(new SttError('none', 'no_speech', '')) }
    try {
      const { text, provider } = await transcribeWithFallback(this.sttProviders(), pcm16ToWav(pcm, TARGET_RATE))
      return { ok: true, text, provider }
    } catch (e) {
      return { ok: false, message: sttMessage(e instanceof SttError ? e : new SttError('none', 'failed', String(e))) }
    }
  }

  async speak(text: string, style: VoiceStyle): Promise<SpeakResult> {
    const out = await synthesizeWithFallback(this.ttsProviders(), (p) => this.transliterator.convert(text, p.textMode), style)
    return out ? { audio: toArrayBuffer(out.wav), provider: out.provider } : { audio: null, provider: 'browser' }
  }
}

const toArrayBuffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
