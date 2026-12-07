import type { ChatMessage } from '../llm/provider'
import type { DB } from './db'
import type { Embedder, Embedding } from './embeddings'

/**
 * fact/identity: confirmed facts · preference: how he likes things · goal: targets and plans ·
 * project: his work · episode: notable events · trait: INFERRED personality (a guess, never a fact).
 */
export const MEMORY_KINDS = ['fact', 'identity', 'preference', 'goal', 'project', 'episode', 'trait'] as const
export type MemoryKind = (typeof MEMORY_KINDS)[number]

export interface MemoryHit {
  id: number
  text: string
  score: number
  asOf: string | null
}

export interface AddMemoryOptions {
  kind?: MemoryKind
  /** 'seed' rows are replaced when the seed file changes; 'user' = corrected by the user; 'chat' = learned. */
  source?: 'chat' | 'seed' | 'user'
  /** When this fact was true/reported, e.g. "2026-06". Shown to the model so old numbers aren't treated as current. */
  asOf?: string
  /** 'exact' skips the semantic near-duplicate merge (used for the seed, where similar-looking items are distinct). */
  dedupe?: 'semantic' | 'exact'
}

export interface MemoryRow {
  id: number
  text: string
  importance: number
  createdAt: number
  lastUsedAt: number | null
  kind: MemoryKind
  source: string
  asOf: string | null
}

export interface MoodRow {
  value: number
  reason: string
  updatedAt: number
}

const DUPLICATE_SIM = 0.9
const MIN_SIM = 0.35
const DAY_MS = 86_400_000

const normalise = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()
const blob = (v: Float32Array): Buffer => Buffer.from(v.buffer, v.byteOffset, v.byteLength)
const toVec = (b: Buffer): Float32Array => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))

/**
 * All persistent state: messages, memories (+ sqlite-vec index), profile, mood, settings.
 * Embedding is best-effort: with no embedder available, memories are stored as text and
 * retrieved lexically, so chat never breaks because of memory.
 */
export class MemoryStore {
  private rebuilding: Promise<void> | null = null

  constructor(
    private readonly db: DB,
    private readonly embedder: Embedder | null,
    private readonly now: () => number = Date.now
  ) {}

  // ---------- messages ----------
  addMessage(role: 'user' | 'assistant', content: string): void {
    this.db.prepare('INSERT INTO messages (role, content, created_at) VALUES (?, ?, ?)').run(role, content, this.now())
  }

  /** Last n messages, oldest first. Never the full history. */
  recentMessages(n: number): ChatMessage[] {
    const rows = this.db.prepare('SELECT role, content FROM messages ORDER BY id DESC LIMIT ?').all(n) as ChatMessage[]
    return rows.reverse()
  }

  unsummarizedCount(): number {
    return (this.db.prepare('SELECT COUNT(*) c FROM messages WHERE summarized = 0').get() as { c: number }).c
  }

  unsummarized(limit: number): { id: number; role: string; content: string }[] {
    return this.db.prepare('SELECT id, role, content FROM messages WHERE summarized = 0 ORDER BY id LIMIT ?').all(limit) as {
      id: number
      role: string
      content: string
    }[]
  }

  markSummarized(uptoId: number): void {
    this.db.prepare('UPDATE messages SET summarized = 1 WHERE id <= ?').run(uptoId)
  }

  // ---------- settings / profile / mood ----------
  getSetting(key: string): string | undefined {
    return (this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value
  }

  setSetting(key: string, value: string): void {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  getProfile(): Record<string, string> {
    const rows = this.db.prepare('SELECT key, value FROM user_profile').all() as { key: string; value: string }[]
    return Object.fromEntries(rows.map((r) => [r.key, r.value]))
  }

  setProfile(key: string, value: string): void {
    this.db
      .prepare('INSERT INTO user_profile (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .run(key, value, this.now())
  }

  getMood(): MoodRow | null {
    const r = this.db.prepare('SELECT value, reason, updated_at FROM mood WHERE id = 1').get() as
      | { value: number; reason: string; updated_at: number }
      | undefined
    return r ? { value: r.value, reason: r.reason, updatedAt: r.updated_at } : null
  }

  setMood(m: MoodRow): void {
    this.db
      .prepare('INSERT INTO mood (id, value, reason, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value, reason = excluded.reason, updated_at = excluded.updated_at')
      .run(m.value, m.reason, m.updatedAt)
  }

  // ---------- memories ----------
  listMemories(): MemoryRow[] {
    const rows = this.db.prepare('SELECT id, text, importance, created_at, last_used_at, kind, source, as_of FROM memories ORDER BY id').all() as {
      id: number; text: string; importance: number; created_at: number; last_used_at: number | null; kind: MemoryKind; source: string; as_of: string | null
    }[]
    return rows.map((r) => ({ id: r.id, text: r.text, importance: r.importance, createdAt: r.created_at, lastUsedAt: r.last_used_at, kind: r.kind, source: r.source, asOf: r.as_of }))
  }

  deleteMemory(id: number): void {
    this.db.prepare('DELETE FROM memories WHERE id = ?').run(id)
    if (this.hasIndex()) this.db.prepare('DELETE FROM vec_memories WHERE memory_id = ?').run(BigInt(id))
  }

  /** User correction: re-embeds, keeps the row, and marks it as user-written (so a seed re-import won't overwrite it). */
  async editMemory(id: number, rawText: string): Promise<boolean> {
    const text = rawText.trim().slice(0, 400)
    if (text.length < 3) return false
    const emb = await this.tryEmbed(text)
    const info = this.db
      .prepare("UPDATE memories SET text = ?, embedding = ?, embedding_model = ?, source = 'user', as_of = NULL WHERE id = ?")
      .run(text, emb ? blob(emb.vector) : null, emb?.model ?? null, id)
    if (!info.changes) return false
    if (this.hasIndex()) {
      this.db.prepare('DELETE FROM vec_memories WHERE memory_id = ?').run(BigInt(id))
      if (emb && this.indexMatches(emb)) this.insertVec(id, emb.vector)
    }
    return true
  }

  /** Removes memories that came from the seed file (before re-importing a changed seed). */
  deleteSeedMemories(): void {
    const ids = (this.db.prepare("SELECT id FROM memories WHERE source = 'seed'").all() as { id: number }[]).map((r) => r.id)
    for (const id of ids) this.deleteMemory(id)
  }

  /** Adds a fact unless an equal/near-identical one exists (then bumps its importance). */
  async addMemory(rawText: string, importance = 0.5, opts: AddMemoryOptions = {}): Promise<{ status: 'added' | 'duplicate' | 'skipped'; id?: number }> {
    const text = rawText.trim().slice(0, 400)
    if (text.length < 8 || !/\s/.test(text)) return { status: 'skipped' }

    const norm = normalise(text)
    const rows = this.db.prepare('SELECT id, text FROM memories').all() as { id: number; text: string }[]
    const exact = rows.find((r) => normalise(r.text) === norm)
    if (exact) return this.bump(exact.id, importance)

    const emb = await this.tryEmbed(text)
    if (emb) {
      await this.ensureIndexFor(emb)
      if (this.indexMatches(emb) && opts.dedupe !== 'exact') {
        const near = this.nearest(emb.vector, 1)[0]
        if (near && near.sim >= DUPLICATE_SIM) return this.mergeInto(near.id, text, emb, importance)
      }
    }

    const info = this.db
      .prepare('INSERT INTO memories (text, importance, created_at, embedding, embedding_model, kind, source, as_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(text, clamp01(importance), this.now(), emb ? blob(emb.vector) : null, emb?.model ?? null, opts.kind ?? 'fact', opts.source ?? 'chat', opts.asOf ?? null)
    const id = Number(info.lastInsertRowid)
    if (emb && this.indexMatches(emb)) this.insertVec(id, emb.vector)
    return { status: 'added', id }
  }

  /** Top-k relevant memories: vector similarity + importance + recency, with a lexical fallback. */
  async search(query: string, k = 5): Promise<MemoryHit[]> {
    let hits: MemoryHit[] | null = null
    try {
      hits = await this.vectorSearch(query, k)
    } catch {
      hits = null
    }
    hits ??= this.lexicalSearch(query, k)
    if (hits.length) {
      const stmt = this.db.prepare('UPDATE memories SET last_used_at = ?, use_count = use_count + 1 WHERE id = ?')
      for (const h of hits) stmt.run(this.now(), h.id)
    }
    return hits
  }

  /** Wipes every table (used by tests; the app's "delete all" removes the DB file instead). */
  wipe(): void {
    this.db.exec('DELETE FROM messages; DELETE FROM memories; DELETE FROM user_profile; DELETE FROM mood; DELETE FROM settings;')
    this.db.exec('DROP TABLE IF EXISTS vec_memories')
  }

  // ---------- internals ----------
  private bump(id: number, importance: number): { status: 'duplicate'; id: number } {
    this.db.prepare('UPDATE memories SET importance = MIN(1, MAX(importance, ?) + 0.05) WHERE id = ?').run(clamp01(importance), id)
    return { status: 'duplicate', id }
  }

  /**
   * Near-duplicate: the newer wording usually carries the correction ("Tuesday" not "Monday"),
   * so it replaces the old text unless it is clearly less informative (much shorter).
   */
  private mergeInto(id: number, text: string, emb: Embedding, importance: number): { status: 'duplicate'; id: number } {
    const old = this.db.prepare('SELECT text FROM memories WHERE id = ?').get(id) as { text: string } | undefined
    if (old && text.length >= old.text.length * 0.8) {
      this.db.prepare('UPDATE memories SET text = ?, embedding = ?, embedding_model = ? WHERE id = ?').run(text, blob(emb.vector), emb.model, id)
      this.db.prepare('DELETE FROM vec_memories WHERE memory_id = ?').run(BigInt(id))
      this.insertVec(id, emb.vector)
    }
    return this.bump(id, importance)
  }

  private async tryEmbed(text: string): Promise<Embedding | null> {
    if (!this.embedder) return null
    try {
      return await this.embedder.embed(text)
    } catch {
      return null
    }
  }

  private hasIndex(): boolean {
    return Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'vec_memories'").get())
  }

  private indexMatches(e: Embedding): boolean {
    return this.hasIndex() && this.getSetting('vec_model') === e.model && Number(this.getSetting('vec_dim')) === e.vector.length
  }

  private createIndex(model: string, dim: number): void {
    this.db.exec('DROP TABLE IF EXISTS vec_memories')
    this.db.exec(`CREATE VIRTUAL TABLE vec_memories USING vec0(memory_id INTEGER PRIMARY KEY, embedding FLOAT[${dim}] distance_metric=cosine)`)
    this.setSetting('vec_model', model)
    this.setSetting('vec_dim', String(dim))
  }

  private insertVec(id: number, v: Float32Array): void {
    this.db.prepare('INSERT INTO vec_memories (memory_id, embedding) VALUES (?, ?)').run(BigInt(id), blob(v))
  }

  private nearest(v: Float32Array, k: number): { id: number; sim: number }[] {
    const rows = this.db.prepare('SELECT memory_id, distance FROM vec_memories WHERE embedding MATCH ? AND k = ?').all(blob(v), k) as {
      memory_id: number | bigint; distance: number
    }[]
    return rows.map((r) => ({ id: Number(r.memory_id), sim: 1 - r.distance }))
  }

  /** Create the index on first use; rebuild it if the embedding model changed. */
  private async ensureIndexFor(e: Embedding): Promise<void> {
    if (this.indexMatches(e)) return
    if (this.countMemories() === 0) {
      this.createIndex(e.model, e.vector.length)
      return
    }
    await this.rebuildIndex(e)
  }

  private countMemories(): number {
    return (this.db.prepare('SELECT COUNT(*) c FROM memories').get() as { c: number }).c
  }

  /** Re-embed all memories into a new index. Single-flight; vectors of other models are never mixed in. */
  private rebuildIndex(target: Embedding): Promise<void> {
    this.rebuilding ??= (async () => {
      this.createIndex(target.model, target.vector.length)
      const rows = this.db.prepare('SELECT id, text, embedding, embedding_model FROM memories').all() as {
        id: number; text: string; embedding: Buffer | null; embedding_model: string | null
      }[]
      for (const r of rows) {
        let vec: Float32Array | null = null
        if (r.embedding && r.embedding_model === target.model) vec = toVec(r.embedding)
        else {
          const e = await this.tryEmbed(r.text)
          if (e && e.model === target.model && e.vector.length === target.vector.length) {
            vec = e.vector
            this.db.prepare('UPDATE memories SET embedding = ?, embedding_model = ? WHERE id = ?').run(blob(e.vector), e.model, r.id)
          }
        }
        if (vec) this.insertVec(r.id, vec)
      }
    })().finally(() => (this.rebuilding = null))
    return this.rebuilding
  }

  private async vectorSearch(query: string, k: number): Promise<MemoryHit[] | null> {
    const q = await this.tryEmbed(query)
    if (!q) return null
    if (!this.indexMatches(q)) {
      // Different/missing index: rebuild in the background, answer lexically this turn.
      if (this.countMemories() > 0) void this.ensureIndexFor(q).catch(() => undefined)
      return null
    }
    const near = this.nearest(q.vector, Math.max(k * 3, 10)).filter((n) => n.sim >= MIN_SIM)
    if (!near.length) return []
    const byId = new Map(
      (this.db.prepare(`SELECT id, text, importance, created_at, as_of FROM memories WHERE id IN (${near.map(() => '?').join(',')})`).all(...near.map((n) => n.id)) as {
        id: number; text: string; importance: number; created_at: number; as_of: string | null
      }[]).map((r) => [r.id, r])
    )
    const now = this.now()
    return near
      .flatMap((n) => {
        const m = byId.get(n.id)
        if (!m) return []
        const recency = Math.exp(-(now - m.created_at) / (30 * DAY_MS))
        return [{ id: m.id, text: m.text, asOf: m.as_of, score: 0.65 * n.sim + 0.2 * m.importance + 0.15 * recency }]
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
  }

  private lexicalSearch(query: string, k: number): MemoryHit[] {
    const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].slice(0, 8)
    if (!words.length) return []
    const where = words.map(() => 'lower(text) LIKE ?').join(' OR ')
    const rows = this.db
      .prepare(`SELECT id, text, importance, as_of FROM memories WHERE ${where} ORDER BY importance DESC, created_at DESC LIMIT ?`)
      .all(...words.map((w) => `%${w}%`), k) as { id: number; text: string; importance: number; as_of: string | null }[]
    return rows.map((r) => ({ id: r.id, text: r.text, asOf: r.as_of, score: r.importance }))
  }
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))
