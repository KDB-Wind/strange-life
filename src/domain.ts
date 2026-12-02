export const MINUTE = 60_000
export const DAY = 24 * 60 * MINUTE
export const HEARTBEAT = 15_000
export const INTERRUPTED_AFTER = 60_000
export const ITEM_HISTORY_MISMATCH =
  'Orca 事项历史与已采集游标不一致。请备份台账，恢复与已保存历史匹配的 Orca 事项库后重试。'

export const CATEGORY_PALETTE = [
  '#c98a3a',
  '#3a8f85',
  '#4d9a6a',
  '#5b8def',
  '#7b78c7',
  '#cf6a6a',
  '#c8749c',
  '#7a8494'
] as const

export const DEFAULT_CATEGORIES = [
  { id: 'work', name: '工作', color: '#c98a3a', sortOrder: 0 },
  { id: 'study', name: '学习', color: '#3a8f85', sortOrder: 1 },
  { id: 'exercise', name: '运动', color: '#4d9a6a', sortOrder: 2 },
  { id: 'rest', name: '休息', color: '#7b78c7', sortOrder: 3 },
  { id: 'other', name: '其他', color: '#7a8494', sortOrder: 4 }
] as const

export type ReportLocale = 'zh-CN' | 'en-US'
export type LocalePreference = 'auto' | ReportLocale
export type ReviewChatMode = 'new' | 'home'

export type UserPreferences = {
  locale: LocalePreference
  dailyGoalMinutes: number
  defaultTimeZone: string
  exportDir: string
  reviewBotId: string | null
  reviewChatMode: ReviewChatMode
  reviewPromptDaily: string
  reviewPromptWeekly: string
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  locale: 'auto',
  dailyGoalMinutes: 240,
  defaultTimeZone: '',
  exportDir: '',
  reviewBotId: null,
  reviewChatMode: 'new',
  reviewPromptDaily: '',
  reviewPromptWeekly: ''
}

// The serialized runtimeId field holds the stable source for new references.
export type ItemRef = { runtimeId: string; itemUid: string }
export type Span = { startUtc: number; endUtc: number }
export type Category = {
  id: string
  name: string
  color: string
  sortOrder: number
  archived: boolean
}
export type Activity = { categoryId: string; note: string; itemRef: ItemRef | null }
type EntryBase = Activity & { id: string; startUtc: number; revision: number; changedAt: number }
export type PersonalEntry = EntryBase &
  (
    | { state: 'running'; trustedThrough: number }
    | { state: 'pending'; trustedThrough: number; detectedAt: number }
    | { state: 'finished'; endUtc: number; provenance: 'timer' | 'manual' | 'corrected' }
  )
export type FinishedEntry = Extract<PersonalEntry, { state: 'finished' }>
export type WeeklyPlan = {
  id: string
  week: string
  timeZone: string
  goal: string
  itemRef: ItemRef | null
  categoryId: string | null
  budgetMinutes: number | null
  revision: number
}

export const ITEM_STATUSES = [
  'planned',
  'in_progress',
  'needs_you',
  'waiting',
  'done',
  'canceled'
] as const
export type ItemStatus = (typeof ITEM_STATUSES)[number]
export type MeasuredStatus = Extract<ItemStatus, 'in_progress' | 'needs_you' | 'waiting'>
export type ItemLink = { kind: string; ref: string; url: string | null }
export type ItemSnapshot = ItemRef & {
  botId: string
  displayNumber: number
  title: string
  owner: string
  status: ItemStatus
  doneMeans: string | null
  links: ItemLink[]
  version: number
  sourceHead: string
  createdAt: number
  updatedAt: number
}
export type ItemCache = ItemSnapshot & { lastEventId: string | null; observedAt: number | null }
export type ItemEvent = ItemRef & { eventId: string; at: number } & (
    | { kind: 'made'; data: { status: ItemStatus | null } }
    | { kind: 'status'; data: { from: ItemStatus | null; to: ItemStatus | null } }
    | { kind: 'activity'; data: { sourceKind: string } }
  )
export type Bot = { id: string; name: string }
export type BotSource = {
  botId: string
  attemptedAt: number | null
  completeAt: number | null
  error: string | null
  discoveryComplete: boolean
  pending: number
}
export type Collection = {
  bots: Bot[]
  selected: string[]
  state: 'idle' | 'collecting' | 'ready' | 'stale'
  runtimeId: string | null
  message: string | null
  sources: BotSource[]
}

export type WindowQuery = { day: string; period: 'day' | 'week'; timeZone: string }
export type ExportRequest = WindowQuery & { locale?: ReportLocale }
export type SendReviewRequest = WindowQuery & {
  locale?: ReportLocale
  botId?: string | null
  chatMode?: ReviewChatMode
  prompt?: string
}
export type ReadRequest =
  | (WindowQuery & { hostLocale?: string })
  | { period: 'day' | 'week'; hostLocale?: string }
  | { hostLocale?: string }
  | null
export type ReviewWindow = WindowQuery & Span & { week: string; endDay: string }
export type StatusSpan = Span & { status: ItemStatus | 'unknown' }
export type Cycle = {
  startUtc: number | null
  endUtc: number | null
  outcome: 'done' | 'canceled' | null
  unstarted?: boolean
}
export type StatusTotals = Record<MeasuredStatus, number>
export type ItemArchiveReason = 'unverified-source' | 'conflicting-history'
export type ItemReview = {
  item: ItemCache
  archiveReason: ItemArchiveReason | null
  spans: StatusSpan[]
  cycles: Cycle[]
  totals: StatusTotals
  unknownMs: number
  tailUnknownMs: number
  historyComplete: boolean
  complete: boolean
  personalMs: number
}
export type BotReview = {
  botId: string
  sum: StatusTotals
  union: StatusTotals
  unknownMs: number
  tailUnknownMs: number
  partialItems: number
  openTailItems: number
}
export type Review = {
  window: ReviewWindow
  categories: { id: string; name: string; color: string; actualMs: number }[]
  personalMs: number
  plans: { plan: WeeklyPlan; actualMs: number }[]
  items: ItemReview[]
  bots: BotReview[]
}
export type DayBreakdown = {
  day: string
  actualMs: number
  byCategory: { id: string; actualMs: number }[]
}
export type LedgerView = {
  now: number
  timeZone: string
  date: string
  timer: PersonalEntry | null
  entries: FinishedEntry[]
  categories: Category[]
  itemChoices: { ref: ItemRef; label: string }[]
  collection: Collection
  review: Review
  itemTotal: number
  entryTotal: number
  byDay: DayBreakdown[]
  preferences: UserPreferences
  defaultExportDir: string
}

export type SaveReportResult = {
  name: string
  path: string
  bytes: number
  markdown: string
}

export type SendReviewResult = {
  ok: true
  botId: string
  botName: string
  chatMode: ReviewChatMode
  reportPath: string
  subject: string
  messageId: string | null
  chatId: string | null
}

export type Change =
  | { kind: 'start'; activity: Activity }
  | { kind: 'switch'; id: string; revision: number; activity: Activity }
  | { kind: 'stop'; id: string; revision: number }
  | { kind: 'discard-pending'; id: string; revision: number }
  | { kind: 'save-entry'; entry: Activity & Span; id: string | null; revision: number | null }
  | { kind: 'remove-entry'; id: string; revision: number }
  | {
      kind: 'save-category'
      id: string | null
      name: string
      color?: string
      archived?: boolean
    }
  | { kind: 'remove-category'; id: string }
  | { kind: 'reorder-categories'; ids: string[] }
  | { kind: 'save-plan'; plan: Omit<WeeklyPlan, 'id'>; id: string | null }
  | { kind: 'remove-plan'; id: string; revision: number }
  | { kind: 'select-bots'; ids: string[] }
  | { kind: 'save-preferences'; patch: Partial<UserPreferences> }

export function sameItem(a: ItemRef | null, b: ItemRef | null): boolean {
  return Boolean(a && b && a.runtimeId === b.runtimeId && a.itemUid === b.itemUid)
}

export function itemKey(ref: ItemRef): string {
  return `${ref.runtimeId}/${ref.itemUid}`
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)
}

export function isEventId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^e[1-9]\d{0,15}$/.test(value) &&
    Number.isSafeInteger(Number(value.slice(1)))
  )
}

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
}

declare module 'orca' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- Orca merges this interface.
  interface PluginRequests {
    'ledger.read': { input: ReadRequest; output: LedgerView }
    'ledger.change': {
      input: Change
      output: { ok: true; categoryOutcome?: 'archived' | 'deleted' }
    }
    'ledger.refresh': { input: null; output: Collection }
    'ledger.export': { input: ExportRequest; output: { name: string; markdown: string } }
    'ledger.save-report': { input: ExportRequest; output: SaveReportResult }
    'ledger.send-review': { input: SendReviewRequest; output: SendReviewResult }
    'ledger.diagnostics': {
      input: null
      output: {
        node: string
        sqlite: string
        persistent: boolean
        dbPath: string
        cliPath: string | null
        hasProcessSend: boolean
        hasUserDataPath: boolean
        collection: Collection
      }
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-definitions -- Orca merges this interface.
  interface PluginPanelEvents {
    'ledger.changed': { reason: 'timer' | 'data' | 'collection' }
  }
}
