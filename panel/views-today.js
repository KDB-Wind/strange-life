import { catName, esc, fmtHoursMin, fmtMin, fmtStopwatch, PALETTE, STR } from './i18n.js'
import { clip, clock, daySpanFraction, editorTime, localDay } from './time.js'

function itemKey(ref) {
  return ref ? `${ref.runtimeId}/${ref.itemUid}` : ''
}

function itemLabel(ref, choices) {
  if (!ref) {
    return ''
  }
  const key = itemKey(ref)
  return choices.find((c) => itemKey(c.ref) === key)?.label ?? ''
}

function itemSelectHtml(choices, selectedRef, noneLabel, nameAttr, disabled) {
  const selKey = itemKey(selectedRef)
  const hasSelected = !selKey || choices.some((c) => itemKey(c.ref) === selKey)
  const opts = [
    `<option value="">${esc(noneLabel)}</option>`,
    ...(!hasSelected ? [`<option value="${esc(selKey)}" selected>${esc(selKey)}</option>`] : []),
    ...choices.map((c) => {
      const k = itemKey(c.ref)
      return `<option value="${esc(k)}"${k === selKey ? ' selected' : ''}>${esc(c.label)}</option>`
    })
  ]
  return `<select class="select" data-field="${esc(nameAttr)}"${disabled ? ' disabled' : ''}>${opts.join('')}</select>`
}

function renderQuickCatPills(categories, selectedId, state, locale, t) {
  const active = categories.filter((c) => !c.archived || c.id === selectedId)
  const canAdd = categories.filter((c) => !c.archived).length < 16 && categories.length < 64
  const pills = active
    .map((c) => {
      const isSelected = c.id === selectedId
      return `<button type="button" class="cat-pill${isSelected ? ' active' : ''}" style="--pill-color:${esc(c.color)}" data-action="pick-cat" data-id="${esc(c.id)}"><span class="swatch-dot" style="background:${esc(c.color)}"></span>${esc(catName(c, locale))}</button>`
    })
    .join('')
  const addToggle = canAdd
    ? `<button type="button" class="cat-pill add-pill" data-action="toggle-quick-cat">${esc(t.quickAddCat)}</button>`
    : ''
  const quickForm =
    canAdd && state.quickCatOpen
      ? `<div class="card-subtle" style="margin-top:4px;">
        <div class="row" style="gap:6px;">
          <input class="input" data-field="quick-cat-name" maxlength="24" placeholder="${esc(t.newCatPlaceholder)}" value="${esc(state.quickCatName)}" />
          <button type="button" class="btn sm primary" data-action="save-quick-cat"${state.busy || !state.quickCatName.trim() ? ' disabled' : ''}>${esc(t.addBtn)}</button>
        </div>
        <div class="swatch-row">
          ${PALETTE.map(
            (color) =>
              `<button type="button" class="swatch-btn${state.quickCatColor === color ? ' selected' : ''}" style="background:${color}" data-action="pick-quick-color" data-color="${color}" aria-label="${color}"></button>`
          ).join('')}
        </div>
      </div>`
      : ''
  return `<div class="cat-pills">${pills}${addToggle}</div>${quickForm}`
}

function renderChronometer(data, state, locale, t) {
  const { timer, categories, itemChoices, review } = data
  const timeZone = review.window.timeZone
  const catMap = new Map(categories.map((c) => [c.id, c]))

  if (timer?.state === 'pending') {
    const cat = catMap.get(timer.categoryId)
    const linked = itemLabel(timer.itemRef, itemChoices)
    const canQuick = timer.trustedThrough > timer.startUtc
    const armed = state.discardArmedFor === timer.id
    return `
      <div class="callout">
        <div class="callout-title">
          <span>${esc(t.pending)}</span>
          <span class="badge warn">${esc(catName(cat, locale))}</span>
        </div>
        <div class="sub"><strong>${esc([catName(cat, locale), timer.note, linked].filter(Boolean).join(' · '))}</strong></div>
        <div class="muted num">${esc(t.startedAt)} ${esc(editorTime(timer.startUtc, timeZone))} · ${esc(t.lastObserved)} ${esc(editorTime(timer.trustedThrough, timeZone))}</div>
        ${!canQuick ? `<div class="muted">${esc(t.pendingNoDur)}</div>` : ''}
        <div class="row-wrap">
          ${canQuick ? `<button type="button" class="btn sm primary" data-action="confirm-pending"${state.busy ? ' disabled' : ''}>${esc(t.confirmLast)}</button>` : ''}
          <button type="button" class="btn sm" data-action="adjust-pending"${state.busy ? ' disabled' : ''}>${esc(t.adjustTime)}</button>
          <button type="button" class="btn sm ${armed ? 'danger' : 'ghost'}" data-action="discard-pending"${state.busy ? ' disabled' : ''}>${esc(armed ? t.discardConfirm : t.discard)}</button>
          ${armed ? `<button type="button" class="btn sm ghost" data-action="cancel-discard">${esc(t.cancel)}</button>` : ''}
        </div>
      </div>`
  }

  if (timer?.state === 'running') {
    const cat = catMap.get(timer.categoryId)
    const color = cat?.color ?? '#d99b43'
    const linked = itemLabel(timer.itemRef, itemChoices)
    const elapsed = Math.max(0, Date.now() - timer.startUtc)
    const switchBody = state.switchOpen
      ? `<div class="card-subtle">
          ${renderQuickCatPills(categories, state.activity.categoryId, state, locale, t)}
          <input class="input" data-field="activity-note" maxlength="500" placeholder="${esc(t.notePlaceholder)}" value="${esc(state.activity.note)}" />
          ${itemSelectHtml(itemChoices, state.activity.itemRef, t.noLink, 'activity-item', state.busy)}
          <div class="row-wrap">
            <button type="button" class="btn sm accent" data-action="switch-timer"${state.busy ? ' disabled' : ''}>${esc(t.switchNow)}</button>
            <button type="button" class="btn sm ghost" data-action="toggle-switch">${esc(t.cancel)}</button>
          </div>
        </div>`
      : ''
    return `
      <div class="card chrono-card running">
        <div class="chrono-stripe" style="background:${esc(color)}"></div>
        <div class="row">
          <div class="row-wrap">
            <span class="pulse-dot live" style="background:${esc(color)}"></span>
            <span class="sec-title">${esc(catName(cat, locale))}</span>
          </div>
          <span class="badge gold">${esc(t.running)} · ${esc(t.startedAt)} <span class="num">${esc(clock(timer.startUtc, timeZone))}</span></span>
        </div>
        <div class="chrono-clock" id="live-stopwatch" data-start="${timer.startUtc}">${fmtStopwatch(elapsed)}</div>
        ${timer.note || linked ? `<div class="sub">${esc([timer.note, linked].filter(Boolean).join(' · '))}</div>` : ''}
        <div class="row-wrap">
          <button type="button" class="btn primary" data-action="stop-timer"${state.busy ? ' disabled' : ''}>${esc(t.stopTimer)}</button>
          <button type="button" class="btn" data-action="toggle-switch"${state.busy ? ' disabled' : ''}>${esc(t.switchToggle)}</button>
          <button type="button" class="btn ghost" data-action="open-log"${state.busy ? ' disabled' : ''}>+ ${esc(t.logManual)}</button>
        </div>
        ${switchBody}
      </div>`
  }

  return `
    <div class="card chrono-card">
      <div class="row">
        <span class="sec-title">${esc(t.timerTitle)}</span>
        <span class="badge">${esc(t.idle)}</span>
      </div>
      ${renderQuickCatPills(categories, state.activity.categoryId, state, locale, t)}
      <input class="input" data-field="activity-note" maxlength="500" placeholder="${esc(t.notePlaceholder)}" value="${esc(state.activity.note)}" />
      ${itemSelectHtml(itemChoices, state.activity.itemRef, t.noLink, 'activity-item', state.busy)}
      <div class="row-wrap">
        <button type="button" class="btn accent" data-action="start-timer"${state.busy ? ' disabled' : ''}>▶ ${esc(t.startTimer)}</button>
        <button type="button" class="btn" data-action="open-log"${state.busy ? ' disabled' : ''}>+ ${esc(t.logManual)}</button>
      </div>
    </div>`
}

function renderEntryEditor(data, state, locale, t) {
  const draft = state.entryDraft
  if (!draft) {
    return ''
  }
  const activeCats = data.categories.filter((c) => !c.archived || c.id === draft.categoryId)
  const title = draft.pending ? t.adjustPendingTitle : draft.id ? t.editEntryTitle : t.addEntryTitle
  const armed = draft.id && !draft.pending && state.entryDeleteArmed === draft.id
  return `
    <div class="card" style="border-color:var(--gold-line);">
      <div class="row">
        <span class="sec-title">${esc(title)}</span>
        <button type="button" class="btn xs ghost" data-action="close-entry">${esc(t.cancel)}</button>
      </div>
      <div class="field">
        <span class="field-label">${esc(t.categoryLabel)}</span>
        <select class="select" data-field="entry-cat">
          ${activeCats
            .map(
              (c) =>
                `<option value="${esc(c.id)}"${c.id === draft.categoryId ? ' selected' : ''}>${esc(catName(c, locale))}</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="grid-2">
        <div class="field">
          <span class="field-label">${esc(t.startLabel)}</span>
          <input class="input mono" data-field="entry-start" value="${esc(draft.start)}" />
        </div>
        <div class="field">
          <span class="field-label">${esc(t.endLabel)}</span>
          <input class="input mono" data-field="entry-end" value="${esc(draft.end)}" />
        </div>
      </div>
      <div class="field">
        <span class="field-label">${esc(t.notePlaceholder)}</span>
        <input class="input" data-field="entry-note" maxlength="500" value="${esc(draft.note)}" />
      </div>
      <div class="field">
        <span class="field-label">${esc(t.linkItem)}</span>
        ${itemSelectHtml(data.itemChoices, draft.itemRef, t.noLink, 'entry-item', state.busy)}
      </div>
      <div class="row-wrap">
        <button type="button" class="btn sm primary" data-action="save-entry"${state.busy ? ' disabled' : ''}>${esc(t.save)}</button>
        <button type="button" class="btn sm ghost" data-action="close-entry">${esc(t.cancel)}</button>
        ${
          draft.id && !draft.pending
            ? `<button type="button" class="btn sm ${armed ? 'danger' : 'ghost'}" data-action="delete-entry"${state.busy ? ' disabled' : ''}>${esc(armed ? t.deleteConfirm : t.deleteEntry)}</button>`
            : ''
        }
      </div>
    </div>`
}

function renderPureTimeRibbon(data, locale, t) {
  const { review, entries, categories, preferences } = data
  const timeZone = review.window.timeZone
  const catMap = new Map(categories.map((c) => [c.id, c]))
  const goalMin = preferences?.dailyGoalMinutes ?? 0
  const goalMs = goalMin * 60000
  const goalPct = goalMs > 0 ? Math.min(100, Math.round((review.personalMs / goalMs) * 100)) : 0

  const segments = entries
    .map((entry) => {
      const span = clip(entry, review.window)
      if (!span) {
        return ''
      }
      const cat = catMap.get(entry.categoryId)
      const color = cat?.color ?? '#c98a3a'
      const pos = daySpanFraction(span, review.window)
      const tip = `${clock(span.startUtc, timeZone)}–${clock(span.endUtc, timeZone)} ${catName(cat, locale)} · ${fmtMin(span.endUtc - span.startUtc, locale)}`
      return `<div class="ribbon-seg" style="left:${pos.left.toFixed(2)}%;width:${pos.width.toFixed(2)}%;background:${esc(color)}" title="${esc(tip)}"></div>`
    })
    .join('')

  const activeCats = review.categories.filter((c) => c.actualMs > 0)
  return `
    <div class="card">
      <div class="row">
        <div>
          <div class="muted">${esc(t.pureTimeToday)}</div>
          <div class="num" style="font-size:20px;font-weight:700;line-height:1.2;">${esc(fmtHoursMin(review.personalMs, locale))}</div>
        </div>
        ${
          goalMin > 0
            ? `<span class="badge ${goalPct >= 100 ? 'ok' : 'gold'} num">${esc(t.dailyGoal)} ${esc(fmtHoursMin(goalMs, locale))} · ${goalPct}%</span>`
            : ''
        }
      </div>
      ${
        goalMin > 0
          ? `<div class="progress-track"><div class="progress-fill ${goalPct >= 100 ? 'ok' : ''}" style="width:${goalPct}%"></div></div>`
          : ''
      }
      <div class="ribbon-wrap">
        <div class="ribbon-bar">${segments}</div>
        <div class="ribbon-ticks"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      </div>
      ${
        activeCats.length
          ? `<div class="row-wrap">${activeCats
              .map(
                (c) =>
                  `<span class="badge"><span class="swatch-dot" style="background:${esc(c.color)}"></span>${esc(catName(c, locale))} <span class="num">${esc(fmtMin(c.actualMs, locale))}</span></span>`
              )
              .join('')}</div>`
          : ''
      }
    </div>`
}

export function renderTodayView(data, state, locale) {
  const t = STR[locale]
  const tz = data.review.window.timeZone
  const catMap = new Map(data.categories.map((c) => [c.id, c]))
  const rowsHtml = data.entries.length
    ? `<div class="entry-list">${data.entries
        .map((entry) => {
          const cat = catMap.get(entry.categoryId)
          const color = cat?.color ?? '#c98a3a'
          const span = clip(entry, data.review.window) ?? entry
          const crossDay =
            entry.startUtc < data.review.window.startUtc || entry.endUtc > data.review.window.endUtc
          const last =
            localDay(span.endUtc - 1, tz) === localDay(span.endUtc, tz)
              ? clock(span.endUtc, tz)
              : '24:00'
          const linked = itemLabel(entry.itemRef, data.itemChoices)
          const sub = [entry.note, linked, crossDay ? t.crossDay : ''].filter(Boolean).join(' · ')
          return `
            <button type="button" class="entry-row" data-action="edit-entry" data-id="${esc(entry.id)}"${state.busy ? ' disabled' : ''}>
              <span class="entry-rail" style="background:${esc(color)}"></span>
              <span class="entry-main">
                <span class="entry-head">
                  <span class="entry-time"><span class="num">${esc(clock(span.startUtc, tz))}–${esc(last)}</span> · ${esc(catName(cat, locale))}</span>
                  <span class="entry-dur num">${esc(fmtMin(span.endUtc - span.startUtc, locale))}</span>
                </span>
                ${sub ? `<span class="entry-desc">${esc(sub)}</span>` : ''}
              </span>
            </button>`
        })
        .join('')}</div>`
    : `<div class="empty-box"><div class="empty-title">${esc(t.noEntriesTitle)}</div><div class="muted">${esc(t.noEntriesDesc)}</div></div>`

  return `
    <div class="stack-md">
      ${renderChronometer(data, state, locale, t)}
      ${renderEntryEditor(data, state, locale, t)}
      ${renderPureTimeRibbon(data, locale, t)}
      <div class="stack-sm">
        <div class="row">
          <span class="sec-title">${esc(t.timelineTitle)}</span>
          <span class="muted num">${data.entryTotal}</span>
        </div>
        ${rowsHtml}
        ${data.entryTotal > data.entries.length ? `<div class="muted">${esc(t.showingPartialEntries(data.entries.length, data.entryTotal))}</div>` : ''}
      </div>
    </div>`
}
