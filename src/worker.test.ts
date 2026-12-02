import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { assert, mountWorker, test } from 'orca/testing'
import { reviewWindow } from './calendar.ts'
import { localizeCollection, localizeError, localizeMessage } from './error-i18n.ts'
import { dispatchReviewToBot, saveReportToDisk } from './report-actions.ts'
import { resolveWorkerLocale } from './status-bar.ts'
import { LedgerStore } from './store.ts'
import * as worker from './worker.ts'

const BOT_A = '11111111-1111-4111-8111-111111111111'
const BOT_B = '22222222-2222-4222-8222-222222222222'

test('worker supports v3 categories, preferences, select-all bots, and bilingual export', async () => {
  const w = await mountWorker(worker)
  try {
    const initial = await w.request('ledger.read', {
      day: '2026-11-30',
      period: 'day',
      timeZone: 'Asia/Shanghai',
      hostLocale: 'zh-CN'
    })
    assert.equal(initial.categories.length, 5)
    assert.equal(initial.categories[0].color, '#c98a3a')
    assert.equal(initial.preferences.locale, 'auto')
    assert.equal(initial.preferences.dailyGoalMinutes, 240)
    assert.deepEqual(initial.collection.selected, [])
    assert.ok(initial.defaultExportDir.length > 0)

    await w.request('ledger.change', {
      kind: 'save-category',
      id: null,
      name: '写作',
      color: '#7b78c7'
    })
    let view = await w.request('ledger.read', {
      day: '2026-11-30',
      period: 'day',
      timeZone: 'Asia/Shanghai'
    })
    const writing = view.categories.find((c) => c.name === '写作')
    assert.ok(writing)
    assert.equal(writing.color, '#7b78c7')

    await w.request('ledger.change', {
      kind: 'save-category',
      id: writing.id,
      name: '深度写作',
      color: '#c8749c',
      archived: false
    })
    await w.request('ledger.change', {
      kind: 'reorder-categories',
      ids: [writing.id, ...view.categories.filter((c) => c.id !== writing.id).map((c) => c.id)]
    })
    view = await w.request('ledger.read', {
      day: '2026-11-30',
      period: 'day',
      timeZone: 'Asia/Shanghai'
    })
    assert.equal(view.categories[0].id, writing.id)
    assert.equal(view.categories[0].name, '深度写作')
    assert.equal(view.categories[0].color, '#c8749c')

    const startUtc = Date.parse('2026-11-30T01:00:00Z')
    await w.request('ledger.change', {
      kind: 'save-entry',
      id: null,
      revision: null,
      entry: {
        categoryId: writing.id,
        note: '起草书评',
        itemRef: null,
        startUtc,
        endUtc: startUtc + 45 * 60_000
      }
    })

    // Referenced category archives safely on remove-category; unused deletes outright.
    const archivedRes = await w.request('ledger.change', { kind: 'remove-category', id: writing.id })
    const deletedRes = await w.request('ledger.change', { kind: 'remove-category', id: 'other' })
    assert.equal(archivedRes.categoryOutcome, 'archived')
    assert.equal(deletedRes.categoryOutcome, 'deleted')
    view = await w.request('ledger.read', {
      day: '2026-11-30',
      period: 'day',
      timeZone: 'Asia/Shanghai',
      hostLocale: 'zh-CN'
    })
    assert.equal(view.categories.find((c) => c.id === writing.id)?.archived, true)
    assert.equal(
      view.categories.find((c) => c.id === 'other'),
      undefined
    )

    // Clear All bots works cleanly on worker even with no discovered bots; unknown ID rejects in active locale.
    await w.request('ledger.change', { kind: 'select-bots', ids: [] })
    view = await w.request('ledger.read', {
      day: '2026-11-30',
      period: 'day',
      timeZone: 'Asia/Shanghai',
      hostLocale: 'zh-CN'
    })
    assert.deepEqual(view.collection.selected, [])
    await assert.rejects(
      () => w.request('ledger.change', { kind: 'select-bots', ids: [BOT_A] }),
      /请选择本机 Bot/
    )

    // Non-zh hostLocale falls back to English and localizes backend errors cleanly.
    await w.request('ledger.read', {
      day: '2026-11-30',
      period: 'day',
      timeZone: 'Asia/Shanghai',
      hostLocale: 'ja-JP'
    })
    await assert.rejects(
      () => w.request('ledger.change', { kind: 'select-bots', ids: [BOT_A] }),
      /Please choose local Orca Bots/
    )

    // Relative exportDir is rejected cleanly.
    await assert.rejects(
      () =>
        w.request('ledger.change', {
          kind: 'save-preferences',
          patch: { exportDir: 'relative/path' }
        }),
      /absolute path or start with ~/
    )

    const tmpDir = mkdtempSync(join(tmpdir(), 'tsl-export-'))
    try {
      await w.request('ledger.change', {
        kind: 'save-preferences',
        patch: {
          locale: 'en-US',
          dailyGoalMinutes: 300,
          defaultTimeZone: 'Asia/Shanghai',
          exportDir: tmpDir,
          reviewBotId: null,
          reviewChatMode: 'new',
          reviewPromptDaily: 'Focus on deep work ratio.'
        }
      })
      const enReport = await w.request('ledger.export', {
        day: '2026-11-30',
        period: 'day',
        timeZone: 'Asia/Shanghai',
        locale: 'en-US'
      })
      assert.equal(enReport.name, '2026-11-30-daily.md')
      assert.match(enReport.markdown, /# 2026-11-30 Daily Time Report/)
      assert.match(enReport.markdown, /45m/)

      const zhReport = await w.request('ledger.export', {
        day: '2026-11-30',
        period: 'day',
        timeZone: 'Asia/Shanghai',
        locale: 'zh-CN'
      })
      assert.equal(zhReport.name, '2026-11-30-日报.md')
      assert.match(zhReport.markdown, /# 2026-11-30/)
      assert.match(zhReport.markdown, /45 分/)

      const saved = await w.request('ledger.save-report', {
        day: '2026-11-30',
        period: 'day',
        timeZone: 'Asia/Shanghai',
        locale: 'en-US'
      })
      assert.ok(saved.path.startsWith(tmpDir))
      assert.equal(readFileSync(saved.path, 'utf8'), saved.markdown)
      assert.equal(saved.bytes, Buffer.byteLength(saved.markdown, 'utf8'))

      await assert.rejects(
        () =>
          w.request('ledger.send-review', {
            day: '2026-11-30',
            period: 'day',
            timeZone: 'Asia/Shanghai',
            locale: 'en-US'
          }),
        /select a local review Bot/i
      )

      await assert.rejects(
        () =>
          w.request('ledger.send-review', {
            day: '2026-11-30',
            period: 'day',
            timeZone: 'Asia/Shanghai',
            locale: 'en-US',
            botId: BOT_A
          }),
        /currently unavailable/i
      )
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  } finally {
    await w.deactivate()
  }
})

test('dispatchReviewToBot passes exact native Orca CLI args and cleans temp prompt', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tsl-dispatch-'))
  const tempDir = join(dir, 'tmp')
  try {
    const saved = saveReportToDisk({
      day: '2026-11-30',
      period: 'day',
      locale: 'zh-CN',
      markdown: '# 奇特的一生 日报\n',
      exportDir: dir,
      defaultDir: dir
    })

    const calls: {
      args: string[]
      promptText: string
      promptFile: string
      timeoutMs?: number
      aborted: boolean
    }[] = []
    const mockedRun = async (
      args: readonly string[],
      signal: AbortSignal,
      options?: { timeoutMs?: number }
    ) => {
      const idx = args.indexOf('--body-file')
      const promptFile = idx !== -1 ? args[idx + 1] : ''
      const promptText = promptFile ? readFileSync(promptFile, 'utf8') : ''
      calls.push({
        args: [...args],
        promptText,
        promptFile,
        timeoutMs: options?.timeoutMs,
        aborted: signal.aborted
      })
      return { ok: true, result: { messageId: 'msg-1', chatId: 'chat-9' } }
    }

    const resNew = await dispatchReviewToBot({
      botId: BOT_A,
      botName: '示例分析 Bot',
      chatMode: 'new',
      day: '2026-11-30',
      period: 'day',
      locale: 'zh-CN',
      prompt: '',
      report: saved,
      tempDir,
      run: mockedRun
    })
    assert.equal(resNew.ok, true)
    assert.equal(resNew.messageId, 'msg-1')
    assert.equal(resNew.chatId, 'chat-9')
    assert.equal(calls.length, 1)
    assert.ok(calls[0].args.includes(`bot:${BOT_A}`))
    assert.ok(calls[0].args.includes('--chat'))
    assert.ok(calls[0].args.includes('new'))
    // Regression guard: Orca rejects `--file` without `--item`, so it must NEVER be passed here.
    assert.equal(calls[0].args.includes('--file'), false)
    assert.equal(calls[0].timeoutMs, 30_000)
    assert.ok(calls[0].promptText.includes(saved.path))
    assert.match(calls[0].promptText, /柳比歇夫时间统计法/)
    assert.equal(existsSync(calls[0].promptFile), false)

    await dispatchReviewToBot({
      botId: BOT_B,
      botName: 'Example Build Bot',
      chatMode: 'home',
      day: '2026-11-30',
      period: 'week',
      locale: 'en-US',
      prompt: 'Custom weekly review prompt.',
      report: saved,
      tempDir,
      run: mockedRun
    })
    assert.equal(calls.length, 2)
    assert.equal(calls[1].args.includes('--chat'), false)
    assert.match(calls[1].promptText, /Custom weekly review prompt\./)
    assert.equal(existsSync(calls[1].promptFile), false)

    await assert.rejects(
      () =>
        dispatchReviewToBot({
          botId: BOT_A,
          botName: 'GPT',
          chatMode: 'new',
          day: '2026-11-30',
          period: 'day',
          locale: 'en-US',
          prompt: '',
          report: saved,
          tempDir,
          run: async () => ({ ok: false, error: { message: 'bot offline' } })
        }),
      /bot offline/
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v2 database upgrades losslessly to v3 and supports select-all/clear-all bots', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-v2-mig-'))
  const dbPath = join(dir, 'ledger.sqlite')
  const start = Date.parse('2026-11-30T01:00:00Z')
  const end = Date.parse('2026-11-30T02:00:00Z')
  const entryJson = JSON.stringify({
    id: 'entry-legacy',
    state: 'finished',
    provenance: 'manual',
    categoryId: 'custom-1',
    note: 'legacy research',
    itemRef: null,
    startUtc: start,
    endUtc: end,
    trustedThrough: end,
    revision: 1,
    changedAt: end
  })
  try {
    const raw = new DatabaseSync(dbPath)
    raw.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE) STRICT;
      INSERT INTO categories VALUES ('work', '工作'), ('custom-1', '研究');
      CREATE TABLE personal_entries (
        id TEXT PRIMARY KEY, start INTEGER NOT NULL,
        endpoint INTEGER NOT NULL CHECK(endpoint >= start),
        state TEXT NOT NULL CHECK(state IN ('running', 'pending', 'finished')),
        data TEXT NOT NULL
      ) STRICT;
      CREATE UNIQUE INDEX one_timer ON personal_entries ((1)) WHERE state <> 'finished';
      CREATE INDEX personal_start ON personal_entries (start);
      CREATE INDEX personal_finished_range ON personal_entries (state, endpoint, start);
      CREATE TABLE weekly_plans (
        id TEXT PRIMARY KEY, week TEXT NOT NULL, zone TEXT NOT NULL, data TEXT NOT NULL
      ) STRICT;
      CREATE INDEX plan_week ON weekly_plans (week, zone);
      CREATE TABLE item_cache (
        runtime TEXT NOT NULL, uid TEXT NOT NULL, bot TEXT NOT NULL,
        created INTEGER NOT NULL, updated INTEGER NOT NULL, latest TEXT NOT NULL,
        version INTEGER NOT NULL, snapshot TEXT NOT NULL,
        cursor TEXT, read_head TEXT, read_version INTEGER, observed INTEGER,
        PRIMARY KEY(runtime, uid)
      ) STRICT;
      CREATE TABLE item_events (
        runtime TEXT NOT NULL, uid TEXT NOT NULL, id TEXT NOT NULL,
        sequence INTEGER NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY(runtime, uid, id),
        FOREIGN KEY(runtime, uid) REFERENCES item_cache(runtime, uid)
      ) STRICT;
      CREATE TABLE bot_sources (
        runtime TEXT NOT NULL, bot TEXT NOT NULL, attempted INTEGER, complete INTEGER,
        error TEXT, discovery_done INTEGER NOT NULL DEFAULT 0, next_page TEXT,
        PRIMARY KEY(runtime, bot)
      ) STRICT;
      PRAGMA user_version = 2;
    `)
    raw
      .prepare('INSERT INTO personal_entries VALUES (?, ?, ?, ?, ?)')
      .run('entry-legacy', start, end, 'finished', entryJson)
    raw.close()

    const store = new LedgerStore(dbPath)
    try {
      const cats = store.categories()
      assert.equal(cats.find((c) => c.id === 'work')?.color, '#c98a3a')
      const custom = cats.find((c) => c.id === 'custom-1')
      assert.ok(custom)
      assert.match(custom.color, /^#[\da-f]{6}$/i)
      assert.equal(custom.archived, false)
      const entries = store.entries(
        reviewWindow({ day: '2026-11-30', period: 'day', timeZone: 'Asia/Shanghai' })
      )
      assert.equal(entries.length, 1)
      assert.equal(entries[0].id, 'entry-legacy')
      assert.equal(store.preferences().locale, 'auto')

      // Select All & Clear All bots with known bots registered.
      store.source.recordSource('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', [
        { id: BOT_A, name: '示例分析 Bot' },
        { id: BOT_B, name: 'Example Build Bot' }
      ])
      store.change({ kind: 'select-bots', ids: [BOT_A, BOT_B] }, end, false)
      assert.deepEqual(store.source.selectedBots(), [BOT_A, BOT_B])
      store.change({ kind: 'select-bots', ids: [] }, end, false)
      assert.deepEqual(store.source.selectedBots(), [])
    } finally {
      store.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('locale fallback, error localization, and active category cap work across international locales', () => {
  assert.equal(resolveWorkerLocale('auto', 'zh-CN'), 'zh-CN')
  assert.equal(resolveWorkerLocale('auto', 'zh-TW'), 'zh-CN')
  assert.equal(resolveWorkerLocale('auto', 'en-US'), 'en-US')
  assert.equal(resolveWorkerLocale('auto', 'ja-JP'), 'en-US')
  assert.equal(resolveWorkerLocale('auto', 'de-DE'), 'en-US')
  assert.equal(resolveWorkerLocale('zh-CN', 'en-US'), 'zh-CN')
  assert.equal(resolveWorkerLocale('en-US', 'zh-CN'), 'en-US')

  const conflictErr = Object.assign(new Error('请先校正待确认的活动。'), { code: 'conflict' })
  const localized = localizeError(conflictErr, 'en-US') as Error & { code?: string }
  assert.equal(localized.message, 'Please confirm or adjust the pending timer first.')
  assert.equal(localized.code, 'conflict')
  assert.equal(
    localizeMessage('Orca CLI 拒绝了读取请求（unavailable）。', 'en-US'),
    'Orca CLI rejected the request (unavailable).'
  )
  const col = localizeCollection(
    {
      bots: [],
      selected: [],
      state: 'stale',
      runtimeId: null,
      message: '上次采集已过期，请重新采集。',
      sources: [
        {
          botId: BOT_A,
          attemptedAt: 1,
          completeAt: null,
          error: '选定的 Bot 当前在本机不可读。',
          discoveryComplete: false,
          pending: 0
        }
      ]
    },
    'en-US'
  )
  assert.equal(col.message, 'Last sync is stale. Click Sync Now to refresh.')
  assert.equal(col.sources[0].error, 'The selected Bot is currently unavailable on this computer.')

  // Archived categories should not count against the 16 active categories cap.
  const store = new LedgerStore(':memory:')
  try {
    const now = Date.parse('2026-11-30T10:00:00Z')
    // Starts with 5 default active categories -> add 11 more = 16 active.
    for (let i = 1; i <= 11; i++) {
      store.change({ kind: 'save-category', id: null, name: `Cat-${i}` }, now)
    }
    assert.throws(
      () => store.change({ kind: 'save-category', id: null, name: 'Cat-17' }, now),
      /16/
    )
    const firstCustom = store.categories().find((c) => c.name === 'Cat-1')!
    store.change(
      { kind: 'save-category', id: firstCustom.id, name: firstCustom.name, archived: true },
      now
    )
    // Archiving frees an active slot so adding a new active category now succeeds.
    store.change({ kind: 'save-category', id: null, name: 'Cat-17' }, now)
    assert.ok(store.categories().some((c) => c.name === 'Cat-17'))
  } finally {
    store.close()
  }
})
