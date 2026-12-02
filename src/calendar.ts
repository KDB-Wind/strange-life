import { DAY, MINUTE, type ReviewWindow, type Span, type WindowQuery } from './domain.ts'

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(zone: string): Intl.DateTimeFormat {
  const existing = formatters.get(zone)
  if (existing) {
    return existing
  }
  const next = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  })
  if (formatters.size >= 32) {
    formatters.clear()
  }
  formatters.set(zone, next)
  return next
}

export function canonicalTimeZone(zone: string): string {
  try {
    return formatter(zone).resolvedOptions().timeZone
  } catch {
    throw new Error('请输入有效的 IANA 时区，例如 Asia/Shanghai。')
  }
}

export function dayNumber(day: string): number {
  const timestamp = Date.parse(`${day}T00:00:00.000Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== day ||
    day < '1900-01-01' ||
    day > '9998-12-31'
  ) {
    throw new Error('请输入有效日期，格式为 YYYY-MM-DD。')
  }
  return timestamp
}

export function shiftDay(day: string, delta: number): string {
  return new Date(dayNumber(day) + delta * DAY).toISOString().slice(0, 10)
}

export function monday(day: string): string {
  return shiftDay(day, -((new Date(dayNumber(day)).getUTCDay() + 6) % 7))
}

function clockParts(at: number, zone: string): Record<string, string> {
  return Object.fromEntries(
    formatter(zone)
      .formatToParts(at)
      .map((part) => [part.type, part.value])
  )
}

function partsDay(parts: Record<string, string>): string {
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`
}

export function localDay(at: number, zone: string): string {
  return partsDay(clockParts(at, zone))
}

export function clock(at: number, zone: string): string {
  const parts = clockParts(at, zone)
  return `${parts.hour}:${parts.minute}`
}

function offsetAt(at: number, zone: string): number {
  const parts = clockParts(at, zone)
  return (
    Date.parse(`${partsDay(parts)}T${parts.hour}:${parts.minute}:${parts.second}Z`) -
    Math.floor(at / 1000) * 1000
  )
}

export function editorTime(at: number, zone: string): string {
  const parts = clockParts(at, zone)
  const offset = Math.round(offsetAt(at, zone) / MINUTE)
  const abs = Math.abs(offset)
  const zoneSuffix = `${offset < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
  const milli = at % 1000
  const fraction = milli ? `.${String(milli).padStart(3, '0')}` : ''
  return `${partsDay(parts)} ${parts.hour}:${parts.minute}:${parts.second}${fraction}${zoneSuffix}`
}

export function parseEditorTime(value: string, zone: string): number {
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ]((?:[01]\d|2[0-3]):[0-5]\d)(:[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(
      value.trim()
    )
  if (!match) {
    throw new Error('时间格式为 YYYY-MM-DD HH:mm，可附带 UTC 偏移。')
  }
  const [, day, hm, seconds = ':00', offset] = match
  dayNumber(day)
  const wall = `${day}T${hm}${seconds}`
  if (offset) {
    return Date.parse(`${wall}${offset}`)
  }
  const nominal = Date.parse(`${wall}Z`)
  const offsets = new Set([-DAY, 0, DAY].map((delta) => offsetAt(nominal + delta, zone)))
  const candidates = [...offsets]
    .map((delta) => nominal - delta)
    .filter((at) => offsetAt(at, zone) + at === nominal)
  if (candidates.length === 0) {
    throw new Error('该本地时间因夏令时跳变而不存在。')
  }
  if (candidates.length > 1) {
    throw new Error('该本地时间出现两次，请填写 UTC 偏移，如 -07:00。')
  }
  return candidates[0]
}

function startOfDay(day: string, zone: string): number {
  const midnight = dayNumber(day)
  let lo = midnight - 2 * DAY
  let hi = midnight + 2 * DAY
  while (lo + 1 < hi) {
    const middle = Math.floor((lo + hi) / 2)
    if (localDay(middle, zone) < day) {
      lo = middle
    } else {
      hi = middle
    }
  }
  return hi
}

export function reviewWindow(query: WindowQuery): ReviewWindow {
  const week = monday(query.day)
  const first = query.period === 'week' ? week : query.day
  const endDay = shiftDay(first, query.period === 'week' ? 7 : 1)
  return {
    ...query,
    week,
    endDay,
    startUtc: startOfDay(first, query.timeZone),
    endUtc: startOfDay(endDay, query.timeZone)
  }
}

export function clip(span: Span, window: Span): Span | null {
  const startUtc = Math.max(span.startUtc, window.startUtc)
  const endUtc = Math.min(span.endUtc, window.endUtc)
  return endUtc > startUtc ? { startUtc, endUtc } : null
}

export function duration(span: Span | null): number {
  return span ? span.endUtc - span.startUtc : 0
}
