import { esc, fmtMin, fmtRelative, STR } from './i18n.js'
import { clock, editorTime, localDay } from './time.js'

const STALE_TAIL_MS = 5 * 60_000

function itemKey(item) {
  return `${item.runtimeId}/${item.itemUid}`
}

function formatSpanRange(startUtc, endUtc, zone) {
  const sDay = localDay(startUtc, zone)
  const eDay = localDay(endUtc - 1, zone)
  const eClock = eDay === localDay(endUtc, zone) ? clock(endUtc, zone) : '24:00'
  return sDay === eDay
    ? `${sDay.slice(5)} ${clock(startUtc, zone)}–${eClock}`
    : `${sDay.slice(5)} ${clock(startUtc, zone)}–${eDay.slice(5)} ${eClock}`
}

function cycleText(cycle, zone, t, locale) {
  const outcome = cycle.outcome ? ` · ${t.statuses[cycle.outcome]}` : ''
  if (cycle.unstarted && cycle.endUtc !== null) {
    return `${editorTime(cycle.endUtc, zone).slice(0, 16)} · ${t.cycleUnstarted}${outcome}`
  }
  const start =
    cycle.startUtc === null ? t.cycleStartUnknown : editorTime(cycle.startUtc, zone).slice(0, 16)
  const end = cycle.endUtc === null ? t.cycleOngoing : editorTime(cycle.endUtc, zone).slice(0, 16)
  const dur =
    cycle.startUtc !== null && cycle.endUtc !== null
      ? fmtMin(cycle.endUtc - cycle.startUtc, locale)
      : cycle.startUtc === null
        ? t.cycleStartUnknown
        : t.cycleOngoing
  return `${start} – ${end} · ${dur}${outcome}`
}

export function renderBotsView(data, state, locale) {
  const t = STR[locale]
  const { collection, review, now } = data
  const timeZone = review.window.timeZone
  const allBots = [
    ...collection.bots,
    ...collection.selected
      .filter((id) => !collection.bots.some((b) => b.id === id))
      .map((id) => ({ id, name: id }))
  ]
  const botLabel = (id) =>
    allBots.find((b) => b.id === id)?.name ??
    review.items.find((r) => r.item.botId === id)?.item.owner ??
    id

  const selectedSet = new Set(collection.selected)
  const allSelected = allBots.length > 0 && allBots.every((b) => selectedSet.has(b.id))
  const noneSelected = collection.selected.length === 0

  const pickerBody = state.botPickerOpen
    ? `<div class="stack-sm">
        <div class="row">
          <span class="muted">${esc(t.selectedCount(collection.selected.length, allBots.length))}</span>
          <div class="row-wrap">
            <button type="button" class="btn xs" data-action="bots-select-all"${state.busy || allSelected || !allBots.length ? ' disabled' : ''}>${esc(t.selectAll)}</button>
            <button type="button" class="btn xs ghost" data-action="bots-clear-all"${state.busy || noneSelected ? ' disabled' : ''}>${esc(t.clearAll)}</button>
          </div>
        </div>
        <div class="bot-check-list">
          ${allBots
            .map((bot) => {
              const checked = selectedSet.has(bot.id)
              const src = collection.sources.find((s) => s.botId === bot.id)
              const scanHint = src?.completeAt ? fmtRelative(src.completeAt, now, locale) : ''
              return `
                <label class="bot-check-row">
                  <span class="bot-check-left">
                    <input type="checkbox" data-action="toggle-bot" data-id="${esc(bot.id)}"${checked ? ' checked' : ''}${state.busy ? ' disabled' : ''} />
                    <span>${esc(bot.name)}</span>
                  </span>
                  ${scanHint ? `<span class="muted">${esc(scanHint)}</span>` : ''}
                </label>`
            })
            .join('')}
        </div>
        ${noneSelected ? `<div class="muted">${esc(t.noBotsSelected)}</div>` : ''}
      </div>`
    : ''

  const sourcesHtml = collection.sources
    .map(
      (src) => `
      <div class="row">
        <span class="sub"><strong>${esc(botLabel(src.botId))}</strong></span>
        <span class="muted">${esc(t.fullScan)} ${esc(fmtRelative(src.completeAt, now, locale))}${!src.discoveryComplete || src.pending > 0 ? ` · ${esc(t.pendingRead(src.pending))}` : ''}</span>
      </div>
      ${src.error ? `<div class="muted" style="color:var(--warn)">${esc(src.error)}</div>` : ''}`
    )
    .join('')

  const botCards = review.bots.length
    ? review.bots
        .map((bot) => {
          const totalSum = bot.sum.in_progress + bot.sum.needs_you + bot.sum.waiting
          const pProg = totalSum > 0 ? (bot.sum.in_progress / totalSum) * 100 : 0
          const pYou = totalSum > 0 ? (bot.sum.needs_you / totalSum) * 100 : 0
          const pWait = totalSum > 0 ? (bot.sum.waiting / totalSum) * 100 : 0
          return `
            <div class="card">
              <div class="row">
                <span class="sec-title">${esc(botLabel(bot.botId))}</span>
                <span class="muted num">${esc(fmtMin(totalSum, locale))}</span>
              </div>
              <div class="stacked-bar">
                ${pProg > 0 ? `<div class="st-prog" style="width:${pProg.toFixed(1)}%"></div>` : ''}
                ${pYou > 0 ? `<div class="st-you" style="width:${pYou.toFixed(1)}%"></div>` : ''}
                ${pWait > 0 ? `<div class="st-wait" style="width:${pWait.toFixed(1)}%"></div>` : ''}
              </div>
              <div class="stack-sm">
                <div class="row"><span class="muted"><span class="swatch-dot" style="background:var(--teal);margin-right:5px;"></span>${esc(t.metricProg)}</span><span class="sub num">${esc(fmtMin(bot.sum.in_progress, locale))} / ${esc(fmtMin(bot.union.in_progress, locale))}</span></div>
                <div class="row"><span class="muted"><span class="swatch-dot" style="background:var(--gold);margin-right:5px;"></span>${esc(t.metricYou)}</span><span class="sub num">${esc(fmtMin(bot.sum.needs_you, locale))} / ${esc(fmtMin(bot.union.needs_you, locale))}</span></div>
                <div class="row"><span class="muted"><span class="swatch-dot" style="background:#7b78c7;margin-right:5px;"></span>${esc(t.metricWait)}</span><span class="sub num">${esc(fmtMin(bot.sum.waiting, locale))} / ${esc(fmtMin(bot.union.waiting, locale))}</span></div>
              </div>
              ${bot.partialItems > 0 ? `<div class="muted" style="color:var(--warn)">${esc(t.partialItems(bot.partialItems, fmtMin(bot.unknownMs - bot.tailUnknownMs, locale)))}</div>` : ''}
              ${bot.openTailItems > 0 ? `<div class="muted"${bot.tailUnknownMs > STALE_TAIL_MS ? ' style="color:var(--warn)"' : ''}>${esc(t.openTailItems(bot.openTailItems, fmtMin(bot.tailUnknownMs, locale)))}</div>` : ''}
            </div>`
        })
        .join('')
    : `<div class="empty-box"><div class="empty-title">${esc(t.noBotItemsTitle)}</div><div class="muted">${esc(t.noBotItemsDesc)}</div></div>`

  const itemCards = (items) =>
    items
      .map((row) => {
        const k = itemKey(row.item)
        const open = state.openItems.has(k)
        const statusBadge = t.statuses[row.item.status] ?? row.item.status
        const body = open
          ? `<div class="accordion-body">
            <div class="row"><span class="muted">${esc(t.metricProg)}</span><span class="sub num">${esc(fmtMin(row.totals.in_progress, locale))}</span></div>
            <div class="row"><span class="muted">${esc(t.metricYou)}</span><span class="sub num">${esc(fmtMin(row.totals.needs_you, locale))}</span></div>
            <div class="row"><span class="muted">${esc(t.metricWait)}</span><span class="sub num">${esc(fmtMin(row.totals.waiting, locale))}</span></div>
            <div class="row"><span class="muted">${esc(t.linkedPersonal)}</span><span class="sub num">${esc(fmtMin(row.personalMs, locale))}</span></div>
            ${row.item.doneMeans ? `<div class="muted">${esc(t.doneMeans)} · ${esc(row.item.doneMeans)}</div>` : ''}
            ${
              row.cycles.length
                ? `<div class="sec-title" style="margin-top:4px;">${esc(t.cyclesTitle)}</div>${row.cycles
                    .map(
                      (c) =>
                        `<div class="muted num">${esc(cycleText(c, timeZone, t, locale))}</div>`
                    )
                    .join('')}`
                : ''
            }
            ${
              row.spans.length
                ? `<div class="sec-title" style="margin-top:4px;">${esc(t.spansTitle)}</div>${row.spans
                    .map(
                      (sp) =>
                        `<div class="muted num">${esc(formatSpanRange(sp.startUtc, sp.endUtc, timeZone))} · ${esc(t.statuses[sp.status] ?? sp.status)} · ${esc(fmtMin(sp.endUtc - sp.startUtc, locale))}</div>`
                    )
                    .join('')}`
                : ''
            }
            ${
              row.item.links.length
                ? `<div class="sec-title" style="margin-top:4px;">${esc(t.linksTitle)}</div>${row.item.links
                    .map((link) =>
                      link.url
                        ? `<button type="button" class="ext-link" data-action="open-url" data-url="${esc(link.url)}">${esc(link.ref)}</button>`
                        : `<div class="muted">${esc(link.ref)}</div>`
                    )
                    .join('')}`
                : ''
            }
          </div>`
          : ''
        return `
        <div class="accordion">
          <button type="button" class="accordion-head" data-action="toggle-item" data-key="${esc(k)}">
            <span class="stack-sm" style="gap:2px;min-width:0;">
              <span class="sub"><strong>#${row.item.displayNumber} ${esc(row.item.title)}</strong></span>
              <span class="muted">${esc(row.item.owner)} · ${esc(statusBadge)}${row.archiveReason ? ` · ${esc(t.archiveReasons[row.archiveReason])}` : ''}${!row.historyComplete ? ' · !' : ''}</span>
            </span>
            <span class="muted">${open ? '▾' : '▸'}</span>
          </button>
          ${body}
        </div>`
      })
      .join('')
  const confirmed = review.items.filter((row) => !row.archiveReason)
  const archived = review.items.filter((row) => row.archiveReason)

  return `
    <div class="stack-md">
      <div class="card">
        <div class="row">
          <div class="row-wrap">
            <span class="sec-title">${esc(t.localSync)}</span>
            <span class="badge ${collection.state === 'stale' ? 'warn' : 'teal'}">${esc(t.syncStates[collection.state])}</span>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn xs ghost" data-action="toggle-bot-period"${state.busy ? ' disabled' : ''}>${esc(review.window.period === 'week' ? t.byDay : t.byWeek)}</button>
            <button type="button" class="btn xs" data-action="refresh-bots"${collection.state === 'collecting' || state.busy ? ' disabled' : ''}>↻ ${esc(t.syncNow)}</button>
          </div>
        </div>
        ${collection.message ? `<div class="callout"><div class="callout-title">${esc(collection.message)}</div></div>` : ''}
        ${sourcesHtml}
        <button type="button" class="btn sm" style="justify-content:space-between;" data-action="toggle-bot-picker">
          <span>${esc(t.selectBots)} (${collection.selected.length}/${allBots.length})</span>
          <span>${state.botPickerOpen ? '▾' : '▸'}</span>
        </button>
        ${pickerBody}
      </div>
      <div class="stack-sm">
        <div class="row">
          <span class="sec-title">${esc(review.window.period === 'week' ? t.botProgressWeek : t.botProgressDay)}</span>
        </div>
        <div class="muted">${esc(t.botMetricHint)}</div>
        ${botCards}
        ${itemCards(confirmed)}
        ${
          archived.length
            ? `
          <div class="sec-title">${esc(t.archivedItems)}</div>
          <div class="muted">${esc(t.archivedItemsHint)}</div>
          ${itemCards(archived)}
        `
            : ''
        }
      </div>
    </div>`
}
