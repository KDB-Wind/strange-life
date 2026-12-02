import { Collector } from './collector.ts'
import type { CliCommandContext } from './cli-options.ts'
import { localizeCollection } from './error-i18n.ts'
import { changeInput, invalid, validated } from './input.ts'
import type { OrcaSource } from './orca-source.ts'
import type { LedgerStore } from './store.ts'

export async function runSyncSweep(store: LedgerStore, source: OrcaSource, now: () => number) {
  const collector = new Collector(store.source, source, () => undefined, now)
  try {
    await collector.start({ reuseIdentity: false })
    const initial = collector.state()
    if (initial.runtimeId && initial.sources.length > 1) {
      for (let i = 1; i < initial.sources.length; i++) {
        await collector.start({ reuseIdentity: true })
        if (!collector.state().runtimeId) {
          break
        }
      }
    }
    return collector.state()
  } finally {
    collector.stop()
  }
}

export async function cliSync({
  store,
  nowFn,
  makeSource,
  locale,
  values,
  stdout
}: CliCommandContext): Promise<number> {
  const synced = localizeCollection(await runSyncSweep(store, makeSource(), nowFn), locale)
  if (values.json) {
    stdout(JSON.stringify({ ok: !synced.message, collection: synced }, null, 2))
  } else {
    const summary =
      locale === 'en-US'
        ? `Sync ${synced.state}: ${synced.bots.length} local Bots discovered, ${synced.selected.length} selected.${synced.message ? ` Notice: ${synced.message}` : ''}`
        : `同步状态 ${synced.state}：已发现 ${synced.bots.length} 个本机 Bot，已选 ${synced.selected.length} 个。${synced.message ? `提示：${synced.message}` : ''}`
    stdout(summary)
  }
  return synced.message ? 1 : 0
}

export function cliSelectBots({ store, values, locale, now, stdout }: CliCommandContext): number {
  if (values.bots === undefined) {
    invalid(locale === 'en-US' ? 'Pass --bots with the Bot IDs.' : '请用 --bots 指定 Bot ID。')
  }
  const ids = values.bots ? values.bots.split(',').map((id) => id.trim()) : []
  store.change(
    validated(() => changeInput({ kind: 'select-bots', ids })),
    now
  )
  const selected = store.source.selectedBots()
  stdout(values.json ? JSON.stringify({ ok: true, selected }) : selected.join('\n'))
  return 0
}
