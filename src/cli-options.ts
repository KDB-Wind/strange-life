import { parseArgs } from 'node:util'
import { canonicalTimeZone, dayNumber, localDay, parseEditorTime, shiftDay } from './calendar.ts'
import type { Category, ReportLocale } from './domain.ts'
import { invalid, string as validateString, validated } from './input.ts'
import { displayCategoryName } from './report-labels.ts'
import { defaultZone, resolveWorkerLocale } from './status-bar.ts'
import type { LedgerStore } from './store.ts'
import type { OrcaSource } from './orca-source.ts'

export type ParsedValues = {
  help?: boolean
  version?: boolean
  json?: boolean
  save?: boolean
  sync?: boolean
  switch?: boolean
  all?: boolean
  week?: boolean
  db?: string
  day?: string
  period?: string
  tz?: string
  lang?: string
  bots?: string
  category?: string
  note?: string
  start?: string
  end?: string
  duration?: string
}

export type CliCommandContext = {
  values: ParsedValues
  store: LedgerStore
  dbPath: string
  reportsDir: string
  now: number
  nowFn: () => number
  timeZone: string
  day: string
  period: 'day' | 'week'
  locale: ReportLocale
  makeSource: () => OrcaSource
  stdout: (text: string) => void
  stderr: (text: string) => void
}

export function parseCliArgs(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      json: { type: 'boolean' },
      save: { type: 'boolean' },
      sync: { type: 'boolean' },
      switch: { type: 'boolean' },
      all: { type: 'boolean' },
      week: { type: 'boolean' },
      db: { type: 'string' },
      day: { type: 'string' },
      period: { type: 'string' },
      tz: { type: 'string' },
      lang: { type: 'string' },
      bots: { type: 'string' },
      category: { type: 'string', short: 'c' },
      note: { type: 'string', short: 'n' },
      start: { type: 'string', short: 's' },
      end: { type: 'string', short: 'e' },
      duration: { type: 'string', short: 'd' }
    }
  })
}

export function resolveLang(
  raw: string | undefined,
  store: LedgerStore,
  env: NodeJS.ProcessEnv
): ReportLocale {
  if (raw) {
    const lower = raw.trim().toLowerCase()
    if (lower === 'zh' || lower === 'zh-cn' || lower.startsWith('zh-')) {
      return 'zh-CN'
    }
    if (lower === 'en' || lower === 'en-us' || lower.startsWith('en-')) {
      return 'en-US'
    }
    invalid('语言参数仅支持 zh 或 en。')
  }
  const envLocale = env.LC_ALL || env.LANG || null
  return resolveWorkerLocale(store.preferences().locale, envLocale)
}

export function resolveTimeZone(raw: string | undefined, store: LedgerStore): string {
  if (raw?.trim()) {
    return canonicalTimeZone(raw.trim())
  }
  return defaultZone(store.preferences().defaultTimeZone)
}

export function resolveDay(raw: string | undefined, now: number, timeZone: string): string {
  const today = localDay(now, timeZone)
  if (!raw || raw.trim().toLowerCase() === 'today') {
    return today
  }
  if (raw.trim().toLowerCase() === 'yesterday') {
    return shiftDay(today, -1)
  }
  dayNumber(raw.trim())
  return raw.trim()
}

export function resolvePeriod(values: ParsedValues): 'day' | 'week' {
  if (values.week) {
    return 'week'
  }
  if (!values.period || values.period === 'day') {
    return 'day'
  }
  if (values.period === 'week') {
    return 'week'
  }
  invalid('周期参数仅支持 day 或 week。')
}

export function resolveCategory(
  categories: readonly Category[],
  query: string | undefined,
  locale: ReportLocale
): Category {
  const trimmed = query?.trim()
  const active = categories.filter((c) => !c.archived)
  const listText = active.map((c) => `${c.id} (${displayCategoryName(c, locale)})`).join(', ')
  if (!trimmed) {
    throw new Error(
      locale === 'en-US'
        ? `Missing --category. Available categories: ${listText}`
        : `缺少 --category 参数。可用分类：${listText}`
    )
  }
  const needle = trimmed.toLowerCase()
  const match =
    active.find((c) => c.id.toLowerCase() === needle) ??
    active.find(
      (c) =>
        c.name.toLowerCase() === needle ||
        displayCategoryName(c, 'en-US').toLowerCase() === needle ||
        displayCategoryName(c, 'zh-CN').toLowerCase() === needle
    )
  if (match) {
    return match
  }
  const archived = categories.find(
    (c) =>
      c.archived &&
      (c.id.toLowerCase() === needle ||
        c.name.toLowerCase() === needle ||
        displayCategoryName(c, 'en-US').toLowerCase() === needle)
  )
  if (archived) {
    throw new Error(
      locale === 'en-US'
        ? `Category "${archived.name}" is archived. Available categories: ${listText}`
        : `分类「${archived.name}」已归档。可用分类：${listText}`
    )
  }
  throw new Error(
    locale === 'en-US'
      ? `Unknown category "${trimmed}". Available categories: ${listText}`
      : `找不到分类「${trimmed}」。可用分类：${listText}`
  )
}

export function parseTimestamp(
  raw: string,
  day: string,
  timeZone: string,
  now: number,
  trustedThrough?: number
): number {
  const trimmed = raw.trim()
  const lower = trimmed.toLowerCase()
  if (lower === 'now') {
    return now
  }
  if (lower === 'trusted' && trustedThrough !== undefined) {
    return trustedThrough
  }
  if (/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(trimmed)) {
    return parseEditorTime(`${day} ${trimmed}`, timeZone)
  }
  return parseEditorTime(trimmed, timeZone)
}

export function parseDurationMinutes(raw: string, locale: ReportLocale): number {
  const value = Number(raw.trim())
  if (!Number.isFinite(value) || value <= 0 || value > 24 * 60) {
    throw new Error(
      locale === 'en-US'
        ? 'Duration must be a positive number of minutes (max 1440).'
        : '时长须为正分钟数（最多 1440 分钟）。'
    )
  }
  return value
}

export function normalizeNote(raw: string | undefined): string {
  return validated(() => validateString(raw ?? '', 500, '备注', true))
}
