import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { Collector } from './collector.ts'
import { HEARTBEAT, type LedgerView, type ReadRequest, type ReportLocale } from './domain.ts'
import { localizeCollection, localizeError } from './error-i18n.ts'
import {
  changeInput,
  exportRequest,
  invalid,
  readRequest,
  sendReviewRequest,
  validated
} from './input.ts'
import { cliSource, resolveExecutable } from './orca-source.ts'
import { dispatchReviewToBot, saveReportToDisk } from './report-actions.ts'
import { CURRENT_DATA_DIR, LEGACY_DATA_DIR, migrateLegacyDatabase } from './sqlite.ts'
import {
  defaultDataRoot,
  isHostedWorker,
  resolveWorkerLocale,
  statusBarPayload
} from './status-bar.ts'
import { LedgerStore } from './store.ts'
import { readWorkerSnapshot, renderWorkerReport, workerLedgerView } from './worker-ledger-view.ts'

let cleanup: (() => void) | undefined
const EXTERNAL_SYNC_POLL = 3_000

export default function activate(orca: OrcaWorkerApi): void {
  const persistent = process.env.ORCA_TIME_LEDGER_MEMORY !== '1' && isHostedWorker()
  const dataRoot = persistent ? defaultDataRoot() : ''
  const pluginDataDir = persistent
    ? join(dataRoot, CURRENT_DATA_DIR)
    : join(tmpdir(), 'strange-life-memory')
  const dbPath = persistent ? join(pluginDataDir, 'ledger.sqlite') : ':memory:'
  if (persistent) {
    const legacyDbPath = join(dataRoot, LEGACY_DATA_DIR, 'ledger.sqlite')
    if (migrateLegacyDatabase(legacyDbPath, dbPath) === 'migrated') {
      orca.log(`Migrated legacy ledger database from ${legacyDbPath} to ${dbPath}`)
    }
  }
  const reportsDir = join(pluginDataDir, 'reports')
  const tempDir = join(pluginDataDir, 'tmp')
  const store = new LedgerStore(dbPath)
  store.observeTimer(Date.now(), true)
  let lastDataVersion = persistent ? store.dataVersion() : 0

  let lastHostLocale: string | null = null

  function activeLocale(): ReportLocale {
    return resolveWorkerLocale(store.preferences().locale, lastHostLocale)
  }

  function withLocalizedErrors<T>(fn: () => T): T {
    try {
      return fn()
    } catch (error) {
      throw localizeError(error, activeLocale())
    }
  }

  async function withLocalizedAsyncErrors<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (error) {
      throw localizeError(error, activeLocale())
    }
  }

  const cliPath = resolveExecutable()
  orca.log(
    `Strange Life worker started (persistent=${persistent}, node=${process.versions.node}, sqlite=${store.sqliteVersion()}, db=${dbPath})`
  )
  if (persistent && !cliPath) {
    orca.log('Warning: Orca CLI binary was not found on startup; local Bot item sync will fail.')
  }

  let lastLoggedError: string | null = null
  const collector = new Collector(store.source, cliSource(), () => {
    const { message } = collector.state()
    if (message && message !== lastLoggedError) {
      orca.log(`Collector notice: ${message}`)
    }
    lastLoggedError = message
    orca.panels.post('ledger.changed', { reason: 'collection' })
  })
  let stopped = false
  let poll: ReturnType<typeof setTimeout> | undefined
  let generation = 0

  async function schedule(refreshIdentity = false) {
    clearTimeout(poll)
    const run = ++generation
    await collector.start({ reuseIdentity: !refreshIdentity })
    if (!stopped && persistent && run === generation) {
      poll = setTimeout(() => void schedule(false), collector.nextDelay())
    }
  }

  function updateStatus(): void {
    if (!persistent) {
      return
    }
    const payload = statusBarPayload(store.timer(), store.categories(), activeLocale())
    void orca.host.call('statusBar.update', payload).catch(() => undefined)
  }

  function observe(now: number): boolean {
    if (!store.observeTimer(now)) {
      return false
    }
    updateStatus()
    orca.panels.post('ledger.changed', { reason: 'timer' })
    return true
  }

  function checkExternalChange(): boolean {
    if (!persistent) {
      return false
    }
    const current = store.dataVersion()
    if (current === lastDataVersion) {
      return false
    }
    store.observeTimer(Date.now())
    lastDataVersion = store.dataVersion()
    updateStatus()
    orca.panels.post('ledger.changed', { reason: 'data' })
    return true
  }

  function snapshot(request: ReadRequest) {
    const now = Date.now()
    observe(now)
    return readWorkerSnapshot(store, request, now)
  }

  function renderReport(raw: unknown) {
    const req = validated(() => exportRequest(raw))
    const next = snapshot(req)
    const locale = req.locale ?? activeLocale()
    return renderWorkerReport(next, locale, localizeCollection(collector.state(), locale))
  }

  orca.panels.handle('ledger.read', (raw): LedgerView =>
    withLocalizedErrors(() => {
      const parsed = validated(() => readRequest(raw))
      const incomingHostLocale =
        parsed && 'hostLocale' in parsed && parsed.hostLocale ? parsed.hostLocale : null
      if (incomingHostLocale && incomingHostLocale !== lastHostLocale) {
        lastHostLocale = incomingHostLocale
        updateStatus()
      }
      if (persistent) {
        const version = store.dataVersion()
        if (version !== lastDataVersion) {
          lastDataVersion = version
          updateStatus()
        }
      }
      return workerLedgerView(
        snapshot(parsed),
        localizeCollection(collector.state(), activeLocale()),
        reportsDir
      )
    })
  )

  orca.panels.handle('ledger.change', (raw) =>
    withLocalizedErrors(() => {
      const change = validated(() => changeInput(raw))
      const now = Date.now()
      const interrupted = observe(now)
      const outcome = store.change(change, now, interrupted)
      updateStatus()
      orca.panels.post('ledger.changed', { reason: 'data' })
      if (change.kind === 'select-bots' && persistent) {
        void schedule(true)
      }
      return { ok: true as const, ...outcome }
    })
  )

  orca.panels.handle('ledger.refresh', () =>
    withLocalizedErrors(() => {
      void schedule(true)
      return localizeCollection(collector.state(), activeLocale())
    })
  )

  orca.panels.handle('ledger.export', (raw) =>
    withLocalizedErrors(() => {
      const { name, markdown: report } = renderReport(raw)
      return { name, markdown: report }
    })
  )

  orca.panels.handle('ledger.save-report', (raw) =>
    withLocalizedErrors(() => {
      const built = renderReport(raw)
      return saveReportToDisk({
        day: built.day,
        period: built.period,
        locale: built.locale,
        markdown: built.markdown,
        exportDir: built.preferences.exportDir,
        defaultDir: reportsDir
      })
    })
  )

  orca.panels.handle('ledger.send-review', (raw, context) =>
    withLocalizedAsyncErrors(async () => {
      const req = validated(() => sendReviewRequest(raw))
      const built = renderReport(req)
      const botId = req.botId ?? built.preferences.reviewBotId
      if (!botId) {
        invalid('请先在「设置」中指定用于复盘的本机 Bot。')
      }
      if (!collector.state().bots.some((bot) => bot.id === botId) && persistent) {
        await collector.start({ reuseIdentity: false })
      }
      const targetBot = collector.state().bots.find((bot) => bot.id === botId)
      if (!targetBot) {
        invalid('指定的复盘 Bot 当前不可用，请在「设置」中重新选择。')
      }
      const chatMode = req.chatMode ?? built.preferences.reviewChatMode
      const prompt =
        req.prompt !== undefined
          ? req.prompt
          : built.period === 'week'
            ? built.preferences.reviewPromptWeekly
            : built.preferences.reviewPromptDaily
      const saved = saveReportToDisk({
        day: built.day,
        period: built.period,
        locale: built.locale,
        markdown: built.markdown,
        exportDir: built.preferences.exportDir,
        defaultDir: reportsDir
      })
      const dispatched = await dispatchReviewToBot({
        botId,
        botName: targetBot.name,
        chatMode,
        day: built.day,
        period: built.period,
        locale: built.locale,
        prompt,
        report: saved,
        tempDir,
        signal: context?.signal
      })
      orca.log(`Dispatched review report to ${targetBot.name} (${chatMode}): ${saved.path}`)
      return dispatched
    })
  )

  orca.panels.handle('ledger.diagnostics', () => ({
    node: process.versions.node,
    sqlite: store.sqliteVersion(),
    persistent,
    dbPath,
    cliPath: resolveExecutable(),
    hasProcessSend: typeof process.send === 'function',
    hasUserDataPath: Boolean(process.env.ORCA_USER_DATA_PATH),
    collection: localizeCollection(collector.state(), activeLocale())
  }))

  const heartbeat = persistent ? setInterval(() => observe(Date.now()), HEARTBEAT) : undefined
  const externalPoll = persistent
    ? setInterval(() => {
        try {
          checkExternalChange()
        } catch {
          // Retry on next poll if SQLite is transiently busy.
        }
      }, EXTERNAL_SYNC_POLL)
    : undefined
  if (persistent) {
    updateStatus()
    void schedule(true)
  }

  cleanup = () => {
    stopped = true
    collector.stop()
    clearTimeout(poll)
    clearInterval(heartbeat)
    clearInterval(externalPoll)
    try {
      store.observeTimer(Date.now())
    } catch {
      // Ignore observation errors while shutting down.
    }
    store.close()
  }
}

export function deactivate(): void {
  cleanup?.()
  cleanup = undefined
}
