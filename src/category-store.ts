import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  CATEGORY_PALETTE,
  DEFAULT_PREFERENCES,
  type Category,
  type UserPreferences
} from './domain.ts'
import { invalid } from './input.ts'

const PREFERENCES_KEY = 'user_preferences'

export function listCategories(db: DatabaseSync): Category[] {
  return db
    .prepare(
      'SELECT id, name, color, sort_order, archived FROM categories ORDER BY sort_order, rowid'
    )
    .all()
    .map((row) => ({
      id: String(row.id),
      name: String(row.name),
      color: String(row.color || CATEGORY_PALETTE[0]),
      sortOrder: Number(row.sort_order ?? 0),
      archived: Number(row.archived ?? 0) !== 0
    }))
}

export function saveCategory(
  db: DatabaseSync,
  input: { id: string | null; name: string; color?: string; archived?: boolean }
): void {
  const { id, name, color, archived } = input
  const categories = listCategories(db)
  if (categories.some((category) => category.id !== id && category.name === name)) {
    invalid('已经有同名分类。')
  }
  if (id) {
    const current = categories.find((category) => category.id === id)
    if (!current) {
      invalid('请选择现有分类。')
    }
    const nextColor = color ?? current.color
    const nextArchived = archived ?? current.archived
    if (nextArchived && !current.archived) {
      const activeCount = categories.filter((c) => !c.archived).length
      if (activeCount <= 1) {
        invalid('至少需要保留一个启用中的分类。')
      }
    }
    if (!nextArchived && current.archived) {
      const activeCount = categories.filter((c) => !c.archived).length
      if (activeCount >= 16) {
        invalid('最多保留 16 个启用中的分类。')
      }
    }
    db.prepare('UPDATE categories SET name = ?, color = ?, archived = ? WHERE id = ?').run(
      name,
      nextColor,
      nextArchived ? 1 : 0,
      id
    )
    return
  }
  const activeCount = categories.filter((c) => !c.archived).length
  if (!archived && activeCount >= 16) {
    invalid('最多保留 16 个启用中的分类。')
  }
  if (categories.length >= 64) {
    invalid('最多保留 64 个分类。')
  }
  const nextOrder = categories.reduce((max, category) => Math.max(max, category.sortOrder), -1) + 1
  const nextColor = color ?? CATEGORY_PALETTE[categories.length % CATEGORY_PALETTE.length]
  db.prepare(
    'INSERT INTO categories (id, name, color, sort_order, archived) VALUES (?, ?, ?, ?, ?)'
  ).run(randomUUID(), name, nextColor, nextOrder, archived ? 1 : 0)
}

export function removeCategory(db: DatabaseSync, id: string): 'archived' | 'deleted' {
  const categories = listCategories(db)
  const target = categories.find((category) => category.id === id)
  if (!target) {
    invalid('请选择现有分类。')
  }
  const activeCount = categories.filter(
    (category) => !category.archived && category.id !== id
  ).length
  if (activeCount < 1) {
    invalid('至少需要保留一个启用中的分类。')
  }
  const usedInEntries = db
    .prepare("SELECT 1 FROM personal_entries WHERE json_extract(data, '$.categoryId') = ? LIMIT 1")
    .get(id)
  const usedInPlans = db
    .prepare("SELECT 1 FROM weekly_plans WHERE json_extract(data, '$.categoryId') = ? LIMIT 1")
    .get(id)
  if (usedInEntries || usedInPlans) {
    db.prepare('UPDATE categories SET archived = 1 WHERE id = ?').run(id)
    return 'archived'
  }
  db.prepare('DELETE FROM categories WHERE id = ?').run(id)
  return 'deleted'
}

export function reorderCategories(db: DatabaseSync, ids: string[]): void {
  const categories = listCategories(db)
  const existing = new Set(categories.map((category) => category.id))
  const ordered = ids.filter((id) => existing.has(id))
  const remaining = categories.map((category) => category.id).filter((id) => !ordered.includes(id))
  const finalOrder = [...ordered, ...remaining]
  const update = db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?')
  finalOrder.forEach((id, index) => {
    update.run(index, id)
  })
}

export function readPreferences(db: DatabaseSync): UserPreferences {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(PREFERENCES_KEY)
  if (!row || typeof row.value !== 'string') {
    return { ...DEFAULT_PREFERENCES }
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<UserPreferences>
    return {
      locale:
        parsed.locale === 'zh-CN' || parsed.locale === 'en-US' || parsed.locale === 'auto'
          ? parsed.locale
          : DEFAULT_PREFERENCES.locale,
      dailyGoalMinutes:
        typeof parsed.dailyGoalMinutes === 'number' &&
        Number.isSafeInteger(parsed.dailyGoalMinutes) &&
        parsed.dailyGoalMinutes >= 0 &&
        parsed.dailyGoalMinutes <= 1440
          ? parsed.dailyGoalMinutes
          : DEFAULT_PREFERENCES.dailyGoalMinutes,
      defaultTimeZone: typeof parsed.defaultTimeZone === 'string' ? parsed.defaultTimeZone : '',
      exportDir: typeof parsed.exportDir === 'string' ? parsed.exportDir : '',
      reviewBotId: typeof parsed.reviewBotId === 'string' ? parsed.reviewBotId : null,
      reviewChatMode:
        parsed.reviewChatMode === 'home' || parsed.reviewChatMode === 'new'
          ? parsed.reviewChatMode
          : DEFAULT_PREFERENCES.reviewChatMode,
      reviewPromptDaily:
        typeof parsed.reviewPromptDaily === 'string' ? parsed.reviewPromptDaily : '',
      reviewPromptWeekly:
        typeof parsed.reviewPromptWeekly === 'string' ? parsed.reviewPromptWeekly : ''
    }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function writePreferences(
  db: DatabaseSync,
  patch: Partial<UserPreferences>
): UserPreferences {
  const next: UserPreferences = { ...readPreferences(db), ...patch }
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(PREFERENCES_KEY, JSON.stringify(next))
  return next
}
