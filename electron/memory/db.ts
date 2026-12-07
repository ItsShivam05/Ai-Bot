import Database from 'better-sqlite3'
import * as sqliteVec from 'sqlite-vec'

export type DB = Database.Database

const MIGRATIONS: string[] = [
  `
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    summarized INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    importance REAL NOT NULL DEFAULT 0.5,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    use_count INTEGER NOT NULL DEFAULT 0,
    embedding BLOB,            -- raw float32 vector; the vec0 index is rebuilt from this
    embedding_model TEXT
  );
  CREATE TABLE user_profile (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE mood (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value REAL NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE INDEX idx_messages_unsummarized ON messages (summarized, id);
  `,
  // v2: memory layers. kind = what sort of memory; source = who wrote it; as_of = date for facts that go stale.
  `
  ALTER TABLE memories ADD COLUMN kind TEXT NOT NULL DEFAULT 'fact';
  ALTER TABLE memories ADD COLUMN source TEXT NOT NULL DEFAULT 'chat';
  ALTER TABLE memories ADD COLUMN as_of TEXT;
  `
]

/** Opens (or creates) the database, loads sqlite-vec and applies pending migrations. */
export function openDb(file: string): DB {
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  sqliteVec.load(db)
  const version = db.pragma('user_version', { simple: true }) as number
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!)
      db.pragma(`user_version = ${v + 1}`)
    })()
  }
  return db
}
