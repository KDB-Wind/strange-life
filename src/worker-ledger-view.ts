import { localDay, reviewWindow } from './calendar.ts'
import type { Collection, LedgerView, ReadRequest, ReportLocale } from './domain.ts'
import { reportFileName } from './report-actions.ts'
import { markdown } from './report-markdown.ts'
import { buildReview, entriesByDay } from './review.ts'
import { defaultZone, mergeReferencedItems } from './status-bar.ts'
import type { LedgerStore } from './store.ts'

export function readWorkerSnapshot(store: LedgerStore, request: ReadRequest, now: number) {
  const preferences = store.preferences()
  const full = request && 'day' in request ? request : null
  const period = request && 'period' in request ? request.period : 'day'
  const timeZone = full?.timeZone ?? defaultZone(preferences.defaultTimeZone)
  const date = localDay(now, timeZone)
  const window = reviewWindow(full ?? { day: date, period, timeZone })
  const week = reviewWindow({ ...window, period: 'week' })
  const catalog = store.source.catalog()
  const weekEntries = store.entries(week).map(catalog.withItemRef)
  const categories = store.categories()
  const plans = store.plans(week).map(catalog.withItemRef)
  const timer = store.timer()
  const { items } = catalog
  const review = buildReview({
    window,
    now,
    categories,
    entries: weekEntries,
    plans,
    items: items.filter((item) => item.createdAt < window.endUtc),
    events: catalog.events,
    archiveReason: catalog.archiveReason
  })
  return {
    now,
    date,
    timeZone,
    preferences,
    weekEntries,
    categories,
    plans,
    items,
    archiveReason: catalog.archiveReason,
    review,
    timer: timer && catalog.withItemRef(timer)
  }
}

export function workerLedgerView(
  snapshot: ReturnType<typeof readWorkerSnapshot>,
  collection: Collection,
  reportsDir: string
): LedgerView {
  const {
    now,
    date,
    timeZone,
    preferences,
    weekEntries,
    categories,
    plans,
    items,
    review,
    timer,
    archiveReason
  } = snapshot
  const rows = weekEntries.filter(
    (entry) => entry.startUtc < review.window.endUtc && entry.endUtc > review.window.startUtc
  )
  const choices = mergeReferencedItems(
    items.filter((item) => !archiveReason(item)).slice(0, 150),
    [
      timer?.itemRef ?? null,
      ...rows.map((entry) => entry.itemRef),
      ...plans.map((plan) => plan.itemRef)
    ],
    items
  )
  return {
    now,
    date,
    timeZone,
    timer,
    categories,
    itemChoices: choices.map((item) => ({
      ref: { runtimeId: item.runtimeId, itemUid: item.itemUid },
      label: `${item.owner} #${item.displayNumber} ${item.title}`
    })),
    entries: rows.slice(-100),
    entryTotal: rows.length,
    itemTotal: review.items.length,
    collection,
    byDay: review.window.period === 'week' ? entriesByDay(weekEntries, review.window) : [],
    review: {
      ...review,
      items: [
        ...review.items.filter((row) => !row.archiveReason).slice(0, 40),
        ...review.items.filter((row) => row.archiveReason).slice(0, 40)
      ].map((row) => ({
        ...row,
        spans: row.spans.slice(-12),
        cycles: row.cycles.slice(-12),
        item: { ...row.item, links: row.item.links.slice(0, 12) }
      }))
    },
    preferences,
    defaultExportDir: reportsDir
  }
}

export function renderWorkerReport(
  snapshot: ReturnType<typeof readWorkerSnapshot>,
  locale: ReportLocale,
  collection: Collection
) {
  const { preferences, weekEntries, items, review, timer } = snapshot
  const windowEntries = weekEntries.filter(
    (entry) => entry.startUtc < review.window.endUtc && entry.endUtc > review.window.startUtc
  )
  const report = markdown(review, collection, timer?.state === 'pending', {
    entries: review.window.period === 'day' ? windowEntries : undefined,
    byDay: review.window.period === 'week' ? entriesByDay(weekEntries, review.window) : undefined,
    itemLookup: items,
    locale
  })
  if (Buffer.byteLength(report, 'utf8') > 950_000) {
    throw new Error('报告超出面板传输上限，请导出较短的周期。')
  }
  const day = review.window.period === 'week' ? review.window.week : review.window.day
  return {
    day,
    period: review.window.period,
    locale,
    preferences,
    name: reportFileName(day, review.window.period, locale),
    markdown: report
  }
}
