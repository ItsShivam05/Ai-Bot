export interface Embedding {
  vector: Float32Array
  /** Identifies the embedding space; vectors from different models are never compared. */
  model: string
}

export interface Embedder {
  embed(text: string): Promise<Embedding>
}

/** Primary: Ollama `nomic-embed-text` (local). */
export class OllamaEmbedder implements Embedder {
  constructor(
    private readonly model = 'nomic-embed-text',
    private readonly baseUrl = 'http://localhost:11434'
  ) {}

  async embed(text: string): Promise<Embedding> {
    const res = await fetch(`${this.baseUrl}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, input: text, keep_alive: '30m' }),
      signal: AbortSignal.timeout(30_000)
    })
    if (!res.ok) throw new Error(`Ollama embed HTTP ${res.status}`)
    const data = (await res.json()) as { embeddings?: number[][] }
    const v = data.embeddings?.[0]
    if (!v?.length) throw new Error('Empty embedding')
    return { vector: Float32Array.from(v), model: `ollama:${this.model}` }
  }
}

type Extractor = (text: string, opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ data: Float32Array }>

/** Fallback: in-process transformers.js (downloads a ~25 MB model on first use, then works offline). */
export class TransformersEmbedder implements Embedder {
  private extractor: Promise<Extractor> | null = null
  constructor(
    private readonly modelId = 'Xenova/all-MiniLM-L6-v2',
    private readonly cacheDir?: string
  ) {}

  private load(): Promise<Extractor> {
    this.extractor ??= (async () => {
      const t = await import('@huggingface/transformers')
      if (this.cacheDir) t.env.cacheDir = this.cacheDir
      return (await t.pipeline('feature-extraction', this.modelId)) as unknown as Extractor
    })()
    this.extractor.catch(() => (this.extractor = null)) // allow retry after a failed download
    return this.extractor
  }

  async embed(text: string): Promise<Embedding> {
    const out = await (await this.load())(text, { pooling: 'mean', normalize: true })
    return { vector: Float32Array.from(out.data), model: `transformers:${this.modelId}` }
  }
}

/** Tries each embedder in order; throws only if all fail. */
export class FallbackEmbedder implements Embedder {
  constructor(private readonly chain: Embedder[]) {}

  async embed(text: string): Promise<Embedding> {
    let last: unknown
    for (const e of this.chain) {
      try {
        return await e.embed(text.slice(0, 2000))
      } catch (err) {
        last = err
      }
    }
    throw last instanceof Error ? last : new Error('No embedder available')
  }
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    dot += a[i]! * b[i]!
    na += a[i]! * a[i]!
    nb += b[i]! * b[i]!
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}
