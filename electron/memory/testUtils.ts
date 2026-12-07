import { openDb } from './db'
import type { Embedder, Embedding } from './embeddings'
import { MemoryStore } from './MemoryStore'

/** Deterministic bag-of-words embedder: shared words => similar vectors. Test use only. */
export class FakeEmbedder implements Embedder {
  constructor(private readonly model = 'fake:bow', private readonly dim = 64) {}
  async embed(text: string): Promise<Embedding> {
    const v = new Float32Array(this.dim)
    for (const w of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      let h = 0
      for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) % this.dim
      v[h] = (v[h] ?? 0) + 1
    }
    const n = Math.hypot(...v) || 1
    return { vector: v.map((x) => x / n), model: this.model }
  }
}

export function makeStore(embedder: Embedder | null = new FakeEmbedder(), now: () => number = Date.now): MemoryStore {
  return new MemoryStore(openDb(':memory:'), embedder, now)
}
