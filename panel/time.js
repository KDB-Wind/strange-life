const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const formatters = new Map()

function formatter(zone) {
  let cached = formatters.get(zone)
  if (!cached) {
    cached = new Intl.DateTimeFormat('en-CA', {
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
    formatters.set(zone, cached)
  }
  return cached
}

export function parts(utc, zone) {
  const map = Object.fromEntries(
    formatter(zone)
      .formatToParts(utc)
      .map((p) => [p.type, p.value])
  )
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second)
  }
}

export function localDay(utc, zone) {
  const p = parts(utc, zone)
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export function clock(utc, zone) {
  const p = parts(utc, zone)
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

export function shiftDay(day, delta) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10)
}

export function weekdayIndex(day) {
  const [y, m, d] = day.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return (dow + 6) % 7
}

export function monday(day) {
  return shiftDay(day, -weekdayIndex(day))
}

function offsetAt(utc, zone) {
  const p = parts(utc, zone)
  return (
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) -
    Math.floor(utc / 1000) * 1000
  )
}

export function editorTime(utc, zone) {
  const p = parts(utc, zone)
  const offsetMin = Math.round(offsetAt(utc, zone) / MINUTE)
  const abs = Math.abs(offsetMin)
  const zoneSuffix = `${offsetMin < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
  const milli = ((utc % 1000) + 1000) % 1000
  const fraction = milli ? `.${String(milli).padStart(3, '0')}` : ''
  return `${localDay(utc, zone)} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}:${String(p.second).padStart(2, '0')}${fraction}${zoneSuffix}`
}

export function parseLocalTime(text, zone, errMsg) {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[T ]((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(
      text.trim()
    )
  if (!match) {
    throw new Error(errMsg)
  }
  const [, ys, ms, ds, hm, ss = '00', frac = '', offset] = match
  const year = Number(ys)
  const month = Number(ms)
  const day = Number(ds)
  const [hour, minute] = hm.split(':').map(Number)
  const second = Number(ss)
  const milli = frac ? Number(frac.padEnd(3, '0')) : 0
  const checkDate = new Date(Date.UTC(year, month - 1, day))
  if (
    year < 1900 ||
    year > 9998 ||
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() + 1 !== month ||
    checkDate.getUTCDate() !== day
  ) {
    throw new Error(errMsg)
  }
  if (offset) {
    const parsed = Date.parse(
      `${ys}-${ms}-${ds}T${hm}:${ss}.${String(milli).padStart(3, '0')}${offset}`
    )
    if (!Number.isFinite(parsed)) {
      throw new Error(errMsg)
    }
    return parsed
  }
  const nominal = Date.UTC(year, month - 1, day, hour, minute, second)
  const offsets = new Set([-DAY, 0, DAY].map((delta) => offsetAt(nominal + delta, zone)))
  const candidates = [...offsets]
    .map((delta) => nominal - delta)
    .filter((at) => offsetAt(at, zone) + at === nominal)
  if (candidates.length !== 1) {
    throw new Error(errMsg)
  }
  return candidates[0] + milli
}

export function clip(span, window) {
  const startUtc = Math.max(span.startUtc, window.startUtc)
  const endUtc = Math.min(span.endUtc, window.endUtc)
  return endUtc > startUtc ? { startUtc, endUtc } : null
}

export function daySpanFraction(span, window) {
  const total = Math.max(1, window.endUtc - window.startUtc)
  const left = Math.max(0, Math.min(100, ((span.startUtc - window.startUtc) / total) * 100))
  const width = Math.max(0.5, Math.min(100 - left, ((span.endUtc - span.startUtc) / total) * 100))
  return { left, width }
}

export { DAY, MINUTE }
