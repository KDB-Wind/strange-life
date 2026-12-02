import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { reviewWindow } from '../src/calendar.ts'
import { runCliMain } from '../src/cli.ts'
import { Collector, IDENTITY_TTL } from '../src/collector.ts'
import { MINUTE, type Activity } from '../src/domain.ts'
import { changeInput, validated } from '../src/input.ts'
import { cliSource, type RunCli } from '../src/orca-source.ts'
import { LedgerStore } from '../src/store.ts'
import {
  DATE,
  ITEM_A,
  ITEM_B,
  RUNTIME,
  TEST_BOT_ID,
  at,
  historyA,
  historyB,
  snapshot,
  steps
} from './fixtures.ts'

const work: Activity = { categoryId: 'work', note: '', itemRef: null }

const window = reviewWindow({ day: DATE, timeZone: 'UTC', period: 'day' })

const signal = new AbortController().signal

function wireItem(uid: string, head: string, state: 'done' | 'canceled') {
  const item = snapshot(uid, head, state)
  return {
    uid,
    lastEventId: head,
    title: item.title,
    status: item.status,
    number: item.displayNumber,
    owner: { botId: item.botId, name: item.owner },
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    version: item.version,
    links: item.links,
    doneMeans: item.doneMeans
  }
}

test('one local Bot item retains its history and old plan links across runtime changes', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ledger-source-'))
  const db = join(directory, 'ledger.sqlite')
  const sourceId = 'efffec72-63d8-4c43-8a2b-fa9505449cee'
  const otherSource = 'efae5673-516d-4565-9d94-f9923f793fe5'
  let runtime = '07efabcd-ea55-4be0-8b50-ac20ca0d26cd'
  let source = sourceId
  let partial = true
  let shows = 0
  const item = wireItem(ITEM_A, 'e10', 'done')
  const reopened = steps(ITEM_A, [
    ['e9', '11:35', 'canceled', 'in_progress'],
    ['e10', '11:45', 'in_progress', 'done']
  ])
  const run: RunCli = async (args) => {
    const reply = (result: unknown) => ({ ok: true, result, _meta: { runtimeId: runtime } })
    if (args[0] === 'status') {
      return reply({ runtime: { runtimeId: runtime } })
    }
    if (args.length === 2) {
      return reply({
        bots: [
          { id: otherSource, name: 'Paired Bot', server: { name: 'paired', on: 'paired' } },
          { id: TEST_BOT_ID, name: 'Test Bot', paused: true }
        ]
      })
    }
    if (args[2] === 'list') {
      return reply({ botId: TEST_BOT_ID, items: [item] })
    }
    shows++
    const after = args.includes('--after') ? Number(args[args.indexOf('--after') + 1].slice(1)) : 0
    if (partial && after === 1) {
      throw new Error('Temporarily unavailable')
    }
    const events = partial
      ? historyA.slice(0, 2)
      : [...historyA, ...reopened].filter((e) => Number(e.eventId.slice(1)) > after)
    return reply({
      item,
      events: events.map(({ eventId: id, at, kind, data }) => ({ id, at, kind, data })),
      ...(partial ? { nextCursor: 'e2' } : {})
    })
  }
  const execute = async (...args: string[]) => {
    const out: string[] = []
    await runCliMain([...args, '--db', db, '--day', DATE, '--tz', 'UTC', '--json'], {
      now: () => at('12:00'),
      stdout: (line) => out.push(line),
      orcaSource: () => cliSource(run, () => source)
    })
    return JSON.parse(out.join('\n'))
  }
  try {
    const old = new LedgerStore(db)
    try {
      old.source.recordSource(RUNTIME, [{ id: TEST_BOT_ID, name: 'Test Bot' }], sourceId)
      old.source.importPage(snapshot(ITEM_A, 'e8', 'canceled'), historyA, 'e8', true, at('11:50'))
      old.source.importPage(snapshot(ITEM_B, 'e22'), historyB, 'e22', true, at('11:50'))
      const itemRef = { runtimeId: RUNTIME, itemUid: ITEM_A }
      old.change(
        {
          kind: 'save-entry',
          id: null,
          revision: null,
          entry: { ...work, itemRef, startUtc: at('09:20'), endUtc: at('09:30') }
        },
        at('12:00')
      )
      old.change(
        {
          kind: 'save-plan',
          id: null,
          plan: {
            week: DATE,
            timeZone: 'UTC',
            goal: 'Old item plan',
            itemRef,
            categoryId: 'work',
            budgetMinutes: 60,
            revision: 0
          }
        },
        at('12:00')
      )
    } finally {
      old.close()
    }
    const catchingUp = await execute('report', '--week', '--sync')
    assert.deepEqual(catchingUp.collection.bots, [{ id: TEST_BOT_ID, name: 'Test Bot' }])
    assert.deepEqual(await execute('select-bots', '--bots', TEST_BOT_ID), {
      ok: true,
      selected: [TEST_BOT_ID]
    })
    assert.equal(catchingUp.review.items.length, 2)
    assert.equal(catchingUp.review.bots[0].sum.in_progress, 110 * MINUTE)
    assert.equal(catchingUp.review.bots[0].union.in_progress, 95 * MINUTE)
    assert.equal(catchingUp.review.plans[0].actualMs, 10 * MINUTE)

    partial = false
    const complete = await execute('report', '--week', '--sync')
    assert.equal(complete.review.items.length, 2)
    assert.equal(complete.review.bots[0].sum.in_progress, 120 * MINUTE)
    assert.equal(complete.review.bots[0].union.in_progress, 105 * MINUTE)
    assert.equal(
      complete.review.items.find(
        (row: { item: { itemUid: string } }) => row.item.itemUid === ITEM_A
      ).personalMs,
      10 * MINUTE
    )
    assert.equal(complete.review.plans[0].actualMs, 10 * MINUTE)
    assert.match(complete.markdown, /Old item plan/)

    const completedShows = shows
    runtime = '82200af1-2bd7-47a7-913c-2f30b4ee92f5'
    const afterRestart = await execute('report', '--week', '--sync')
    assert.deepEqual(afterRestart.review, complete.review)
    assert.equal(shows, completedShows + 1)

    runtime = 'faf045c9-1a5e-4bb4-9df9-0cc957929963'
    source = otherSource
    const distinct = await execute('report', '--week', '--sync')
    assert.equal(distinct.review.items.length, 3)
    assert.equal(distinct.review.plans[0].actualMs, 10 * MINUTE)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('import rollbacks leave the persisted cursor and history on the same page', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ledger-cursor-'))
  const sqlite = join(directory, 'ledger.sqlite')
  let store = new LedgerStore(sqlite)
  try {
    const item = snapshot(ITEM_A, 'e8', 'canceled')
    store.source.discover(RUNTIME, TEST_BOT_ID, [item], null, at('12:00'), true)
    store.source.importPage(item, historyA.slice(0, 4), 'e4', false, at('12:00'))
    assert.throws(
      () => store.source.importPage(item, [historyA[4], historyB[0]], 'e5', false, at('12:01')),
      /不同来源/
    )
    store.close()
    store = new LedgerStore(sqlite)
    assert.equal(store.source.pendingItems(RUNTIME, TEST_BOT_ID, 2)[0].lastEventId, 'e4')
    assert.deepEqual(
      store.source.events(item).map((event) => event.eventId),
      ['e1', 'e2', 'e3', 'e4']
    )
    store.source.importPage(item, historyA.slice(3), 'e8', true, at('12:02'))
    store.source.importPage(item, historyA, 'e8', true, at('12:02'))
    store.source.importPage(item, historyA.slice(0, 4), 'e4', false, at('12:00'))
    assert.equal(store.source.items(window.endUtc)[0].lastEventId, 'e8')
    assert.equal(store.source.pendingItems(RUNTIME, TEST_BOT_ID, 2).length, 0)
    assert.equal(store.source.events(item).length, 8)
  } finally {
    store.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('collector discovers closed items on later pages, resumes events, and keeps cached data on source failure', async () => {
  let fail = false
  let now = at('12:00')
  const commands: string[][] = []
  const reply = (result: unknown) => ({ ok: true, result, _meta: { runtimeId: RUNTIME } })
  const bot = { id: TEST_BOT_ID, name: '本机测试 Bot' }
  const a = wireItem(ITEM_A, 'e8', 'canceled')
  const b = wireItem(ITEM_B, 'e22', 'done')
  const mock: RunCli = async (args) => {
    commands.push(args)
    if (args[0] === 'status') {
      return reply({ runtime: { runtimeId: RUNTIME } })
    }
    if (args.length === 2) {
      return fail
        ? { ok: false, error: { code: 'unavailable', message: 'private' } }
        : reply({ bots: [bot] })
    }
    if (args.includes('list')) {
      assert.ok(args.includes('--all'), 'default discovery drops closed items')
      assert.equal(args[args.indexOf('--bot') + 1], TEST_BOT_ID)
      return reply(
        args.includes('--cursor')
          ? { botId: bot.id, items: [b] }
          : { botId: bot.id, items: [a], nextCursor: '1796038200000:101' }
      )
    }
    const isA = args.includes(ITEM_A)
    const after = args.includes('--after')
    const source = isA ? (after ? historyA.slice(3) : historyA.slice(0, 4)) : historyB
    return reply({
      item: isA ? a : b,
      events: source.map(({ eventId: id, at, kind, data }) => ({ id, at, kind, data })),
      ...(isA && !after ? { nextCursor: 'e4' } : {})
    })
  }
  const store = new LedgerStore(':memory:')
  const collector = new Collector(
    store.source,
    cliSource(mock, () => RUNTIME),
    () => undefined,
    () => now
  )
  try {
    const first = collector.start()
    assert.equal(collector.start(), first)
    await first
    assert.equal(collector.state().sources[0].discoveryComplete, false)
    assert.ok(commands.some((args) => args.includes('--after') && args.includes('e3')))
    now = at('12:02')
    await collector.start()
    assert.equal(collector.state().sources[0].completeAt, now)
    assert.equal(store.source.items(window.endUtc).length, 2)
    assert.ok(commands.some((args) => args.includes('--cursor')))
    const twoItems = store.source.items(window.endUtc)
    fail = true
    await collector.start()
    assert.equal(collector.state().state, 'stale')
    assert.match(collector.state().message ?? '', /unavailable/)
    assert.doesNotMatch(collector.state().message ?? '', /private/)
    assert.deepEqual(store.source.items(window.endUtc), twoItems)
    store.change({ kind: 'select-bots', ids: [] }, now)
    assert.equal(store.source.items(window.endUtc).length, 2)
  } finally {
    collector.stop()
    store.close()
  }
})

test('source rejects invalid identifiers, mismatched instance, malformed envelopes and stalled cursor', async () => {
  let called = false
  const source = cliSource(async () => {
    called = true
    return { ok: true, _meta: { runtimeId: 'local' }, result: {} }
  })
  await assert.rejects(source.list(RUNTIME, '--all', null, signal), /标识/)
  assert.equal(called, false)
  await assert.rejects(source.list(RUNTIME, TEST_BOT_ID, null, signal), /实例标识/)
  const stalled = cliSource(async () => ({
    ok: true,
    _meta: { runtimeId: RUNTIME },
    result: {
      item: wireItem(ITEM_A, 'e8', 'canceled'),
      events: [],
      nextCursor: 'e4'
    }
  }))
  await assert.rejects(
    stalled.show({ ...snapshot(ITEM_A, 'e8'), botId: TEST_BOT_ID }, 'e4', signal),
    /停止推进/
  )
  assert.throws(() => validated(() => changeInput({ kind: 'save-entry' })), {
    code: 'invalid_params'
  })
})

test('collector caches identity, isolates poison items, guards incomplete heads, and falls back to available bots', async () => {
  const BOT_OTHER = '11111111-1111-4111-8111-111111111111'
  const BOT_TWO = '22222222-2222-4222-8222-222222222222'
  let now = at('12:00')
  let identityCalls = 0
  let failItemA = true
  let shortPageB = false
  const listedBots: string[] = []
  const reply = (result: unknown) => ({ ok: true, result, _meta: { runtimeId: RUNTIME } })
  const makeWire = (uid: string, botId: string, head: string, status: 'done' | 'canceled') => ({
    ...wireItem(uid, head, status),
    owner: { botId, name: botId === BOT_OTHER ? '主 Bot' : '次 Bot' }
  })
  const mock: RunCli = async (args) => {
    if (args[0] === 'status') {
      identityCalls++
      return reply({ runtime: { runtimeId: RUNTIME } })
    }
    if (args.length === 2) {
      return reply({
        bots: [
          { id: BOT_OTHER, name: '主 Bot' },
          { id: BOT_TWO, name: '次 Bot' }
        ]
      })
    }
    if (args.includes('list')) {
      const bot = args[args.indexOf('--bot') + 1]
      listedBots.push(bot)
      return reply({
        botId: bot,
        items:
          bot === BOT_OTHER
            ? [
                makeWire(ITEM_A, BOT_OTHER, 'e8', 'canceled'),
                makeWire(ITEM_B, BOT_OTHER, 'e22', 'done')
              ]
            : []
      })
    }
    const isA = args.includes(ITEM_A)
    if (isA && failItemA) {
      return { ok: false, error: { code: 'not_found' } }
    }
    const events = isA ? historyA : shortPageB ? historyB.slice(0, 1) : historyB
    return reply({
      item: makeWire(
        isA ? ITEM_A : ITEM_B,
        BOT_OTHER,
        isA ? 'e8' : 'e22',
        isA ? 'canceled' : 'done'
      ),
      events: events.map(({ eventId: id, at: eventAt, kind, data }) => ({
        id,
        at: eventAt,
        kind,
        data
      }))
    })
  }
  const store = new LedgerStore(':memory:')
  const collector = new Collector(
    store.source,
    cliSource(mock, () => RUNTIME),
    () => undefined,
    () => now
  )
  try {
    await collector.start()
    assert.deepEqual(store.source.selectedBots(), [BOT_OTHER])
    assert.equal(store.source.events(snapshot(ITEM_B, 'e22')).length, 3)
    assert.match(collector.state().message ?? '', /not_found/)
    assert.equal(identityCalls, 1)

    failItemA = false
    await collector.start({ reuseIdentity: true })
    assert.equal(identityCalls, 2)
    assert.equal(collector.state().message, null)
    assert.equal(store.source.events(snapshot(ITEM_A, 'e8')).length, 8)

    await collector.start({ reuseIdentity: true })
    assert.equal(identityCalls, 2)

    now += IDENTITY_TTL + MINUTE
    await collector.start({ reuseIdentity: true })
    assert.equal(identityCalls, 3)

    store.change({ kind: 'select-bots', ids: [BOT_OTHER, BOT_TWO] }, now)
    await collector.start({ reuseIdentity: true })
    assert.equal(listedBots.at(-1), BOT_TWO)

    const shortStore = new LedgerStore(':memory:')
    shortPageB = true
    failItemA = false
    const shortCollector = new Collector(
      shortStore.source,
      cliSource(mock, () => RUNTIME),
      () => undefined,
      () => now
    )
    try {
      await shortCollector.start()
      assert.match(shortCollector.state().message ?? '', /未追平/)
      assert.equal(shortStore.source.pendingItems(RUNTIME, BOT_OTHER, 5).length, 1)
    } finally {
      shortCollector.stop()
      shortStore.close()
    }
  } finally {
    collector.stop()
    store.close()
  }
})

test('F2: failing Bot with persistent poison item does not starve healthy Bot refreshes', async () => {
  const otherBot = '11111111-1111-4111-8111-111111111111'
  const store = new LedgerStore(':memory:')
  const bots = [
    { id: TEST_BOT_ID, name: 'A' },
    { id: otherBot, name: 'B' }
  ]
  store.source.recordSource(RUNTIME, bots)
  store.source.selectBots([TEST_BOT_ID, otherBot])
  let now = at('12:00')
  const initialTime = now
  store.source.discover(RUNTIME, otherBot, [], null, now, true)
  store.source.finishSweep(RUNTIME, otherBot, now, null)

  const itemBForOther = { ...snapshot(ITEM_B, 'e2'), botId: otherBot, owner: 'B' }
  const eventsB = [
    {
      runtimeId: RUNTIME,
      itemUid: ITEM_B,
      eventId: 'e1',
      at: at('12:01'),
      kind: 'made' as const,
      data: { status: 'planned' as const }
    },
    {
      runtimeId: RUNTIME,
      itemUid: ITEM_B,
      eventId: 'e2',
      at: at('12:02'),
      kind: 'status' as const,
      data: { from: 'planned' as const, to: 'in_progress' as const }
    }
  ]

  const listCalls: string[] = []
  let poisonRetries = 0
  const source = {
    identity: async () => ({ runtimeId: RUNTIME, sourceId: RUNTIME, bots, pairedBotIds: [] }),
    list: async (_runtime: string, bot: string) => {
      listCalls.push(bot === otherBot ? 'B' : 'A')
      return {
        items: bot === TEST_BOT_ID ? [snapshot(ITEM_A, 'e8')] : [itemBForOther],
        next: null
      }
    },
    show: async (item: { itemUid: string }) => {
      if (item.itemUid === ITEM_A) {
        poisonRetries++
        throw new Error('poison item unavailable')
      }
      return { item: itemBForOther, events: eventsB, next: null }
    }
  }

  const collector = new Collector(
    store.source,
    source,
    () => undefined,
    () => now
  )
  try {
    for (let i = 0; i < 8; i++) {
      now += 120_000
      await collector.start({ reuseIdentity: true })
    }
    const states = collector.state().sources
    const stateB = states.find((row) => row.botId === otherBot)!
    assert.ok(listCalls.includes('B'), `expected healthy bot B to be refreshed, got ${listCalls}`)
    assert.ok(listCalls.filter((x) => x === 'B').length >= 3)
    assert.ok(poisonRetries >= 3, 'failing bot A should still retry poison item periodically')
    assert.ok((stateB.attemptedAt ?? 0) > initialTime)
    assert.ok(store.source.has({ runtimeId: RUNTIME, itemUid: ITEM_B }))
    assert.equal(store.source.events(itemBForOther).length, 2)
  } finally {
    collector.stop()
    store.close()
  }
})
