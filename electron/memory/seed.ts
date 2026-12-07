import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import { MEMORY_KINDS, type MemoryStore } from './MemoryStore'
import { PROFILE_KEYS } from './profile'

/**
 * Personal seed: facts you give her up front (about-me.json). Imported on startup, only when the
 * file changes. Conversations keep adding memories on top; the seed never blocks that.
 */
const SeedSchema = z.object({
  profile: z.record(z.string(), z.string()).default({}),
  /** Short facts injected into EVERY prompt (keep to ~8 lines). */
  core: z.array(z.string().trim().min(3).max(200)).max(12).default([]),
  /** How she should treat him (always in the prompt). Keep to ~10 short rules. */
  guidance: z.array(z.string().trim().min(3).max(220)).max(12).default([]),
  /**
   * Everything else she should know; retrieved by relevance. A plain string, or an object to set
   * the layer (kind), importance and an as-of date for facts that go stale (ratings, CGPA...).
   */
  memories: z
    .array(
      z.union([
        z.string().trim().min(8).max(400),
        z.object({
          text: z.string().trim().min(8).max(400),
          kind: z.enum(MEMORY_KINDS).default('fact'),
          importance: z.number().min(0).max(1).optional(),
          asOf: z.string().trim().max(30).optional()
        })
      ])
    )
    .max(500)
    .default([]),
  companion: z
    .object({
      name: z.string().trim().min(1).max(30).optional(),
      relationship: z.string().trim().max(200).optional(),
      speakingStyle: z.string().trim().max(200).optional(),
      interests: z.array(z.string().trim().max(40)).max(10).optional()
    })
    .default({})
})

export type Seed = z.infer<typeof SeedSchema>
export type Companion = Seed['companion']

export function parseSeed(raw: string): Seed {
  return SeedSchema.parse(JSON.parse(raw))
}

/** First existing file from `paths`, parsed. Returns null if none (or if it is invalid). */
export function loadSeedFile(paths: string[]): { seed: Seed; hash: string; path: string } | { error: string } | null {
  const path = paths.find((p) => existsSync(p))
  if (!path) return null
  try {
    const raw = readFileSync(path, 'utf8')
    return { seed: parseSeed(raw), hash: createHash('sha256').update(raw).digest('hex'), path }
  } catch (e) {
    return { error: `${path}: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** Import into the store. Idempotent: memories are deduplicated, and nothing happens if the hash is unchanged. */
export async function applySeed(store: MemoryStore, seed: Seed, hash: string): Promise<boolean> {
  if (store.getSetting('seed_hash') === hash) return false

  for (const key of PROFILE_KEYS) {
    const v = seed.profile[key]
    if (v?.trim()) store.setProfile(key, v.trim().slice(0, 80))
  }
  store.deleteSeedMemories() // the seed file is the source of truth for everything it wrote earlier
  store.setSetting('core_facts', JSON.stringify(seed.core))
  store.setSetting('guidance', JSON.stringify(seed.guidance))
  store.setSetting('companion', JSON.stringify(seed.companion))
  for (const m of seed.memories) {
    const item = typeof m === 'string' ? { text: m, kind: 'fact' as const } : m
    // Inferred traits are guesses: lower weight so they never outrank confirmed facts.
    const importance = item.importance ?? (item.kind === 'trait' ? 0.5 : 0.85)
    await store.addMemory(item.text, importance, { kind: item.kind, source: 'seed', asOf: 'asOf' in item ? item.asOf : undefined, dedupe: 'exact' })
  }
  store.setSetting('seed_hash', hash)
  return true
}
