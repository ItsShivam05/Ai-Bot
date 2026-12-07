import { useSyncExternalStore } from 'react'

/** How she looks and how the 3D stage behaves. Stored per-user in localStorage (cosmetic, nothing sensitive). */

export const THEMES = {
  forest: { label: 'Forest', rim: 0x8de0b0, css: 'radial-gradient(circle at 50% 28%, #2f4a3c 0%, #1a2b24 55%, #101a16 100%)' },
  dusk: { label: 'Dusk', rim: 0xb7a6ff, css: 'radial-gradient(circle at 50% 28%, #4a3a63 0%, #261f3a 55%, #14111f 100%)' },
  dawn: { label: 'Dawn', rim: 0xffc7a8, css: 'radial-gradient(circle at 50% 28%, #f3d9c4 0%, #d8a9a0 55%, #8f6f7c 100%)' },
  mist: { label: 'Mist', rim: 0xcfe8e0, css: 'radial-gradient(circle at 50% 28%, #dfe9e4 0%, #aebfb8 55%, #6f827b 100%)' },
  night: { label: 'Night', rim: 0x7aa7ff, css: 'radial-gradient(circle at 50% 28%, #1c2a3f 0%, #0e1624 60%, #070b13 100%)' }
} as const
export type ThemeId = keyof typeof THEMES

export const LIGHTING = {
  soft: { label: 'Soft day', sky: 0xf4f7ff, ground: 0x7b8f7a, hemi: 1.15, key: 0xfff4e6, keyI: 1.9, rim: 0xbfd8ff, rimI: 0.9 },
  golden: { label: 'Golden hour', sky: 0xfff1de, ground: 0x7a6a55, hemi: 1.05, key: 0xffdcae, keyI: 2.0, rim: 0xffb48a, rimI: 0.9 },
  moon: { label: 'Moonlit', sky: 0x9fb4ff, ground: 0x28324a, hemi: 0.8, key: 0xb9c8ff, keyI: 1.5, rim: 0x7a8cff, rimI: 1.3 }
} as const
export type LightingId = keyof typeof LIGHTING

export interface Look {
  /** Target hue in degrees (0-360), or null for the model's original colour. */
  hairHue: number | null
  outfitHue: number | null
  eyeHue: number | null
  theme: ThemeId
  lighting: LightingId
  autoRotate: boolean
  pedestal: boolean
  aura: boolean
  framing: 'full' | 'bust'
  /** What a left-button drag does: turn her around, or move her around the stage. Right-drag always moves. */
  dragMode: 'rotate' | 'move'
  /** Bumped to put her back in the centre. */
  recenter: number
}

export const DEFAULT_LOOK: Look = {
  hairHue: null,
  outfitHue: null,
  eyeHue: null,
  theme: 'forest',
  lighting: 'soft',
  autoRotate: false,
  pedestal: true,
  aura: true,
  framing: 'full',
  dragMode: 'rotate',
  recenter: 0
}

const KEY = 'saathi.look.v1'

function read(): Look {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Look>
      const look = { ...DEFAULT_LOOK, ...saved }
      if (!(look.theme in THEMES)) look.theme = DEFAULT_LOOK.theme
      if (!(look.lighting in LIGHTING)) look.lighting = DEFAULT_LOOK.lighting
      return look
    }
  } catch {
    /* storage can be unavailable: fall back to defaults */
  }
  return { ...DEFAULT_LOOK }
}

let current: Look = read()
const listeners = new Set<() => void>()

export const getLook = (): Look => current

export function setLook(patch: Partial<Look>): void {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l())
}

export function resetLook(): void {
  setLook({ ...DEFAULT_LOOK, recenter: current.recenter + 1 })
}

export const recenter = (): void => setLook({ recenter: current.recenter + 1 })

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useLook(): Look {
  return useSyncExternalStore(subscribe, getLook)
}
