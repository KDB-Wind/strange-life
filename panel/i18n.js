export const PALETTE = [
  '#c98a3a',
  '#3a8f85',
  '#4d9a6a',
  '#5b8def',
  '#7b78c7',
  '#cf6a6a',
  '#c8749c',
  '#7a8494'
]

const DEFAULT_EN_CATS = {
  work: { zh: '工作', en: 'Work' },
  study: { zh: '学习', en: 'Study' },
  exercise: { zh: '运动', en: 'Exercise' },
  rest: { zh: '休息', en: 'Rest' },
  other: { zh: '其他', en: 'Other' }
}

export function resolveLocale(pref, hostLocale) {
  if (pref === 'zh-CN' || pref === 'en-US') {
    return pref
  }
  return String(hostLocale || '')
    .toLowerCase()
    .startsWith('zh')
    ? 'zh-CN'
    : 'en-US'
}

export function catName(category, locale) {
  if (!category) {
    return locale === 'en-US' ? 'Uncategorized' : '未分类'
  }
  const preset = DEFAULT_EN_CATS[category.id]
  if (locale === 'en-US' && preset && category.name === preset.zh) {
    return preset.en
  }
  return category.name
}

export function fmtMin(ms, locale) {
  const m = Math.round((ms * 10) / 60000) / 10
  if (locale === 'en-US') {
    if (ms > 0 && ms < 6000) {
      return '< 0.1m'
    }
    return `${m}m`
  }
  if (ms > 0 && ms < 6000) {
    return '< 0.1 分'
  }
  return `${m} 分`
}

export function fmtHoursMin(ms, locale) {
  const totalMin = Math.round(ms / 60000)
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  if (locale === 'en-US') {
    return h > 0 ? `${h}h ${m}m` : `${m}m`
  }
  return h > 0 ? `${h} 小时 ${m} 分` : `${m} 分`
}

export function fmtStopwatch(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000))
  const h = String(Math.floor(sec / 3600)).padStart(2, '0')
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0')
  const s = String(sec % 60).padStart(2, '0')
  return `${h}:${m}:${s}`
}

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function fmtRelative(ts, now, locale) {
  if (!ts) {
    return locale === 'en-US' ? 'Never' : '尚未完成'
  }
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000))
  if (diffSec < 45) {
    return locale === 'en-US' ? 'Just now' : '刚刚'
  }
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) {
    return locale === 'en-US' ? `${diffMin}m ago` : `${diffMin} 分钟前`
  }
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) {
    return locale === 'en-US' ? `${diffHour}h ago` : `${diffHour} 小时前`
  }
  const diffDay = Math.floor(diffHour / 24)
  return locale === 'en-US' ? `${diffDay}d ago` : `${diffDay} 天前`
}

export function defaultPromptPreview(period, locale) {
  if (locale === 'en-US') {
    return period === 'week'
      ? 'Review my weekly report below using the Lyubishchev Time Accounting method: pure-time allocation, budget adherence, fragmentation, Bot leverage, and 3 adjustments for next week.'
      : 'Review my daily report below using the Lyubishchev Time Accounting method: pure-time distribution, focus continuity, alignment with weekly priorities, Bot handoffs, and 2–3 suggestions for tomorrow.'
  }
  return period === 'week'
    ? '按《奇特的一生》柳比歇夫时间统计法分析以下周报：各分类纯时间占比、周重点预算完成度、碎片损耗、Bot 协作杠杆，并给出下周 3 条可执行建议。'
    : '按《奇特的一生》柳比歇夫时间统计法分析以下日报：今日纯时间结构、专注连续性、与本周重点对齐度、Bot 协作推进，并给出明天 2–3 条调整建议。'
}

export const STR = {
  'zh-CN': {
    appName: '奇特的一生',
    appSub: '柳比歇夫时间统计',
    tabToday: '日记录',
    tabWeek: '周计划',
    tabBots: 'Bot 事项',
    tabSettings: '设置',
    todayBtn: '今天',
    thisWeekBtn: '本周',
    dateTz: '日期与时区',
    dateLabel: '日期',
    tzLabel: 'IANA 时区',
    applyDate: '跳转',
    weekdays: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
    weekdaysShort: ['一', '二', '三', '四', '五', '六', '日'],
    timerTitle: '个人纯时间',
    running: '计时中',
    idle: '空闲',
    pending: '计时待确认',
    startedAt: '起于',
    lastObserved: '最后可信观测',
    pendingOffTab: '存在中断后的待确认计时，确认前不计入统计。',
    goPending: '前往处理',
    pendingNoDur: '尚未记录到有效时长，请校正结束时间或放弃。',
    confirmLast: '按最后观测确认',
    adjustTime: '校正时间',
    discard: '放弃此段',
    discardConfirm: '确认放弃',
    cancel: '取消',
    notePlaceholder: '此刻专注做什么？（可选）',
    linkItem: '关联 Orca 事项（可选）',
    noLink: '不关联事项',
    startTimer: '开始计时',
    stopTimer: '停止计时',
    switchToggle: '切换到下一项活动',
    switchNow: '停止并切换',
    logManual: '补录',
    quickAddCat: '+ 分类',
    newCatPlaceholder: '新分类名',
    addBtn: '添加',
    pureTimeToday: '今日纯时间',
    dailyGoal: '目标',
    noEntriesTitle: '今天还没有已确认记录',
    noEntriesDesc: '点选上方分类开始计时，或点击「补录」写入一段纯时间。',
    timelineTitle: '时间支出明细',
    crossDay: '跨日',
    showingPartialEntries: (n, total) => `显示近期 ${n} 条，共 ${total} 条（汇总含全部）。`,
    editEntryTitle: '编辑记录',
    addEntryTitle: '补录纯时间',
    adjustPendingTitle: '校正待确认计时',
    categoryLabel: '分类',
    startLabel: '开始（YYYY-MM-DD HH:mm）',
    endLabel: '结束（YYYY-MM-DD HH:mm）',
    save: '保存',
    deleteEntry: '删除记录',
    deleteConfirm: '确认删除',
    weekPureTime: '本周纯时间',
    dailyAvg: '日均',
    weekPlansTitle: '周重点与预算',
    addPlan: '添加重点',
    editPlanTitle: '编辑周重点',
    planGoalLabel: '本周目标',
    planGoalPlaceholder: '例如：交付本月读书笔记',
    planBudgetLabel: '预算分钟（可选，1–10080）',
    planCatLabel: '限定分类（可选）',
    planItemLabel: '限定事项（可选）',
    anyCat: '不限分类',
    anyItem: '不限事项',
    allPersonal: '全部个人记录',
    noPlansTitle: '本周还没有重点目标',
    noPlansDesc: '添加周重点并设定预算，系统自动聚合个人已确认记录。',
    actualLabel: '实际',
    budgetLabel: '预算',
    unset: '未设',
    remaining: '剩余',
    met: '已达标',
    over: '已超',
    edit: '编辑',
    deletePlan: '删除重点',
    localSync: '本机采集',
    syncNow: '立即采集',
    syncStates: { idle: '等待采集', collecting: '采集中', ready: '已同步', stale: '数据陈旧' },
    byDay: '按日看',
    byWeek: '按周看',
    selectBots: '选择本机 Bot',
    selectAll: '全选',
    clearAll: '取消全选',
    selectedCount: (n, total) => `已选 ${n} / ${total}`,
    noBotsSelected: '尚未选择 Bot（历史缓存仍可查看）。',
    fullScan: '完整扫描',
    pendingRead: (n) => `待补读 ${n} 件`,
    botProgressDay: '当日事项推进',
    botProgressWeek: '本周事项推进',
    botMetricHint: '累计 / 区间并集（个人纯时间单独核算）',
    archivedItems: '待核对的历史事项',
    archivedItemsHint: '历时单独列出，不计入 Bot 合计。原事项引用保留。',
    archiveReasons: {
      'unverified-source': '来源未确认',
      'conflicting-history': '历史冲突'
    },
    metricProg: '事项进行中',
    metricYou: '等待主人',
    metricWait: '等待外部',
    partialItems: (n, gap) => `${n} 件覆盖不全 · 缺口 ${gap}`,
    openTailItems: (n, tail) => `${n} 件未关闭截至观测点 · 观测后 ${tail}`,
    linkedPersonal: '关联个人纯时间',
    doneMeans: '完成标准',
    cyclesTitle: '交付周期',
    spansTitle: '状态时间线',
    linksTitle: '交付引用',
    noBotItemsTitle: '该时段暂无 Bot 事项记录',
    noBotItemsDesc: '勾选本机 Bot 并采集后，这里会呈现状态历时与交付引用。',
    statuses: {
      planned: '计划中',
      in_progress: '进行中',
      needs_you: '等主人',
      waiting: '等外部',
      done: '已完成',
      canceled: '已取消',
      unknown: '未知'
    },
    cycleUnstarted: '未进入活跃即关闭',
    cycleStartUnknown: '起点未知',
    cycleOngoing: '当前周期',
    settingsLangSec: '语言与日常节律',
    langPrefLabel: '界面与报告语言',
    langAuto: '跟随系统',
    langZh: '简体中文',
    langEn: 'English',
    dailyGoalLabel: '每日纯时间目标（分钟，0 为关闭）',
    defaultTzLabel: '默认时区（留空使用本机时区）',
    settingsCatSec: '个人分类管理',
    settingsCatHint: '点击色点切换颜色；已有关联记录的分类删除时自动安全归档。',
    archivedTag: '已归档',
    archiveBtn: '归档',
    restoreBtn: '恢复',
    deleteBtn: '删除',
    renamePlaceholder: '分类名称',
    settingsAiSec: 'AI 复盘与报告导出',
    zeroTokenNote: '本地计时与采集 0 Token；仅在点击「发给 Bot 复盘」时唤醒所选 Bot。',
    reviewBotLabel: '指定复盘 Bot',
    noReviewBot: '暂不指定',
    chatModeLabel: 'Bot 接收方式',
    chatModeNew: '新建独立复盘会话（推荐）',
    chatModeHome: '发送到该 Bot 的 Home Chat',
    exportDirLabel: '报告导出目录（留空用默认目录）',
    promptDailyLabel: '日报复盘 Prompt（留空用默认模板）',
    promptWeeklyLabel: '周报复盘 Prompt（留空用默认模板）',
    resetPrompts: '恢复默认 Prompt',
    saveSettings: '保存设置',
    reportDailyBtn: '日报预览',
    reportWeeklyBtn: '周报预览',
    sendReviewBtn: (name) => `发给 ${name} 复盘`,
    setupReviewBotBtn: '配置 AI 复盘 Bot',
    saveCopyPath: '保存并复制路径',
    copyMarkdown: '复制全文',
    saveAs: '另存为…',
    close: '收起',
    savedPathLabel: '已保存路径',
    copyPath: '复制路径',
    toastSavedSettings: '设置已保存',
    toastSavedPath: '报告已保存，完整路径已复制',
    toastSavedOnly: '报告已保存（剪贴板受限，请选中路径按 Ctrl+C 复制）',
    toastCopiedMd: 'Markdown 全文已复制',
    toastCopiedPath: '文件路径已复制',
    toastCopyFailed: '剪贴板受限，请手动选中后按 Ctrl+C 复制',
    toastDispatched: (name, mode) =>
      `已派发给 ${name}（${mode === 'new' ? '新会话' : 'Home Chat'}）`,
    toastSavedAs: 'Markdown 已另存',
    toastCancelled: '已取消保存',
    toastCatAdded: '已添加分类',
    toastCatArchived: '该分类已有历史记录，已为你安全归档',
    toastCatDeleted: '分类已删除',
    dismiss: '关闭',
    retry: '重试',
    loadFail: '无法载入台账',
    errTimeFormat: '时间格式请使用 YYYY-MM-DD HH:mm（重复小时可附偏移如 -08:00）。'
  },
  'en-US': {
    appName: 'Strange Life',
    appSub: 'Lyubishchev Time Accounting',
    tabToday: 'Today',
    tabWeek: 'Week',
    tabBots: 'Bots',
    tabSettings: 'Settings',
    todayBtn: 'Today',
    thisWeekBtn: 'This Week',
    dateTz: 'Date & TZ',
    dateLabel: 'Date',
    tzLabel: 'IANA Time Zone',
    applyDate: 'Go',
    weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    weekdaysShort: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
    timerTitle: 'Pure Time',
    running: 'Live',
    idle: 'Idle',
    pending: 'Needs Review',
    startedAt: 'Started',
    lastObserved: 'Last observed',
    pendingOffTab: 'An interrupted timer awaits confirmation before counting toward totals.',
    goPending: 'Review',
    pendingNoDur: 'No measurable duration recorded yet. Adjust end time or discard.',
    confirmLast: 'Confirm Last Seen',
    adjustTime: 'Adjust Time',
    discard: 'Discard',
    discardConfirm: 'Confirm Discard',
    cancel: 'Cancel',
    notePlaceholder: 'What are you focused on? (optional)',
    linkItem: 'Link Orca Item (optional)',
    noLink: 'No linked item',
    startTimer: 'Start Timer',
    stopTimer: 'Stop Timer',
    switchToggle: 'Switch to next activity',
    switchNow: 'Stop & Switch',
    logManual: 'Log Entry',
    quickAddCat: '+ Category',
    newCatPlaceholder: 'New category',
    addBtn: 'Add',
    pureTimeToday: 'Pure Time Today',
    dailyGoal: 'Goal',
    noEntriesTitle: 'No confirmed entries today',
    noEntriesDesc: 'Pick a category above to start timing, or log a completed session.',
    timelineTitle: 'Time Ledger',
    crossDay: 'Cross-day',
    showingPartialEntries: (n, total) =>
      `Showing latest ${n} of ${total} entries (totals include all).`,
    editEntryTitle: 'Edit Entry',
    addEntryTitle: 'Log Pure Time',
    adjustPendingTitle: 'Adjust Interrupted Timer',
    categoryLabel: 'Category',
    startLabel: 'Start (YYYY-MM-DD HH:mm)',
    endLabel: 'End (YYYY-MM-DD HH:mm)',
    save: 'Save',
    deleteEntry: 'Delete',
    deleteConfirm: 'Confirm Delete',
    weekPureTime: 'Weekly Pure Time',
    dailyAvg: 'Daily Avg',
    weekPlansTitle: 'Weekly Focus & Budgets',
    addPlan: 'Add Focus',
    editPlanTitle: 'Edit Weekly Focus',
    planGoalLabel: 'Weekly Goal',
    planGoalPlaceholder: 'e.g. Ship monthly reading notes',
    planBudgetLabel: 'Budget minutes (optional, 1–10080)',
    planCatLabel: 'Category filter (optional)',
    planItemLabel: 'Item filter (optional)',
    anyCat: 'Any category',
    anyItem: 'Any item',
    allPersonal: 'All personal entries',
    noPlansTitle: 'No focus goals this week',
    noPlansDesc: 'Add weekly priorities with optional minute budgets to track adherence.',
    actualLabel: 'Actual',
    budgetLabel: 'Budget',
    unset: 'Unset',
    remaining: 'Left',
    met: 'Met',
    over: 'Over',
    edit: 'Edit',
    deletePlan: 'Delete Goal',
    localSync: 'Local Sync',
    syncNow: 'Sync Now',
    syncStates: { idle: 'Idle', collecting: 'Syncing', ready: 'Synced', stale: 'Stale' },
    byDay: 'Daily',
    byWeek: 'Weekly',
    selectBots: 'Select Local Bots',
    selectAll: 'Select All',
    clearAll: 'Clear All',
    selectedCount: (n, total) => `${n} / ${total} selected`,
    noBotsSelected: 'No Bots selected (cached history remains visible).',
    fullScan: 'Full scan',
    pendingRead: (n) => `${n} pending`,
    botProgressDay: 'Daily Bot Progress',
    botProgressWeek: 'Weekly Bot Progress',
    botMetricHint: 'Sum / Union (personal pure time tracked separately)',
    archivedItems: 'Archived Items to Review',
    archivedItemsHint:
      'These durations are separate from Bot totals. Original item links are retained.',
    archiveReasons: {
      'unverified-source': 'Source unverified',
      'conflicting-history': 'Conflicting history'
    },
    metricProg: 'In Progress',
    metricYou: 'Needs Owner',
    metricWait: 'Waiting External',
    partialItems: (n, gap) => `${n} partial · ${gap} gap`,
    openTailItems: (n, tail) => `${n} open to observation · ${tail} since`,
    linkedPersonal: 'Linked pure time',
    doneMeans: 'Done means',
    cyclesTitle: 'Delivery Cycles',
    spansTitle: 'Status Timeline',
    linksTitle: 'Delivery Refs',
    noBotItemsTitle: 'No Bot items in this period',
    noBotItemsDesc: 'Select local Bots and sync to view status durations and deliveries.',
    statuses: {
      planned: 'Planned',
      in_progress: 'In Progress',
      needs_you: 'Needs You',
      waiting: 'Waiting',
      done: 'Done',
      canceled: 'Canceled',
      unknown: 'Unknown'
    },
    cycleUnstarted: 'Closed before active work',
    cycleStartUnknown: 'Start unknown',
    cycleOngoing: 'Ongoing',
    settingsLangSec: 'Language & Rhythm',
    langPrefLabel: 'Interface & Report Language',
    langAuto: 'Auto (Orca)',
    langZh: '简体中文',
    langEn: 'English',
    dailyGoalLabel: 'Daily Pure-Time Goal (minutes, 0 to hide)',
    defaultTzLabel: 'Default Time Zone (blank for system)',
    settingsCatSec: 'Personal Categories',
    settingsCatHint:
      'Click a dot to change color; categories with history archive safely on delete.',
    archivedTag: 'Archived',
    archiveBtn: 'Archive',
    restoreBtn: 'Restore',
    deleteBtn: 'Delete',
    renamePlaceholder: 'Category name',
    settingsAiSec: 'AI Review & Report Export',
    zeroTokenNote:
      'Zero Tokens during tracking & sync; wakes the chosen Bot only when you click Send.',
    reviewBotLabel: 'Review Bot',
    noReviewBot: 'None selected',
    chatModeLabel: 'Delivery Target',
    chatModeNew: 'New dedicated review chat (Recommended)',
    chatModeHome: 'Send to Bot Home Chat',
    exportDirLabel: 'Report Export Folder (blank for default)',
    promptDailyLabel: 'Daily Review Prompt (blank for default)',
    promptWeeklyLabel: 'Weekly Review Prompt (blank for default)',
    resetPrompts: 'Reset Defaults',
    saveSettings: 'Save Settings',
    reportDailyBtn: 'Daily Report',
    reportWeeklyBtn: 'Weekly Report',
    sendReviewBtn: (name) => `Review via ${name}`,
    setupReviewBotBtn: 'Set AI Review Bot',
    saveCopyPath: 'Save & Copy Path',
    copyMarkdown: 'Copy Markdown',
    saveAs: 'Save As…',
    close: 'Close',
    savedPathLabel: 'Saved Path',
    copyPath: 'Copy Path',
    toastSavedSettings: 'Settings saved',
    toastSavedPath: 'Report saved & full path copied',
    toastSavedOnly: 'Report saved (select path below and press Ctrl+C)',
    toastCopiedMd: 'Markdown copied to clipboard',
    toastCopiedPath: 'Path copied to clipboard',
    toastCopyFailed: 'Clipboard blocked — select the text and press Ctrl+C',
    toastDispatched: (name, mode) =>
      `Dispatched to ${name} (${mode === 'new' ? 'new chat' : 'Home Chat'})`,
    toastSavedAs: 'Markdown saved',
    toastCancelled: 'Save cancelled',
    toastCatAdded: 'Category added',
    toastCatArchived: 'Category has history and was safely archived',
    toastCatDeleted: 'Category deleted',
    dismiss: 'Dismiss',
    retry: 'Retry',
    loadFail: 'Unable to load ledger',
    errTimeFormat: 'Use YYYY-MM-DD HH:mm (append offset like -08:00 for repeated DST hours).'
  }
}
