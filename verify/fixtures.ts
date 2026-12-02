import { reviewWindow } from '../src/calendar.ts'
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PREFERENCES,
  type Category,
  type Collection,
  type FinishedEntry,
  type ItemCache,
  type ItemEvent,
  type ItemSnapshot,
  type ItemStatus,
  type LedgerView,
  type WeeklyPlan
} from '../src/domain.ts'

export const TEST_BOT_ID = '00000000-0000-4000-8000-000000000001'

export const FIXTURE_CATEGORIES: Category[] = DEFAULT_CATEGORIES.map((category) => ({
  ...category,
  archived: false
}))
import { buildReview, entriesByDay } from '../src/review.ts'

export const RUNTIME = 'be7a9282-bbde-4da0-a0bc-475b45e65eb2'
export const ITEM_A = '7e1ed128-1ead-4000-a2dd-f47e97da14c0'
export const ITEM_B = 'cdfaa4cb-278d-43e1-92cd-af9c430c9ef6'
export const DATE = '2026-11-30'
export const at = (time: string) => Date.parse(`${DATE}T${time}:00Z`)

export function snapshot(uid: string, head: string, status: ItemStatus = 'done'): ItemSnapshot {
  const first = uid === ITEM_A
  return {
    runtimeId: RUNTIME,
    botId: TEST_BOT_ID,
    itemUid: uid,
    displayNumber: first ? 101 : 102,
    title: first ? '校对十一月读书笔记' : '整理待交付的复盘提纲',
    owner: '示例分析 Bot',
    status,
    doneMeans: '给出已校对的笔记和可打开的交付地址。',
    links: first
      ? [{ kind: 'url', ref: 'https://example.org/review', url: 'https://example.org/review' }]
      : [],
    version: Number(head.slice(1)),
    sourceHead: head,
    createdAt: at('09:00'),
    updatedAt: at('11:30')
  }
}

export function cache(item: ItemSnapshot, observedAt = at('12:00')): ItemCache {
  return { ...item, lastEventId: item.sourceHead, observedAt }
}

export function steps(
  uid: string,
  rows: ([string, string, ItemStatus] | [string, string, ItemStatus, ItemStatus])[]
): ItemEvent[] {
  return rows.map(([eventId, time, from, to]) => {
    const base = { runtimeId: RUNTIME, itemUid: uid, eventId, at: at(time) }
    return to
      ? { ...base, kind: 'status', data: { from, to } }
      : { ...base, kind: 'made', data: { status: from } }
  })
}

export const historyA = steps(ITEM_A, [
  ['e1', '09:00', 'planned'],
  ['e2', '09:15', 'planned', 'in_progress'],
  ['e3', '09:45', 'in_progress', 'waiting'],
  ['e4', '10:00', 'waiting', 'needs_you'],
  ['e5', '10:10', 'needs_you', 'in_progress'],
  ['e6', '10:30', 'in_progress', 'done'],
  ['e7', '11:00', 'done', 'in_progress'],
  ['e8', '11:30', 'in_progress', 'canceled']
])
export const historyB = steps(ITEM_B, [
  ['e20', '09:00', 'planned'],
  ['e21', '09:30', 'planned', 'in_progress'],
  ['e22', '10:00', 'in_progress', 'done']
])

export function exampleView(
  period: 'day' | 'week',
  variant: 'today' | 'pending' | 'stale' = 'today'
): LedgerView {
  const now = at('12:00')
  const window = reviewWindow({ period, day: DATE, timeZone: 'Asia/Shanghai' })
  const items = [cache(snapshot(ITEM_A, 'e8', 'canceled')), cache(snapshot(ITEM_B, 'e22'))]
  const itemRef = { runtimeId: RUNTIME, itemUid: ITEM_A }
  const entries: FinishedEntry[] = [
    {
      id: '1',
      state: 'finished',
      provenance: 'timer',
      revision: 1,
      changedAt: at('11:00'),
      categoryId: 'work',
      note: '校对十一月读书笔记',
      itemRef,
      startUtc: at('10:00'),
      endUtc: at('11:00')
    },
    {
      id: '2',
      state: 'finished',
      provenance: 'manual',
      revision: 1,
      changedAt: at('11:45'),
      categoryId: 'exercise',
      note: '午间散步',
      itemRef: null,
      startUtc: at('11:25'),
      endUtc: at('11:45')
    }
  ]
  const plans: WeeklyPlan[] = [
    {
      id: '3',
      week: window.week,
      timeZone: window.timeZone,
      goal: '交付本月读书笔记',
      itemRef,
      categoryId: 'work',
      budgetMinutes: 90,
      revision: 1
    }
  ]
  const collection: Collection = {
    state: variant === 'stale' ? 'stale' : 'ready',
    runtimeId: RUNTIME,
    bots: [{ id: TEST_BOT_ID, name: items[0].owner }],
    selected: [TEST_BOT_ID],
    message: variant === 'stale' ? 'Orca CLI 无法读取本机 Orca。' : null,
    sources: [
      {
        botId: TEST_BOT_ID,
        attemptedAt: now,
        completeAt: at('11:45'),
        discoveryComplete: true,
        pending: 0,
        error: null
      }
    ]
  }
  return {
    now,
    date: DATE,
    timeZone: window.timeZone,
    entries,
    categories: FIXTURE_CATEGORIES,
    timer:
      variant === 'pending'
        ? {
            id: '4',
            revision: 2,
            state: 'pending',
            startUtc: at('11:50'),
            trustedThrough: at('11:55'),
            changedAt: now,
            detectedAt: now,
            categoryId: 'study',
            itemRef: null,
            note: '阅读进度'
          }
        : null,
    itemChoices: items.map((item) => ({
      ref: { runtimeId: RUNTIME, itemUid: item.itemUid },
      label: `#${item.displayNumber} ${item.title}`
    })),
    collection,
    byDay: entriesByDay(entries, window),
    entryTotal: 2,
    itemTotal: 2,
    review: buildReview({
      window,
      now,
      categories: FIXTURE_CATEGORIES,
      entries,
      plans,
      items,
      events: (item) => (item.itemUid === ITEM_A ? historyA : historyB)
    }),
    preferences: { ...DEFAULT_PREFERENCES },
    defaultExportDir: ''
  }
}
