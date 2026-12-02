import { clip, clock, editorTime, localDay, shiftDay } from './calendar.ts'
import {
  MINUTE,
  sameItem,
  type Collection,
  type DayBreakdown,
  type FinishedEntry,
  type ItemCache,
  type ItemRef,
  type MeasuredStatus,
  type ReportLocale,
  type Review
} from './domain.ts'
import {
  displayCategoryName,
  formatCycleDuration,
  formatMinutes,
  REPORT_STRINGS
} from './report-labels.ts'

export type ReportContext = {
  entries?: readonly FinishedEntry[]
  byDay?: readonly Pick<DayBreakdown, 'day' | 'actualMs'>[]
  itemLookup?: readonly Pick<ItemCache, 'runtimeId' | 'itemUid' | 'displayNumber' | 'title'>[]
  locale?: ReportLocale
}

const METRICS: MeasuredStatus[] = ['in_progress', 'needs_you', 'waiting']

function inlineText(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/[\\`[\]<>]/g, '\\$&')
}

function tableCell(value: string): string {
  return inlineText(value).replace(/\|/g, '\\|')
}

function safeHref(url: string): string {
  return url.replace(/[\s<>]/g, (char) => encodeURIComponent(char))
}

function endSentence(value: string, locale: ReportLocale): string {
  return /[。！？.!?]$/.test(value) ? value : `${value}${locale === 'en-US' ? '.' : '。'}`
}

function stamp(at: number | null, zone: string, locale: ReportLocale): string {
  if (at === null) {
    return REPORT_STRINGS[locale].unknown
  }
  return editorTime(at, zone).replace(/:00([+-]\d{2}:\d{2})$/, '$1')
}

function budgetSummary(
  budgetMinutes: number | null,
  actualMs: number,
  locale: ReportLocale
): string {
  const s = REPORT_STRINGS[locale]
  if (budgetMinutes === null) {
    return s.budgetUnset(formatMinutes(actualMs, locale))
  }
  const budgetMs = budgetMinutes * MINUTE
  const pct = Math.round((actualMs / budgetMs) * 100)
  const delta =
    actualMs > budgetMs
      ? s.over(formatMinutes(actualMs - budgetMs, locale), pct)
      : actualMs === budgetMs
        ? s.met
        : s.remaining(formatMinutes(budgetMs - actualMs, locale), pct)
  return s.budgetSet(budgetMinutes, formatMinutes(actualMs, locale), delta)
}

export function markdown(
  review: Review,
  collection: Collection,
  pending: boolean,
  context: ReportContext = {}
): string {
  const locale: ReportLocale = context.locale ?? 'zh-CN'
  const s = REPORT_STRINGS[locale]
  const { window, items, bots, categories, plans } = review
  const week = window.period === 'week'
  const day = week ? window.week : window.day
  const zone = window.timeZone
  const allKnownItems = [...(context.itemLookup ?? []), ...items.map((row) => row.item)]
  const findItem = (ref: ItemRef) => allKnownItems.find((candidate) => sameItem(candidate, ref))
  const botLabel = (id: string) =>
    collection.bots.find((bot) => bot.id === id)?.name ??
    items.find((item) => item.item.botId === id)?.item.owner ??
    id

  const personalLines: string[] = [
    s.total(formatMinutes(review.personalMs, locale)),
    ...(pending ? [s.pendingNote] : [])
  ]
  const activeCategories = categories.filter((category) => category.actualMs > 0)
  if (activeCategories.length) {
    personalLines.push(
      '',
      ...activeCategories.map(
        (category) =>
          `- ${inlineText(displayCategoryName(category, locale))} ${formatMinutes(category.actualMs, locale)}`
      )
    )
  }
  if (week && context.byDay?.length) {
    personalLines.push(
      '',
      s.secDailyDist,
      '',
      ...context.byDay.map(
        (row, index) =>
          `- ${row.day}（${s.weekdays[index]}） ${formatMinutes(row.actualMs, locale)}`
      )
    )
  }
  if (!week && context.entries?.length) {
    const dayRows = context.entries.flatMap((entry) => {
      const span = clip(entry, window)
      if (!span) {
        return []
      }
      const catObj = categories.find((value) => value.id === entry.categoryId)
      const cat = catObj ? displayCategoryName(catObj, locale) : s.uncategorized
      const endClock =
        localDay(span.endUtc - 1, zone) === localDay(span.endUtc, zone)
          ? clock(span.endUtc, zone)
          : '24:00'
      const linked = entry.itemRef ? findItem(entry.itemRef) : null
      const details = [
        entry.note ? inlineText(entry.note) : null,
        linked ? `${s.itemPrefix} #${linked.displayNumber} ${inlineText(linked.title)}` : null,
        formatMinutes(span.endUtc - span.startUtc, locale)
      ].filter(Boolean)
      return [
        `- ${clock(span.startUtc, zone)} ${s.toWord} ${endClock} · ${inlineText(cat)} · ${details.join(' · ')}`
      ]
    })
    if (dayRows.length) {
      personalLines.push('', s.secConfirmed, '', ...dayRows)
    }
  }

  const sep = locale === 'en-US' ? '. ' : '。'
  const endDot = locale === 'en-US' ? '.' : '。'
  const planLines = plans.length
    ? plans.map(({ plan, actualMs }) => {
        const catObj = plan.categoryId
          ? categories.find((value) => value.id === plan.categoryId)
          : null
        const category = catObj ? displayCategoryName(catObj, locale) : null
        const item = plan.itemRef ? findItem(plan.itemRef) : null
        const scope =
          [
            category && inlineText(category),
            item
              ? `${s.itemPrefix} #${item.displayNumber} ${inlineText(item.title)}`
              : plan.itemRef && `${s.itemPrefix} ${plan.itemRef.itemUid}`
          ]
            .filter(Boolean)
            .join(' · ') || s.allPersonal
        return `- ${inlineText(plan.goal)}${sep}${s.scopeWord} ${scope}${sep}${budgetSummary(plan.budgetMinutes, actualMs, locale)}${endDot}`
      })
    : [s.noPlans]

  const botLines: string[] = [s.botIntro]
  if (bots.length) {
    botLines.push(
      '',
      s.secBotSummary,
      '',
      s.botHeaders,
      '| --- | --- | --- | --- | --- |',
      ...bots.map((bot) => {
        const metricCell = (status: MeasuredStatus) =>
          s.sumUnion(
            formatMinutes(bot.sum[status], locale),
            formatMinutes(bot.union[status], locale)
          )
        const coverage = [
          bot.partialItems > 0
            ? s.partial(bot.partialItems, formatMinutes(bot.unknownMs - bot.tailUnknownMs, locale))
            : null,
          bot.openTailItems > 0
            ? s.openTail(bot.openTailItems, formatMinutes(bot.tailUnknownMs, locale))
            : null
        ]
          .filter(Boolean)
          .join(locale === 'en-US' ? '; ' : '；')
        return `| ${tableCell(botLabel(bot.botId))} | ${metricCell('in_progress')} | ${metricCell('needs_you')} | ${metricCell('waiting')} | ${coverage || s.complete} |`
      })
    )
  }
  if (items.length) {
    const confirmed = items.filter((row) => !row.archiveReason)
    const archived = items.filter((row) => row.archiveReason)
    if (confirmed.length) {
      botLines.push('', s.secItemDetails)
    }
    for (const row of [...confirmed, ...archived]) {
      if (row === archived[0]) {
        botLines.push('', s.secArchivedItems, '', s.archiveHint)
      }
      const {
        item,
        totals,
        cycles,
        unknownMs,
        tailUnknownMs,
        historyComplete,
        personalMs,
        archiveReason
      } = row
      const gapMs = unknownMs - tailUnknownMs
      const listSep = locale === 'en-US' ? ', ' : '，'
      botLines.push(
        '',
        `#### #${item.displayNumber} ${inlineText(item.title)}`,
        '',
        s.ownerStatus(inlineText(item.owner), s.status[item.status]),
        s.itemUid(`${item.runtimeId}/${item.itemUid}`),
        ...(archiveReason ? [s.archiveReasons[archiveReason]] : []),
        ...(item.doneMeans ? [s.doneMeans(endSentence(inlineText(item.doneMeans), locale))] : []),
        `${METRICS.map((status) => `${s.metric[status]} ${formatMinutes(totals[status], locale)}`).join(listSep)}${endDot}`,
        s.personalLinked(formatMinutes(personalMs, locale)),
        ...(!historyComplete ? [s.gapNote(formatMinutes(gapMs, locale))] : []),
        ...(historyComplete && tailUnknownMs > 0
          ? [s.tailNote(formatMinutes(tailUnknownMs, locale))]
          : []),
        ...cycles.map((cycle) =>
          cycle.unstarted
            ? s.cycleUnstarted(
                stamp(cycle.endUtc, zone, locale),
                cycle.outcome ? s.status[cycle.outcome] : ''
              )
            : s.cycleRange(
                stamp(cycle.startUtc, zone, locale),
                cycle.endUtc === null ? s.cycleOpen : stamp(cycle.endUtc, zone, locale),
                formatCycleDuration(cycle, locale),
                cycle.outcome ? s.status[cycle.outcome] : ''
              )
        ),
        ...item.links.map(
          (link) =>
            `${s.refPrefix}${link.url ? `[${inlineText(link.ref)}](<${safeHref(link.url)}>)` : inlineText(link.ref)}`
        )
      )
    }
  } else {
    botLines.push('', s.noItems)
  }

  const coverageLines: string[] = [
    s.coverageIntro,
    ...(collection.message ? [s.collectionHint(inlineText(collection.message))] : []),
    ...collection.sources.map((source) =>
      s.sourceRow(
        inlineText(botLabel(source.botId)),
        stamp(source.attemptedAt, zone, locale),
        stamp(source.completeAt, zone, locale),
        source.discoveryComplete && !source.pending ? 0 : source.pending,
        source.error ? inlineText(source.error) : null
      )
    ),
    ...(!collection.sources.length ? [s.noSources] : [])
  ]

  const periodLine = week
    ? s.tzRange(inlineText(zone), day, shiftDay(window.endDay, -1))
    : s.tzDay(inlineText(zone), day)

  return [
    `# ${day} ${week ? s.weeklyTitle : s.dailyTitle}`,
    periodLine,
    [s.secPersonal, '', ...personalLines].join('\n'),
    [s.secPlans, '', ...planLines].join('\n'),
    [s.secBots, '', ...botLines].join('\n'),
    [s.secCoverage, '', ...coverageLines].join('\n'),
    ''
  ].join('\n\n')
}
