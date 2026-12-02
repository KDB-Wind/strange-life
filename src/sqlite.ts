import { randomUUID } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { CATEGORY_PALETTE, DEFAULT_CATEGORIES } from './domain.ts'

export const CURRENT_SCHEMA_VERSION = 4
export const LEGACY_DATA_DIR = 'personal-time-ledger'
export const CURRENT_DATA_DIR = 'strange-life'

const schemaV1 = `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE) STRICT;
CREATE TABLE personal_entries (
  id TEXT PRIMARY KEY,
  start INTEGER NOT NULL,
  endpoint INTEGER NOT NULL CHECK(endpoint >= start),
  state TEXT NOT NULL CHECK(state IN ('running', 'pending', 'finished')),
  data TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX one_timer ON personal_entries ((1)) WHERE state <> 'finished';
CREATE INDEX personal_start ON personal_entries (start);
CREATE TABLE weekly_plans (
  id TEXT PRIMARY KEY, week TEXT NOT NULL, zone TEXT NOT NULL, data TEXT NOT NULL
) STRICT;
CREATE INDEX plan_week ON weekly_plans (week, zone);
CREATE TABLE item_cache (
  runtime TEXT NOT NULL, uid TEXT NOT NULL, bot TEXT NOT NULL,
  created INTEGER NOT NULL, updated INTEGER NOT NULL, latest TEXT NOT NULL,
  version INTEGER NOT NULL, snapshot TEXT NOT NULL,
  cursor TEXT, read_head TEXT, read_version INTEGER, observed INTEGER,
  PRIMARY KEY(runtime, uid)
) STRICT;
CREATE INDEX item_bot ON item_cache (runtime, bot, updated);
CREATE TABLE item_events (
  runtime TEXT NOT NULL, uid TEXT NOT NULL, id TEXT NOT NULL,
  sequence INTEGER NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY(runtime, uid, id),
  FOREIGN KEY(runtime, uid) REFERENCES item_cache(runtime, uid)
) STRICT;
CREATE INDEX item_event_order ON item_events (runtime, uid, sequence);
CREATE TABLE bot_sources (
  runtime TEXT NOT NULL, bot TEXT NOT NULL, attempted INTEGER, complete INTEGER,
  error TEXT, discovery_done INTEGER NOT NULL DEFAULT 0, next_page TEXT,
  PRIMARY KEY(runtime, bot)
) STRICT;`

const MIGRATIONS: readonly { version: number; up: (db: DatabaseSync) => void }[] = [
  {
    version: 1,
    up: (db) => {
      db.exec(schemaV1)
      const insert = db.prepare('INSERT INTO categories VALUES (?, ?)')
      for (const { id, name } of DEFAULT_CATEGORIES) {
        insert.run(id, name)
      }
    }
  },
  {
    version: 2,
    up: (db) => {
      db.exec(
        'CREATE INDEX IF NOT EXISTS personal_finished_range ON personal_entries (state, endpoint, start);'
      )
    }
  },
  {
    version: 3,
    up: (db) => {
      db.exec(`
        ALTER TABLE categories ADD COLUMN color TEXT NOT NULL DEFAULT '#c98a3a';
        ALTER TABLE categories ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE categories ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
      `)
      const defaults = new Map<string, { color: string; sortOrder: number }>(
        DEFAULT_CATEGORIES.map((category) => [
          category.id,
          { color: category.color, sortOrder: category.sortOrder }
        ])
      )
      const rows = db.prepare('SELECT id FROM categories ORDER BY rowid').all()
      const update = db.prepare('UPDATE categories SET color = ?, sort_order = ? WHERE id = ?')
      rows.forEach((row, index) => {
        const id = String(row.id)
        const preset = defaults.get(id)
        const color = preset?.color ?? CATEGORY_PALETTE[index % CATEGORY_PALETTE.length]
        const order = preset?.sortOrder ?? index
        update.run(color, order, id)
      })
    }
  },
  {
    version: 4,
    up: (db) => db.exec('ALTER TABLE item_cache ADD COLUMN verified_runtime TEXT')
  }
]

export function decode<T>(value: unknown): T {
  if (typeof value !== 'string') {
    throw new Error('台账包含无法读取的记录。')
  }
  return JSON.parse(value)
}

export function transaction<T>(db: DatabaseSync, write: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = write()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  }
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;')
    transaction(db, () => {
      const version = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0)
      if (!Number.isSafeInteger(version) || version < 0 || version > CURRENT_SCHEMA_VERSION) {
        throw new Error('数据库来自较新的台账版本。')
      }
      for (const migration of MIGRATIONS) {
        if (migration.version > version) {
          migration.up(db)
          db.exec(`PRAGMA user_version = ${migration.version};`)
        }
      }
    })
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function migrateLegacyDatabase(
  legacyPath: string,
  targetPath: string
): 'migrated' | 'skipped' {
  if (legacyPath === targetPath || existsSync(targetPath) || !existsSync(legacyPath)) {
    return 'skipped'
  }
  if (statSync(legacyPath).size === 0) {
    return 'skipped'
  }
  const targetDir = dirname(targetPath)
  mkdirSync(targetDir, { recursive: true, mode: 0o700 })
  const tempPath = join(targetDir, `.ledger-migrate-${randomUUID()}.sqlite`)
  let legacyDb: DatabaseSync | undefined
  try {
    legacyDb = new DatabaseSync(legacyPath)
    legacyDb.exec('PRAGMA busy_timeout = 3000;')
    legacyDb.prepare('VACUUM INTO ?').run(tempPath)
    legacyDb.close()
    legacyDb = undefined

    if (existsSync(targetPath)) {
      return 'skipped'
    }
    try {
      linkSync(tempPath, targetPath)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === 'EEXIST' || existsSync(targetPath)) {
        return 'skipped'
      }
      throw new Error(
        '无法安全迁移旧版台账，请保留旧数据库并检查目标目录的硬链接支持及访问权限。',
        {
          cause: error
        }
      )
    }
    return 'migrated'
  } finally {
    try {
      legacyDb?.close()
    } catch {
      // Ignore close errors during migration cleanup.
    }
    rmSync(tempPath, { force: true })
  }
}
