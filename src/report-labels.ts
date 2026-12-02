import {
  DEFAULT_CATEGORIES,
  MINUTE,
  type Cycle,
  type ItemArchiveReason,
  type ItemStatus,
  type MeasuredStatus,
  type ReportLocale
} from './domain.ts'

const EN_CATEGORY_NAMES: Record<string, string> = {
  work: 'Work',
  study: 'Study',
  exercise: 'Exercise',
  rest: 'Rest',
  other: 'Other'
}

const DEFAULT_ZH_BY_ID = new Map<string, string>(DEFAULT_CATEGORIES.map((c) => [c.id, c.name]))

export function displayCategoryName(
  category: { id: string; name: string },
  locale: ReportLocale
): string {
  if (
    locale === 'en-US' &&
    DEFAULT_ZH_BY_ID.get(category.id) === category.name &&
    EN_CATEGORY_NAMES[category.id]
  ) {
    return EN_CATEGORY_NAMES[category.id]
  }
  return category.name
}

export function formatMinutes(ms: number, locale: ReportLocale): string {
  if (locale === 'en-US') {
    if (ms > 0 && ms < MINUTE / 10) {
      return '< 0.1m'
    }
    return `${Math.round((ms * 10) / MINUTE) / 10}m`
  }
  if (ms > 0 && ms < MINUTE / 10) {
    return '< 0.1 分'
  }
  return `${Math.round((ms * 10) / MINUTE) / 10} 分`
}

export function formatCycleDuration(cycle: Cycle, locale: ReportLocale): string {
  if (locale === 'en-US') {
    if (cycle.unstarted) {
      return 'Closed before active work'
    }
    if (cycle.startUtc === null) {
      return 'Start unknown'
    }
    if (cycle.endUtc === null) {
      return 'In progress'
    }
    return formatMinutes(cycle.endUtc - cycle.startUtc, locale)
  }
  if (cycle.unstarted) {
    return '未进入活跃即关闭'
  }
  if (cycle.startUtc === null) {
    return '起点未知'
  }
  if (cycle.endUtc === null) {
    return '尚未结束'
  }
  return formatMinutes(cycle.endUtc - cycle.startUtc, locale)
}

export const REPORT_STRINGS: Record<
  ReportLocale,
  {
    status: Record<ItemStatus | 'unknown', string>
    metric: Record<MeasuredStatus, string>
    weekdays: readonly string[]
    unknown: string
    uncategorized: string
    dailyTitle: string
    weeklyTitle: string
    tzRange: (zone: string, start: string, end: string) => string
    tzDay: (zone: string, day: string) => string
    secPersonal: string
    secDailyDist: string
    secConfirmed: string
    secPlans: string
    secBots: string
    secBotSummary: string
    secItemDetails: string
    secArchivedItems: string
    archiveHint: string
    archiveReasons: Record<ItemArchiveReason, string>
    secCoverage: string
    total: (v: string) => string
    pendingNote: string
    noPlans: string
    allPersonal: string
    itemPrefix: string
    budgetUnset: (actual: string) => string
    budgetSet: (budget: number, actual: string, delta: string) => string
    over: (v: string, pct: number) => string
    met: string
    remaining: (v: string, pct: number) => string
    botIntro: string
    botHeaders: string
    sumUnion: (sum: string, union: string) => string
    partial: (n: number, gap: string) => string
    openTail: (n: number, tail: string) => string
    complete: string
    ownerStatus: (owner: string, status: string) => string
    itemUid: (key: string) => string
    doneMeans: (text: string) => string
    personalLinked: (v: string) => string
    gapNote: (v: string) => string
    tailNote: (v: string) => string
    cycleUnstarted: (end: string, outcome: string) => string
    cycleRange: (start: string, end: string, dur: string, outcome: string) => string
    cycleOpen: string
    refPrefix: string
    noItems: string
    coverageIntro: string
    collectionHint: (msg: string) => string
    sourceRow: (
      name: string,
      att: string,
      comp: string,
      pending: number,
      err: string | null
    ) => string
    noSources: string
    toWord: string
    scopeWord: string
  }
> = {
  'zh-CN': {
    status: {
      planned: '计划中',
      in_progress: '进行中',
      needs_you: '等主人',
      waiting: '等外部',
      done: '已完成',
      canceled: '已取消',
      unknown: '未知'
    },
    metric: {
      in_progress: '事项进行中历时',
      needs_you: '等待主人历时',
      waiting: '等待外部历时'
    },
    weekdays: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
    unknown: '未知',
    uncategorized: '未分类',
    dailyTitle: '时间日报',
    weeklyTitle: '时间周报',
    tzRange: (z, s, e) => `时区 ${z}。统计范围 ${s} 至 ${e}。`,
    tzDay: (z, d) => `时区 ${z}。统计日期 ${d}。`,
    secPersonal: '## 个人记录',
    secDailyDist: '### 每日分布',
    secConfirmed: '### 已确认记录',
    secPlans: '## 周重点与预算',
    secBots: '## Bot 事项推进',
    secBotSummary: '### Bot 汇总',
    secItemDetails: '### 事项明细',
    secArchivedItems: '### 待核对的历史事项',
    archiveHint: '这些记录保留原事项和历史，历时单独列出，不计入上方的 Bot 合计。',
    archiveReasons: {
      'unverified-source': '旧记录的数据来源未确认。',
      'conflicting-history': '同一来源的历史记录存在冲突。'
    },
    secCoverage: '## 数据覆盖',
    total: (v) => `合计 ${v}。`,
    pendingNote: '有待确认活动，暂未计入。',
    noPlans: '本周没有重点或预算。',
    allPersonal: '全部个人记录',
    itemPrefix: '事项',
    budgetUnset: (a) => `预算 未设，周实际 ${a}`,
    budgetSet: (b, a, d) => `预算 ${b} 分，周实际 ${a}，${d}`,
    over: (v, p) => `已超 ${v}（${p}%）`,
    met: '已达标（100%）',
    remaining: (v, p) => `剩余 ${v}（${p}%）`,
    botIntro: '累计按事项相加。区间并集在同一 Bot、同一状态内去重。个人投入单列。',
    botHeaders: '| Bot | 事项进行中历时 | 等待主人历时 | 等待外部历时 | 覆盖说明 |',
    sumUnion: (s, u) => `累计 ${s}，区间并集 ${u}`,
    partial: (n, g) => `${n} 件覆盖不全（缺口累计 ${g}）`,
    openTail: (n, t) => `${n} 件未关闭截至观测点（观测后累计 ${t}）`,
    complete: '完整',
    ownerStatus: (o, s) => `负责人 ${o}。当前状态 ${s}。`,
    itemUid: (k) => `事项标识 \`${k}\`。`,
    doneMeans: (t) => `完成标准 ${t}`,
    personalLinked: (v) => `关联的个人投入 ${v}。`,
    gapNote: (v) => `状态覆盖不全。缺口区间 ${v}。`,
    tailNote: (v) => `统计截至最后观测点（观测后 ${v} 未计入）。`,
    cycleUnstarted: (e, o) => `- 交付周期 未进入活跃即关闭，结束于 ${e}${o ? `，${o}` : ''}。`,
    cycleRange: (s, e, d, o) => `- 交付周期 ${s} 至 ${e}，${d}${o ? `，${o}` : ''}。`,
    cycleOpen: '尚未结束',
    refPrefix: '- 交付引用 ',
    noItems: '该时段暂无可展示的事项记录。',
    coverageIntro: '事项状态数据来自本机 Orca。未关闭事项只统计到最近一次读取观察点。',
    collectionHint: (m) => `采集提示 ${m}`,
    sourceRow: (n, a, c, p, e) =>
      `- ${n}。最近尝试 ${a}，最近完整扫描 ${c}。${p > 0 ? ` 发现或补读进行中，已发现待补读 ${p} 件。` : ''}${e ? ` ${e}` : ''}`,
    noSources: '当前无来源覆盖记录。',
    toWord: '至',
    scopeWord: '范围'
  },
  'en-US': {
    status: {
      planned: 'Planned',
      in_progress: 'In Progress',
      needs_you: 'Needs You',
      waiting: 'Waiting',
      done: 'Done',
      canceled: 'Canceled',
      unknown: 'Unknown'
    },
    metric: {
      in_progress: 'In-Progress Duration',
      needs_you: 'Waiting on Owner',
      waiting: 'Waiting on External'
    },
    weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    unknown: 'Unknown',
    uncategorized: 'Uncategorized',
    dailyTitle: 'Daily Time Report',
    weeklyTitle: 'Weekly Time Report',
    tzRange: (z, s, e) => `Time Zone: ${z}. Period: ${s} to ${e}.`,
    tzDay: (z, d) => `Time Zone: ${z}. Date: ${d}.`,
    secPersonal: '## Personal Pure Time',
    secDailyDist: '### Daily Breakdown',
    secConfirmed: '### Confirmed Entries',
    secPlans: '## Weekly Focus & Budgets',
    secBots: '## Bot Item Progress',
    secBotSummary: '### Bot Summary',
    secItemDetails: '### Item Details',
    secArchivedItems: '### Archived Items to Review',
    archiveHint:
      'These items retain their original history. Their durations are listed separately from Bot totals.',
    archiveReasons: {
      'unverified-source': 'The source of this old record is unverified.',
      'conflicting-history': 'Records from the same source have conflicting histories.'
    },
    secCoverage: '## Data Coverage',
    total: (v) => `Total: ${v}.`,
    pendingNote: 'There is a pending interrupted timer not yet included in totals.',
    noPlans: 'No weekly focus goals or budgets set.',
    allPersonal: 'All personal entries',
    itemPrefix: 'Item',
    budgetUnset: (a) => `Budget unset, weekly actual ${a}`,
    budgetSet: (b, a, d) => `Budget ${b}m, weekly actual ${a}, ${d}`,
    over: (v, p) => `over by ${v} (${p}%)`,
    met: 'met (100%)',
    remaining: (v, p) => `${v} remaining (${p}%)`,
    botIntro:
      'Sum adds durations across items. Union deduplicates overlaps within each Bot and status. Personal time is listed separately.',
    botHeaders: '| Bot | In-Progress | Waiting on Owner | Waiting on External | Coverage |',
    sumUnion: (s, u) => `Sum ${s}, Union ${u}`,
    partial: (n, g) => `${n} partial (${g} gap)`,
    openTail: (n, t) => `${n} open to last observation (${t} after)`,
    complete: 'Complete',
    ownerStatus: (o, s) => `Owner: ${o}. Current status: ${s}.`,
    itemUid: (k) => `Item ID: \`${k}\`.`,
    doneMeans: (t) => `Done means: ${t}`,
    personalLinked: (v) => `Linked personal time: ${v}.`,
    gapNote: (v) => `Incomplete status history. Gap: ${v}.`,
    tailNote: (v) => `Measured through last observation (${v} elapsed since not included).`,
    cycleUnstarted: (e, o) =>
      `- Delivery cycle: closed before active work at ${e}${o ? `, ${o}` : ''}.`,
    cycleRange: (s, e, d, o) => `- Delivery cycle: ${s} to ${e}, ${d}${o ? `, ${o}` : ''}.`,
    cycleOpen: 'Ongoing',
    refPrefix: '- Delivery ref: ',
    noItems: 'No Bot items recorded for this period.',
    coverageIntro:
      'Item status data is read locally from Orca. Open items are measured only up to their latest observation.',
    collectionHint: (m) => `Collection notice: ${m}`,
    sourceRow: (n, a, c, p, e) =>
      `- ${n}. Last attempt: ${a}, last full scan: ${c}.${p > 0 ? ` Syncing (${p} pending).` : ''}${e ? ` ${e}` : ''}`,
    noSources: 'No collection sources recorded.',
    toWord: '–',
    scopeWord: 'Scope'
  }
}
