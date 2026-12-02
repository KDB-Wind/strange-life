import { ITEM_HISTORY_MISMATCH, type Collection, type ReportLocale } from './domain.ts'

const EXACT_EN: Record<string, string> = {
  '预期收到 JSON 对象。': 'Expected a JSON object.',
  '输入无效。': 'Invalid input.',
  '语言设置无效。': 'Invalid language setting.',
  '语言偏好无效。': 'Invalid language preference.',
  '事项标识无效。': 'Invalid Orca item reference.',
  '复盘 Bot 标识无效。': 'Invalid review Bot ID.',
  '复盘会话模式无效。': 'Invalid review delivery mode.',
  '报告周期无效。': 'Invalid report period.',
  '分类颜色无效。': 'Invalid category color.',
  '分类归档状态无效。': 'Invalid category archive state.',
  '分类排序无效。': 'Invalid category order.',
  '周起始日期须为星期一。': 'Week start date must be a Monday.',
  'Bot 选择无效。': 'Invalid Bot selection.',
  '未知台账命令。': 'Unknown ledger command.',
  '导出目录须为绝对路径或以 ~ 开头。': 'Export folder must be an absolute path or start with ~.',
  '导出目录包含非法字符。': 'Export folder contains invalid characters.',
  '请输入有效的 IANA 时区，例如 Asia/Shanghai。':
    'Enter a valid IANA time zone, such as America/New_York or Asia/Shanghai.',
  '请输入有效日期，格式为 YYYY-MM-DD。': 'Enter a valid date formatted as YYYY-MM-DD.',
  '时间格式为 YYYY-MM-DD HH:mm，可附带 UTC 偏移。':
    'Use YYYY-MM-DD HH:mm (with optional UTC offset such as -08:00).',
  '该本地时间因夏令时跳变而不存在。':
    'That local wall time does not exist due to a Daylight Saving Time transition.',
  '该本地时间出现两次，请填写 UTC 偏移，如 -07:00。':
    'That local wall time occurs twice; include a UTC offset such as -07:00.',
  '计时出现中断间隙，已转为待确认，请先核对并校正。':
    'Timer was interrupted by a gap and now awaits review. Please confirm or adjust it first.',
  '活动已变更，请刷新后再试。': 'This entry has changed. Refresh and try again.',
  '请选择现有分类。': 'Please choose an existing category.',
  '请选择已采集的事项。': 'Please choose a synced Orca item.',
  '这段时间与进行中或待确认的计时冲突，请先停止或校正该计时。':
    'This range overlaps an active or pending timer. Stop or resolve it first.',
  '这段时间与另一条个人活动重叠，请先调整起止时间。':
    'This range overlaps another confirmed entry. Adjust the start or end time.',
  '请先校正待确认的活动。': 'Please confirm or adjust the pending timer first.',
  '该活动已结束。': 'This timer has already finished.',
  '计时时间太短，请稍后再试。': 'Elapsed time is too short; wait a moment and try again.',
  '已有活动在计时或等待确认。': 'Another timer is already running or awaiting confirmation.',
  '结束须晚于开始，且不能晚于现在。':
    'End time must be after start time and cannot be in the future.',
  '请先停止正在计时的活动。': 'Stop the active timer before editing it.',
  '此活动已处理。': 'This pending timer has already been resolved.',
  '请先停止或处理当前计时，再删除记录。': 'Stop or resolve the timer before deleting entries.',
  '周重点已变更，请刷新后再试。': 'This weekly focus has changed. Refresh and try again.',
  '每周最多保留 8 个重点。': 'You can keep at most 8 focus goals per week.',
  '不能移动已保存的周重点。': 'A saved weekly focus cannot be moved to another week or time zone.',
  '已经有同名分类。': 'A category with this name already exists.',
  '至少需要保留一个启用中的分类。': 'At least one active category must remain.',
  '最多保留 16 个启用中的分类。': 'You can keep at most 16 active categories.',
  '最多保留 64 个分类。': 'You can keep at most 64 categories in total.',
  '请选择本机 Bot。': 'Please choose local Orca Bots.',
  '事项和事件来自不同来源。': 'Item and events came from different sources.',
  '上次采集已过期，请重新采集。': 'Last sync is stale. Click Sync Now to refresh.',
  '选定的 Bot 当前在本机不可读。': 'The selected Bot is currently unavailable on this computer.',
  '事项采集失败。': 'Failed to sync Bot items.',
  '事项事件游标未追平最新版本，稍后将重试。':
    'Item event cursor has not caught up to the latest version; will retry shortly.',
  '找不到 Orca CLI。请检查 Orca 安装和 PATH。':
    'Orca CLI was not found. Check your Orca installation and PATH.',
  'Orca CLI 返回了无效的 JSON。': 'Orca CLI returned invalid JSON.',
  'Orca CLI 返回数据超出单次读取上限。': 'Orca CLI output exceeded the single-read size limit.',
  'Orca CLI 读取超时。': 'Orca CLI timed out.',
  'Orca CLI 无法读取本机 Orca。': 'Orca CLI could not reach the local Orca app.',
  '无法确认本机 Orca 数据来源。请检查当前配置的 host-installation.json 后重试。':
    'Cannot verify the local Orca data source. Check host-installation.json in the current profile and retry.',
  [ITEM_HISTORY_MISMATCH]:
    'Orca item history differs from the saved cursor. Back up the ledger, restore the matching Orca item database, then retry.',
  'Orca 实例标识已变化，请重新采集。': 'Orca runtime ID changed. Please sync again.',
  'Orca CLI 缺少列表数据。': 'Orca CLI response was missing list data.',
  'Orca CLI 返回了无效的标识。': 'Orca CLI returned an invalid identifier.',
  'Orca CLI 返回了无效的事件游标。': 'Orca CLI returned an invalid event cursor.',
  '事项不属于选定的 Bot。': 'Item does not belong to the selected Bot.',
  'Orca CLI 返回了未知的事项状态。': 'Orca CLI returned an unknown item status.',
  '事项列表游标无效。': 'Invalid item list cursor.',
  'Orca CLI 返回了不同 Bot 的列表。': 'Orca CLI returned items for a different Bot.',
  '事项列表游标停止推进。': 'Item list pagination stopped advancing.',
  'Orca CLI 返回了不同的事项。': 'Orca CLI returned a different item.',
  '事项事件游标顺序异常。': 'Item event cursor order was invalid.',
  '事项事件游标停止推进。': 'Item event pagination stopped advancing.',
  '报告超出面板传输上限，请导出较短的周期。':
    'Report exceeded panel transfer size limit. Export a shorter period.',
  '请先在「设置」中指定用于复盘的本机 Bot。': 'Please select a local review Bot in Settings first.',
  '指定的复盘 Bot 当前不可用，请在「设置」中重新选择。':
    'The configured review Bot is currently unavailable. Re-select one in Settings.',
  '无法保存报告到指定目录，请检查路径权限。':
    'Could not save the report to the chosen folder. Check path and permissions.'
}

const INVALID_FIELD_EN: Record<string, string> = {
  记录编号: 'Invalid entry ID.',
  分类: 'Invalid category.',
  备注: 'Note is invalid or too long.',
  每日纯时间目标: 'Daily pure-time goal must be between 0 and 1440 minutes.',
  默认时区: 'Invalid default time zone.',
  报告导出目录: 'Invalid report export folder.',
  日报复盘提示词: 'Daily review prompt is too long (max 4000 chars).',
  周报复盘提示词: 'Weekly review prompt is too long (max 4000 chars).',
  复盘提示词: 'Review prompt is too long (max 4000 chars).',
  日期: 'Invalid date.',
  时区: 'Invalid time zone.',
  修订号: 'Invalid revision number.',
  开始时间: 'Invalid start time.',
  结束时间: 'Invalid end time.',
  分类名称: 'Category name is required (max 24 chars).',
  分类编号: 'Invalid category ID.',
  周起始日期: 'Invalid week start date.',
  周重点: 'Weekly focus goal is required (max 120 chars).',
  预算分钟: 'Budget must be between 1 and 10,080 minutes.',
  交付引用: 'Invalid delivery reference.',
  事项编号: 'Invalid item number.',
  事项标题: 'Invalid item title.',
  事项负责人: 'Invalid item owner.',
  完成标准: 'Invalid done-means text.',
  事项版本: 'Invalid item version.',
  事项创建时间: 'Invalid item creation timestamp.',
  事项更新时间: 'Invalid item update timestamp.',
  事项事件时间: 'Invalid item event timestamp.',
  事项事件类型: 'Invalid item event type.',
  'Bot 名称': 'Invalid Bot name.',
  事项列表游标: 'Invalid item list cursor.'
}

export function localizeMessage(message: string, locale: ReportLocale): string {
  if (locale !== 'en-US') {
    return message
  }
  const exact = EXACT_EN[message]
  if (exact) {
    return exact
  }
  const refused = /^Orca CLI 拒绝了读取请求(?:（([a-z_]{1,50})）)?。$/.exec(message)
  if (refused) {
    return refused[1]
      ? `Orca CLI rejected the request (${refused[1]}).`
      : 'Orca CLI rejected the request.'
  }
  const invalidField = /^(.+)无效。$/.exec(message)
  if (invalidField && INVALID_FIELD_EN[invalidField[1]]) {
    return INVALID_FIELD_EN[invalidField[1]]
  }
  if (message.includes('较新的台账版本')) {
    return 'This ledger database was created by a newer version of Strange Life. Please upgrade the plugin.'
  }
  return message
}

export function localizeError(error: unknown, locale: ReportLocale): unknown {
  if (locale !== 'en-US' || !(error instanceof Error)) {
    return error
  }
  const translated = localizeMessage(error.message, locale)
  if (translated === error.message) {
    return error
  }
  const next = new Error(translated)
  const code = (error as { code?: unknown }).code
  if (typeof code === 'string') {
    ;(next as { code?: string }).code = code
  }
  return next
}

export function localizeCollection(collection: Collection, locale: ReportLocale): Collection {
  if (locale !== 'en-US') {
    return collection
  }
  return {
    ...collection,
    message: collection.message ? localizeMessage(collection.message, locale) : null,
    sources: collection.sources.map((source) => ({
      ...source,
      error: source.error ? localizeMessage(source.error, locale) : null
    }))
  }
}
