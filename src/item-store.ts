import type { DatabaseSync } from 'node:sqlite'
import { finishSweep, ITEM_PENDING, sourceStates } from './bot-source-progress.ts'
import {
  ITEM_HISTORY_MISMATCH,
  isUuid,
  itemKey,
  type Bot,
  type BotSource,
  type ItemCache,
  type ItemEvent,
  type ItemRef,
  type ItemSnapshot
} from './domain.ts'
import { invalid } from './input.ts'
import { itemCatalog, sameEvent } from './item-catalog.ts'
import { decode, transaction } from './sqlite.ts'

export class ItemStore {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
  }

  has(ref: ItemRef): boolean {
    const find = this.db.prepare('SELECT 1 FROM item_cache WHERE runtime = ? AND uid = ?')
    return Boolean(find.get(ref.runtimeId, ref.itemUid))
  }

  selectBots(ids: string[]): void {
    const allowed = new Set([...this.bots().map((bot) => bot.id), ...this.selectedBots()])
    const paired = new Set(this.setting<string[]>('pairedBotIds', []))
    if (ids.some((id) => !allowed.has(id) || paired.has(id))) {
      invalid('请选择本机 Bot。')
    }
    this.setSetting('selectedBots', ids)
  }

  private setting<T>(key: string, fallback: T): T {
    const value = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value
    return value === undefined ? fallback : decode<T>(value)
  }

  private setSetting(key: string, value: unknown): void {
    this.db
      .prepare(
        'INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(key, JSON.stringify(value))
  }

  selectedBots(): string[] {
    const saved = this.setting<string[] | null>('selectedBots', null)
    const first = saved ? null : this.bots()[0]
    return saved ?? (first ? [first.id] : [])
  }
  bots(): Bot[] {
    return this.setting<Bot[]>('bots', [])
  }
  runtimeId(): string | null {
    return this.setting<string | null>('runtimeId', null)
  }

  sourceId(): string | null {
    return this.setting<string | null>('sourceId', this.runtimeId())
  }

  private sourceBindings(): Record<string, string> {
    return this.setting('sourceBindings', {})
  }

  recordSource(
    runtimeId: string,
    bots: Bot[],
    sourceId?: string,
    pairedBotIds: string[] = []
  ): void {
    transaction(this.db, () => {
      this.setSetting('runtimeId', runtimeId)
      this.setSetting('sourceId', sourceId ?? runtimeId)
      if (sourceId) {
        const bindings = this.sourceBindings()
        if (bindings[runtimeId] && bindings[runtimeId] !== sourceId) {
          throw new Error('Orca 实例绑定到不同的数据来源。')
        }
        const confirmed = Object.fromEntries(Object.entries(bindings).filter(([id]) => isUuid(id)))
        this.setSetting('sourceBindings', {
          ...confirmed,
          [runtimeId]: sourceId,
          [sourceId]: sourceId
        })
      }
      this.setSetting('bots', bots)
      const local = new Set(bots.map(({ id }) => id))
      const paired = new Set(
        [...this.setting<string[]>('pairedBotIds', []), ...pairedBotIds].filter(
          (id) => !local.has(id)
        )
      )
      this.setSetting('pairedBotIds', [...paired])
      const saved = this.setting<string[] | null>('selectedBots', null)
      const selected = (saved ?? this.selectedBots()).filter((id) => !paired.has(id))
      if ((saved?.length ?? 0) !== selected.length) {
        this.setSetting('selectedBots', selected)
      }
    })
  }

  private writeSnapshot(item: ItemSnapshot, discovered = false): void {
    this.db
      .prepare(`INSERT INTO item_cache (runtime, uid, bot, created, updated, latest, version, snapshot)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(runtime, uid) DO UPDATE SET
      bot = excluded.bot, updated = excluded.updated, latest = excluded.latest,
      version = excluded.version,
      snapshot = CASE WHEN ? THEN item_cache.snapshot ELSE excluded.snapshot END
      WHERE excluded.version >= item_cache.version`)
      .run(
        item.runtimeId,
        item.itemUid,
        item.botId,
        item.createdAt,
        item.updatedAt,
        item.sourceHead,
        item.version,
        JSON.stringify(item),
        Number(discovered)
      )
  }

  discoveryCursor(sourceId: string, bot: string): string | null {
    const row = this.db
      .prepare('SELECT next_page FROM bot_sources WHERE runtime = ? AND bot = ?')
      .get(sourceId, bot)
    return typeof row?.next_page === 'string' ? row.next_page : null
  }

  discover(
    sourceId: string,
    bot: string,
    items: ItemSnapshot[],
    next: string | null,
    at: number,
    advance: boolean
  ): void {
    transaction(this.db, () => {
      const previous = this.db.prepare(
        'SELECT bot, created, latest, version, snapshot FROM item_cache WHERE runtime = ? AND uid = ?'
      )
      for (const item of items) {
        const cached = previous.get(sourceId, item.itemUid)
        const stored = cached && decode<ItemSnapshot>(cached.snapshot)
        if (
          cached &&
          (cached.bot !== item.botId ||
            cached.created !== item.createdAt ||
            Number(cached.version) > item.version ||
            (cached.version === item.version && cached.latest !== item.sourceHead) ||
            (stored?.version === item.version && stored.status !== item.status))
        ) {
          throw new Error(ITEM_HISTORY_MISMATCH)
        }
        this.writeSnapshot({ ...item, runtimeId: sourceId }, true)
        this.db
          .prepare(`UPDATE item_cache SET observed = max(coalesce(observed, 0), ?)
          WHERE runtime = ? AND uid = ? AND NOT ${ITEM_PENDING}`)
          .run(at, sourceId, item.itemUid, item.runtimeId)
      }
      if (!advance) {
        return
      }
      this.db
        .prepare(`INSERT INTO bot_sources (runtime, bot, discovery_done, next_page) VALUES (?, ?, ?, ?)
        ON CONFLICT(runtime, bot) DO UPDATE SET next_page = excluded.next_page,
          discovery_done = max(bot_sources.discovery_done, excluded.discovery_done)`)
        .run(sourceId, bot, next ? 0 : 1, next)
    })
  }

  pendingItems(
    sourceId: string,
    bot: string,
    limit: number,
    deprioritized?: ReadonlySet<string>
  ): ItemCache[] {
    const fetchLimit = deprioritized?.size ? limit + deprioritized.size : limit
    const rows = this.db
      .prepare(`SELECT snapshot, cursor, observed FROM item_cache
      WHERE runtime = ? AND bot = ? AND ${ITEM_PENDING}
      ORDER BY coalesce(observed, 0), updated DESC, uid LIMIT ?`)
      .all(sourceId, bot, this.runtimeId() ?? sourceId, fetchLimit)
      .map(this.cacheRow)
    if (!deprioritized?.size) {
      return rows
    }
    const primary = rows.filter((item) => !deprioritized.has(itemKey(item)))
    const deferred = rows.filter((item) => deprioritized.has(itemKey(item)))
    return [...primary, ...deferred].slice(0, limit)
  }

  importPage(
    item: ItemSnapshot,
    events: ItemEvent[],
    cursor: string | null,
    completePage: boolean,
    observed: number,
    sourceId = item.runtimeId
  ): void {
    const caughtUp = completePage && cursor === item.sourceHead
    transaction(this.db, () => {
      const announced = this.db
        .prepare('SELECT latest, version FROM item_cache WHERE runtime = ? AND uid = ?')
        .get(sourceId, item.itemUid)
      if (announced?.version === item.version && announced.latest !== item.sourceHead) {
        throw new Error(ITEM_HISTORY_MISMATCH)
      }
      this.writeSnapshot({ ...item, runtimeId: sourceId })
      const insert = this.db.prepare(`INSERT INTO item_events (runtime, uid, id, sequence, data)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(runtime, uid, id) DO NOTHING`)
      const recorded = this.db.prepare(
        'SELECT data FROM item_events WHERE runtime = ? AND uid = ? AND id = ?'
      )
      for (const event of events) {
        if (itemKey(event) !== itemKey(item)) {
          throw new Error('事项和事件来自不同来源。')
        }
        const existing = recorded.get(sourceId, event.itemUid, event.eventId)
        if (existing && !sameEvent(decode<ItemEvent>(existing.data), event)) {
          throw new Error(ITEM_HISTORY_MISMATCH)
        }
        insert.run(
          sourceId,
          event.itemUid,
          event.eventId,
          Number(event.eventId.slice(1)),
          JSON.stringify({ ...event, runtimeId: sourceId })
        )
      }
      this.db
        .prepare(`UPDATE item_cache SET cursor = ?,
        read_head = CASE WHEN ? THEN ? ELSE read_head END,
        read_version = CASE WHEN ? THEN ? ELSE read_version END,
        verified_runtime = CASE WHEN ? THEN ? ELSE verified_runtime END,
        observed = CASE WHEN ? THEN max(coalesce(observed, 0), ?) ELSE observed END
        WHERE runtime = ? AND uid = ?
          AND (read_version IS NULL OR read_version <= ?)
          AND (cursor IS NULL OR CAST(substr(cursor, 2) AS INTEGER) <= coalesce(CAST(substr(?, 2) AS INTEGER), 0))`)
        .run(
          cursor,
          Number(caughtUp),
          item.sourceHead,
          Number(caughtUp),
          item.version,
          Number(caughtUp),
          item.runtimeId,
          Number(caughtUp),
          observed,
          sourceId,
          item.itemUid,
          item.version,
          cursor
        )
    })
  }

  private cacheRow(row: Record<string, unknown>): ItemCache {
    return {
      ...decode<ItemSnapshot>(row.snapshot),
      lastEventId: typeof row.cursor === 'string' ? row.cursor : null,
      observedAt: typeof row.observed === 'number' ? row.observed : null
    }
  }

  items(before: number): ItemCache[] {
    return this.catalog(before).items
  }

  catalog(before = Number.MAX_SAFE_INTEGER): ReturnType<typeof itemCatalog> {
    const records = this.db
      .prepare(`SELECT snapshot, cursor,
        CASE WHEN json_extract(snapshot, '$.sourceHead') = read_head
          AND json_extract(snapshot, '$.version') = read_version THEN observed END AS observed
        FROM item_cache WHERE created < ? ORDER BY updated DESC, runtime, uid`)
      .all(before)
      .map(this.cacheRow)
    return itemCatalog(records, this.sourceBindings(), (item) =>
      this.events(item, item.lastEventId)
    )
  }

  events(item: ItemSnapshot, through?: string | null): ItemEvent[] {
    const sequence =
      through === undefined ? Number.MAX_SAFE_INTEGER : Number(through?.slice(1) ?? 0)
    return this.db
      .prepare(`SELECT data FROM item_events
        WHERE runtime = ? AND uid = ? AND sequence <= ? ORDER BY sequence`)
      .all(item.runtimeId, item.itemUid, sequence)
      .map((row) => decode<ItemEvent>(row.data))
  }

  finishSweep(sourceId: string, bot: string, now: number, error: string | null): void {
    finishSweep(this.db, sourceId, this.runtimeId() ?? sourceId, bot, now, error)
  }

  sourceStates(sourceId: string, bots: string[]): BotSource[] {
    return sourceStates(this.db, sourceId, this.runtimeId() ?? sourceId, bots)
  }
}
