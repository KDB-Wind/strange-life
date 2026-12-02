import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import {
  isEventId,
  isUuid,
  ITEM_STATUSES,
  type Bot,
  type ItemEvent,
  type ItemLink,
  type ItemRef,
  type ItemSnapshot,
  type ItemStatus
} from './domain.ts'
import { integer, record, string } from './input.ts'
import { runCli, type RunCli } from './orca-cli-process.ts'
import { defaultDataRoot } from './status-bar.ts'

export { resolveExecutable, runCli, type RunCli } from './orca-cli-process.ts'
export type ItemList = { items: ItemSnapshot[]; next: string | null }
export type ItemPage = { item: ItemSnapshot; events: ItemEvent[]; next: string | null }
export type SourceIdentity = {
  runtimeId: string
  sourceId: string
  bots: Bot[]
  pairedBotIds: string[]
}
export type OrcaSource = {
  identity(signal: AbortSignal): Promise<SourceIdentity>
  list(runtime: string, bot: string, cursor: string | null, signal: AbortSignal): Promise<ItemList>
  show(
    item: ItemRef & { botId: string },
    after: string | null,
    signal: AbortSignal
  ): Promise<ItemPage>
}

function envelope(value: unknown, runtime?: string): Record<string, unknown> {
  const reply = record(value)
  if (reply.ok !== true) {
    const { code } = record(reply.error)
    const label = typeof code === 'string' && /^[a-z_]{1,50}$/.test(code) ? `（${code}）` : ''
    throw new Error(`Orca CLI 拒绝了读取请求${label}。`)
  }
  if (runtime && record(reply._meta).runtimeId !== runtime) {
    throw new Error('Orca 实例标识已变化，请重新采集。')
  }
  return record(reply.result)
}

function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error('Orca CLI 缺少列表数据。')
  }
  return value
}

function uuid(value: unknown): string {
  if (!isUuid(value)) {
    throw new Error('Orca CLI 返回了无效的标识。')
  }
  return value
}

function eventId(value: unknown): string {
  if (!isEventId(value)) {
    throw new Error('Orca CLI 返回了无效的事件游标。')
  }
  return value
}

function status(value: unknown): ItemStatus | null {
  if (value === 'working' || value === 'in-progress') {
    return 'in_progress'
  }
  return ITEM_STATUSES.find((candidate) => candidate === value) ?? null
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) {
    return null
  }
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      ? url.href
      : null
  } catch {
    return null
  }
}

function links(value: unknown): ItemLink[] {
  const delivery = new Map<string, ItemLink>()
  for (const link of array(value)) {
    const row = record(link)
    const pr = typeof row.pr === 'object' && row.pr !== null ? record(row.pr) : null
    const prUrl = httpUrl(pr?.url)
    if (row.kind === 'dispatch' && prUrl) {
      if (!delivery.has(prUrl)) {
        delivery.set(prUrl, { kind: 'pr', ref: prUrl, url: prUrl })
      }
    } else if (row.kind === 'pr' || row.kind === 'url' || row.kind === 'file') {
      const ref = string(row.ref, 4096, '交付引用')
      const url = prUrl ?? httpUrl(ref)
      delivery.set(url ?? `${row.kind}:${ref}`, { kind: row.kind, ref, url })
    }
  }
  return [...delivery.values()]
}

function snapshot(value: unknown, runtimeId: string, botId: string): ItemSnapshot {
  const row = record(value)
  const owner = record(row.owner)
  if (owner.botId !== botId) {
    throw new Error('事项不属于选定的 Bot。')
  }
  const state = status(row.status)
  if (!state) {
    throw new Error('Orca CLI 返回了未知的事项状态。')
  }
  return {
    runtimeId,
    botId,
    itemUid: uuid(row.uid),
    displayNumber: integer(row.number, '事项编号', 1),
    title: string(row.title, 500, '事项标题'),
    owner: string(owner.name, 500, '事项负责人'),
    status: state,
    doneMeans:
      row.doneMeans === null || row.doneMeans === undefined
        ? null
        : string(row.doneMeans, 4_000, '完成标准', true),
    links: links(row.links),
    version: integer(row.version, '事项版本'),
    sourceHead: eventId(row.lastEventId),
    createdAt: integer(row.createdAt, '事项创建时间'),
    updatedAt: integer(row.updatedAt, '事项更新时间')
  }
}

function itemEvent(value: unknown, ref: ItemRef): ItemEvent {
  const row = record(value)
  const base = { ...ref, eventId: eventId(row.id), at: integer(row.at, '事项事件时间') }
  if (row.kind === 'made') {
    return { ...base, kind: 'made', data: { status: status(record(row.data).status) } }
  }
  if (row.kind === 'status') {
    const data = record(row.data)
    return { ...base, kind: 'status', data: { from: status(data.from), to: status(data.to) } }
  }
  return { ...base, kind: 'activity', data: { sourceKind: string(row.kind, 100, '事项事件类型') } }
}

function localSourceId(): string {
  try {
    const profile = realpathSync.native(defaultDataRoot())
    const installation = record(
      JSON.parse(readFileSync(join(profile, 'host-installation.json'), 'utf8'))
    )
    const hash = createHash('sha256')
      .update(uuid(installation.installationId))
      .update('\0')
      .update(profile)
      .digest('hex')
    return hash
      .slice(0, 32)
      .replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5')
  } catch (error) {
    throw new Error(
      '无法确认本机 Orca 数据来源。请检查当前配置的 host-installation.json 后重试。',
      {
        cause: error
      }
    )
  }
}

export function cliSource(run: RunCli = runCli, sourceIdentity = localSourceId): OrcaSource {
  return {
    async identity(signal) {
      const statusReply = envelope(await run(['status'], signal))
      const runtimeId = uuid(record(statusReply.runtime).runtimeId)
      const botReply = envelope(await run(['bot', 'list'], signal), runtimeId)
      const bots: Bot[] = []
      const pairedBotIds: string[] = []
      for (const value of array(botReply.bots)) {
        const row = record(value)
        const id = uuid(row.id)
        if (row.server == null) {
          bots.push({ id, name: string(row.name, 500, 'Bot 名称') })
        } else {
          pairedBotIds.push(id)
        }
      }
      return { runtimeId, sourceId: sourceIdentity(), bots, pairedBotIds }
    },
    async list(runtime, bot, cursor, signal) {
      const args = ['bot', 'item', 'list', '--bot', uuid(bot), '--all', '--limit', '50']
      if (cursor) {
        if (!/^\d{1,16}:\d{1,16}$/.test(cursor)) {
          throw new Error('事项列表游标无效。')
        }
        args.push('--cursor', cursor)
      }
      const reply = envelope(await run(args, signal), runtime)
      if (reply.botId !== bot) {
        throw new Error('Orca CLI 返回了不同 Bot 的列表。')
      }
      const next = reply.nextCursor == null ? null : string(reply.nextCursor, 40, '事项列表游标')
      if (next && (!/^\d{1,16}:\d{1,16}$/.test(next) || next === cursor)) {
        throw new Error('事项列表游标停止推进。')
      }
      return { items: array(reply.items).map((value) => snapshot(value, runtime, bot)), next }
    },
    async show({ runtimeId, itemUid, botId }, after, signal) {
      const args = ['bot', 'item', 'show', '--id', uuid(itemUid)]
      if (after) {
        args.push('--after', eventId(after))
      }
      const reply = envelope(await run(args, signal), runtimeId)
      const item = snapshot(reply.item, runtimeId, botId)
      if (item.itemUid !== itemUid) {
        throw new Error('Orca CLI 返回了不同的事项。')
      }
      const events = array(reply.events).map((value) => itemEvent(value, { runtimeId, itemUid }))
      const next = reply.nextCursor == null ? null : eventId(reply.nextCursor)
      let previous = after ? Number(after.slice(1)) : 0
      for (const event of events) {
        const sequence = Number(event.eventId.slice(1))
        if (sequence <= previous || sequence > Number(item.sourceHead.slice(1))) {
          throw new Error('事项事件游标顺序异常。')
        }
        previous = sequence
      }
      if (next && next !== events.at(-1)?.eventId) {
        throw new Error('事项事件游标停止推进。')
      }
      return { item, events, next }
    }
  }
}
