import {
  itemKey,
  type ItemArchiveReason,
  type ItemCache,
  type ItemEvent,
  type ItemRef
} from './domain.ts'

export function sameEvent(left: ItemEvent, right: ItemEvent): boolean {
  return (
    left.eventId === right.eventId &&
    left.at === right.at &&
    left.kind === right.kind &&
    JSON.stringify(left.data) === JSON.stringify(right.data)
  )
}

export function itemCatalog(
  records: ItemCache[],
  bindings: Readonly<Record<string, string>>,
  loadEvents: (item: ItemCache) => ItemEvent[]
) {
  const groups = new Map<string, { source: string; copies: ItemCache[] }>()
  const items: ItemCache[] = []
  const archives = new Map<string, ItemArchiveReason>()
  const aliases = new Map<string, ItemCache>()
  const histories = new Map<string, ItemEvent[]>()
  const archive = (item: ItemCache, reason: ItemArchiveReason) => {
    items.push(item)
    archives.set(itemKey(item), reason)
  }
  for (const item of records) {
    const source = bindings[item.runtimeId]
    if (!source) {
      archive(item, 'unverified-source')
      continue
    }
    const key = `${source}/${item.botId}/${item.itemUid}/${item.createdAt}`
    const group = groups.get(key)
    if (group) {
      group.copies.push(item)
    } else {
      groups.set(key, { source, copies: [item] })
    }
  }

  for (const { source, copies } of groups.values()) {
    if (copies.length === 1) {
      items.push(copies[0])
      continue
    }
    const [latest] = [...copies].sort((a, b) => b.version - a.version || b.updatedAt - a.updatedAt)
    const eventLists = copies.map(loadEvents).sort((a, b) => b.length - a.length)
    const [longest] = eventLists
    const lastEventId = longest.at(-1)?.eventId ?? null
    if (
      eventLists.some((history) => !history.every((event, i) => sameEvent(event, longest[i]))) ||
      copies.some(
        (copy) => copy.version === latest.version && copy.sourceHead !== latest.sourceHead
      ) ||
      (lastEventId && Number(lastEventId.slice(1)) > Number(latest.sourceHead.slice(1)))
    ) {
      for (const copy of copies) {
        archive(copy, 'conflicting-history')
      }
      continue
    }
    const canonical = copies.find((item) => item.runtimeId === source) ?? copies[0]
    const observedAt = copies
      .filter((item) => item.version === latest.version && item.sourceHead === latest.sourceHead)
      .reduce<number | null>(
        (at, item) => (item.observedAt === null ? at : Math.max(at ?? 0, item.observedAt)),
        null
      )
    const item = { ...latest, runtimeId: canonical.runtimeId, lastEventId, observedAt }
    items.push(item)
    histories.set(
      itemKey(item),
      longest.map((event) =>
        event.runtimeId === item.runtimeId ? event : { ...event, runtimeId: item.runtimeId }
      )
    )
    for (const copy of copies) {
      aliases.set(itemKey(copy), item)
    }
  }

  return {
    items: items.sort((a, b) => b.updatedAt - a.updatedAt),
    archiveReason: (item: ItemCache) => archives.get(itemKey(item)) ?? null,
    events: (item: ItemCache) => histories.get(itemKey(item)) ?? loadEvents(item),
    withItemRef<T extends { itemRef: ItemRef | null }>(row: T): T {
      const item = row.itemRef && aliases.get(itemKey(row.itemRef))
      return item ? { ...row, itemRef: { runtimeId: item.runtimeId, itemUid: item.itemUid } } : row
    }
  }
}
