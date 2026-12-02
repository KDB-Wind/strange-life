import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { runCliMain, type CliDeps } from '../src/cli.ts'
import { MINUTE, type Activity } from '../src/domain.ts'
import { LedgerStore } from '../src/store.ts'
import { RUNTIME, TEST_BOT_ID } from './fixtures.ts'

const work: Activity = { categoryId: 'work', note: '', itemRef: null }

test('CLI supports timer lifecycle, logging, pending confirmation, reports, sync, and bin execution', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-cli-'))
  const dbPath = join(dir, 'ledger.sqlite')
  let clockNow = Date.parse('2026-11-30T02:00:00Z') // 10:00 Asia/Shanghai
  const run = async (args: string[], orcaSource?: CliDeps['orcaSource']) => {
    const out: string[] = []
    const err: string[] = []
    const code = await runCliMain(['--db', dbPath, '--tz', 'Asia/Shanghai', ...args], {
      now: () => clockNow,
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
      orcaSource
    })
    return { code, stdout: out.join('\n'), stderr: err.join('\n') }
  }

  try {
    // Categories & initial status
    const cats = await run(['categories', '--lang', 'en', '--json'])
    assert.equal(cats.code, 0)
    assert.equal(JSON.parse(cats.stdout).categories.length, 5)

    // Start by localized name, switch atomically, then stop cleanly.
    const started = await run(['start', '-c', '学习', '-n', 'Read Granin', '--json'])
    assert.equal(started.code, 0)
    assert.equal(JSON.parse(started.stdout).timer.categoryId, 'study')

    clockNow += 20_000
    const switched = await run(['start', '-c', 'Work', '-n', 'Build CLI', '--switch', '--json'])
    assert.equal(switched.code, 0)
    assert.equal(JSON.parse(switched.stdout).action, 'switch')

    clockNow += 30_000
    const stopped = await run(['stop', '--json'])
    assert.equal(stopped.code, 0)
    assert.equal(JSON.parse(stopped.stdout).entry.durationMs, 30_000)

    // Backfill by --start/--end and by --duration; reject overlapping slot.
    const logged = await run([
      'log',
      '-c',
      'exercise',
      '-s',
      '08:00',
      '-e',
      '08:45',
      '-n',
      'Morning run',
      '--json'
    ])
    assert.equal(logged.code, 0)
    assert.equal(JSON.parse(logged.stdout).entry.durationMs, 45 * MINUTE)

    const overlap = await run([
      'log',
      '-c',
      'work',
      '-s',
      '08:30',
      '-d',
      '30',
      '--lang',
      'en',
      '--json'
    ])
    assert.equal(overlap.code, 1)
    assert.match(JSON.parse(overlap.stderr).error, /overlap/i)

    const durLog = await run(['log', '-c', 'study', '-s', '09:00', '-d', '30', '--json'])
    assert.equal(durLog.code, 0)
    assert.equal(JSON.parse(durLog.stdout).entry.durationMs, 30 * MINUTE)

    // Pending timer flow: start, jump >60s -> stop fails with guidance -> confirm succeeds.
    assert.equal((await run(['start', '-c', 'work', '-n', 'Deep work'])).code, 0)
    clockNow += 120_000
    const blockedStop = await run(['stop', '--lang', 'en', '--json'])
    assert.equal(blockedStop.code, 1)
    assert.match(JSON.parse(blockedStop.stderr).error, /confirm/i)

    const confirmed = await run(['confirm', '--end', 'now', '--json'])
    assert.equal(confirmed.code, 0)
    assert.equal(JSON.parse(confirmed.stdout).entry.durationMs, 120_000)

    // Entries, report Markdown, save to disk, and JSON output.
    const entriesRes = await run(['entries', '--day', '2026-11-30', '--json'])
    assert.equal(entriesRes.code, 0)
    assert.equal(JSON.parse(entriesRes.stdout).total, 5)

    const rep = await run(['report', '--day', '2026-11-30', '--lang', 'zh', '--save', '--json'])
    assert.equal(rep.code, 0)
    const repData = JSON.parse(rep.stdout)
    assert.equal(repData.name, '2026-11-30-日报.md')
    assert.ok(repData.savedPath)
    assert.equal(readFileSync(repData.savedPath, 'utf8'), repData.markdown)
    assert.match(repData.markdown, /Morning run/)

    // Sync with mocked Orca source discovers bots cleanly.
    const syncRes = await run(['sync', '--json'], () => ({
      identity: async () => ({
        runtimeId: RUNTIME,
        sourceId: RUNTIME,
        pairedBotIds: [],
        bots: [{ id: TEST_BOT_ID, name: 'TestBot' }]
      }),
      list: async () => ({ items: [], next: null }),
      show: async () => {
        throw new Error('unused')
      }
    }))
    assert.equal(syncRes.code, 0)
    assert.equal(JSON.parse(syncRes.stdout).collection.bots.length, 1)

    // Smoke test real bin entrypoint via child process.
    const binPath = join(process.cwd(), 'bin', 'strange-life.mjs')
    const binOut = execFileSync(process.execPath, [binPath, 'status', '--db', dbPath, '--json'], {
      encoding: 'utf8'
    })
    assert.equal(JSON.parse(binOut).ok, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('F1/F3/F4/P3: panel time roundtrip, draft lifecycle, quick category, and settings category cap', async () => {
  const panelRoot = join(process.cwd(), 'panel')
  const tm = (await import(pathToFileURL(join(panelRoot, 'time.js')).href)) as {
    editorTime: (utc: number, zone: string) => string
    parseLocalTime: (text: string, zone: string, errMsg: string) => number
    monday: (day: string) => string
    shiftDay: (day: string, delta: number) => string
    weekdayIndex: (day: string) => number
    MINUTE: number
  }
  const lang = await import(pathToFileURL(join(panelRoot, 'i18n.js')).href)
  const { renderSettingsView } = (await import(
    pathToFileURL(join(panelRoot, 'views-settings.js')).href
  )) as {
    renderSettingsView: (data: unknown, state: unknown, locale: string) => string
  }

  // F4: lossless seconds, milliseconds, 30-second entry, and DST repeated wall-time distinction.
  const exact = Date.parse('2026-11-20T09:00:45.123Z')
  const formattedExact = tm.editorTime(exact, 'UTC')
  assert.equal(tm.parseLocalTime(formattedExact, 'UTC', 'err'), exact)
  // Embedded offset also preserves exact UTC even if parsed under another display timezone.
  assert.equal(tm.parseLocalTime(formattedExact, 'Asia/Shanghai', 'err'), exact)

  const shortStart = Date.parse('2026-11-21T09:00:10Z')
  const shortEnd = Date.parse('2026-11-21T09:00:40Z')
  const store = new LedgerStore(':memory:')
  const now = Date.parse('2026-11-30T12:00:00Z')
  try {
    store.change(
      {
        kind: 'save-entry',
        id: null,
        revision: null,
        entry: { ...work, startUtc: shortStart, endUtc: shortEnd }
      },
      now
    )
    const shortRow = store.entries({ startUtc: 0, endUtc: now })[0]
    store.change(
      {
        kind: 'save-entry',
        id: shortRow.id,
        revision: shortRow.revision,
        entry: {
          ...work,
          note: 'note-only edit on 30s entry',
          startUtc: tm.parseLocalTime(tm.editorTime(shortRow.startUtc, 'UTC'), 'UTC', 'err'),
          endUtc: tm.parseLocalTime(tm.editorTime(shortRow.endUtc, 'UTC'), 'UTC', 'err')
        }
      },
      now
    )
    const updatedShort = store.entries({ startUtc: 0, endUtc: now })[0]
    assert.equal(updatedShort.startUtc, shortStart)
    assert.equal(updatedShort.endUtc, shortEnd)
    assert.equal(updatedShort.note, 'note-only edit on 30s entry')
  } finally {
    store.close()
  }

  // DST fall-back repeated wall time in America/Los_Angeles (2026-11-01 01:30 occurs at -07:00 and -08:00).
  const dstFirst = Date.parse('2026-11-01T01:30:15.250-07:00')
  const dstSecond = Date.parse('2026-11-01T01:30:15.250-08:00')
  const dstFirstText = tm.editorTime(dstFirst, 'America/Los_Angeles')
  const dstSecondText = tm.editorTime(dstSecond, 'America/Los_Angeles')
  assert.notEqual(dstFirstText, dstSecondText)
  assert.equal(tm.parseLocalTime(dstFirstText, 'America/Los_Angeles', 'err'), dstFirst)
  assert.equal(tm.parseLocalTime(dstSecondText, 'America/Los_Angeles', 'err'), dstSecond)
  assert.throws(() => tm.parseLocalTime('2026-11-01 01:30', 'America/Los_Angeles', 'err'), /err/)

  // F1, F3 & P3-plan: execute real panel/app.js handlers in an isolated vm context.
  const appStub = {
    addEventListener() {},
    contains() {
      return false
    },
    querySelector() {
      return null
    },
    innerHTML: ''
  }
  const toastStub = { innerHTML: '' }
  const context = vm.createContext({
    console,
    ...tm,
    ...lang,
    document: {
      getElementById(id: string) {
        return id === 'app' ? appStub : toastStub
      },
      documentElement: {}
    },
    navigator: { language: 'zh-CN' },
    window: { scrollY: 0, scrollTo() {} },
    setInterval() {},
    setTimeout() {},
    clearTimeout() {},
    queueMicrotask,
    CSS: {
      escape(v: string) {
        return v
      }
    }
  })

  const baseView = {
    categories: [{ id: 'work', name: '工作', color: '#c98a3a', archived: false }],
    preferences: {
      locale: 'zh-CN',
      dailyGoalMinutes: 0,
      defaultTimeZone: '',
      exportDir: '',
      reviewBotId: null,
      reviewChatMode: 'new',
      reviewPromptDaily: '',
      reviewPromptWeekly: ''
    },
    timer: null,
    review: {
      window: { day: '2026-11-20', week: '2026-11-16', timeZone: 'UTC', period: 'day' },
      plans: [] as unknown[]
    },
    entries: [] as unknown[],
    date: '2026-11-20',
    timeZone: 'UTC',
    collection: { bots: [] }
  }
  let backend = structuredClone(baseView)
  const calls: { method: string; arg: Record<string, unknown> }[] = []
  ;(context as Record<string, unknown>).orca = {
    locale: 'zh-CN',
    on() {},
    plugin: {
      on() {},
      async request(method: string, arg: Record<string, unknown>) {
        calls.push({ method, arg })
        if (method === 'ledger.change' && arg.kind === 'save-category') {
          backend.categories.push({
            id: 'cat-new',
            name: String(arg.name),
            color: String(arg.color),
            archived: false
          })
        }
        if (method === 'ledger.read') {
          const day = typeof arg?.day === 'string' ? arg.day : baseView.date
          return {
            ...backend,
            review: {
              ...backend.review,
              window: {
                day,
                week: tm.monday(day),
                timeZone: typeof arg?.timeZone === 'string' ? arg.timeZone : 'UTC',
                period: typeof arg?.period === 'string' ? arg.period : 'day'
              }
            }
          }
        }
        return { ok: true }
      }
    }
  }
  let appSrc = readFileSync(join(panelRoot, 'app.js'), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^void load\(\)$/m, '')
  appSrc += '\nrender=()=>{};globalThis.review={state,handleClick};'
  vm.runInContext(appSrc, context, { filename: join(panelRoot, 'app.js') })
  const reviewHooks = (context as Record<string, unknown>).review as {
    state: Record<string, unknown>
    handleClick: (event: unknown) => Promise<void>
  }
  const { state, handleClick } = reviewHooks
  const click = (action: string, extra: Record<string, string> = {}) =>
    handleClick({
      target: {
        closest() {
          return { tagName: 'BUTTON', dataset: { action, ...extra } }
        }
      }
    })

  // F3: quick-add category succeeds once, selects new category, closes form, zero exceptions.
  state.data = structuredClone(baseView)
  state.quickCatName = '测试分类'
  state.quickCatOpen = true
  await click('save-quick-cat')
  assert.equal(state.quickCatOpen, false)
  assert.equal(state.quickCatName, '')
  assert.equal((state.activity as { categoryId: string }).categoryId, 'cat-new')
  assert.equal(calls.filter((c) => c.arg?.kind === 'save-category').length, 1)

  // F1: apply-date clears stale entryDraft so old draft cannot be submitted.
  backend = structuredClone(baseView)
  backend.entries = [
    {
      id: 'entry',
      revision: 1,
      categoryId: 'work',
      note: 'original',
      itemRef: null,
      startUtc: Date.parse('2026-11-20T09:00:00Z'),
      endUtc: Date.parse('2026-11-20T10:00:00Z')
    }
  ]
  state.data = structuredClone(backend)
  await click('edit-entry', { id: 'entry' })
  assert.equal((state.entryDraft as { zone: string }).zone, 'UTC')
  state.dateDraftDay = '2026-11-20'
  state.dateDraftTz = 'Asia/Shanghai'
  await click('apply-date')
  assert.equal(state.entryDraft, null)
  const saveEntryBefore = calls.filter((c) => c.arg?.kind === 'save-entry').length
  await click('save-entry')
  assert.equal(calls.filter((c) => c.arg?.kind === 'save-entry').length, saveEntryBefore)

  // F1 belt-and-suspenders: even if draft is saved while display window TZ differs and user strips offset, draft.zone preserves UTC.
  state.data = structuredClone(backend)
  await click('edit-entry', { id: 'entry' })
  const reopenedDraft = state.entryDraft as unknown as {
    start: string
    end: string
    note: string
  }
  reopenedDraft.start = '2026-11-20 09:00:00'
  reopenedDraft.end = '2026-11-20 10:00:00'
  reopenedDraft.note = 'edited note'
  ;(state.data as typeof baseView).review.window.timeZone = 'Asia/Shanghai'
  const saveStart = calls.length
  await click('save-entry')
  const savedEntry = calls.slice(saveStart).find((c) => c.arg?.kind === 'save-entry')?.arg.entry
  assert.ok(savedEntry && typeof savedEntry === 'object')
  assert.ok('startUtc' in savedEntry && 'endUtc' in savedEntry)
  assert.equal(savedEntry.startUtc, Date.parse('2026-11-20T09:00:00Z'))
  assert.equal(savedEntry.endUtc, Date.parse('2026-11-20T10:00:00Z'))

  // P3-plan: step-date clears stale planDraft so old week plan cannot be submitted on new week.
  backend = structuredClone(baseView)
  backend.review.plans = [
    {
      plan: {
        id: 'p1',
        revision: 1,
        week: '2026-11-16',
        timeZone: 'UTC',
        goal: 'Original week goal',
        budgetMinutes: 30,
        categoryId: null,
        itemRef: null
      },
      actualMs: 0
    }
  ]
  state.tab = 'week'
  state.query = { day: '2026-11-20', period: 'week', timeZone: 'UTC' }
  state.data = structuredClone(backend)
  await click('edit-plan', { id: 'p1' })
  assert.equal((state.planDraft as { week: string }).week, '2026-11-16')
  await click('step-date', { delta: '7' })
  assert.equal(state.planDraft, null)
  const savePlanBefore = calls.filter((c) => c.arg?.kind === 'save-plan').length
  await click('save-plan')
  assert.equal(calls.filter((c) => c.arg?.kind === 'save-plan').length, savePlanBefore)

  // P3-settings: category add form follows active < 16 && total < 64.
  const withArchived = structuredClone(baseView)
  withArchived.categories = Array.from({ length: 16 }, (_, i) => ({
    id: String(i),
    name: `Category ${i}`,
    color: '#c98a3a',
    archived: i === 0
  }))
  const markup15Active = renderSettingsView(
    withArchived,
    {
      settingsDraft: withArchived.preferences,
      busy: false,
      catEditNames: {},
      settingsNewCatColor: '#c98a3a',
      settingsNewCatName: ''
    },
    'zh-CN'
  )
  assert.equal(markup15Active.includes('data-field="settings-new-cat-name"'), true)
  assert.match(markup15Active, /15 \/ 16/)

  const with64Total = structuredClone(baseView)
  with64Total.categories = Array.from({ length: 64 }, (_, i) => ({
    id: String(i),
    name: `Category ${i}`,
    color: '#c98a3a',
    archived: i >= 10
  }))
  const markup64Total = renderSettingsView(
    with64Total,
    {
      settingsDraft: with64Total.preferences,
      busy: false,
      catEditNames: {},
      settingsNewCatColor: '#c98a3a',
      settingsNewCatName: ''
    },
    'zh-CN'
  )
  assert.equal(markup64Total.includes('data-field="settings-new-cat-name"'), false)
})
