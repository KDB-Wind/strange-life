import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Collector } from '../src/collector.ts'
import { MINUTE } from '../src/domain.ts'
import { cliSource } from '../src/orca-source.ts'
import { LedgerStore } from '../src/store.ts'
import { readWorkerSnapshot, renderWorkerReport } from '../src/worker-ledger-view.ts'
import { DATE, ITEM_A, RUNTIME, TEST_BOT_ID, at, snapshot, steps } from './fixtures.ts'

const otherRuntime = '00000000-0000-4000-8000-000000000010'
const thirdRuntime = '00000000-0000-4000-8000-000000000011'
const sourceA = '00000000-0000-4000-8000-0000000000a0'
const sourceB = '00000000-0000-4000-8000-0000000000b0'
const pairedId = '00000000-0000-4000-8000-000000000030'
const offlineId = '00000000-0000-4000-8000-000000000031'
const now = at('10:00')
const bot = { id: TEST_BOT_ID, name: 'Example Bot', paused: true }
const query = { day: DATE, timeZone: 'UTC', period: 'week' as const }
const appended = steps(ITEM_A, [
  ['e1', '09:00', 'planned'],
  ['e2', '09:15', 'planned', 'in_progress'],
  ['e3', '09:45', 'in_progress', 'done']
])
const fork = steps(ITEM_A, [
  ['e1', '09:00', 'planned'],
  ['e2', '09:15', 'planned', 'waiting'],
  ['e3', '09:45', 'waiting', 'done']
])

function wireSource(
  runtimeId: string,
  sourceId: string,
  options: {
    item?: ReturnType<typeof snapshot>
    events?: typeof appended
    roster?: object[]
    requests?: string[][]
    unavailable?: boolean
  } = {}
) {
  return cliSource(
    async (args) => {
      options.requests?.push(args)
      const ok = (result: object) => ({ ok: true, result, _meta: { runtimeId } })
      if (args[0] === 'status') {
        return ok({ runtime: { runtimeId } })
      }
      if (args[1] === 'list') {
        return ok({ bots: options.roster ?? [bot] })
      }
      const item = options.item
      const wire = item && {
        ...item,
        uid: item.itemUid,
        number: item.displayNumber,
        owner: { name: item.owner, botId: item.botId },
        lastEventId: item.sourceHead
      }
      if (args[2] === 'list') {
        return ok({ botId: args[4], items: wire ? [wire] : [] })
      }
      if (options.unavailable) {
        throw new Error('Item history temporarily unavailable')
      }
      const after = args.includes('--after') ? Number(args.at(-1)?.slice(1)) : 0
      return ok({
        item: wire,
        events: (options.events ?? [])
          .filter((event) => Number(event.eventId.slice(1)) > after)
          .map(({ eventId: id, at, kind, data }) => ({ id, at, kind, data }))
      })
    },
    () => sourceId
  )
}

async function collect(store: LedgerStore, source: ReturnType<typeof wireSource>, clock = now) {
  const collector = new Collector(
    store.source,
    source,
    () => undefined,
    () => clock
  )
  try {
    await collector.start()
    return collector.state()
  } finally {
    collector.stop()
  }
}

const savedBoundary = steps(ITEM_A, [
  ['e1', '09:00', 'planned'],
  ['e2', '09:10', 'planned', 'in_progress']
])
const openItem = snapshot(ITEM_A, 'e2', 'in_progress')
const firstObserved = at('09:25')
const later = at('09:40')

test('same version and cursor cannot extend a changed boundary in a new runtime', async (t) => {
  await t.test('the listed status changed', async () => {
    const store = new LedgerStore(':memory:')
    try {
      await collect(
        store,
        wireSource(otherRuntime, sourceA, { item: openItem, events: savedBoundary }),
        firstObserved
      )
      const item = { ...openItem, status: 'waiting' as const }
      const state = await collect(
        store,
        wireSource(thirdRuntime, sourceA, { item, events: fork.slice(0, 2) }),
        later
      )
      const row = readWorkerSnapshot(store, query, later).review.items[0]
      assert.equal(state.state, 'stale')
      assert.match(state.message ?? '', /历史/)
      assert.equal(row.item.status, 'in_progress')
      assert.equal(row.item.observedAt, firstObserved)
      assert.equal(row.totals.in_progress, 15 * MINUTE)
    } finally {
      store.close()
    }
  })
  const changes = [
    { label: 'time', transition: steps(ITEM_A, [['e2', '09:11', 'planned', 'in_progress']])[0] },
    { label: 'data', transition: steps(ITEM_A, [['e2', '09:10', 'waiting', 'in_progress']])[0] }
  ]
  for (const { label, transition } of changes) {
    await t.test(`the status stayed the same and the saved event ${label} changed`, async () => {
      const store = new LedgerStore(':memory:')
      try {
        await collect(
          store,
          wireSource(otherRuntime, sourceA, { item: openItem, events: savedBoundary }),
          firstObserved
        )
        const requests: string[][] = []
        const events = [savedBoundary[0], transition]
        const state = await collect(
          store,
          wireSource(thirdRuntime, sourceA, { item: openItem, events, requests }),
          later
        )
        const row = readWorkerSnapshot(store, query, later).review.items[0]
        assert.equal(state.state, 'stale')
        assert.equal(state.sources[0].pending, 1)
        assert.match(state.message ?? '', /备份台账/)
        assert.equal(row.totals.in_progress, 15 * MINUTE)
        assert.ok(requests.some((args) => args[2] === 'show' && args.at(-1) === 'e1'))
      } finally {
        store.close()
      }
    })
  }
})

test('a matching boundary advances after verification and a failed check resumes after reopening', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ledger-runtime-check-'))
  const db = join(directory, 'ledger.sqlite')
  let store = new LedgerStore(db)
  try {
    const itemAndEvents = { item: openItem, events: savedBoundary }
    await collect(store, wireSource(otherRuntime, sourceA, itemAndEvents), firstObserved)
    const unavailable = await collect(
      store,
      wireSource(thirdRuntime, sourceA, {
        ...itemAndEvents,
        unavailable: true
      }),
      later
    )
    assert.equal(unavailable.state, 'stale')
    assert.equal(unavailable.sources[0].pending, 1)
    assert.equal(
      readWorkerSnapshot(store, query, later).review.bots[0].sum.in_progress,
      15 * MINUTE
    )
    store.close()
    store = new LedgerStore(db)

    const requests: string[][] = []
    const source = wireSource(thirdRuntime, sourceA, { ...itemAndEvents, requests })
    const recovered = await collect(store, source, at('09:45'))
    assert.equal(recovered.state, 'ready')
    assert.equal(recovered.sources[0].pending, 0)
    assert.equal(
      readWorkerSnapshot(store, query, at('09:45')).review.bots[0].sum.in_progress,
      35 * MINUTE
    )
    await collect(store, source, at('09:50'))
    assert.equal(requests.filter((args) => args[2] === 'show').length, 1)
    const rows = readWorkerSnapshot(store, query, at('09:50')).review.items
    assert.equal(rows.length, 1)
    assert.equal(rows[0].totals.in_progress, 40 * MINUTE)
  } finally {
    store.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('unbound legacy rows and their references remain separate from confirmed sources', async (t) => {
  for (const prefix of [[], appended.slice(0, 1)]) {
    await t.test(prefix.length ? 'common prefix' : 'empty history', async () => {
      const store = new LedgerStore(':memory:')
      try {
        const old = { ...snapshot(ITEM_A, 'e9'), title: 'Legacy snapshot' }
        store.source.discover(RUNTIME, bot.id, [old], null, now, true)
        if (prefix.length) {
          store.source.importPage(old, prefix, 'e1', false, now)
        }
        const itemRef = { runtimeId: RUNTIME, itemUid: ITEM_A }
        store.change(
          {
            kind: 'save-entry',
            id: null,
            revision: null,
            entry: {
              categoryId: 'work',
              note: '',
              itemRef,
              startUtc: at('09:20'),
              endUtc: at('09:25')
            }
          },
          now
        )
        store.change(
          {
            kind: 'save-plan',
            id: null,
            plan: {
              week: DATE,
              timeZone: 'UTC',
              goal: 'Legacy follow-up',
              itemRef,
              categoryId: 'work',
              budgetMinutes: 60,
              revision: 0
            }
          },
          now
        )

        const current = { ...snapshot(ITEM_A, 'e3'), title: 'Current snapshot' }
        const state = await collect(
          store,
          wireSource(otherRuntime, sourceA, { item: current, events: appended })
        )
        let view = readWorkerSnapshot(store, query, now)
        assert.equal(view.review.items.length, 2)
        assert.deepEqual(view.weekEntries[0].itemRef, itemRef)
        assert.deepEqual(view.plans[0].itemRef, itemRef)
        assert.equal(view.review.plans[0].actualMs, 5 * MINUTE)
        assert.equal(view.review.bots[0].sum.in_progress, 30 * MINUTE)
        assert.equal(
          view.review.items.find((row) => row.item.runtimeId === sourceA)?.item.title,
          'Current snapshot'
        )
        const archive = view.review.items.find((row) => row.item.runtimeId === RUNTIME)
        assert.equal(archive?.archiveReason, 'unverified-source')
        assert.equal(archive?.personalMs, 5 * MINUTE)
        assert.equal(archive?.item.sourceHead, 'e9')
        assert.match(renderWorkerReport(view, 'en-US', state).markdown, /Archived Items to Review/i)

        await collect(store, wireSource(thirdRuntime, sourceB, { item: current, events: fork }))
        view = readWorkerSnapshot(store, query, now)
        assert.equal(view.review.items.length, 3)
        assert.deepEqual(view.weekEntries[0].itemRef, itemRef)
        assert.deepEqual(view.plans[0].itemRef, itemRef)
        assert.equal(store.source.events(old).length, prefix.length)
      } finally {
        store.close()
      }
    })
  }
})

test('roster refresh drops proven paired selections, keeps unavailable local selections and supports clearing', async () => {
  const store = new LedgerStore(':memory:')
  try {
    store.source.recordSource(RUNTIME, [
      bot,
      { id: pairedId, name: 'Paired' },
      { id: offlineId, name: 'Offline' }
    ])
    store.change({ kind: 'select-bots', ids: [pairedId, offlineId, bot.id] }, now)
    const requests: string[][] = []
    const source = wireSource(otherRuntime, sourceA, {
      roster: [bot, { id: pairedId, name: 'Paired', server: { name: 'example' } }],
      requests
    })
    const state = await collect(store, source)
    assert.deepEqual(state.selected, [offlineId, bot.id])
    assert.deepEqual(
      state.bots.map((entry) => entry.id),
      [bot.id]
    )
    assert.deepEqual(
      requests.filter((args) => args[2] === 'list').map((args) => args[4]),
      [bot.id]
    )
    assert.throws(() => store.change({ kind: 'select-bots', ids: [pairedId] }, now), /本机 Bot/)
    await collect(store, wireSource(otherRuntime, sourceA))
    assert.throws(() => store.change({ kind: 'select-bots', ids: [pairedId] }, now), /本机 Bot/)
    const back = await collect(
      store,
      wireSource(otherRuntime, sourceA, {
        roster: [bot, { id: offlineId, name: 'Back online' }]
      })
    )
    assert.deepEqual(back.selected, [offlineId, bot.id])
    assert.equal(back.state, 'ready')
    assert.ok(back.sources.find((row) => row.botId === offlineId)?.attemptedAt)
    store.change({ kind: 'select-bots', ids: [] }, now)
    assert.deepEqual((await collect(store, source)).selected, [])
  } finally {
    store.close()
  }
})

test('a changed saved event leaves a same-source fork pending without importing its tail', async () => {
  const store = new LedgerStore(':memory:')
  try {
    const first = { ...snapshot(ITEM_A, 'e2', 'in_progress'), title: 'Original' }
    assert.equal(
      (
        await collect(
          store,
          wireSource(otherRuntime, sourceA, { item: first, events: appended.slice(0, 2) })
        )
      ).state,
      'ready'
    )
    const next = { ...snapshot(ITEM_A, 'e3'), title: 'Fork' }
    const state = await collect(
      store,
      wireSource(thirdRuntime, sourceA, { item: next, events: fork })
    )
    assert.equal(state.state, 'stale')
    assert.equal(state.sources[0].pending, 1)
    assert.match(state.sources[0].error ?? '', /历史/)
    assert.deepEqual(
      store.source.events({ ...first, runtimeId: sourceA }).map((event) => event.eventId),
      ['e1', 'e2']
    )
    const retained = readWorkerSnapshot(store, query, now).review.items[0]
    assert.equal(retained.item.title, 'Original')
    assert.equal(retained.totals.in_progress, 45 * MINUTE)
    const rollback = await collect(
      store,
      wireSource(thirdRuntime, sourceA, {
        item: snapshot(ITEM_A, 'e1', 'planned'),
        events: appended.slice(0, 1)
      })
    )
    assert.equal(rollback.state, 'stale')
    assert.match(rollback.sources[0].error ?? '', /历史/)
  } finally {
    store.close()
  }
})
