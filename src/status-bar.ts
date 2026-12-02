import { homedir } from 'node:os'
import { join } from 'node:path'
import { canonicalTimeZone } from './calendar.ts'
import {
  itemKey,
  type Category,
  type ItemCache,
  type ItemRef,
  type PersonalEntry,
  type ReportLocale
} from './domain.ts'
import { displayCategoryName } from './report-labels.ts'

export function defaultZone(preferred?: string): string {
  if (preferred) {
    try {
      return canonicalTimeZone(preferred)
    } catch {
      // Fall back to system timezone.
    }
  }
  return canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
}

export function defaultDataRoot(): string {
  if (process.env.ORCA_USER_DATA_PATH) {
    return process.env.ORCA_USER_DATA_PATH
  }
  if (process.platform === 'win32' && process.env.APPDATA) {
    return join(process.env.APPDATA, 'orca')
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'orca')
  }
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'orca')
}

export function isHostedWorker(): boolean {
  const proc = process as NodeJS.Process & { parentPort?: unknown }
  return typeof process.send === 'function' || Boolean(proc.parentPort)
}

export function mergeReferencedItems(
  primary: ItemCache[],
  refs: (ItemRef | null)[],
  items: ItemCache[]
): ItemCache[] {
  const seen = new Set(primary.map(itemKey))
  const referenced = new Set(refs.flatMap((ref) => (ref ? [itemKey(ref)] : [])))
  return [
    ...primary,
    ...items.filter((item) => {
      const key = itemKey(item)
      return referenced.has(key) && !seen.has(key)
    })
  ]
}

export function resolveWorkerLocale(
  pref: 'auto' | ReportLocale,
  hostLocale?: string | null
): ReportLocale {
  if (pref === 'en-US' || pref === 'zh-CN') {
    return pref
  }
  const raw = (hostLocale?.trim() || Intl.DateTimeFormat().resolvedOptions().locale).toLowerCase()
  return raw.startsWith('zh') ? 'zh-CN' : 'en-US'
}

export function statusBarPayload(
  timer: PersonalEntry | null,
  categories: readonly Category[],
  locale: ReportLocale
): { id: string; text: string; tone: 'neutral' | 'accent' | 'warning'; tooltip: string } {
  const catObj = timer ? categories.find((c) => c.id === timer.categoryId) : undefined
  const categoryName = catObj ? displayCategoryName(catObj, locale) : undefined
  const detail = timer
    ? `${categoryName ?? (locale === 'en-US' ? 'Uncategorized' : '未分类')}${timer.note ? ` (${timer.note})` : ''}`
    : ''
  const text =
    locale === 'en-US'
      ? timer?.state === 'pending'
        ? 'Confirm Timer'
        : timer?.state === 'running'
          ? categoryName
            ? `Live · ${categoryName}`
            : 'Live Timer'
          : 'Strange Life'
      : timer?.state === 'pending'
        ? '计时待确认'
        : timer?.state === 'running'
          ? categoryName
            ? `计时中 · ${categoryName}`
            : '个人计时中'
          : '奇特的一生'
  const tooltip =
    locale === 'en-US'
      ? timer?.state === 'pending'
        ? `Pending timer: ${detail}. Click to toggle sidebar.`
        : timer?.state === 'running'
          ? `Tracking: ${detail} (click to toggle sidebar)`
          : 'Strange Life (Idle · click to toggle sidebar)'
      : timer?.state === 'pending'
        ? `计时待确认：${detail}，点击切换右侧栏核对结束时间`
        : timer?.state === 'running'
          ? `个人计时中：${detail}（点击切换右侧栏）`
          : '奇特的一生（空闲 · 点击切换右侧栏）'
  const tone =
    timer?.state === 'pending' ? 'warning' : timer?.state === 'running' ? 'accent' : 'neutral'
  return { id: 'ledger-timer', text, tone, tooltip }
}
