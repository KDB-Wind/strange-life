import {
  isHexColor,
  isUuid,
  type Activity,
  type Change,
  type ExportRequest,
  type ItemRef,
  type ReadRequest,
  type ReportLocale,
  type SendReviewRequest,
  type UserPreferences,
  type WindowQuery
} from './domain.ts'
import { isAbsolute } from 'node:path'
import { dayNumber, monday, canonicalTimeZone } from './calendar.ts'

export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || !value || Array.isArray(value)) {
    throw new Error('预期收到 JSON 对象。')
  }
  return Object.fromEntries(Object.entries(value))
}

export function string(value: unknown, limit: number, name: string, blank = false): string {
  if (typeof value !== 'string' || value.length > limit || (!blank && !value.trim())) {
    throw new Error(`${name}无效。`)
  }
  return value.trim()
}

export function integer(
  value: unknown,
  name: string,
  min = 0,
  max = Number.MAX_SAFE_INTEGER
): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name}无效。`)
  }
  return value
}

function optionalId(value: unknown): string | null {
  return value === null ? null : string(value, 64, '记录编号')
}

function optionalLocale(value: unknown): ReportLocale | undefined {
  if (value === undefined) {
    return undefined
  }
  if (value === 'zh-CN' || value === 'en-US') {
    return value
  }
  throw new Error('语言设置无效。')
}

function itemRef(value: unknown): ItemRef | null {
  if (value === null) {
    return null
  }
  const { runtimeId, itemUid } = record(value)
  if (!isUuid(runtimeId) || !isUuid(itemUid)) {
    throw new Error('事项标识无效。')
  }
  return { runtimeId, itemUid }
}

function activity(value: unknown): Activity {
  const data = record(value)
  return {
    categoryId: string(data.categoryId, 64, '分类'),
    note: string(data.note, 500, '备注', true),
    itemRef: itemRef(data.itemRef)
  }
}

function preferencesPatch(value: unknown): Partial<UserPreferences> {
  const data = record(value)
  const patch: Partial<UserPreferences> = {}
  if (data.locale !== undefined) {
    if (data.locale !== 'auto' && data.locale !== 'zh-CN' && data.locale !== 'en-US') {
      throw new Error('语言偏好无效。')
    }
    patch.locale = data.locale
  }
  if (data.dailyGoalMinutes !== undefined) {
    patch.dailyGoalMinutes = integer(data.dailyGoalMinutes, '每日纯时间目标', 0, 1440)
  }
  if (data.defaultTimeZone !== undefined) {
    const raw = string(data.defaultTimeZone, 100, '默认时区', true)
    patch.defaultTimeZone = raw ? canonicalTimeZone(raw) : ''
  }
  if (data.exportDir !== undefined) {
    const dir = string(data.exportDir, 400, '报告导出目录', true)
    if (/[\u0000-\u001f\u007f]/.test(dir)) {
      throw new Error('导出目录包含非法字符。')
    }
    if (dir && dir !== '~' && !dir.startsWith('~/') && !dir.startsWith('~\\') && !isAbsolute(dir)) {
      throw new Error('导出目录须为绝对路径或以 ~ 开头。')
    }
    patch.exportDir = dir
  }
  if (data.reviewBotId !== undefined) {
    if (data.reviewBotId === null || data.reviewBotId === '') {
      patch.reviewBotId = null
    } else if (isUuid(data.reviewBotId)) {
      patch.reviewBotId = data.reviewBotId
    } else {
      throw new Error('复盘 Bot 标识无效。')
    }
  }
  if (data.reviewChatMode !== undefined) {
    if (data.reviewChatMode !== 'new' && data.reviewChatMode !== 'home') {
      throw new Error('复盘会话模式无效。')
    }
    patch.reviewChatMode = data.reviewChatMode
  }
  if (data.reviewPromptDaily !== undefined) {
    patch.reviewPromptDaily = string(data.reviewPromptDaily, 4000, '日报复盘提示词', true)
  }
  if (data.reviewPromptWeekly !== undefined) {
    patch.reviewPromptWeekly = string(data.reviewPromptWeekly, 4000, '周报复盘提示词', true)
  }
  return patch
}

export function validated<T>(parse: () => T): T {
  try {
    return parse()
  } catch (error) {
    throw Object.assign(new Error(error instanceof Error ? error.message : '输入无效。'), {
      code: 'invalid_params'
    })
  }
}

export function query(value: unknown): WindowQuery {
  const data = record(value)
  const day = string(data.day, 10, '日期')
  dayNumber(day)
  if (data.period !== 'day' && data.period !== 'week') {
    throw new Error('报告周期无效。')
  }
  return {
    day,
    period: data.period,
    timeZone: canonicalTimeZone(string(data.timeZone, 100, '时区'))
  }
}

export function exportRequest(value: unknown): ExportRequest {
  const data = record(value)
  return { ...query(data), locale: optionalLocale(data.locale) }
}

export function sendReviewRequest(value: unknown): SendReviewRequest {
  const data = record(value)
  const base = exportRequest(data)
  const botId =
    data.botId === undefined
      ? undefined
      : data.botId === null || data.botId === ''
        ? null
        : isUuid(data.botId)
          ? data.botId
          : invalid('复盘 Bot 标识无效。')
  const chatMode =
    data.chatMode === undefined
      ? undefined
      : data.chatMode === 'new' || data.chatMode === 'home'
        ? data.chatMode
        : invalid('复盘会话模式无效。')
  const prompt =
    data.prompt === undefined ? undefined : string(data.prompt, 4000, '复盘提示词', true)
  return { ...base, botId, chatMode, prompt }
}

export function readRequest(value: unknown): ReadRequest {
  if (value == null) {
    return null
  }
  const data = record(value)
  const hostLocale =
    data.hostLocale === undefined ? undefined : string(data.hostLocale, 32, '语言设置', true)
  if (data.day === undefined && data.timeZone === undefined) {
    if (data.period === 'day' || data.period === 'week') {
      return hostLocale ? { period: data.period, hostLocale } : { period: data.period }
    }
    if (data.period === undefined && hostLocale !== undefined) {
      return hostLocale ? { hostLocale } : null
    }
  }
  const base = query(data)
  return hostLocale ? { ...base, hostLocale } : base
}

export function changeInput(value: unknown): Change {
  const data = record(value)
  switch (data.kind) {
    case 'start':
      return { kind: data.kind, activity: activity(data.activity) }
    case 'switch':
      return {
        kind: data.kind,
        id: string(data.id, 64, '记录编号'),
        revision: integer(data.revision, '修订号', 1),
        activity: activity(data.activity)
      }
    case 'stop':
    case 'discard-pending':
    case 'remove-entry':
    case 'remove-plan':
      return {
        kind: data.kind,
        id: string(data.id, 64, '记录编号'),
        revision: integer(data.revision, '修订号', 1)
      }
    case 'save-entry': {
      const entry = record(data.entry)
      const id = optionalId(data.id)
      return {
        kind: data.kind,
        id,
        revision: id ? integer(data.revision, '修订号', 1) : null,
        entry: {
          ...activity(entry),
          startUtc: integer(entry.startUtc, '开始时间', 0, 253402300799999),
          endUtc: integer(entry.endUtc, '结束时间', 0, 253402300799999)
        }
      }
    }
    case 'save-category': {
      const color =
        data.color === undefined
          ? undefined
          : isHexColor(data.color)
            ? data.color.toLowerCase()
            : invalid('分类颜色无效。')
      const archived =
        data.archived === undefined
          ? undefined
          : typeof data.archived === 'boolean'
            ? data.archived
            : invalid('分类归档状态无效。')
      return {
        kind: data.kind,
        id: optionalId(data.id),
        name: string(data.name, 24, '分类名称'),
        color,
        archived
      }
    }
    case 'remove-category':
      return { kind: data.kind, id: string(data.id, 64, '分类编号') }
    case 'reorder-categories': {
      if (
        !Array.isArray(data.ids) ||
        !data.ids.length ||
        data.ids.length > 64 ||
        !data.ids.every((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 64)
      ) {
        throw new Error('分类排序无效。')
      }
      return { kind: data.kind, ids: [...new Set(data.ids)] }
    }
    case 'save-plan': {
      const id = optionalId(data.id)
      const plan = record(data.plan)
      const week = string(plan.week, 10, '周起始日期')
      if (monday(week) !== week) {
        throw new Error('周起始日期须为星期一。')
      }
      return {
        kind: data.kind,
        id,
        plan: {
          week,
          timeZone: canonicalTimeZone(string(plan.timeZone, 100, '时区')),
          goal: string(plan.goal, 120, '周重点'),
          itemRef: itemRef(plan.itemRef),
          categoryId: optionalId(plan.categoryId),
          budgetMinutes:
            plan.budgetMinutes === null ? null : integer(plan.budgetMinutes, '预算分钟', 1, 10_080),
          revision: id ? integer(plan.revision, '修订号', 1) : 0
        }
      }
    }
    case 'select-bots': {
      if (!Array.isArray(data.ids) || data.ids.length > 64 || !data.ids.every(isUuid)) {
        throw new Error('Bot 选择无效。')
      }
      return { kind: data.kind, ids: [...new Set(data.ids)] }
    }
    case 'save-preferences':
      return { kind: data.kind, patch: preferencesPatch(data.patch) }
    default:
      throw new Error('未知台账命令。')
  }
}

export function invalid(message: string): never {
  throw Object.assign(new Error(message), { code: 'invalid_params' })
}

export function conflict(message: string): never {
  throw Object.assign(new Error(message), { code: 'conflict' })
}
