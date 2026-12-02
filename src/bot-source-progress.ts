import type { DatabaseSync } from 'node:sqlite'
import type { BotSource } from './domain.ts'

export const ITEM_PENDING =
  '(latest IS NOT read_head OR version IS NOT read_version OR verified_runtime IS NOT ?)'

export function finishSweep(
  db: DatabaseSync,
  sourceId: string,
  runtimeId: string,
  bot: string,
  now: number,
  error: string | null
): void {
  db.prepare(`INSERT INTO bot_sources (runtime, bot, attempted, error) VALUES (?, ?, ?, ?)
    ON CONFLICT(runtime, bot) DO UPDATE SET attempted = excluded.attempted, error = excluded.error,
    complete = CASE WHEN excluded.error IS NULL AND bot_sources.discovery_done = 1 AND NOT EXISTS (
      SELECT 1 FROM item_cache WHERE runtime = ? AND bot = ? AND ${ITEM_PENDING}
    ) THEN excluded.attempted ELSE bot_sources.complete END`).run(
    sourceId,
    bot,
    now,
    error,
    sourceId,
    bot,
    runtimeId
  )
}

export function sourceStates(
  db: DatabaseSync,
  sourceId: string,
  runtimeId: string,
  bots: string[]
): BotSource[] {
  const read = db.prepare(`SELECT b.attempted, b.complete, b.error, b.discovery_done, (
    SELECT count(*) FROM item_cache WHERE runtime = ? AND bot = ? AND ${ITEM_PENDING}
  ) AS pending FROM bot_sources b WHERE b.runtime = ? AND b.bot = ?`)
  return bots.map((botId) => {
    const row = read.get(sourceId, botId, runtimeId, sourceId, botId)
    return {
      botId,
      attemptedAt: typeof row?.attempted === 'number' ? row.attempted : null,
      completeAt: typeof row?.complete === 'number' ? row.complete : null,
      error: typeof row?.error === 'string' ? row.error : null,
      discoveryComplete: row?.discovery_done === 1,
      pending: Number(row?.pending ?? 0)
    }
  })
}
