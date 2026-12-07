/** Mouth shapes a driver may set (VRM expression names). Amplitude lip sync only needs "aa". */
export type Visemes = Partial<Record<'aa' | 'ih' | 'ou' | 'ee' | 'oh', number>>

/**
 * Hook for swapping in a viseme-based lip sync later (e.g. phoneme timings -> ih/ou/ee/oh):
 * implement this interface and pass it to VrmAvatar.setLipSync().
 */
export interface LipSyncDriver {
  update(dt: number): Visemes
}

/**
 * Amplitude -> mouth-open. Fast attack, slower release, small dead zone so room noise
 * and quiet tails do not make her mouth flutter.
 */
export class AmplitudeLipSync implements LipSyncDriver {
  private smoothed = 0

  constructor(
    private readonly level: () => number,
    private readonly gain = 3.2
  ) {}

  update(dt: number): Visemes {
    const raw = this.level() * this.gain
    const target = raw < 0.06 ? 0 : Math.min(1, raw)
    const rate = target > this.smoothed ? 32 : 14
    this.smoothed += (target - this.smoothed) * (1 - Math.exp(-rate * dt))
    return { aa: this.smoothed < 0.02 ? 0 : this.smoothed * 0.9 }
  }
}
