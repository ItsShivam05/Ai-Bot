/**
 * Push-to-talk capture. The microphone is opened in start() and fully released in stop()/cancel():
 * tracks stopped, graph disconnected, AudioContext closed. Nothing ever records outside that window.
 */
export interface Recording {
  pcm: Int16Array
  sampleRate: number
  seconds: number
}

const TARGET_RATE = 16000
export const MAX_SECONDS = 30

export class PushToTalkRecorder {
  private stream: MediaStream | null = null
  private ctx: AudioContext | null = null
  private node: AudioWorkletNode | null = null
  private chunks: Float32Array[] = []
  private samples = 0
  /** Incremented on every start/stop so a slow start() can notice it was cancelled meanwhile. */
  private token = 0
  private limitTimer: number | undefined

  constructor(private readonly onLimit: () => void) {}

  get active(): boolean {
    return this.stream !== null
  }

  async start(): Promise<void> {
    const mine = ++this.token
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    })
    if (mine !== this.token) return stream.getTracks().forEach((t) => t.stop()) // released before the mic was ready

    // 16 kHz context: the browser resamples the mic for us, which is exactly what whisper.cpp wants.
    const ctx = new AudioContext({ sampleRate: TARGET_RATE })
    try {
      await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}pcm-worklet.js`)
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
      throw e
    }
    if (mine !== this.token) {
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
      return
    }

    this.stream = stream
    this.ctx = ctx
    this.chunks = []
    this.samples = 0
    const node = new AudioWorkletNode(ctx, 'pcm-capture')
    node.port.onmessage = (e: MessageEvent<Float32Array>): void => {
      this.chunks.push(e.data)
      this.samples += e.data.length
    }
    ctx.createMediaStreamSource(stream).connect(node) // not connected to the speakers: no echo
    this.node = node
    this.limitTimer = window.setTimeout(this.onLimit, MAX_SECONDS * 1000)
  }

  /** Stops, releases the microphone and returns what was captured (or null if nothing started). */
  stop(): Recording | null {
    this.token++
    const rate = this.ctx?.sampleRate ?? TARGET_RATE
    const was = this.stream !== null
    const all = new Float32Array(this.samples)
    let o = 0
    for (const c of this.chunks) {
      all.set(c, o)
      o += c.length
    }
    this.release()
    if (!was) return null
    const pcm = new Int16Array(all.length)
    for (let i = 0; i < all.length; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, all[i]!)) * 32767)
    return { pcm, sampleRate: rate, seconds: all.length / rate }
  }

  /** Stops and discards. */
  cancel(): void {
    this.token++
    this.release()
  }

  private release(): void {
    window.clearTimeout(this.limitTimer)
    this.node?.disconnect()
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close()
    this.node = null
    this.stream = null
    this.ctx = null
    this.chunks = []
    this.samples = 0
  }
}
