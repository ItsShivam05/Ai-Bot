import type { VoiceStyle } from '../../shared/constants'

/** Something that can be played once and tells you when it has finished. */
export interface Playable {
  play(): Promise<void>
}

/** Mouth openness is driven from this: real amplitude for engine audio, a synthetic wobble for the browser voice. */
export class SpeechPlayer {
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private buf: Uint8Array<ArrayBuffer> | null = null
  private source: AudioBufferSourceNode | null = null
  private browserSpeaking = false
  private stopCurrent: (() => void) | null = null

  private ensure(): { ctx: AudioContext; analyser: AnalyserNode } {
    if (!this.ctx || !this.analyser) {
      this.ctx = new AudioContext()
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 1024
      this.analyser.connect(this.ctx.destination)
      this.buf = new Uint8Array(new ArrayBuffer(this.analyser.fftSize))
    }
    return { ctx: this.ctx, analyser: this.analyser }
  }

  /** Current loudness 0..1 of whatever is being spoken (0 when silent). Read every frame by the lip sync. */
  level(): number {
    if (this.browserSpeaking) return 0.25 + 0.2 * Math.abs(Math.sin(performance.now() / 85))
    if (!this.source || !this.analyser || !this.buf) return 0
    this.analyser.getByteTimeDomainData(this.buf)
    let sum = 0
    for (const v of this.buf) sum += ((v - 128) / 128) ** 2
    return Math.sqrt(sum / this.buf.length)
  }

  /** Decode now, play later: lets the next message be ready while the previous one is still speaking. */
  async prepare(wav: ArrayBuffer): Promise<Playable> {
    const { ctx, analyser } = this.ensure()
    const audio = await ctx.decodeAudioData(wav.slice(0))
    return {
      play: () =>
        new Promise<void>((resolve) => {
          void ctx.resume()
          const src = ctx.createBufferSource()
          src.buffer = audio
          src.connect(analyser)
          this.source = src
          const done = (): void => {
            if (this.source === src) this.source = null
            this.stopCurrent = null
            resolve()
          }
          src.onended = done
          this.stopCurrent = () => {
            src.onended = null
            try {
              src.stop()
            } catch {
              /* already stopped */
            }
            done()
          }
          src.start()
        })
    }
  }

  /** Last resort when no engine could speak: the browser's own voice. */
  prepareBrowser(text: string, style: VoiceStyle): Playable {
    const pace: Record<VoiceStyle, number> = { neutral: 1, happy: 1.05, soft: 0.92, excited: 1.15, sad: 0.9 }
    return {
      play: () =>
        new Promise<void>((resolve) => {
          if (!('speechSynthesis' in window)) return resolve()
          const u = new SpeechSynthesisUtterance(text.replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, ''))
          const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('hi')) ?? speechSynthesis.getVoices().find((v) => v.lang === 'en-IN')
          if (voice) u.voice = voice
          u.lang = voice?.lang ?? 'hi-IN'
          u.rate = pace[style]
          const done = (): void => {
            this.browserSpeaking = false
            this.stopCurrent = null
            resolve()
          }
          u.onstart = () => (this.browserSpeaking = true)
          u.onend = done
          u.onerror = done
          this.stopCurrent = () => {
            speechSynthesis.cancel()
            done()
          }
          speechSynthesis.speak(u)
        })
    }
  }

  /** Barge-in: silence whatever is playing right now. */
  stop(): void {
    this.stopCurrent?.()
  }
}

export const speechPlayer = new SpeechPlayer()
