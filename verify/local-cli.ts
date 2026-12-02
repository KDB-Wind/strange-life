import assert from 'node:assert/strict'
import { Collector } from '../src/collector.ts'
import { cliSource } from '../src/orca-source.ts'
import { LedgerStore } from '../src/store.ts'

const store = new LedgerStore(':memory:')
const collector = new Collector(store.source, cliSource(), () => undefined)
try {
  for (let attempt = 0; attempt < 6; attempt++) {
    await collector.start()
    const state = collector.state()
    assert.equal(state.message, null)
    if (!state.bots.length || state.sources[0]?.completeAt) {
      break
    }
  }
  const state = collector.state()
  const { items, events } = store.source.catalog(Date.now())
  assert.ok(state.runtimeId, 'failed to resolve local Orca runtimeId')
  if (state.bots.length > 0) {
    assert.equal(state.selected[0], state.bots[0].id)
    assert.ok(state.sources[0]?.completeAt, 'the selected Bot did not finish cold discovery')
    assert.ok(
      items.every((item) => item.sourceHead === item.lastEventId),
      'an actual item cursor did not reach the source head'
    )
  }
  console.log(
    JSON.stringify(
      {
        node: process.versions.node,
        sqlite: store.sqliteVersion(),
        runtime: state.runtimeId,
        bots: state.bots.length,
        botId: state.selected[0] ?? null,
        items: items.length,
        closed: items.filter((item) => item.status === 'done' || item.status === 'canceled').length,
        events: items.reduce((total, item) => total + events(item).length, 0)
      },
      null,
      2
    )
  )
} finally {
  collector.stop()
  store.close()
}
