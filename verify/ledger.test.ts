import { markdown } from '../src/report-markdown.ts'
import assert from 'node:assert/strict'
import fs, { mkdtempSync, rmSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { clip, duration, editorTime, parseEditorTime, reviewWindow } from '../src/calendar.ts'
import { runCliMain } from '../src/cli.ts'
import { MINUTE, type Activity, type FinishedEntry } from '../src/domain.ts'
import { buildReview, cycleDuration, itemHistory } from '../src/review.ts'
import { CURRENT_SCHEMA_VERSION, migrateLegacyDatabase } from '../src/sqlite.ts'
import { LedgerStore } from '../src/store.ts'
import {
  DATE,
  ITEM_A,
  ITEM_B,
  RUNTIME,
  TEST_BOT_ID,
  at,
  cache,
  exampleView,
  historyA,
  historyB,
  snapshot,
  steps
} from './fixtures.ts'

const work: Activity = { categoryId: 'work', note: '', itemRef: null }

const study: Activity = { categoryId: 'study', note: '', itemRef: null }

const window = reviewWindow({ day: DATE, timeZone: 'UTC', period: 'day' })

function onlyTimer(store: LedgerStore) {
  const timer = store.timer()
  assert.ok(timer)
  return timer
}

test('timer switch is atomic, crash recovery requires review, and corrections survive reopening', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ledger-test-'))
  const sqlite = join(directory, 'ledger.sqlite')
  let store = new LedgerStore(sqlite)
  try {
    store.change({ kind: 'start', activity: work }, at('10:00'))
    const active = onlyTimer(store)
    const switchAt = at('10:00') + 25_000
    assert.throws(
      () =>
        store.change(
          {
            kind: 'switch',
            id: active.id,
            revision: active.revision,
            activity: { ...study, categoryId: 'missing' }
          },
          switchAt
        ),
      /现有分类/
    )
    assert.equal(store.timer()?.id, active.id)
    assert.deepEqual(store.entries(window), [])
    store.change(
      { kind: 'switch', id: active.id, revision: active.revision, activity: study },
      switchAt
    )
    const next = onlyTimer(store)
    assert.notEqual(next.id, active.id)
    assert.equal(store.entries(window)[0].endUtc, next.startUtc)
    assert.throws(() => store.change({ kind: 'start', activity: work }, switchAt), /已有活动/)

    const observed = switchAt + 15_000
    store.observeTimer(observed)
    store.close()
    store = new LedgerStore(sqlite)
    store.observeTimer(at('12:00'), true)
    const pending = onlyTimer(store)
    assert.equal(pending.state, 'pending')
    assert.equal(pending.state === 'pending' && pending.trustedThrough, observed)
    assert.equal(store.entries(window).length, 1)
    assert.throws(
      () => store.change({ kind: 'stop', id: pending.id, revision: pending.revision }, at('12:00')),
      /校正/
    )

    store.change(
      {
        kind: 'save-entry',
        id: pending.id,
        revision: pending.revision,
        entry: { ...study, startUtc: pending.startUtc, endUtc: at('10:15') }
      },
      at('12:00')
    )
    store.change(
      {
        kind: 'save-entry',
        id: null,
        revision: null,
        entry: { ...work, note: '漏记', startUtc: at('09:00'), endUtc: at('09:30') }
      },
      at('12:00')
    )
    const entry = store.entries(window)[0]
    store.change(
      {
        kind: 'save-entry',
        id: entry.id,
        revision: entry.revision,
        entry: { ...study, note: '补录后校正', startUtc: at('09:10'), endUtc: at('09:20') }
      },
      at('12:00')
    )
    assert.throws(
      () =>
        store.change(
          {
            kind: 'save-entry',
            id: entry.id,
            revision: entry.revision,
            entry: { ...work, startUtc: at('09:10'), endUtc: at('09:50') }
          },
          at('12:00')
        ),
      /已变更/
    )
    assert.throws(
      () =>
        store.change(
          {
            kind: 'save-entry',
            id: null,
            revision: null,
            entry: { ...work, startUtc: at('09:15'), endUtc: at('09:50') }
          },
          at('12:00')
        ),
      /重叠/
    )
    store.close()
    store = new LedgerStore(sqlite)
    assert.equal(store.timer(), null)
    assert.deepEqual(
      store
        .entries(window)
        .map(({ categoryId, startUtc, endUtc, provenance }) => [
          categoryId,
          startUtc,
          endUtc,
          provenance
        ]),
      [
        ['study', at('09:10'), at('09:20'), 'corrected'],
        ['work', at('10:00'), switchAt, 'timer'],
        ['study', switchAt, at('10:15'), 'corrected']
      ]
    )
    store.change({ kind: 'start', activity: work }, at('12:00'))
    store.observeTimer(at('12:00') + 15_000)
    assert.equal(store.observeTimer(at('12:45')), true)
    assert.equal(store.timer()?.state, 'pending')
    assert.equal(store.entries(window).length, 3)
  } finally {
    store.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('waiting and resuming keep one cycle, reopening preserves closures, and concurrent item spans union per state', () => {
  const items = [cache(snapshot(ITEM_A, 'e8', 'canceled')), cache(snapshot(ITEM_B, 'e22'))]
  const review = buildReview({
    window,
    now: at('12:00'),
    categories: [],
    plans: [],
    entries: [],
    items,
    events: (item) => (item.itemUid === ITEM_A ? historyA : historyB)
  })
  const [a] = review.items
  assert.equal(a.complete, true)
  assert.deepEqual(a.cycles, [
    { startUtc: at('09:15'), endUtc: at('10:30'), outcome: 'done' },
    { startUtc: at('11:00'), endUtc: at('11:30'), outcome: 'canceled' }
  ])
  const [bot] = review.bots
  assert.deepEqual(bot.sum, {
    in_progress: 110 * MINUTE,
    needs_you: 10 * MINUTE,
    waiting: 15 * MINUTE
  })
  assert.deepEqual(bot.union, {
    in_progress: 95 * MINUTE,
    needs_you: 10 * MINUTE,
    waiting: 15 * MINUTE
  })
  const partial = itemHistory(items[0], historyA.slice(2, 6), at('12:00'))
  assert.equal(partial.complete, false)
  assert.deepEqual(partial.spans.filter((span) => span.status === 'unknown').map(duration), [
    45 * MINUTE,
    90 * MINUTE
  ])
  const open = itemHistory(
    cache(snapshot(ITEM_A, 'e2', 'in_progress'), at('10:00')),
    historyA.slice(0, 2),
    at('12:00')
  )
  assert.equal(open.spans.at(-1)?.status, 'unknown')
  assert.equal(duration(open.spans.at(-1) ?? null), 120 * MINUTE)
  const refilled = itemHistory(
    items[0],
    [...historyA.slice(0, 2), ...historyA.slice(2)],
    at('12:00')
  )
  assert.equal(refilled.complete, true)
  assert.equal(
    refilled.spans.some((span) => span.status === 'unknown'),
    false
  )
  const noMade = itemHistory(
    { ...items[0], lastEventId: 'e45', sourceHead: 'e45' },
    steps(ITEM_A, [['e45', '09:15', 'in_progress', 'canceled']]),
    at('12:00')
  )
  assert.equal(noMade.cycles[0].startUtc, null)
})

test('UTC entries conserve duration on 23- and 25-hour days and distinguish repeated wall time', () => {
  const timeZone = 'America/Los_Angeles'
  const query = { period: 'day' as const, timeZone }
  const spring = reviewWindow({ ...query, day: '2026-03-08' })
  const fall = reviewWindow({ ...query, day: '2026-11-01' })
  assert.equal(duration(spring), 23 * 60 * MINUTE)
  assert.equal(duration(fall), 25 * 60 * MINUTE)
  for (const [day, prior, next, expected] of [
    [spring, '2026-03-07', '2026-03-09', 24],
    [fall, '2026-10-31', '2026-11-02', 26]
  ] as const) {
    const span = { startUtc: day.startUtc - 30 * MINUTE, endUtc: day.endUtc + 30 * MINUTE }
    const total = [
      reviewWindow({ ...query, day: prior }),
      day,
      reviewWindow({ ...query, day: next })
    ]
      .map((slice) => duration(clip(span, slice)))
      .reduce((a, b) => a + b, 0)
    assert.equal(total, expected * 60 * MINUTE)
    assert.equal(total, duration(span))
  }
  assert.throws(() => parseEditorTime('2026-03-08 02:30', timeZone), /不存在/)
  assert.throws(() => parseEditorTime('2026-11-01 01:30', timeZone), /出现两次/)
  const first = parseEditorTime('2026-11-01 01:30:00.123-07:00', timeZone)
  const second = parseEditorTime('2026-11-01 01:30:00.123-08:00', timeZone)
  assert.equal(second - first, 60 * MINUTE)
  assert.equal(parseEditorTime(editorTime(first, timeZone), timeZone), first)
})

test('weekly plan and exports use the same confirmed slices and stable Markdown', () => {
  const { review, collection } = exampleView('week')
  assert.equal(review.personalMs, 80 * MINUTE)
  assert.equal(review.plans[0].actualMs, 60 * MINUTE)
  const doc = markdown(review, collection, true)
  assert.equal(doc, markdown(review, collection, true))
  assert.match(doc, /预算 90 分，周实际 60 分/)
  assert.match(doc, /累计 110 分，区间并集 95 分/)
  assert.match(doc, /https:\/\/example\.org\/review/)
  assert.match(doc, /有待确认活动，暂未计入/)

  const week = review.window
  const crossing: FinishedEntry = {
    id: 'x',
    changedAt: at('12:00'),
    state: 'finished',
    revision: 1,
    provenance: 'manual',
    ...work,
    startUtc: week.startUtc - MINUTE,
    endUtc: week.startUtc + MINUTE
  }
  const cropped = buildReview({
    window: week,
    now: at('12:00'),
    categories: [],
    entries: [crossing],
    items: [],
    events: () => [],
    plans: []
  })
  assert.equal(cropped.personalMs, MINUTE)
})

test('gap-interrupted stop reports clear conflict, finished entries can be deleted, and v1 databases migrate to v2', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ledger-v2-'))
  const sqlite = join(directory, 'ledger.sqlite')
  let store = new LedgerStore(sqlite)
  try {
    store.change({ kind: 'start', activity: work }, at('10:00'))
    const running = onlyTimer(store)
    assert.throws(
      () => store.change({ kind: 'stop', id: running.id, revision: running.revision }, at('10:05')),
      /中断间隙/
    )
    const pending = onlyTimer(store)
    assert.equal(pending.state, 'pending')
    assert.equal(pending.revision, running.revision + 1)

    assert.throws(
      () =>
        store.change(
          {
            kind: 'save-entry',
            id: null,
            revision: null,
            entry: { ...study, startUtc: at('10:01'), endUtc: at('10:04') }
          },
          at('10:05')
        ),
      /进行中或待确认的计时冲突/
    )

    store.change(
      {
        kind: 'save-entry',
        id: pending.id,
        revision: pending.revision,
        entry: { ...work, startUtc: at('10:00'), endUtc: at('10:03') }
      },
      at('10:05')
    )
    const [saved] = store.entries(window)
    assert.throws(
      () => store.change({ kind: 'stop', id: saved.id, revision: saved.revision }, at('10:05')),
      /已结束/
    )
    assert.throws(
      () =>
        store.change(
          { kind: 'remove-entry', id: saved.id, revision: saved.revision - 1 },
          at('10:05')
        ),
      /已变更/
    )
    store.change({ kind: 'remove-entry', id: saved.id, revision: saved.revision }, at('10:05'))
    assert.deepEqual(store.entries(window), [])
  } finally {
    store.close()
  }

  const v1Path = join(directory, 'legacy-v1.sqlite')
  const raw = new DatabaseSync(v1Path)
  try {
    raw.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE) STRICT;
      CREATE TABLE personal_entries (
        id TEXT PRIMARY KEY, start INTEGER NOT NULL,
        endpoint INTEGER NOT NULL CHECK(endpoint >= start),
        state TEXT NOT NULL CHECK(state IN ('running', 'pending', 'finished')),
        data TEXT NOT NULL
      ) STRICT;
      CREATE UNIQUE INDEX one_timer ON personal_entries ((1)) WHERE state <> 'finished';
      CREATE INDEX personal_start ON personal_entries (start);
      CREATE TABLE weekly_plans (id TEXT PRIMARY KEY, week TEXT NOT NULL, zone TEXT NOT NULL, data TEXT NOT NULL) STRICT;
      CREATE INDEX plan_week ON weekly_plans (week, zone);
      CREATE TABLE item_cache (
        runtime TEXT NOT NULL, uid TEXT NOT NULL, bot TEXT NOT NULL,
        created INTEGER NOT NULL, updated INTEGER NOT NULL, latest TEXT NOT NULL,
        version INTEGER NOT NULL, snapshot TEXT NOT NULL,
        cursor TEXT, read_head TEXT, read_version INTEGER, observed INTEGER,
        PRIMARY KEY(runtime, uid)
      ) STRICT;
      CREATE INDEX item_bot ON item_cache (runtime, bot, updated);
      CREATE TABLE item_events (
        runtime TEXT NOT NULL, uid TEXT NOT NULL, id TEXT NOT NULL,
        sequence INTEGER NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY(runtime, uid, id),
        FOREIGN KEY(runtime, uid) REFERENCES item_cache(runtime, uid)
      ) STRICT;
      CREATE INDEX item_event_order ON item_events (runtime, uid, sequence);
      CREATE TABLE bot_sources (
        runtime TEXT NOT NULL, bot TEXT NOT NULL, attempted INTEGER, complete INTEGER,
        error TEXT, discovery_done INTEGER NOT NULL DEFAULT 0, next_page TEXT,
        PRIMARY KEY(runtime, bot)
      ) STRICT;
      INSERT INTO categories VALUES ('work', '工作');
      PRAGMA user_version = 1;
    `)
  } finally {
    raw.close()
  }

  store = new LedgerStore(v1Path)
  try {
    assert.equal(store.categories()[0]?.id, 'work')
  } finally {
    store.close()
  }
  const verifyDb = new DatabaseSync(v1Path)
  try {
    assert.equal(
      verifyDb.prepare('PRAGMA user_version').get()?.user_version,
      CURRENT_SCHEMA_VERSION
    )
    assert.ok(
      verifyDb
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'personal_finished_range'"
        )
        .get()
    )
    verifyDb.exec('PRAGMA user_version = 99;')
  } finally {
    verifyDb.close()
  }
  assert.throws(() => new LedgerStore(v1Path), /较新的台账版本/)
  rmSync(directory, { recursive: true, force: true })
})

test('review distinguishes live open tail from gaps, labels planned-to-closed cleanly, filters passive backlog, and formats readable Markdown', () => {
  const ITEM_C = '33333333-3333-4333-8333-333333333333'
  const ITEM_D = '44444444-4444-4444-8444-444444444444'
  const ITEM_E = '55555555-5555-4555-8555-555555555555'
  const openItem = cache(snapshot(ITEM_A, 'e2', 'in_progress'), at('11:59'))
  const directClosed = cache(
    { ...snapshot(ITEM_C, 'e2', 'canceled'), displayNumber: 103, title: 'v0.1.0_release (draft)' },
    at('12:00')
  )
  const passivePlanned = cache(
    { ...snapshot(ITEM_D, 'e1', 'planned'), displayNumber: 104, title: '长期规划待办' },
    at('12:00')
  )
  const midnightItem = cache(
    {
      ...snapshot(ITEM_E, 'e3', 'done'),
      displayNumber: 105,
      createdAt: Date.parse('2026-11-29T22:00:00Z'),
      updatedAt: Date.parse('2026-11-30T00:00:00Z')
    },
    at('12:00')
  )
  const directEvents = steps(ITEM_C, [
    ['e1', '09:00', 'planned'],
    ['e2', '09:20', 'planned', 'canceled']
  ])
  const passiveEvents = steps(ITEM_D, [['e1', '09:00', 'planned']])
  const midnightEvents = [
    {
      runtimeId: RUNTIME,
      itemUid: ITEM_E,
      eventId: 'e1',
      at: Date.parse('2026-11-29T22:00:00Z'),
      kind: 'made' as const,
      data: { status: 'planned' as const }
    },
    {
      runtimeId: RUNTIME,
      itemUid: ITEM_E,
      eventId: 'e2',
      at: Date.parse('2026-11-29T23:00:00Z'),
      kind: 'status' as const,
      data: { from: 'planned' as const, to: 'in_progress' as const }
    },
    {
      runtimeId: RUNTIME,
      itemUid: ITEM_E,
      eventId: 'e3',
      at: Date.parse('2026-11-30T00:00:00Z'),
      kind: 'status' as const,
      data: { from: 'in_progress' as const, to: 'done' as const }
    }
  ]

  const review = buildReview({
    window,
    now: at('12:00'),
    categories: [{ id: 'work', name: '工作', color: '#c98a3a', sortOrder: 0, archived: false }],
    entries: [
      {
        id: 'e-1',
        state: 'finished',
        provenance: 'manual',
        revision: 1,
        changedAt: at('11:00'),
        categoryId: 'work',
        note: '核对 [link](https://evil.test) <script> & v0.1.0_note',
        itemRef: null,
        startUtc: at('10:00'),
        endUtc: at('11:00')
      }
    ],
    plans: [
      {
        id: 'p-1',
        week: window.week,
        timeZone: window.timeZone,
        goal: '旧事项复盘',
        itemRef: { runtimeId: RUNTIME, itemUid: ITEM_D },
        categoryId: 'work',
        budgetMinutes: 30,
        revision: 1
      },
      {
        id: 'p-2',
        week: window.week,
        timeZone: window.timeZone,
        goal: '专注工作预算',
        itemRef: null,
        categoryId: 'work',
        budgetMinutes: 30,
        revision: 1
      }
    ],
    items: [openItem, directClosed, passivePlanned, midnightItem],
    events: (item) =>
      item.itemUid === ITEM_A
        ? historyA.slice(0, 2)
        : item.itemUid === ITEM_C
          ? directEvents
          : item.itemUid === ITEM_D
            ? passiveEvents
            : midnightEvents
  })

  assert.deepEqual(
    review.items.map((row) => row.item.itemUid),
    [ITEM_A, ITEM_C]
  )
  const [openRow, directRow] = review.items
  assert.equal(openRow.historyComplete, true)
  assert.equal(openRow.tailUnknownMs, MINUTE)
  assert.equal(openRow.unknownMs, MINUTE)
  assert.equal(review.bots[0].partialItems, 0)
  assert.equal(review.bots[0].openTailItems, 1)
  assert.equal(directRow.cycles[0].unstarted, true)
  assert.equal(cycleDuration(directRow.cycles[0]), '未进入活跃即关闭')

  const doc = markdown(review, exampleView('day').collection, false, {
    entries: [
      {
        id: 'e-1',
        state: 'finished',
        provenance: 'manual',
        revision: 1,
        changedAt: at('11:00'),
        categoryId: 'work',
        note: '核对 [link](https://evil.test) <script> & v0.1.0_note',
        itemRef: null,
        startUtc: at('10:00'),
        endUtc: at('11:00')
      }
    ],
    itemLookup: [passivePlanned]
  })
  assert.match(doc, /统计日期 2026-11-30。/)
  assert.doesNotMatch(doc, /2026-11-30 至 2026-11-30/)
  assert.match(doc, /v0\.1\.0_release \(draft\)/)
  assert.match(doc, /\\\[link\\\]\(https:\/\/evil\.test\) \\<script\\> & v0\.1\.0_note/)
  assert.match(doc, /事项 #104 长期规划待办/)
  assert.match(doc, /未进入活跃即关闭/)
  assert.match(doc, /已超 30 分/)
  assert.match(doc, /### Bot 汇总/)
  assert.match(doc, /#### #103/)
})

test('dataVersion detects external connection writes without self-triggering', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-dv-'))
  const dbPath = join(dir, 'ledger.sqlite')
  const workerStore = new LedgerStore(dbPath)
  const cliStore = new LedgerStore(dbPath)
  try {
    const v0 = workerStore.dataVersion()
    // Writes on the same connection must not change its own data_version.
    workerStore.change({ kind: 'save-preferences', patch: { dailyGoalMinutes: 300 } }, at('10:00'))
    assert.equal(workerStore.dataVersion(), v0)

    // A write from another connection (CLI) must bump workerStore.dataVersion().
    cliStore.change({ kind: 'start', activity: work }, at('10:05'))
    const v1 = workerStore.dataVersion()
    assert.notEqual(v1, v0)
    assert.equal(workerStore.timer()?.state, 'running')
    assert.equal(workerStore.timer()?.categoryId, 'work')

    // Subsequent reads stay steady until another external write commits.
    assert.equal(workerStore.dataVersion(), v1)
    cliStore.change(
      {
        kind: 'stop',
        id: workerStore.timer()!.id,
        revision: workerStore.timer()!.revision
      },
      at('10:05') + 30_000
    )
    assert.notEqual(workerStore.dataVersion(), v1)
  } finally {
    cliStore.close()
    workerStore.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('F5: legacy personal-time-ledger DB migrates WAL-safely once without overwriting existing new DB', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-f5-mig-'))
  const oldPath = join(root, 'personal-time-ledger', 'ledger.sqlite')
  const newPath = join(root, 'strange-life', 'ledger.sqlite')
  const now = Date.parse('2026-11-30T12:00:00Z')
  const oldStore = new LedgerStore(oldPath)
  try {
    // Seed entries, custom category, weekly plan, and Bot item+events while oldStore stays open (active WAL!).
    oldStore.change({ kind: 'save-category', id: null, name: '写作', color: '#7b78c7' }, now)
    const writingId = oldStore.categories().find((c) => c.name === '写作')!.id
    oldStore.change(
      {
        kind: 'save-entry',
        id: null,
        revision: null,
        entry: {
          categoryId: writingId,
          note: 'Legacy WAL record',
          itemRef: null,
          startUtc: now - 60 * MINUTE,
          endUtc: now - 30 * MINUTE
        }
      },
      now
    )
    oldStore.change(
      {
        kind: 'save-plan',
        id: null,
        plan: {
          week: '2026-11-30',
          timeZone: 'UTC',
          goal: 'Legacy weekly goal',
          categoryId: writingId,
          itemRef: null,
          budgetMinutes: 120,
          revision: 0
        }
      },
      now
    )
    oldStore.source.recordSource(RUNTIME, [{ id: TEST_BOT_ID, name: 'LegacyBot' }])
    oldStore.source.importPage(snapshot(ITEM_A, 'e2'), historyA.slice(0, 2), 'e2', true, now)

    // Default CLI lookup must auto-migrate from oldPath even while WAL is active on oldStore.
    const out: string[] = []
    const err: string[] = []
    const code = await runCliMain(['entries', '--day', '2026-11-30', '--tz', 'UTC', '--json'], {
      env: { ORCA_USER_DATA_PATH: root },
      now: () => now,
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line)
    })
    assert.equal(code, 0, err.join('\n'))
    const parsed = JSON.parse(out.join('\n'))
    assert.equal(parsed.total, 1)
    assert.equal(parsed.entries[0].note, 'Legacy WAL record')
    assert.equal(parsed.entries[0].durationMinutes, 30)

    // Verify all tables migrated cleanly into strange-life/ledger.sqlite.
    const migrated = new LedgerStore(newPath)
    try {
      assert.ok(migrated.categories().some((c) => c.name === '写作'))
      assert.equal(migrated.plans({ week: '2026-11-30', timeZone: 'UTC' }).length, 1)
      assert.ok(migrated.source.has({ runtimeId: RUNTIME, itemUid: ITEM_A }))
      assert.equal(migrated.source.events(snapshot(ITEM_A, 'e2')).length, 2)

      // Mutate new DB and verify repeated migration skips and never overwrites existing new DB.
      migrated.change(
        {
          kind: 'save-entry',
          id: null,
          revision: null,
          entry: {
            categoryId: 'work',
            note: 'Post-migration new record',
            itemRef: null,
            startUtc: now - 20 * MINUTE,
            endUtc: now - 10 * MINUTE
          }
        },
        now
      )
    } finally {
      migrated.close()
    }

    assert.equal(migrateLegacyDatabase(oldPath, newPath), 'skipped')
    const reopened = new LedgerStore(newPath)
    try {
      const allEntries = reopened.entries({ startUtc: 0, endUtc: now + MINUTE })
      assert.equal(allEntries.length, 2)
      assert.ok(allEntries.some((e) => e.note === 'Post-migration new record'))
    } finally {
      reopened.close()
    }
  } finally {
    oldStore.close()
    rmSync(root, { recursive: true, force: true })
  }
})

for (const concurrentTarget of [false, true]) {
  test(`migration publication failure preserves databases (concurrent target: ${concurrentTarget})`, (t) => {
    const root = mkdtempSync(join(tmpdir(), 'ledger-publication-'))
    const legacyPath = join(root, 'legacy', 'ledger.sqlite')
    const targetPath = join(root, 'current', 'ledger.sqlite')
    const now = Date.parse('2026-11-30T12:00:00Z')
    const seed = (path: string, note: string) => {
      const store = new LedgerStore(path)
      try {
        store.change(
          {
            kind: 'save-entry',
            id: null,
            revision: null,
            entry: { ...work, note, startUtc: now - MINUTE, endUtc: now }
          },
          now
        )
      } finally {
        store.close()
      }
    }
    const notes = (path: string) => {
      const store = new LedgerStore(path)
      try {
        return store.entries({ startUtc: 0, endUtc: now }).map((entry) => entry.note)
      } finally {
        store.close()
      }
    }
    const exists = fs.existsSync
    const linkError = Object.assign(new Error('Hard links unavailable'), { code: 'EPERM' })
    let targetChecks = 0
    try {
      seed(legacyPath, 'legacy record')
      t.mock.method(fs, 'linkSync', () => {
        throw linkError
      })
      t.mock.method(fs, 'existsSync', (path: fs.PathLike) => {
        const present = exists(path)
        if (path === targetPath && !present && ++targetChecks === 3 && concurrentTarget) {
          seed(targetPath, 'concurrent target record')
        }
        return present
      })
      syncBuiltinESMExports()

      assert.throws(() => migrateLegacyDatabase(legacyPath, targetPath), /无法安全迁移/)
      assert.deepEqual(notes(legacyPath), ['legacy record'])
      if (concurrentTarget) {
        assert.deepEqual(notes(targetPath), ['concurrent target record'])
      } else {
        assert.equal(exists(targetPath), false)
      }
      assert.deepEqual(
        fs.readdirSync(join(root, 'current')),
        concurrentTarget ? ['ledger.sqlite'] : []
      )
    } finally {
      t.mock.restoreAll()
      syncBuiltinESMExports()
      rmSync(root, { recursive: true, force: true })
    }
  })
}
