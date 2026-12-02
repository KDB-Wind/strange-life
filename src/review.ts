import { clip, duration, reviewWindow, shiftDay } from './calendar.ts'
import {
  MINUTE,
  sameItem,
  type BotReview,
  type Category,
  type Cycle,
  type DayBreakdown,
  type FinishedEntry,
  type ItemArchiveReason,
  type ItemCache,
  type ItemEvent,
  type ItemReview,
  type ItemStatus,
  type MeasuredStatus,
  type Review,
  type ReviewWindow,
  type Span,
  type StatusSpan,
  type StatusTotals,
  type WeeklyPlan
} from './domain.ts'

export const STALE_TAIL_MS = 5 * MINUTE

export const STATUS_LABELS: Record<ItemStatus | 'unknown', string> = {
  planned: '计划中',
  in_progress: '进行中',
  needs_you: '等主人',
  waiting: '等外部',
  done: '已完成',
  canceled: '已取消',
  unknown: '未知'
}

function measured(status: ItemStatus): status is MeasuredStatus {
  return status === 'in_progress' || status === 'needs_you' || status === 'waiting'
}

function totalRecord(value: (status: MeasuredStatus) => number): StatusTotals {
  return {
    in_progress: value('in_progress'),
    needs_you: value('needs_you'),
    waiting: value('waiting')
  }
}

export function itemHistory(
  item: ItemCache,
  events: ItemEvent[],
  until: number
): {
  spans: StatusSpan[]
  cycles: Cycle[]
  complete: boolean
  tailSpan: Span | null
} {
  const spans: StatusSpan[] = []
  const cycles: Cycle[] = []
  let state: ItemStatus | null = null
  let complete = false
  let lastAt = item.createdAt
  let cycle: { startUtc: number | null } | null = null

  const addSpan = (startUtc: number, endUtc: number, status: StatusSpan['status']) => {
    if (endUtc > startUtc) {
      spans.push({ startUtc, endUtc, status })
    }
  }

  for (const event of events) {
    if (event.kind === 'activity') {
      continue
    }
    const at = Math.max(lastAt, event.at)
    if (event.kind === 'made') {
      complete =
        state === null &&
        event === events[0] &&
        event.at === item.createdAt &&
        event.data.status !== null
      addSpan(lastAt, at, 'unknown')
      state = event.data.status
      lastAt = at
      if (state && measured(state)) {
        cycle = { startUtc: at }
      }
      continue
    }
    const { from, to } = event.data
    const continuous = state !== null && from === state && event.at >= lastAt
    if (continuous && state) {
      if (state !== 'done' && state !== 'canceled') {
        addSpan(lastAt, at, state)
      }
    } else {
      complete = false
      addSpan(lastAt, at, 'unknown')
      cycle = from && measured(from) ? { startUtc: null } : null
    }
    if (to === 'done' || to === 'canceled') {
      if (from !== 'done' && from !== 'canceled') {
        const unstarted = !cycle && continuous && state === 'planned'
        cycles.push({
          startUtc: cycle?.startUtc ?? null,
          endUtc: at,
          outcome: to,
          ...(unstarted ? { unstarted: true } : {})
        })
      }
      cycle = null
    } else if (to && measured(to) && !cycle) {
      cycle = {
        startUtc:
          continuous || from === 'planned' || from === 'done' || from === 'canceled' ? at : null
      }
    } else if (!to) {
      complete = false
      cycle = null
    }
    state = to
    lastAt = at
  }

  let tailSpan: Span | null = null
  const matched =
    item.lastEventId === item.sourceHead && item.observedAt !== null && state === item.status
  if (!matched) {
    complete = false
    addSpan(lastAt, until, 'unknown')
  } else if (state && state !== 'done' && state !== 'canceled') {
    const observedEnd = Math.min(until, item.observedAt ?? lastAt)
    addSpan(lastAt, observedEnd, state)
    const tailStart = Math.max(lastAt, observedEnd)
    if (until > tailStart) {
      addSpan(tailStart, until, 'unknown')
      if (complete) {
        tailSpan = { startUtc: tailStart, endUtc: until }
      }
    }
  }
  if (cycle) {
    cycles.push({ startUtc: cycle.startUtc, endUtc: null, outcome: null })
  }
  return { spans, cycles, complete, tailSpan }
}

export function unionDuration(spans: Span[]): number {
  let total = 0
  let end = Number.NEGATIVE_INFINITY
  for (const span of [...spans].sort((a, b) => a.startUtc - b.startUtc || a.endUtc - b.endUtc)) {
    total += Math.max(0, span.endUtc - Math.max(end, span.startUtc))
    end = Math.max(end, span.endUtc)
  }
  return total
}

function cycleInWindow(cycle: Cycle, window: Span): boolean {
  if (cycle.unstarted && cycle.endUtc !== null) {
    return cycle.endUtc >= window.startUtc && cycle.endUtc < window.endUtc
  }
  return (
    (cycle.endUtc === null || cycle.endUtc > window.startUtc) &&
    (cycle.startUtc === null || cycle.startUtc < window.endUtc)
  )
}

export function buildReview(input: {
  window: ReviewWindow
  now: number
  categories: Category[]
  entries: FinishedEntry[]
  plans: WeeklyPlan[]
  items: ItemCache[]
  events: (item: ItemCache) => ItemEvent[]
  archiveReason?: (item: ItemCache) => ItemArchiveReason | null
}): Review {
  const { window, now, entries, categories, plans } = input
  const personal = entries.flatMap((entry) => {
    const span = clip(entry, window)
    return span ? [{ entry, ms: duration(span) }] : []
  })
  const sumPersonal = (filter: (entry: FinishedEntry) => boolean) =>
    personal.reduce((ms, value) => ms + (filter(value.entry) ? value.ms : 0), 0)
  const until = Math.min(now, window.endUtc)
  const items = input.items.flatMap((item) => {
    const { spans, cycles, complete, tailSpan } = itemHistory(item, input.events(item), until)
    const visible = spans.flatMap((span) => {
      const clipped = clip(span, window)
      return clipped ? [{ ...clipped, status: span.status }] : []
    })
    const personalMs = sumPersonal((entry) => sameItem(entry.itemRef, item))
    const relevant = cycles.filter((cycle) => cycleInWindow(cycle, window))
    const sum = (status: StatusSpan['status']) =>
      visible.reduce((ms, span) => ms + (span.status === status ? duration(span) : 0), 0)
    const totals = totalRecord(sum)
    const unknownMs = sum('unknown')
    const tailUnknownMs = tailSpan ? duration(clip(tailSpan, window)) : 0
    const historyComplete = complete && unknownMs === tailUnknownMs
    const hasMeasured = totals.in_progress > 0 || totals.needs_you > 0 || totals.waiting > 0
    if (
      (!visible.length && !relevant.length && !personalMs) ||
      (!hasMeasured && !relevant.length && !personalMs && historyComplete)
    ) {
      return []
    }
    const result: ItemReview = {
      item,
      archiveReason: input.archiveReason?.(item) ?? null,
      spans: visible,
      cycles: relevant,
      totals,
      unknownMs,
      tailUnknownMs,
      historyComplete,
      complete: historyComplete && unknownMs === 0,
      personalMs
    }
    return [result]
  })
  const groups = new Map<string, ItemReview[]>()
  for (const item of items) {
    if (item.archiveReason) {
      continue
    }
    const key = item.item.botId
    const group = groups.get(key)
    if (group) {
      group.push(item)
    } else {
      groups.set(key, [item])
    }
  }
  const bots: BotReview[] = [...groups].map(([botId, group]) => ({
    botId,
    sum: totalRecord((status) => group.reduce((ms, item) => ms + item.totals[status], 0)),
    union: totalRecord((status) =>
      unionDuration(group.flatMap((item) => item.spans.filter((span) => span.status === status)))
    ),
    unknownMs: group.reduce((ms, item) => ms + item.unknownMs, 0),
    tailUnknownMs: group.reduce((ms, item) => ms + item.tailUnknownMs, 0),
    partialItems: group.filter((item) => !item.historyComplete).length,
    openTailItems: group.filter((item) => item.historyComplete && item.tailUnknownMs > 0).length
  }))
  const week = reviewWindow({ day: window.day, period: 'week', timeZone: window.timeZone })
  return {
    window,
    items,
    bots,
    personalMs: sumPersonal(() => true),
    categories: categories.map((category) => ({
      ...category,
      actualMs: sumPersonal((entry) => entry.categoryId === category.id)
    })),
    plans: plans.map((plan) => ({
      plan,
      actualMs: entries.reduce(
        (ms, entry) =>
          ms +
          ((!plan.itemRef || sameItem(entry.itemRef, plan.itemRef)) &&
          (!plan.categoryId || entry.categoryId === plan.categoryId)
            ? duration(clip(entry, week))
            : 0),
        0
      )
    }))
  }
}

export function minutes(ms: number): string {
  if (ms > 0 && ms < MINUTE / 10) {
    return '< 0.1 分'
  }
  return `${Math.round((ms * 10) / MINUTE) / 10} 分`
}

export function cycleDuration(cycle: Cycle): string {
  if (cycle.unstarted) {
    return '未进入活跃即关闭'
  }
  if (cycle.startUtc === null) {
    return '起点未知'
  }
  if (cycle.endUtc === null) {
    return '尚未结束'
  }
  return minutes(cycle.endUtc - cycle.startUtc)
}

export function entriesByDay(entries: FinishedEntry[], window: ReviewWindow): DayBreakdown[] {
  return Array.from({ length: 7 }, (_, offset) => {
    const day = shiftDay(window.week, offset)
    const dayWindow = reviewWindow({ ...window, day, period: 'day' })
    const totals = new Map<string, number>()
    let actualMs = 0
    for (const entry of entries) {
      const ms = duration(clip(entry, dayWindow))
      if (ms > 0) {
        actualMs += ms
        totals.set(entry.categoryId, (totals.get(entry.categoryId) ?? 0) + ms)
      }
    }
    return {
      day,
      actualMs,
      byCategory: [...totals].map(([id, ms]) => ({ id, actualMs: ms }))
    }
  })
}
