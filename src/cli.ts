import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { cliSelectBots, cliSync } from './cli-bots.ts'
import {
  parseCliArgs,
  resolveDay,
  resolveLang,
  resolvePeriod,
  resolveTimeZone,
  type CliCommandContext
} from './cli-options.ts'
import { cliCategories, cliEntries, cliReport, cliStatus } from './cli-read.ts'
import { cliConfirm, cliDiscard, cliLog, cliStart, cliStop } from './cli-timers.ts'
import type { ReportLocale } from './domain.ts'
import { localizeError } from './error-i18n.ts'
import { cliSource, type OrcaSource } from './orca-source.ts'
import { CURRENT_DATA_DIR, LEGACY_DATA_DIR, migrateLegacyDatabase } from './sqlite.ts'
import { defaultDataRoot } from './status-bar.ts'
import { LedgerStore } from './store.ts'

export type CliDeps = {
  now?: () => number
  stdout?: (text: string) => void
  stderr?: (text: string) => void
  orcaSource?: () => OrcaSource
  env?: NodeJS.ProcessEnv
}

function packageVersion(): string {
  try {
    const raw = readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    const parsed = JSON.parse(raw) as { version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

export function defaultDbPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.STRANGE_LIFE_DB?.trim()) {
    return env.STRANGE_LIFE_DB.trim()
  }
  const root = env.ORCA_USER_DATA_PATH?.trim() || defaultDataRoot()
  return join(root, CURRENT_DATA_DIR, 'ledger.sqlite')
}

function helpText(): string {
  return [
    `strange-life v${packageVersion()} — Lyubishchev pure-time ledger & local Orca Bot CLI`,
    '',
    'Usage:',
    '  strange-life <command> [options]',
    '',
    'Commands:',
    '  status                 Show active timer, today summary, and daily goal progress',
    '  report                 Output daily or weekly Markdown report (or structured --json)',
    '  entries                List confirmed personal time entries for a day or week',
    '  categories             List categories (pass --all to include archived)',
    '  start                  Start a live timer (--category required; --switch to switch atomically)',
    '  stop                   Stop the currently running timer and record it',
    '  confirm                Confirm an interrupted pending timer (--end HH:MM|now|trusted)',
    '  discard                Discard an interrupted pending timer',
    '  log                    Backfill a finished entry (--category + --start/--end/--duration)',
    '  sync                   Sync selected local Orca Bots into the ledger cache',
    '  select-bots            Set collection scope (--bots <comma-separated IDs>)',
    '  help                   Show this help message',
    '',
    'Common Options:',
    '  -c, --category <name>  Category ID or name (e.g. work, study, 工作, 学习)',
    '  -n, --note <text>      Optional note for timer/entry',
    '  -s, --start <time>     Start time (HH:MM or YYYY-MM-DD HH:MM)',
    '  -e, --end <time>       End time (HH:MM, YYYY-MM-DD HH:MM, now, or trusted)',
    '  -d, --duration <min>   Duration in minutes for `log` (defaults end=now if no --start/--end)',
    '  --day <date>           Date: YYYY-MM-DD, today, or yesterday (default: today)',
    '  --period <day|week>    Report/entries period (default: day); shorthand: --week',
    '  --lang <zh|en>         Output language override',
    '  --tz <IANA>            Time zone override (e.g. Asia/Shanghai)',
    '  --sync                 Refresh local Orca Bot items before building `report`',
    '  --save                 Save report Markdown to disk (in `report`)',
    '  --switch               Atomically stop running timer and start new one (in `start`)',
    '  --all                  Include archived categories (in `categories`)',
    '  --db <path>            Override SQLite database path (or env STRANGE_LIFE_DB)',
    '  --json                 Output structured JSON',
    '  -v, --version          Print CLI version',
    '  -h, --help             Print this help',
    '',
    'Examples:',
    '  strange-life report',
    '  strange-life report --week --save --json',
    '  strange-life status --json',
    '  strange-life start -c study -n "Read paper"',
    '  strange-life stop',
    '  strange-life log -c work -d 45 -n "Code review"',
    '  strange-life log -c exercise -s 18:00 -e 18:40 -n "Run"'
  ].join('\n')
}

export async function runCliMain(argv: readonly string[], deps: CliDeps = {}): Promise<number> {
  const nowFn = deps.now ?? Date.now
  const stdout = deps.stdout ?? ((text: string) => process.stdout.write(`${text}\n`))
  const stderr = deps.stderr ?? ((text: string) => process.stderr.write(`${text}\n`))
  const env = deps.env ?? process.env
  const makeSource = deps.orcaSource ?? (() => cliSource())

  let parsedArgs: ReturnType<typeof parseCliArgs>
  try {
    parsedArgs = parseCliArgs(argv)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    stderr(`Error: ${message}\nRun "strange-life --help" for usage.`)
    return 1
  }

  const { values, positionals } = parsedArgs
  if (values.version) {
    stdout(packageVersion())
    return 0
  }
  const command = (positionals[0] ?? 'help').toLowerCase()
  if (values.help || command === 'help') {
    stdout(helpText())
    return 0
  }

  const explicitDb = Boolean(values.db?.trim() || env.STRANGE_LIFE_DB?.trim())
  const dbPath = values.db?.trim() || defaultDbPath(env)
  if (!explicitDb) {
    const root = env.ORCA_USER_DATA_PATH?.trim() || defaultDataRoot()
    migrateLegacyDatabase(join(root, LEGACY_DATA_DIR, 'ledger.sqlite'), dbPath)
  }
  const store = new LedgerStore(dbPath)
  let locale: ReportLocale = 'en-US'
  try {
    locale = resolveLang(values.lang, store, env)
    const now = nowFn()
    const timeZone = resolveTimeZone(values.tz, store)
    const day = resolveDay(values.day, now, timeZone)
    const period = resolvePeriod(values)
    const reportsDir = join(dirname(dbPath), 'reports')

    const context: CliCommandContext = {
      values,
      store,
      dbPath,
      reportsDir,
      now,
      nowFn,
      timeZone,
      day,
      period,
      locale,
      makeSource,
      stdout,
      stderr
    }
    switch (command) {
      case 'status':
        return cliStatus(context)
      case 'report':
        return await cliReport(context)
      case 'entries':
        return cliEntries(context)
      case 'categories':
        return cliCategories(context)
      case 'start':
        return cliStart(context)
      case 'stop':
        return cliStop(context)
      case 'confirm':
        return cliConfirm(context)
      case 'discard':
        return cliDiscard(context)
      case 'log':
        return cliLog(context)
      case 'sync':
        return await cliSync(context)
      case 'select-bots':
        return cliSelectBots(context)
      default:
        throw new Error(
          locale === 'en-US'
            ? `Unknown command "${command}". Run "strange-life --help" for usage.`
            : `未知命令「${command}」。请运行 "strange-life --help" 查看用法。`
        )
    }
  } catch (error) {
    const localized = localizeError(error, locale) as Error & { code?: string }
    if (values.json) {
      stderr(
        JSON.stringify(
          { ok: false, error: localized.message, code: localized.code ?? 'error' },
          null,
          2
        )
      )
    } else {
      stderr(`Error: ${localized.message}`)
    }
    return 1
  } finally {
    store.close()
  }
}
