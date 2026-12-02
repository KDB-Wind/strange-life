import { clock, editorTime, reviewWindow } from './calendar.ts'
import { runSyncSweep } from './cli-bots.ts'
import type { CliCommandContext } from './cli-options.ts'
import { Collector } from './collector.ts'
import { MINUTE, type Category, type PersonalEntry, type ReportLocale } from './domain.ts'
import { localizeCollection } from './error-i18n.ts'
import { reportFileName, saveReportToDisk } from './report-actions.ts'
import { displayCategoryName, formatMinutes } from './report-labels.ts'
import { markdown } from './report-markdown.ts'
import { buildReview, entriesByDay } from './review.ts'
import type { LedgerStore } from './store.ts'

function buildSnapshot(
  store: LedgerStore,
  options: { now: number; day: string; period: 'day' | 'week'; timeZone: string }
) {
  const window = reviewWindow({
    day: options.day,
    period: options.period,
    timeZone: options.timeZone
  })
  const week = reviewWindow({ ...window, period: 'week' })
  const catalog = store.source.catalog()
  const weekEntries = store.entries(week).map(catalog.withItemRef)
  const windowEntries = weekEntries.filter(
    (entry) => entry.startUtc < window.endUtc && entry.endUtc > window.startUtc
  )
  const categories = store.categories()
  const plans = store.plans(week).map(catalog.withItemRef)
  const timer = store.timer()
  const { items } = catalog
  const review = buildReview({
    window,
    now: options.now,
    categories,
    entries: weekEntries,
    plans,
    items: items.filter((item) => item.createdAt < window.endUtc),
    events: catalog.events,
    archiveReason: catalog.archiveReason
  })
  return {
    window,
    weekEntries,
    windowEntries,
    categories,
    items,
    review,
    timer: timer && catalog.withItemRef(timer)
  }
}

function formatTimerSummary(
  timer: PersonalEntry | null,
  categories: readonly Category[],
  now: number,
  timeZone: string,
  locale: ReportLocale
): string {
  if (!timer) {
    return locale === 'en-US' ? 'Idle (no active timer)' : '空闲（当前无进行中的计时）'
  }
  const cat = categories.find((c) => c.id === timer.categoryId)
  const catName = cat ? displayCategoryName(cat, locale) : timer.categoryId
  const note = timer.note ? ` · ${timer.note}` : ''
  const started = clock(timer.startUtc, timeZone)
  if (timer.state === 'running') {
    const elapsed = formatMinutes(Math.max(0, now - timer.startUtc), locale)
    return locale === 'en-US'
      ? `Running: ${catName}${note} (started ${started}, elapsed ${elapsed})`
      : `计时中：${catName}${note}（始于 ${started}，已计 ${elapsed}）`
  }
  if (timer.state === 'pending') {
    const trusted = clock(timer.trustedThrough, timeZone)
    return locale === 'en-US'
      ? `Pending review: ${catName}${note} (started ${started}, last heartbeat ${trusted}) — run "strange-life confirm --end <HH:MM|now|trusted>" or "strange-life discard"`
      : `待确认：${catName}${note}（始于 ${started}，最后心跳 ${trusted}）— 可运行 "strange-life confirm --end <HH:MM|now|trusted>" 或 "strange-life discard"`
  }
  return catName
}

export function cliStatus({
  store,
  now,
  day,
  timeZone,
  makeSource,
  nowFn,
  locale,
  values,
  dbPath,
  stdout
}: CliCommandContext): number {
  store.observeTimer(now)
  const { review, windowEntries, categories, timer } = buildSnapshot(store, {
    now,
    day,
    period: 'day',
    timeZone
  })
  const preferences = store.preferences()
  const collection = localizeCollection(
    new Collector(store.source, makeSource(), () => undefined, nowFn).state(),
    locale
  )
  const goalMinutes = preferences.dailyGoalMinutes
  const personalMinutes = Math.round((review.personalMs * 10) / MINUTE) / 10
  const goalProgressPct =
    goalMinutes > 0 ? Math.round((review.personalMs / (goalMinutes * MINUTE)) * 100) : null
  if (values.json) {
    stdout(
      JSON.stringify(
        {
          ok: true,
          dbPath,
          now,
          day,
          timeZone,
          locale,
          timer: timer
            ? {
                ...timer,
                categoryName:
                  categories.find((c) => c.id === timer.categoryId)?.name ?? timer.categoryId,
                elapsedMs: timer.state === 'running' ? Math.max(0, now - timer.startUtc) : undefined
              }
            : null,
          personalMs: review.personalMs,
          personalMinutes,
          dailyGoalMinutes: goalMinutes,
          goalProgressPct,
          entryCount: windowEntries.length,
          categories: review.categories.map((c) => ({
            ...c,
            displayName: displayCategoryName(c, locale),
            minutes: Math.round((c.actualMs * 10) / MINUTE) / 10
          })),
          plans: review.plans,
          collection
        },
        null,
        2
      )
    )
  } else {
    const lines = [
      locale === 'en-US'
        ? `Strange Life · ${day} (${timeZone})`
        : `奇特的一生 · ${day}（${timeZone}）`,
      `${locale === 'en-US' ? 'Timer' : '计时器'}: ${formatTimerSummary(timer, categories, now, timeZone, locale)}`,
      locale === 'en-US'
        ? `Pure time: ${formatMinutes(review.personalMs, locale)}${goalMinutes > 0 ? ` / ${goalMinutes}m (${goalProgressPct}%)` : ''} (${windowEntries.length} entries)`
        : `今日纯时间：${formatMinutes(review.personalMs, locale)}${goalMinutes > 0 ? ` / ${goalMinutes} 分（${goalProgressPct}%）` : ''}（${windowEntries.length} 条记录）`
    ]
    const nonZero = review.categories.filter((c) => c.actualMs > 0)
    if (nonZero.length) {
      lines.push(
        ...nonZero.map(
          (c) => `  - ${displayCategoryName(c, locale)}: ${formatMinutes(c.actualMs, locale)}`
        )
      )
    }
    stdout(lines.join('\n'))
  }
  return 0
}

export async function cliReport({
  store,
  now,
  values,
  makeSource,
  nowFn,
  locale,
  day,
  period,
  timeZone,
  reportsDir,
  dbPath,
  stdout,
  stderr
}: CliCommandContext): Promise<number> {
  store.observeTimer(now)
  const collectionRaw = values.sync
    ? await runSyncSweep(store, makeSource(), nowFn)
    : new Collector(store.source, makeSource(), () => undefined, nowFn).state()
  const collection = localizeCollection(collectionRaw, locale)
  const snapshot = buildSnapshot(store, { now: nowFn(), day, period, timeZone })
  const byDay =
    period === 'week' ? entriesByDay(snapshot.weekEntries, snapshot.review.window) : undefined
  const reportMd = markdown(snapshot.review, collection, snapshot.timer?.state === 'pending', {
    entries: period === 'day' ? snapshot.windowEntries : undefined,
    byDay,
    itemLookup: snapshot.items,
    locale
  })
  const reportDay = period === 'week' ? snapshot.review.window.week : snapshot.review.window.day
  const name = reportFileName(reportDay, period, locale)
  const saved = values.save
    ? saveReportToDisk({
        day: reportDay,
        period,
        locale,
        markdown: reportMd,
        exportDir: store.preferences().exportDir,
        defaultDir: reportsDir
      })
    : null

  if (values.json) {
    stdout(
      JSON.stringify(
        {
          ok: true,
          dbPath,
          day: reportDay,
          period,
          timeZone,
          locale,
          name,
          savedPath: saved?.path ?? null,
          timer: snapshot.timer,
          review: snapshot.review,
          entries: period === 'day' ? snapshot.windowEntries : snapshot.weekEntries,
          byDay: byDay ?? [],
          collection,
          markdown: reportMd
        },
        null,
        2
      )
    )
  } else {
    stdout(reportMd)
    if (saved) {
      stderr(locale === 'en-US' ? `Saved report to: ${saved.path}` : `报告已保存至：${saved.path}`)
    }
  }
  return 0
}

export function cliEntries(context: CliCommandContext): number {
  const { store, now, day, period, timeZone, locale, values, stdout } = context
  const snapshot = buildSnapshot(store, { now, day, period, timeZone })
  const rows = snapshot.windowEntries.map((entry) => {
    const cat = snapshot.categories.find((c) => c.id === entry.categoryId)
    return {
      ...entry,
      categoryName: cat ? displayCategoryName(cat, locale) : entry.categoryId,
      startLocal: editorTime(entry.startUtc, timeZone),
      endLocal: editorTime(entry.endUtc, timeZone),
      durationMinutes: Math.round(((entry.endUtc - entry.startUtc) * 10) / MINUTE) / 10
    }
  })
  if (values.json) {
    stdout(
      JSON.stringify(
        { ok: true, day, period, timeZone, total: rows.length, entries: rows },
        null,
        2
      )
    )
  } else if (!rows.length) {
    stdout(
      locale === 'en-US'
        ? `No confirmed entries for ${day} (${period}).`
        : `${day}（${period === 'week' ? '本周' : '当日'}）暂无已确认的个人记录。`
    )
  } else {
    stdout(
      rows
        .map(
          (r) =>
            `${clock(r.startUtc, timeZone)}–${clock(r.endUtc, timeZone)}  [${r.categoryName}]  ${formatMinutes(r.endUtc - r.startUtc, locale)}${r.note ? `  ${r.note}` : ''}`
        )
        .join('\n')
    )
  }
  return 0
}

export function cliCategories({ store, values, locale, stdout }: CliCommandContext): number {
  const all = store.categories()
  const list = values.all ? all : all.filter((c) => !c.archived)
  const formatted = list.map((c) => ({
    ...c,
    displayName: displayCategoryName(c, locale)
  }))
  if (values.json) {
    stdout(JSON.stringify({ ok: true, categories: formatted }, null, 2))
  } else {
    stdout(
      formatted
        .map(
          (c) =>
            `${c.id.padEnd(12)} ${c.displayName}  (${c.color})${c.archived ? ' [archived]' : ''}`
        )
        .join('\n')
    )
  }
  return 0
}
