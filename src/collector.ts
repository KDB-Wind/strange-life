import { ITEM_HISTORY_MISMATCH, itemKey, type Collection, type ItemCache } from './domain.ts'
import type { ItemStore } from './item-store.ts'
import type { OrcaSource, SourceIdentity } from './orca-source.ts'

export const SWEEP_INTERVAL = 120_000
export const CATCH_UP_INTERVAL = 12_000
export const IDENTITY_TTL = 10 * 60_000
const MAX_ITEM_PAGES = 8
const MAX_FAILED_KEYS = 500

export class Collector {
  private readonly store: ItemStore
  private readonly source: OrcaSource
  private readonly onChange: () => void
  private readonly now: () => number
  private readonly abort = new AbortController()
  private readonly failedItems = new Set<string>()
  private inFlight: Promise<void> | null = null
  private cachedIdentity: (SourceIdentity & { at: number }) | null = null
  private index = 0
  private error: string | null = null

  constructor(store: ItemStore, source: OrcaSource, onChange: () => void, now = Date.now) {
    this.store = store
    this.source = source
    this.onChange = onChange
    this.now = now
  }

  stop(): void {
    this.abort.abort()
  }

  invalidateIdentity(): void {
    this.cachedIdentity = null
  }

  state(): Collection {
    const runtimeId = this.store.runtimeId()
    const sourceId = this.store.sourceId()
    const selected = this.store.selectedBots()
    const bots = this.store.bots()
    const readable = selected.filter((id) => bots.some((bot) => bot.id === id))
    const sources = sourceId ? this.store.sourceStates(sourceId, readable) : []
    const maxAge = SWEEP_INTERVAL * (selected.length + 1) + 180_000
    const message =
      this.error ??
      sources.find((source) => source.error)?.error ??
      (readable.length < selected.length ? '选定的 Bot 当前在本机不可读。' : null) ??
      (sources.some(
        (source) => source.attemptedAt !== null && this.now() - source.attemptedAt > maxAge
      )
        ? '上次采集已过期，请重新采集。'
        : null)
    return {
      runtimeId,
      selected,
      sources,
      bots,
      message,
      state:
        this.inFlight || (!message && sources.some((source) => source.pending > 0))
          ? 'collecting'
          : message
            ? 'stale'
            : sources.some((source) => source.attemptedAt !== null)
              ? 'ready'
              : 'idle'
    }
  }

  nextDelay(): number {
    const { sources } = this.state()
    return !this.error &&
      sources.some(
        (source) =>
          !source.error &&
          (source.attemptedAt === null || !source.discoveryComplete || source.pending > 0)
      )
      ? CATCH_UP_INTERVAL
      : SWEEP_INTERVAL
  }

  start(options?: { reuseIdentity?: boolean }): Promise<void> {
    if (this.inFlight) {
      return this.inFlight
    }
    if (this.abort.signal.aborted) {
      return Promise.resolve()
    }
    const reuseIdentity = options?.reuseIdentity ?? false
    this.inFlight = this.sweep(reuseIdentity).finally(() => {
      this.inFlight = null
      if (!this.abort.signal.aborted) {
        this.onChange()
      }
    })
    this.onChange()
    return this.inFlight
  }

  private async resolveIdentity(
    reuseIdentity: boolean,
    signal: AbortSignal
  ): Promise<SourceIdentity> {
    const cached = this.cachedIdentity
    if (reuseIdentity && cached && this.now() - cached.at < IDENTITY_TTL) {
      return cached
    }
    const fresh = await this.source.identity(signal)
    signal.throwIfAborted()
    this.store.recordSource(fresh.runtimeId, fresh.bots, fresh.sourceId, fresh.pairedBotIds)
    this.cachedIdentity = { ...fresh, at: this.now() }
    return fresh
  }

  private pickBot(runtime: string, selected: string[]): string {
    const sources = this.store.sourceStates(runtime, selected)
    const untried = sources.filter((source) => source.attemptedAt === null)
    if (untried.length) {
      return untried[this.index++ % untried.length].botId
    }
    const now = this.now()
    const overdue = sources.some(
      (source) => source.attemptedAt !== null && now - source.attemptedAt >= SWEEP_INTERVAL
    )
    const active = sources.filter(
      (source) => !source.error && (!source.discoveryComplete || source.pending > 0)
    )
    if (active.length && !overdue) {
      return active[this.index++ % active.length].botId
    }
    const start = this.index++ % sources.length
    let oldest = sources[start]
    for (let offset = 1; offset < sources.length; offset++) {
      const candidate = sources[(start + offset) % sources.length]
      if ((candidate.attemptedAt ?? 0) < (oldest.attemptedAt ?? 0)) {
        oldest = candidate
      }
    }
    return oldest.botId
  }

  private async sweep(reuseIdentity: boolean): Promise<void> {
    const signal = this.abort.signal
    let active: { source: string; bot: string } | null = null
    try {
      const {
        runtimeId: runtime,
        sourceId,
        bots
      } = await this.resolveIdentity(reuseIdentity, signal)
      this.error = null
      const selected = this.store.selectedBots().filter((id) => bots.some((bot) => bot.id === id))
      if (!selected.length) {
        return
      }
      const bot = this.pickBot(sourceId, selected)
      active = { source: sourceId, bot }
      const next = this.store.discoveryCursor(sourceId, bot)
      const headAt = this.now()
      const head = await this.source.list(runtime, bot, null, signal)
      signal.throwIfAborted()
      this.store.discover(sourceId, bot, head.items, head.next, headAt, !next)
      if (next) {
        const tailAt = this.now()
        const tail = await this.source.list(runtime, bot, next, signal)
        signal.throwIfAborted()
        this.store.discover(sourceId, bot, tail.items, tail.next, tailAt, true)
      }

      let remaining = MAX_ITEM_PAGES
      let itemError: string | null = null
      const queue = this.store.pendingItems(sourceId, bot, remaining, this.failedItems)
      while (remaining > 0 && queue.length) {
        const item = queue.shift()
        if (!item) {
          break
        }
        remaining--
        const key = itemKey(item)
        try {
          const nextItem = await this.importPage(runtime, item, signal)
          this.failedItems.delete(key)
          if (nextItem) {
            queue.push(nextItem)
          }
        } catch (error) {
          if (signal.aborted) {
            return
          }
          if (this.failedItems.size >= MAX_FAILED_KEYS) {
            this.failedItems.clear()
          }
          this.failedItems.add(key)
          itemError ??= error instanceof Error ? error.message : '事项采集失败。'
        }
      }
      if (itemError) {
        this.cachedIdentity = null
      }
      this.store.finishSweep(sourceId, bot, this.now(), itemError)
    } catch (error) {
      if (signal.aborted) {
        return
      }
      this.cachedIdentity = null
      const message = error instanceof Error ? error.message : '事项采集失败。'
      if (active) {
        this.store.finishSweep(active.source, active.bot, this.now(), message)
      } else {
        this.error = message
      }
    }
  }

  private async importPage(
    runtime: string,
    item: ItemCache,
    signal: AbortSignal
  ): Promise<ItemCache | null> {
    const observedAt = this.now()
    const previous = item.lastEventId
    const sequence = previous ? Number(previous.slice(1)) : 0
    const overlap = sequence > 1 ? `e${sequence - 1}` : null
    const {
      item: snapshot,
      events,
      next
    } = await this.source.show({ ...item, runtimeId: runtime }, overlap, signal)
    signal.throwIfAborted()
    if (
      snapshot.createdAt !== item.createdAt ||
      snapshot.version < item.version ||
      (snapshot.version === item.version &&
        (snapshot.sourceHead !== item.sourceHead || snapshot.status !== item.status)) ||
      (previous && (events[0]?.eventId !== previous || (next && next === previous)))
    ) {
      throw new Error(ITEM_HISTORY_MISMATCH)
    }
    const cursor = events.at(-1)?.eventId ?? item.lastEventId
    const caughtUp = !next && cursor === snapshot.sourceHead
    this.store.importPage(snapshot, events, cursor, caughtUp, observedAt, item.runtimeId)
    if (!next && !caughtUp) {
      throw new Error('事项事件游标未追平最新版本，稍后将重试。')
    }
    return next
      ? { ...snapshot, runtimeId: item.runtimeId, lastEventId: cursor, observedAt: item.observedAt }
      : null
  }
}
