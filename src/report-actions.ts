import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import type { ReportLocale, ReviewChatMode, SaveReportResult, SendReviewResult } from './domain.ts'
import { invalid, record } from './input.ts'
import { runCli, type RunCli } from './orca-source.ts'

const SEND_TIMEOUT_MS = 30_000
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/

export function validateExportDir(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    return ''
  }
  if (CONTROL_CHAR_PATTERN.test(trimmed)) {
    invalid('导出目录包含非法字符。')
  }
  if (
    trimmed !== '~' &&
    !trimmed.startsWith('~/') &&
    !trimmed.startsWith('~\\') &&
    !isAbsolute(trimmed)
  ) {
    invalid('导出目录须为绝对路径或以 ~ 开头。')
  }
  return trimmed
}

export function expandPath(raw: string, fallbackDir: string): string {
  const trimmed = validateExportDir(raw)
  if (!trimmed) {
    return fallbackDir
  }
  if (trimmed === '~') {
    return homedir()
  }
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return resolve(homedir(), trimmed.slice(2))
  }
  return resolve(trimmed)
}

export function reportFileName(day: string, period: 'day' | 'week', locale: ReportLocale): string {
  if (locale === 'en-US') {
    return `${day}-${period === 'week' ? 'weekly' : 'daily'}.md`
  }
  return `${day}-${period === 'week' ? '周报' : '日报'}.md`
}

export function defaultReviewPrompt(period: 'day' | 'week', locale: ReportLocale): string {
  if (locale === 'en-US') {
    return period === 'week'
      ? 'Please review my weekly time report below using the Lyubishchev Time Accounting method (Strange Life): analyze pure-time allocation by category, weekly focus budget adherence, fragmentation or hidden losses, Bot collaboration leverage, and suggest 3 concrete adjustments for next week.'
      : 'Please review my daily time report below using the Lyubishchev Time Accounting method (Strange Life): evaluate today’s pure-time distribution, focus continuity, alignment with weekly priorities, Bot progress handoffs, and give 2–3 concise suggestions for tomorrow.'
  }
  return period === 'week'
    ? '请结合以下周时间报告，按《奇特的一生》柳比歇夫时间统计法为我做一次深度周复盘：分析各分类纯时间占比、周重点预算完成度、主要时间损耗与碎片化来源、以及与 Orca Bot 的协作杠杆，最后给出下周 3 条具体可执行的改进建议。'
    : '请结合以下日时间报告，按《奇特的一生》柳比歇夫时间统计法为我做一次精炼日复盘：评估今日纯时间结构、专注连续性、与本周重点的对齐程度以及 Bot 事项协作推进，最后给出明天 2–3 条具体可执行的调整建议。'
}

export function saveReportToDisk(input: {
  day: string
  period: 'day' | 'week'
  locale: ReportLocale
  markdown: string
  exportDir: string
  defaultDir: string
}): SaveReportResult {
  const dir = expandPath(input.exportDir, input.defaultDir)
  const name = reportFileName(input.day, input.period, input.locale)
  const fullPath = join(dir, name)
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(fullPath, input.markdown, 'utf8')
  } catch {
    throw new Error('无法保存报告到指定目录，请检查路径权限。')
  }
  return {
    name,
    path: fullPath,
    bytes: Buffer.byteLength(input.markdown, 'utf8'),
    markdown: input.markdown
  }
}

export async function dispatchReviewToBot(input: {
  botId: string
  botName: string
  chatMode: ReviewChatMode
  day: string
  period: 'day' | 'week'
  locale: ReportLocale
  prompt: string
  report: SaveReportResult
  tempDir: string
  signal?: AbortSignal
  run?: RunCli
}): Promise<SendReviewResult> {
  const run = input.run ?? runCli
  const subject =
    input.locale === 'en-US'
      ? `${input.day} ${input.period === 'week' ? 'Weekly' : 'Daily'} Time Review`
      : `${input.day} ${input.period === 'week' ? '周报' : '日报'}复盘`
  const promptText = input.prompt.trim() || defaultReviewPrompt(input.period, input.locale)
  const body =
    input.locale === 'en-US'
      ? `${promptText}\n\nSaved report path: \`${input.report.path}\`\n\n---\n\n${input.report.markdown}`
      : `${promptText}\n\n报告文件路径：\`${input.report.path}\`\n\n---\n\n${input.report.markdown}`

  mkdirSync(input.tempDir, { recursive: true })
  const bodyFile = join(input.tempDir, `review-prompt-${randomUUID()}.md`)
  writeFileSync(bodyFile, body, 'utf8')

  const args = [
    'orchestration',
    'send',
    '--to',
    `bot:${input.botId}`,
    '--type',
    'handoff',
    '--subject',
    subject,
    '--body-file',
    bodyFile
  ]
  if (input.chatMode === 'new') {
    args.push('--chat', 'new')
  }

  const controller = new AbortController()
  const onAbort = () => controller.abort(input.signal?.reason)
  if (input.signal) {
    if (input.signal.aborted) {
      controller.abort(input.signal.reason)
    } else {
      input.signal.addEventListener('abort', onAbort, { once: true })
    }
  }
  try {
    const raw = await run(args, controller.signal, { timeoutMs: SEND_TIMEOUT_MS })
    const reply = record(raw)
    if (reply.ok !== true) {
      const err = reply.error && typeof reply.error === 'object' ? record(reply.error) : null
      const message =
        typeof err?.message === 'string' && err.message.trim()
          ? err.message.trim()
          : input.locale === 'en-US'
            ? 'Failed to dispatch review to the selected Bot.'
            : '派发复盘报告给指定 Bot 失败。'
      throw new Error(message)
    }
    const result = reply.result && typeof reply.result === 'object' ? record(reply.result) : {}
    const messageId =
      typeof result.messageId === 'string'
        ? result.messageId
        : typeof result.id === 'string'
          ? result.id
          : null
    const chatId = typeof result.chatId === 'string' ? result.chatId : null
    return {
      ok: true,
      botId: input.botId,
      botName: input.botName,
      chatMode: input.chatMode,
      reportPath: input.report.path,
      subject,
      messageId,
      chatId
    }
  } finally {
    input.signal?.removeEventListener('abort', onAbort)
    rmSync(bodyFile, { force: true })
  }
}
