import { clock, editorTime, localDay } from './calendar.ts'
import {
  normalizeNote,
  parseDurationMinutes,
  parseTimestamp,
  resolveCategory,
  type CliCommandContext
} from './cli-options.ts'
import { MINUTE } from './domain.ts'
import { invalid } from './input.ts'
import { displayCategoryName, formatMinutes } from './report-labels.ts'

export function cliStart({
  store,
  values,
  locale,
  now,
  timeZone,
  stdout
}: CliCommandContext): number {
  const category = resolveCategory(store.categories(), values.category, locale)
  const note = normalizeNote(values.note)
  const interrupted = store.observeTimer(now)
  const existing = store.timer()
  const activity = { categoryId: category.id, note, itemRef: null }
  if (values.switch && existing?.state === 'running') {
    store.change(
      { kind: 'switch', id: existing.id, revision: existing.revision, activity },
      now,
      interrupted
    )
  } else {
    store.change({ kind: 'start', activity }, now, interrupted)
  }
  const timer = store.timer()
  const catName = displayCategoryName(category, locale)
  if (values.json) {
    stdout(
      JSON.stringify(
        {
          ok: true,
          action: values.switch && existing?.state === 'running' ? 'switch' : 'start',
          timer,
          category: { id: category.id, name: catName, color: category.color }
        },
        null,
        2
      )
    )
  } else {
    stdout(
      locale === 'en-US'
        ? `Started timer: ${catName}${note ? ` — ${note}` : ''} (${clock(now, timeZone)})`
        : `已开始计时：${catName}${note ? ` — ${note}` : ''}（${clock(now, timeZone)}）`
    )
  }
  return 0
}

export function cliStop({ store, now, locale, values, stdout }: CliCommandContext): number {
  const interrupted = store.observeTimer(now)
  const existing = store.timer()
  if (!existing) {
    throw new Error(locale === 'en-US' ? 'No active timer to stop.' : '当前没有正在进行的计时。')
  }
  if (existing.state === 'pending') {
    throw new Error(
      locale === 'en-US'
        ? 'Active timer was interrupted and needs review. Run "strange-life confirm --end <HH:MM|now|trusted>" or "strange-life discard".'
        : '计时出现中断间隙，已转为待确认。请运行 "strange-life confirm --end <HH:MM|now|trusted>" 或 "strange-life discard"。'
    )
  }
  store.change({ kind: 'stop', id: existing.id, revision: existing.revision }, now, interrupted)
  const cat = store.categories().find((c) => c.id === existing.categoryId)
  const catName = cat ? displayCategoryName(cat, locale) : existing.categoryId
  const durationMs = now - existing.startUtc
  if (values.json) {
    stdout(
      JSON.stringify(
        {
          ok: true,
          action: 'stop',
          entry: {
            id: existing.id,
            categoryId: existing.categoryId,
            categoryName: catName,
            note: existing.note,
            startUtc: existing.startUtc,
            endUtc: now,
            durationMs
          }
        },
        null,
        2
      )
    )
  } else {
    stdout(
      locale === 'en-US'
        ? `Stopped timer: ${catName}${existing.note ? ` — ${existing.note}` : ''} (${formatMinutes(durationMs, locale)})`
        : `已停止计时：${catName}${existing.note ? ` — ${existing.note}` : ''}（${formatMinutes(durationMs, locale)}）`
    )
  }
  return 0
}

export function cliConfirm({
  store,
  now,
  locale,
  values,
  day,
  timeZone,
  stdout
}: CliCommandContext): number {
  store.observeTimer(now)
  const pending = store.timer()
  if (!pending || pending.state !== 'pending') {
    throw new Error(
      locale === 'en-US'
        ? 'There is no pending interrupted timer to confirm.'
        : '当前没有待确认的中断计时。'
    )
  }
  const category = values.category
    ? resolveCategory(store.categories(), values.category, locale)
    : store.categories().find((c) => c.id === pending.categoryId)
  if (!category) {
    invalid('请选择现有分类。')
  }
  const startDay = localDay(pending.startUtc, timeZone)
  const startUtc = values.start
    ? parseTimestamp(values.start, values.day ? day : startDay, timeZone, now)
    : pending.startUtc
  const endUtc = values.end
    ? parseTimestamp(values.end, values.day ? day : startDay, timeZone, now, pending.trustedThrough)
    : pending.trustedThrough
  const note = values.note !== undefined ? normalizeNote(values.note) : pending.note
  store.change(
    {
      kind: 'save-entry',
      id: pending.id,
      revision: pending.revision,
      entry: {
        categoryId: category.id,
        note,
        itemRef: pending.itemRef,
        startUtc,
        endUtc
      }
    },
    now
  )
  const catName = displayCategoryName(category, locale)
  if (values.json) {
    stdout(
      JSON.stringify(
        {
          ok: true,
          action: 'confirm',
          entry: {
            id: pending.id,
            categoryId: category.id,
            categoryName: catName,
            note,
            startUtc,
            endUtc,
            durationMs: endUtc - startUtc
          }
        },
        null,
        2
      )
    )
  } else {
    stdout(
      locale === 'en-US'
        ? `Confirmed pending timer: ${catName} ${clock(startUtc, timeZone)}–${clock(endUtc, timeZone)} (${formatMinutes(endUtc - startUtc, locale)})`
        : `已确认待核对计时：${catName} ${clock(startUtc, timeZone)}–${clock(endUtc, timeZone)}（${formatMinutes(endUtc - startUtc, locale)}）`
    )
  }
  return 0
}

export function cliDiscard({ store, now, locale, values, stdout }: CliCommandContext): number {
  store.observeTimer(now)
  const pending = store.timer()
  if (!pending || pending.state !== 'pending') {
    throw new Error(
      locale === 'en-US'
        ? 'There is no pending interrupted timer to discard.'
        : '当前没有待确认的中断计时。'
    )
  }
  store.change({ kind: 'discard-pending', id: pending.id, revision: pending.revision }, now)
  if (values.json) {
    stdout(JSON.stringify({ ok: true, action: 'discard', id: pending.id }, null, 2))
  } else {
    stdout(locale === 'en-US' ? 'Discarded pending interrupted timer.' : '已丢弃待确认的中断计时。')
  }
  return 0
}

export function cliLog({
  store,
  now,
  locale,
  values,
  day,
  timeZone,
  stdout
}: CliCommandContext): number {
  const category = resolveCategory(store.categories(), values.category, locale)
  const note = normalizeNote(values.note)
  if (values.start && values.end && values.duration) {
    throw new Error(
      locale === 'en-US'
        ? 'Provide either --start and --end, or --duration with at most one of --start/--end.'
        : '请提供 --start 和 --end，或用 --duration 搭配至多一个起止时间。'
    )
  }
  let startUtc: number
  let endUtc: number
  if (values.duration) {
    const durationMs = Math.round(parseDurationMinutes(values.duration, locale) * MINUTE)
    if (values.start) {
      startUtc = parseTimestamp(values.start, day, timeZone, now)
      endUtc = startUtc + durationMs
    } else if (values.end) {
      endUtc = parseTimestamp(values.end, day, timeZone, now)
      startUtc = endUtc - durationMs
    } else {
      endUtc = now
      startUtc = now - durationMs
    }
  } else if (values.start && values.end) {
    startUtc = parseTimestamp(values.start, day, timeZone, now)
    endUtc = parseTimestamp(values.end, day, timeZone, now)
  } else {
    throw new Error(
      locale === 'en-US'
        ? 'Missing time span. Pass --start and --end, or --duration <minutes>.'
        : '缺少时间范围。请提供 --start 与 --end，或提供 --duration <分钟>。'
    )
  }
  const interrupted = store.observeTimer(now)
  store.change(
    {
      kind: 'save-entry',
      id: null,
      revision: null,
      entry: {
        categoryId: category.id,
        note,
        itemRef: null,
        startUtc,
        endUtc
      }
    },
    now,
    interrupted
  )
  const catName = displayCategoryName(category, locale)
  const durationMs = endUtc - startUtc
  if (values.json) {
    stdout(
      JSON.stringify(
        {
          ok: true,
          action: 'log',
          entry: {
            categoryId: category.id,
            categoryName: catName,
            note,
            startUtc,
            endUtc,
            startLocal: editorTime(startUtc, timeZone),
            endLocal: editorTime(endUtc, timeZone),
            durationMs
          }
        },
        null,
        2
      )
    )
  } else {
    stdout(
      locale === 'en-US'
        ? `Logged ${catName}: ${clock(startUtc, timeZone)}–${clock(endUtc, timeZone)} (${formatMinutes(durationMs, locale)})${note ? ` — ${note}` : ''}`
        : `已补录 ${catName}：${clock(startUtc, timeZone)}–${clock(endUtc, timeZone)}（${formatMinutes(durationMs, locale)}）${note ? ` — ${note}` : ''}`
    )
  }
  return 0
}
