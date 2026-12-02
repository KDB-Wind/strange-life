import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  listCategories,
  readPreferences,
  removeCategory,
  reorderCategories,
  saveCategory,
  writePreferences
} from './category-store.ts'
import {
  INTERRUPTED_AFTER,
  type Category,
  type Change,
  type FinishedEntry,
  type ItemRef,
  type PersonalEntry,
  type Span,
  type UserPreferences,
  type WeeklyPlan
} from './domain.ts'
import { conflict, invalid } from './input.ts'
import { ItemStore } from './item-store.ts'
import { decode, openDatabase, transaction } from './sqlite.ts'

export class LedgerStore {
  private readonly db: DatabaseSync
  readonly source: ItemStore

  constructor(path: string) {
    this.db = openDatabase(path)
    this.source = new ItemStore(this.db)
  }

  close(): void {
    this.db.close()
  }

  sqliteVersion(): string {
    return String(this.db.prepare('SELECT sqlite_version() AS version').get()?.version)
  }

  dataVersion(): number {
    return Number(this.db.prepare('PRAGMA data_version').get()?.data_version ?? 0)
  }

  categories(): Category[] {
    return listCategories(this.db)
  }

  preferences(): UserPreferences {
    return readPreferences(this.db)
  }

  entries(window: Span): FinishedEntry[] {
    return this.db
      .prepare(`SELECT data FROM personal_entries
      WHERE state = 'finished' AND start < ? AND endpoint > ? ORDER BY start, id`)
      .all(window.endUtc, window.startUtc)
      .map((row) => decode<FinishedEntry>(row.data))
  }

  timer(): PersonalEntry | null {
    const row = this.db.prepare("SELECT data FROM personal_entries WHERE state <> 'finished'").get()
    return row ? decode<PersonalEntry>(row.data) : null
  }

  observeTimer(now: number, startup = false): boolean {
    if (this.timer()?.state !== 'running') {
      return false
    }
    return transaction(this.db, () => this.observe(now, startup))
  }

  private observe(now: number, startup = false): boolean {
    const timer = this.timer()
    if (timer?.state !== 'running') {
      return false
    }
    if (startup || now < timer.trustedThrough || now - timer.trustedThrough >= INTERRUPTED_AFTER) {
      this.writeEntry({
        ...timer,
        state: 'pending',
        detectedAt: now,
        revision: timer.revision + 1,
        changedAt: now
      })
      return true
    }
    if (now > timer.trustedThrough) {
      this.writeEntry({ ...timer, trustedThrough: now })
    }
    return false
  }

  plans({ week, timeZone }: { week: string; timeZone: string }): WeeklyPlan[] {
    return this.db
      .prepare('SELECT data FROM weekly_plans WHERE week = ? AND zone = ? ORDER BY rowid')
      .all(week, timeZone)
      .map((row) => decode<WeeklyPlan>(row.data))
  }

  private writeEntry(entry: PersonalEntry): void {
    const endpoint = entry.state === 'finished' ? entry.endUtc : entry.trustedThrough
    this.db
      .prepare(`INSERT INTO personal_entries VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET start = excluded.start, endpoint = excluded.endpoint,
        state = excluded.state, data = excluded.data`)
      .run(entry.id, entry.startUtc, endpoint, entry.state, JSON.stringify(entry))
  }

  private checkedEntry(id: string, revision: number | null, interrupted = false): PersonalEntry {
    const row = this.db.prepare('SELECT data FROM personal_entries WHERE id = ?').get(id)
    const entry = row ? decode<PersonalEntry>(row.data) : null
    if (
      interrupted &&
      entry?.state === 'pending' &&
      revision !== null &&
      entry.revision === revision + 1
    ) {
      conflict('计时出现中断间隙，已转为待确认，请先核对并校正。')
    }
    if (!entry || entry.revision !== revision) {
      conflict('活动已变更，请刷新后再试。')
    }
    return entry
  }

  private checkCategory(id: string): void {
    if (!this.db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id)) {
      invalid('请选择现有分类。')
    }
  }

  private checkItem(ref: ItemRef | null): void {
    if (ref && !this.source.has(ref)) {
      invalid('请选择已采集的事项。')
    }
  }

  private assertUnoccupied(start: number, end: number, except: string | null): void {
    const row = this.db
      .prepare(`SELECT state FROM personal_entries
      WHERE id IS NOT ? AND start < ? AND (endpoint > ? OR state <> 'finished') LIMIT 1`)
      .get(except, end, start)
    if (!row) {
      return
    }
    if (row.state !== 'finished') {
      conflict('这段时间与进行中或待确认的计时冲突，请先停止或校正该计时。')
    }
    conflict('这段时间与另一条个人活动重叠，请先调整起止时间。')
  }

  change(
    change: Change,
    now: number,
    alreadyInterrupted = false
  ): { categoryOutcome?: 'archived' | 'deleted' } | undefined {
    const interrupted = alreadyInterrupted || this.observeTimer(now)
    return transaction(this.db, () => {
      switch (change.kind) {
        case 'start':
        case 'switch':
        case 'stop': {
          if (change.kind !== 'start') {
            const existing = this.checkedEntry(change.id, change.revision, interrupted)
            if (existing.state !== 'running') {
              conflict(existing.state === 'pending' ? '请先校正待确认的活动。' : '该活动已结束。')
            }
            if (now <= existing.startUtc) {
              conflict('计时时间太短，请稍后再试。')
            }
            const { trustedThrough: _trusted, ...entry } = existing
            this.writeEntry({
              ...entry,
              state: 'finished',
              endUtc: now,
              changedAt: now,
              provenance: 'timer',
              revision: entry.revision + 1
            })
          } else if (this.timer()) {
            conflict('已有活动在计时或等待确认。')
          }
          if (change.kind !== 'stop') {
            this.checkCategory(change.activity.categoryId)
            this.checkItem(change.activity.itemRef)
            this.assertUnoccupied(now, Number.MAX_SAFE_INTEGER, null)
            this.writeEntry({
              ...change.activity,
              id: randomUUID(),
              state: 'running',
              startUtc: now,
              trustedThrough: now,
              revision: 1,
              changedAt: now
            })
          }
          break
        }
        case 'save-entry': {
          const { entry, id, revision } = change
          this.checkCategory(entry.categoryId)
          this.checkItem(entry.itemRef)
          if (entry.startUtc >= entry.endUtc || entry.endUtc > now) {
            invalid('结束须晚于开始，且不能晚于现在。')
          }
          const prior = id ? this.checkedEntry(id, revision, interrupted) : null
          if (prior?.state === 'running') {
            conflict('请先停止正在计时的活动。')
          }
          this.assertUnoccupied(entry.startUtc, entry.endUtc, id)
          this.writeEntry({
            ...entry,
            id: id ?? randomUUID(),
            state: 'finished',
            changedAt: now,
            revision: (prior?.revision ?? 0) + 1,
            provenance: prior ? 'corrected' : 'manual'
          })
          break
        }
        case 'discard-pending': {
          if (this.checkedEntry(change.id, change.revision).state !== 'pending') {
            conflict('此活动已处理。')
          }
          this.db.prepare('DELETE FROM personal_entries WHERE id = ?').run(change.id)
          break
        }
        case 'remove-entry': {
          if (this.checkedEntry(change.id, change.revision).state !== 'finished') {
            conflict('请先停止或处理当前计时，再删除记录。')
          }
          this.db.prepare('DELETE FROM personal_entries WHERE id = ?').run(change.id)
          break
        }
        case 'save-category':
          saveCategory(this.db, change)
          break
        case 'remove-category':
          return { categoryOutcome: removeCategory(this.db, change.id) }
        case 'reorder-categories':
          reorderCategories(this.db, change.ids)
          break
        case 'save-plan':
        case 'remove-plan': {
          const prior =
            change.id &&
            this.db.prepare('SELECT data FROM weekly_plans WHERE id = ?').get(change.id)
          const old = prior ? decode<WeeklyPlan>(prior.data) : null
          const revision = change.kind === 'save-plan' ? change.plan.revision : change.revision
          if (change.id && (!old || old.revision !== revision)) {
            conflict('周重点已变更，请刷新后再试。')
          }
          if (change.kind === 'remove-plan') {
            this.db.prepare('DELETE FROM weekly_plans WHERE id = ?').run(change.id)
          } else {
            const { plan } = change
            if (plan.categoryId) {
              this.checkCategory(plan.categoryId)
            }
            this.checkItem(plan.itemRef)
            if (!old && this.plans(plan).length >= 8) {
              invalid('每周最多保留 8 个重点。')
            }
            if (old && (old.week !== plan.week || old.timeZone !== plan.timeZone)) {
              invalid('不能移动已保存的周重点。')
            }
            const next = {
              ...plan,
              id: change.id ?? randomUUID(),
              revision: (old?.revision ?? 0) + 1
            }
            this.db
              .prepare(`INSERT INTO weekly_plans VALUES (?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET data = excluded.data`)
              .run(next.id, next.week, next.timeZone, JSON.stringify(next))
          }
          break
        }
        case 'select-bots':
          this.source.selectBots(change.ids)
          break
        case 'save-preferences':
          writePreferences(this.db, change.patch)
          break
      }
    })
  }
}
