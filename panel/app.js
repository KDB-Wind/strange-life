import { esc, PALETTE, resolveLocale, STR } from './i18n.js'
import { editorTime, MINUTE, monday, parseLocalTime, shiftDay, weekdayIndex } from './time.js'
import { renderBotsView } from './views-bots.js'
import { renderReportDock } from './views-report.js'
import { renderSettingsView } from './views-settings.js'
import { renderTodayView } from './views-today.js'
import { renderWeekView } from './views-week.js'

const appEl = document.getElementById('app')
const toastEl = document.getElementById('toast')
const orcaApi = globalThis.orca

const state = {
  tab: 'today',
  query: null,
  botPeriod: 'day',
  data: null,
  busy: false,
  error: null,
  activity: { categoryId: 'work', note: '', itemRef: null },
  quickCatOpen: false,
  quickCatName: '',
  quickCatColor: PALETTE[3],
  switchOpen: false,
  discardArmedFor: null,
  entryDraft: null,
  entryDeleteArmed: null,
  planDraft: null,
  planDeleteArmed: null,
  dateDrawerOpen: false,
  dateDraftDay: '',
  dateDraftTz: '',
  botPickerOpen: false,
  openItems: new Set(),
  settingsDraft: null,
  settingsNewCatName: '',
  settingsNewCatColor: PALETTE[4],
  catEditNames: {},
  reportOpen: false,
  reportData: null,
  savedReport: null,
  dispatchResult: null
}

let toastTimer = null
let readGen = 0
let isComposing = false
let pendingBackgroundRender = false

function hostLocaleString() {
  return String(orcaApi?.locale ?? navigator.language ?? '').trim() || undefined
}

function activeTimeZone() {
  return state.data?.review?.window?.timeZone ?? state.data?.timeZone ?? 'UTC'
}

function clearContextDrafts() {
  state.entryDraft = null
  state.entryDeleteArmed = null
  state.planDraft = null
  state.planDeleteArmed = null
}

function isUserEditingText() {
  if (isComposing) {
    return true
  }
  const active = document.activeElement
  if (!active || !appEl?.contains(active)) {
    return false
  }
  if (active.tagName === 'TEXTAREA' || active.tagName === 'SELECT') {
    return true
  }
  if (active.tagName === 'INPUT') {
    const type = (active.getAttribute('type') || 'text').toLowerCase()
    return type !== 'checkbox' && type !== 'radio' && type !== 'button' && type !== 'submit'
  }
  return false
}

function currentLocale() {
  const pref = state.data?.preferences?.locale ?? 'auto'
  return resolveLocale(pref, hostLocaleString())
}

function showToast(message) {
  if (!toastEl) {
    return
  }
  toastEl.innerHTML = `<div class="toast">${esc(message)}</div>`
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastEl.innerHTML = ''
  }, 2800)
}

function copyTextSync(text) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.body.removeChild(ta)
  return ok
}

async function copyText(text) {
  if (copyTextSync(text)) {
    return true
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Sandboxed frames deny Clipboard API; caller handles false cleanly.
  }
  return false
}

function focusPathInput() {
  const input = appEl?.querySelector('.path-input')
  if (input) {
    input.focus()
    input.select()
  }
}

function parseItemKey(key) {
  if (!key) {
    return null
  }
  const idx = key.indexOf('/')
  if (idx <= 0) {
    return null
  }
  return { runtimeId: key.slice(0, idx), itemUid: key.slice(idx + 1) }
}

function errMsg(error) {
  return error instanceof Error ? error.message : String(error)
}

function effectivePeriod() {
  if (state.tab === 'week') {
    return 'week'
  }
  if (state.tab === 'bots') {
    return state.botPeriod
  }
  return 'day'
}

function buildReadRequest(overrideQuery) {
  const hostLocale = hostLocaleString()
  if (overrideQuery !== undefined) {
    if (overrideQuery && typeof overrideQuery === 'object') {
      return hostLocale ? { ...overrideQuery, hostLocale } : overrideQuery
    }
    return hostLocale ? { hostLocale } : overrideQuery
  }
  if (state.query) {
    return hostLocale
      ? { ...state.query, period: effectivePeriod(), hostLocale }
      : { ...state.query, period: effectivePeriod() }
  }
  return hostLocale ? { period: effectivePeriod(), hostLocale } : { period: effectivePeriod() }
}

function exportPayload() {
  const w = state.data.review.window
  return {
    day: w.day,
    period: w.period,
    timeZone: w.timeZone,
    locale: currentLocale()
  }
}

function syncDerivedState(view) {
  const activeCats = view.categories.filter((c) => !c.archived)
  if (!activeCats.some((c) => c.id === state.activity.categoryId)) {
    state.activity.categoryId = activeCats[0]?.id ?? view.categories[0]?.id ?? 'work'
  }
  if (view.timer?.state !== 'running') {
    state.switchOpen = false
  }
  if (view.timer?.state !== 'pending') {
    state.discardArmedFor = null
  }
  if (!state.dateDrawerOpen) {
    state.dateDraftDay = view.review.window.day
    state.dateDraftTz = view.review.window.timeZone
  }
  if (state.tab !== 'settings' || !state.settingsDraft) {
    state.settingsDraft = { ...view.preferences }
  }
  const validIds = new Set(view.categories.map((c) => c.id))
  for (const id of Object.keys(state.catEditNames)) {
    if (!validIds.has(id)) {
      delete state.catEditNames[id]
    }
  }
}

async function load(overrideQuery, options = {}) {
  const gen = ++readGen
  try {
    const view = await orcaApi.plugin.request('ledger.read', buildReadRequest(overrideQuery))
    if (gen !== readGen) {
      return
    }
    state.data = view
    state.error = null
    syncDerivedState(view)
    if (options.background && isUserEditingText()) {
      pendingBackgroundRender = true
      return
    }
    pendingBackgroundRender = false
    render()
  } catch (error) {
    if (gen !== readGen) {
      return
    }
    state.error = errMsg(error)
    if (options.background && isUserEditingText()) {
      pendingBackgroundRender = true
      return
    }
    pendingBackgroundRender = false
    render()
  }
}

async function runAction(task, toastText) {
  if (state.busy) {
    return null
  }
  state.busy = true
  state.error = null
  render()
  try {
    const result = await task()
    if (toastText) {
      const msg = typeof toastText === 'function' ? toastText(result) : toastText
      if (msg) {
        showToast(msg)
      }
    }
    return result
  } catch (error) {
    state.error = errMsg(error)
    return null
  } finally {
    state.busy = false
    pendingBackgroundRender = false
    render()
  }
}

async function mutate(change, toastText) {
  return runAction(async () => {
    const changeResult = await orcaApi.plugin.request('ledger.change', change)
    const view = await orcaApi.plugin.request('ledger.read', buildReadRequest())
    state.data = view
    syncDerivedState(view)
    return { changeResult, view }
  }, toastText)
}

function renderMasthead(locale, t) {
  return `
    <header class="masthead">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3.5 2" />
            <path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21" opacity="0.6" />
          </svg>
        </div>
        <div class="brand-text">
          <div class="brand-title">${esc(t.appName)}</div>
          <div class="brand-sub">${esc(t.appSub)}</div>
        </div>
      </div>
      <div class="lang-toggle" role="group" aria-label="Language">
        <button type="button" class="lang-btn${locale === 'zh-CN' ? ' active' : ''}" data-action="quick-lang" data-value="zh-CN"${state.busy ? ' disabled' : ''}>中</button>
        <button type="button" class="lang-btn${locale === 'en-US' ? ' active' : ''}" data-action="quick-lang" data-value="en-US"${state.busy ? ' disabled' : ''}>EN</button>
      </div>
    </header>`
}

function renderTabs(data, t) {
  const timer = data.timer
  const dot =
    timer?.state === 'running'
      ? '<span class="pulse-dot live"></span>'
      : timer?.state === 'pending'
        ? '<span class="pulse-dot warn"></span>'
        : ''
  const tabs = [
    { id: 'today', label: t.tabToday, extra: dot },
    { id: 'week', label: t.tabWeek, extra: '' },
    { id: 'bots', label: t.tabBots, extra: '' },
    { id: 'settings', label: t.tabSettings, extra: '' }
  ]
  return `
    <nav class="nav-tabs" role="tablist">
      ${tabs
        .map(
          (tab) =>
            `<button type="button" role="tab" class="nav-tab${state.tab === tab.id ? ' active' : ''}" data-action="switch-tab" data-tab="${tab.id}" aria-selected="${state.tab === tab.id}">${tab.extra}<span>${esc(tab.label)}</span></button>`
        )
        .join('')}
    </nav>`
}

function renderDateStrip(data, locale, t) {
  const w = data.review.window
  const period = w.period
  const label =
    period === 'week'
      ? `${w.week} ~ ${shiftDay(w.week, 6).slice(5)}`
      : `${w.day} ${t.weekdays[weekdayIndex(w.day)]}`
  const isCurrent =
    period === 'week'
      ? w.week === monday(data.date) && w.timeZone === data.timeZone
      : w.day === data.date && w.timeZone === data.timeZone

  const drawer = state.dateDrawerOpen
    ? `<div class="card-subtle">
        <div class="grid-2">
          <div class="field">
            <span class="field-label">${esc(t.dateLabel)}</span>
            <input class="input mono" data-field="date-day" maxlength="10" placeholder="YYYY-MM-DD" value="${esc(state.dateDraftDay)}" />
          </div>
          <div class="field">
            <span class="field-label">${esc(t.tzLabel)}</span>
            <input class="input mono" data-field="date-tz" maxlength="100" value="${esc(state.dateDraftTz)}" />
          </div>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn xs primary" data-action="apply-date"${state.busy ? ' disabled' : ''}>${esc(t.applyDate)}</button>
          <button type="button" class="btn xs ghost" data-action="toggle-date-drawer">${esc(t.cancel)}</button>
        </div>
      </div>`
    : ''

  return `
    <section class="date-strip">
      <div class="date-bar">
        <div class="date-nav">
          <button type="button" class="btn xs icon-only" data-action="step-date" data-delta="${period === 'week' ? -7 : -1}"${state.busy ? ' disabled' : ''} aria-label="Previous">‹</button>
          <span class="date-label num">${esc(label)}</span>
          <button type="button" class="btn xs icon-only" data-action="step-date" data-delta="${period === 'week' ? 7 : 1}"${state.busy ? ' disabled' : ''} aria-label="Next">›</button>
        </div>
        <div class="date-meta">
          ${!isCurrent ? `<button type="button" class="btn xs ghost" data-action="go-today"${state.busy ? ' disabled' : ''}>${esc(period === 'week' ? t.thisWeekBtn : t.todayBtn)}</button>` : ''}
          <button type="button" class="tz-chip mono" data-action="toggle-date-drawer" title="${esc(w.timeZone)}">${esc(w.timeZone.split('/').pop() || w.timeZone)}</button>
        </div>
      </div>
      ${drawer}
    </section>`
}

function render() {
  if (!appEl) {
    return
  }
  const locale = currentLocale()
  const t = STR[locale]
  document.documentElement.lang = locale

  if (!state.data) {
    appEl.innerHTML = state.error
      ? `<div class="callout danger">
          <div class="callout-title"><span>${esc(t.loadFail)}</span></div>
          <div class="sub">${esc(state.error)}</div>
          <div class="row-wrap"><button type="button" class="btn sm" data-action="retry-load">${esc(t.retry)}</button></div>
        </div>`
      : `<div class="loading-state">Loading…</div>`
    return
  }

  const prevScroll = window.scrollY
  const errorBanner = state.error
    ? `<div class="callout danger">
        <div class="callout-title">
          <span>${esc(state.error)}</span>
          <button type="button" class="btn xs ghost" data-action="dismiss-error">${esc(t.dismiss)}</button>
        </div>
      </div>`
    : ''

  const pendingOffTabBanner =
    state.data.timer?.state === 'pending' && state.tab !== 'today'
      ? `<div class="callout">
          <div class="row">
            <span class="sub">${esc(t.pendingOffTab)}</span>
            <button type="button" class="btn xs primary" data-action="switch-tab" data-tab="today">${esc(t.goPending)}</button>
          </div>
        </div>`
      : ''

  let bodyHtml = ''
  if (state.tab === 'today') {
    bodyHtml = renderTodayView(state.data, state, locale)
  } else if (state.tab === 'week') {
    bodyHtml = renderWeekView(state.data, state, locale)
  } else if (state.tab === 'bots') {
    bodyHtml = renderBotsView(state.data, state, locale)
  } else {
    bodyHtml = renderSettingsView(state.data, state, locale)
  }

  appEl.innerHTML = [
    renderMasthead(locale, t),
    renderTabs(state.data, t),
    errorBanner,
    pendingOffTabBanner,
    state.tab !== 'settings' ? renderDateStrip(state.data, locale, t) : '',
    `<main>${bodyHtml}</main>`,
    state.tab !== 'settings' ? renderReportDock(state.data, state, locale) : ''
  ].join('')

  window.scrollTo(0, prevScroll)
}

function updateStopwatchOnly() {
  const el = document.getElementById('live-stopwatch')
  if (!el) {
    return
  }
  const startUtc = Number(el.dataset.start)
  if (!Number.isFinite(startUtc)) {
    return
  }
  const sec = Math.max(0, Math.floor((Date.now() - startUtc) / 1000))
  const h = String(Math.floor(sec / 3600)).padStart(2, '0')
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0')
  const s = String(sec % 60).padStart(2, '0')
  el.textContent = `${h}:${m}:${s}`
}

async function handleClick(event) {
  const btn = event.target.closest('[data-action]')
  if (!btn || btn.tagName === 'INPUT') {
    return
  }
  const action = btn.dataset.action
  const locale = currentLocale()
  const t = STR[locale]
  if (!state.data && action !== 'retry-load' && action !== 'dismiss-error') {
    return
  }

  switch (action) {
    case 'retry-load':
      await load()
      return
    case 'dismiss-error':
      state.error = null
      render()
      return
    case 'dismiss-dispatch':
      state.dispatchResult = null
      render()
      return
    case 'dismiss-saved':
      state.savedReport = null
      render()
      return
    case 'quick-lang': {
      const next = btn.dataset.value
      if (state.settingsDraft) {
        state.settingsDraft.locale = next
      }
      await mutate({ kind: 'save-preferences', patch: { locale: next } })
      return
    }
    case 'switch-tab': {
      const nextTab = btn.dataset.tab
      if (nextTab === state.tab) {
        return
      }
      state.tab = nextTab
      clearContextDrafts()
      state.reportOpen = false
      state.reportData = null
      if (nextTab === 'settings' && state.data) {
        state.settingsDraft = { ...state.data.preferences }
        state.catEditNames = {}
        render()
        return
      }
      await load()
      return
    }
    case 'step-date': {
      const delta = Number(btn.dataset.delta)
      const w = state.data.review.window
      state.query = { day: shiftDay(w.day, delta), period: effectivePeriod(), timeZone: w.timeZone }
      clearContextDrafts()
      state.reportOpen = false
      state.reportData = null
      state.dispatchResult = null
      await load()
      return
    }
    case 'go-today': {
      state.query = null
      clearContextDrafts()
      state.dateDrawerOpen = false
      state.reportOpen = false
      state.reportData = null
      state.dispatchResult = null
      await load()
      return
    }
    case 'toggle-date-drawer': {
      state.dateDrawerOpen = !state.dateDrawerOpen
      if (state.dateDrawerOpen && state.data) {
        state.dateDraftDay = state.data.review.window.day
        state.dateDraftTz = state.data.review.window.timeZone
      }
      render()
      return
    }
    case 'apply-date': {
      state.query = {
        day: state.dateDraftDay.trim(),
        period: effectivePeriod(),
        timeZone: state.dateDraftTz.trim()
      }
      clearContextDrafts()
      state.dateDrawerOpen = false
      state.reportOpen = false
      state.reportData = null
      await load()
      return
    }
    case 'pick-cat':
      state.activity.categoryId = btn.dataset.id
      render()
      return
    case 'toggle-quick-cat':
      state.quickCatOpen = !state.quickCatOpen
      state.quickCatName = ''
      render()
      return
    case 'pick-quick-color':
      state.quickCatColor = btn.dataset.color
      render()
      return
    case 'save-quick-cat': {
      const name = state.quickCatName.trim()
      if (!name) {
        return
      }
      const prevIds = new Set(state.data.categories.map((c) => c.id))
      const res = await mutate(
        { kind: 'save-category', id: null, name, color: state.quickCatColor },
        t.toastCatAdded
      )
      if (res?.view) {
        const added = res.view.categories.find((c) => !prevIds.has(c.id))
        if (added) {
          state.activity.categoryId = added.id
        }
        state.quickCatOpen = false
        state.quickCatName = ''
        render()
      }
      return
    }
    case 'start-timer':
      await mutate({ kind: 'start', activity: { ...state.activity } })
      return
    case 'stop-timer':
      await mutate({
        kind: 'stop',
        id: state.data.timer.id,
        revision: state.data.timer.revision
      })
      return
    case 'toggle-switch':
      state.switchOpen = !state.switchOpen
      render()
      return
    case 'switch-timer': {
      const ok = await mutate({
        kind: 'switch',
        id: state.data.timer.id,
        revision: state.data.timer.revision,
        activity: { ...state.activity }
      })
      if (ok) {
        state.switchOpen = false
        render()
      }
      return
    }
    case 'confirm-pending': {
      const tm = state.data.timer
      if (!tm || tm.state !== 'pending') {
        return
      }
      await mutate({
        kind: 'save-entry',
        id: tm.id,
        revision: tm.revision,
        entry: {
          categoryId: tm.categoryId,
          note: tm.note,
          itemRef: tm.itemRef,
          startUtc: tm.startUtc,
          endUtc: tm.trustedThrough
        }
      })
      return
    }
    case 'adjust-pending': {
      const tm = state.data.timer
      const tz = activeTimeZone()
      const endUtc = Math.max(tm.trustedThrough, tm.startUtc + MINUTE)
      state.entryDraft = {
        id: tm.id,
        revision: tm.revision,
        pending: true,
        zone: tz,
        categoryId: tm.categoryId,
        note: tm.note,
        itemRef: tm.itemRef,
        start: editorTime(tm.startUtc, tz),
        end: editorTime(endUtc, tz)
      }
      state.entryDeleteArmed = null
      render()
      return
    }
    case 'discard-pending': {
      const tm = state.data.timer
      if (state.discardArmedFor !== tm.id) {
        state.discardArmedFor = tm.id
        render()
        return
      }
      await mutate({ kind: 'discard-pending', id: tm.id, revision: tm.revision })
      return
    }
    case 'cancel-discard':
      state.discardArmedFor = null
      render()
      return
    case 'open-log': {
      const w = state.data.review.window
      const tz = activeTimeZone()
      let end = state.data.now
      if (w.period === 'day' && w.day < state.data.date) {
        const lastEntry = state.data.entries.at(-1)
        const candidateEnd = lastEntry
          ? lastEntry.endUtc + 30 * MINUTE
          : w.startUtc + 10 * 60 * MINUTE
        end = Math.min(state.data.now, w.endUtc, candidateEnd)
      }
      const start = Math.max(
        w.period === 'day' && w.day < state.data.date ? w.startUtc : 0,
        end - 30 * MINUTE
      )
      state.entryDraft = {
        id: null,
        revision: null,
        pending: false,
        zone: tz,
        categoryId: state.activity.categoryId,
        note: state.activity.note,
        itemRef: state.activity.itemRef,
        start: editorTime(start, tz),
        end: editorTime(end, tz)
      }
      state.entryDeleteArmed = null
      render()
      return
    }
    case 'edit-entry': {
      const entry = state.data.entries.find((e) => e.id === btn.dataset.id)
      if (!entry) {
        return
      }
      const tz = activeTimeZone()
      state.entryDraft = {
        id: entry.id,
        revision: entry.revision,
        pending: false,
        zone: tz,
        categoryId: entry.categoryId,
        note: entry.note,
        itemRef: entry.itemRef,
        start: editorTime(entry.startUtc, tz),
        end: editorTime(entry.endUtc, tz)
      }
      state.entryDeleteArmed = null
      render()
      return
    }
    case 'close-entry':
      state.entryDraft = null
      state.entryDeleteArmed = null
      render()
      return
    case 'save-entry': {
      const draft = state.entryDraft
      if (!draft) {
        return
      }
      const tz = draft.zone || activeTimeZone()
      try {
        const startUtc = parseLocalTime(draft.start, tz, t.errTimeFormat)
        const endUtc = parseLocalTime(draft.end, tz, t.errTimeFormat)
        const ok = await mutate({
          kind: 'save-entry',
          id: draft.id,
          revision: draft.revision,
          entry: {
            categoryId: draft.categoryId,
            note: draft.note,
            itemRef: draft.itemRef,
            startUtc,
            endUtc
          }
        })
        if (ok) {
          state.entryDraft = null
          state.entryDeleteArmed = null
          render()
        }
      } catch (error) {
        state.error = errMsg(error)
        render()
      }
      return
    }
    case 'delete-entry': {
      const draft = state.entryDraft
      if (!draft?.id) {
        return
      }
      if (state.entryDeleteArmed !== draft.id) {
        state.entryDeleteArmed = draft.id
        render()
        return
      }
      const ok = await mutate({
        kind: 'remove-entry',
        id: draft.id,
        revision: draft.revision
      })
      if (ok) {
        state.entryDraft = null
        state.entryDeleteArmed = null
        render()
      }
      return
    }
    case 'open-plan': {
      const w = state.data.review.window
      state.planDraft = {
        id: null,
        revision: 0,
        week: w.week,
        timeZone: w.timeZone,
        goal: '',
        budget: '',
        categoryId: '',
        itemRef: null
      }
      state.planDeleteArmed = null
      render()
      return
    }
    case 'edit-plan': {
      const found = state.data.review.plans.find((p) => p.plan.id === btn.dataset.id)
      if (!found) {
        return
      }
      state.planDraft = {
        id: found.plan.id,
        revision: found.plan.revision,
        week: found.plan.week,
        timeZone: found.plan.timeZone,
        goal: found.plan.goal,
        budget: found.plan.budgetMinutes === null ? '' : String(found.plan.budgetMinutes),
        categoryId: found.plan.categoryId ?? '',
        itemRef: found.plan.itemRef
      }
      state.planDeleteArmed = null
      render()
      return
    }
    case 'close-plan':
      state.planDraft = null
      state.planDeleteArmed = null
      render()
      return
    case 'save-plan': {
      const draft = state.planDraft
      if (!draft) {
        return
      }
      const budgetRaw = draft.budget.trim()
      const budgetMinutes = budgetRaw === '' ? null : Number(budgetRaw)
      const ok = await mutate({
        kind: 'save-plan',
        id: draft.id,
        plan: {
          week: draft.week ?? state.data.review.window.week,
          timeZone: draft.timeZone ?? state.data.review.window.timeZone,
          goal: draft.goal.trim(),
          categoryId: draft.categoryId || null,
          itemRef: draft.itemRef,
          budgetMinutes,
          revision: draft.revision
        }
      })
      if (ok) {
        state.planDraft = null
        state.planDeleteArmed = null
        render()
      }
      return
    }
    case 'delete-plan': {
      const draft = state.planDraft
      if (!draft?.id) {
        return
      }
      if (state.planDeleteArmed !== draft.id) {
        state.planDeleteArmed = draft.id
        render()
        return
      }
      const ok = await mutate({
        kind: 'remove-plan',
        id: draft.id,
        revision: draft.revision
      })
      if (ok) {
        state.planDraft = null
        state.planDeleteArmed = null
        render()
      }
      return
    }
    case 'toggle-bot-period':
      state.botPeriod = state.botPeriod === 'week' ? 'day' : 'week'
      state.reportOpen = false
      state.reportData = null
      await load()
      return
    case 'refresh-bots':
      await runAction(async () => {
        await orcaApi.plugin.request('ledger.refresh', null)
        const view = await orcaApi.plugin.request('ledger.read', buildReadRequest())
        state.data = view
        syncDerivedState(view)
      })
      return
    case 'toggle-bot-picker':
      state.botPickerOpen = !state.botPickerOpen
      render()
      return
    case 'bots-select-all': {
      const { bots, selected } = state.data.collection
      const ids = [...new Set([...selected, ...bots.map((bot) => bot.id)])]
      await mutate({ kind: 'select-bots', ids })
      return
    }
    case 'bots-clear-all':
      await mutate({ kind: 'select-bots', ids: [] })
      return
    case 'toggle-item': {
      const key = btn.dataset.key
      if (state.openItems.has(key)) {
        state.openItems.delete(key)
      } else {
        state.openItems.add(key)
      }
      render()
      return
    }
    case 'open-url':
      if (btn.dataset.url) {
        await orcaApi?.shell?.openExternal?.(btn.dataset.url)
      }
      return
    case 'pref-locale':
      if (state.settingsDraft) {
        state.settingsDraft.locale = btn.dataset.value
        render()
      }
      return
    case 'pick-settings-cat-color':
      state.settingsNewCatColor = btn.dataset.color
      render()
      return
    case 'add-settings-cat': {
      const name = state.settingsNewCatName.trim()
      if (!name) {
        return
      }
      const ok = await mutate(
        { kind: 'save-category', id: null, name, color: state.settingsNewCatColor },
        t.toastCatAdded
      )
      if (ok) {
        state.settingsNewCatName = ''
        render()
      }
      return
    }
    case 'rename-cat': {
      const id = btn.dataset.id
      const cat = state.data.categories.find((c) => c.id === id)
      const nextName = (state.catEditNames[id] ?? cat?.name ?? '').trim()
      if (!cat || !nextName) {
        return
      }
      const ok = await mutate({
        kind: 'save-category',
        id: cat.id,
        name: nextName,
        color: cat.color,
        archived: cat.archived
      })
      if (ok) {
        delete state.catEditNames[id]
        render()
      }
      return
    }
    case 'recolor-cat': {
      const id = btn.dataset.id
      const color = btn.dataset.color
      const cat = state.data.categories.find((c) => c.id === id)
      if (!cat || !color) {
        return
      }
      await mutate({
        kind: 'save-category',
        id: cat.id,
        name: cat.name,
        color,
        archived: cat.archived
      })
      return
    }
    case 'toggle-archive-cat': {
      const id = btn.dataset.id
      const cat = state.data.categories.find((c) => c.id === id)
      if (!cat) {
        return
      }
      await mutate({
        kind: 'save-category',
        id: cat.id,
        name: cat.name,
        color: cat.color,
        archived: !cat.archived
      })
      return
    }
    case 'delete-cat':
      await mutate({ kind: 'remove-category', id: btn.dataset.id }, (res) =>
        res?.changeResult?.categoryOutcome === 'archived' ? t.toastCatArchived : t.toastCatDeleted
      )
      return
    case 'move-cat': {
      const id = btn.dataset.id
      const dir = Number(btn.dataset.dir)
      const ids = state.data.categories.map((c) => c.id)
      const idx = ids.indexOf(id)
      const next = idx + dir
      if (idx === -1 || next < 0 || next >= ids.length) {
        return
      }
      ;[ids[idx], ids[next]] = [ids[next], ids[idx]]
      await mutate({ kind: 'reorder-categories', ids })
      return
    }
    case 'reset-prompts':
      if (state.settingsDraft) {
        state.settingsDraft.reviewPromptDaily = ''
        state.settingsDraft.reviewPromptWeekly = ''
        render()
      }
      return
    case 'save-settings': {
      const d = state.settingsDraft
      if (!d) {
        return
      }
      const goalNum = Math.max(0, Math.min(1440, Math.round(Number(d.dailyGoalMinutes) || 0)))
      await mutate(
        {
          kind: 'save-preferences',
          patch: {
            locale: d.locale,
            dailyGoalMinutes: goalNum,
            defaultTimeZone: d.defaultTimeZone.trim(),
            exportDir: d.exportDir.trim(),
            reviewBotId: d.reviewBotId || null,
            reviewChatMode: d.reviewChatMode,
            reviewPromptDaily: d.reviewPromptDaily,
            reviewPromptWeekly: d.reviewPromptWeekly
          }
        },
        t.toastSavedSettings
      )
      return
    }
    case 'go-settings-ai':
      state.tab = 'settings'
      clearContextDrafts()
      state.settingsDraft = { ...state.data.preferences }
      render()
      return
    case 'toggle-report': {
      if (state.reportOpen) {
        state.reportOpen = false
        render()
        return
      }
      const res = await runAction(() => orcaApi.plugin.request('ledger.export', exportPayload()))
      if (res) {
        state.reportData = res
        state.reportOpen = true
        render()
      }
      return
    }
    case 'close-report':
      state.reportOpen = false
      render()
      return
    case 'save-copy-path': {
      const saved = await runAction(() =>
        orcaApi.plugin.request('ledger.save-report', exportPayload())
      )
      if (saved) {
        state.savedReport = saved
        state.reportData = { name: saved.name, markdown: saved.markdown }
        const copied = await copyText(saved.path)
        render()
        if (copied) {
          showToast(t.toastSavedPath)
        } else {
          focusPathInput()
          showToast(t.toastSavedOnly)
        }
      }
      return
    }
    case 'copy-markdown': {
      let md = state.reportData?.markdown
      if (md && copyTextSync(md)) {
        showToast(t.toastCopiedMd)
        return
      }
      if (!md) {
        const res = await runAction(() => orcaApi.plugin.request('ledger.export', exportPayload()))
        md = res?.markdown
        if (res) {
          state.reportData = res
        }
      }
      if (md) {
        const copied = await copyText(md)
        showToast(copied ? t.toastCopiedMd : t.toastCopyFailed)
      }
      return
    }
    case 'copy-path': {
      const p = btn.dataset.path
      if (p) {
        const copied = await copyText(p)
        if (!copied) {
          focusPathInput()
        }
        showToast(copied ? t.toastCopiedPath : t.toastCopyFailed)
      }
      return
    }
    case 'save-as-report': {
      let rep = state.reportData
      if (!rep) {
        rep = await runAction(() => orcaApi.plugin.request('ledger.export', exportPayload()))
      }
      if (!rep) {
        return
      }
      if (orcaApi?.files?.saveAs) {
        try {
          const result = await orcaApi.files.saveAs({
            suggestedName: rep.name,
            mimeType: 'text/markdown',
            data: rep.markdown
          })
          showToast(result?.status === 'saved' ? t.toastSavedAs : t.toastCancelled)
        } catch (error) {
          state.error = errMsg(error)
          render()
        }
        return
      }
      await runAction(async () => {
        const saved = await orcaApi.plugin.request('ledger.save-report', exportPayload())
        state.savedReport = saved
        const copied = await copyText(saved.path)
        showToast(copied ? t.toastSavedPath : t.toastSavedOnly)
      })
      return
    }
    case 'send-review': {
      const res = await runAction(
        () => orcaApi.plugin.request('ledger.send-review', exportPayload()),
        (r) => t.toastDispatched(r.botName, r.chatMode)
      )
      if (res) {
        state.dispatchResult = res
        state.savedReport = { name: '', path: res.reportPath, bytes: 0, markdown: '' }
        render()
      }
      break
    }
  }
}

function handleInput(event) {
  const el = event.target
  const field = el.dataset?.field
  if (!field) {
    return
  }
  switch (field) {
    case 'quick-cat-name': {
      state.quickCatName = el.value
      const btn = appEl.querySelector('[data-action="save-quick-cat"]')
      if (btn) {
        btn.disabled = state.busy || !state.quickCatName.trim()
      }
      return
    }
    case 'activity-note':
      state.activity.note = el.value
      return
    case 'date-day':
      state.dateDraftDay = el.value
      return
    case 'date-tz':
      state.dateDraftTz = el.value
      return
    case 'entry-start':
      if (state.entryDraft) {
        state.entryDraft.start = el.value
      }
      return
    case 'entry-end':
      if (state.entryDraft) {
        state.entryDraft.end = el.value
      }
      return
    case 'entry-note':
      if (state.entryDraft) {
        state.entryDraft.note = el.value
      }
      return
    case 'plan-goal': {
      if (state.planDraft) {
        state.planDraft.goal = el.value
      }
      const btn = appEl.querySelector('[data-action="save-plan"]')
      if (btn) {
        btn.disabled = state.busy || !el.value.trim()
      }
      return
    }
    case 'plan-budget':
      if (state.planDraft) {
        state.planDraft.budget = el.value
      }
      return
    case 'settings-new-cat-name': {
      state.settingsNewCatName = el.value
      const btn = appEl.querySelector('[data-action="add-settings-cat"]')
      if (btn) {
        btn.disabled = state.busy || !state.settingsNewCatName.trim()
      }
      return
    }
    case 'cat-rename': {
      const id = el.dataset.id
      state.catEditNames[id] = el.value
      const cat = state.data?.categories.find((c) => c.id === id)
      const btn = appEl.querySelector(`[data-action="rename-cat"][data-id="${CSS.escape(id)}"]`)
      if (btn && cat) {
        btn.disabled = state.busy || !el.value.trim() || el.value.trim() === cat.name
      }
      return
    }
    case 'pref-daily-goal':
      if (state.settingsDraft) {
        state.settingsDraft.dailyGoalMinutes = el.value
      }
      return
    case 'pref-default-tz':
      if (state.settingsDraft) {
        state.settingsDraft.defaultTimeZone = el.value
      }
      return
    case 'pref-export-dir':
      if (state.settingsDraft) {
        state.settingsDraft.exportDir = el.value
      }
      return
    case 'pref-prompt-daily':
      if (state.settingsDraft) {
        state.settingsDraft.reviewPromptDaily = el.value
      }
      return
    case 'pref-prompt-weekly':
      if (state.settingsDraft) {
        state.settingsDraft.reviewPromptWeekly = el.value
      }
      break
  }
}

async function handleChange(event) {
  const el = event.target
  if (el.dataset?.action === 'toggle-bot') {
    const id = el.dataset.id
    const selected = new Set(state.data.collection.selected)
    if (el.checked) {
      selected.add(id)
    } else {
      selected.delete(id)
    }
    await mutate({ kind: 'select-bots', ids: [...selected] })
    return
  }
  const field = el.dataset?.field
  if (!field) {
    return
  }
  switch (field) {
    case 'activity-item':
      state.activity.itemRef = parseItemKey(el.value)
      return
    case 'entry-cat':
      if (state.entryDraft) {
        state.entryDraft.categoryId = el.value
      }
      return
    case 'entry-item':
      if (state.entryDraft) {
        state.entryDraft.itemRef = parseItemKey(el.value)
      }
      return
    case 'plan-cat':
      if (state.planDraft) {
        state.planDraft.categoryId = el.value
      }
      return
    case 'plan-item':
      if (state.planDraft) {
        state.planDraft.itemRef = parseItemKey(el.value)
      }
      return
    case 'pref-review-bot':
      if (state.settingsDraft) {
        state.settingsDraft.reviewBotId = el.value || null
      }
      return
    case 'pref-chat-mode':
      if (state.settingsDraft) {
        state.settingsDraft.reviewChatMode = el.value
      }
      break
  }
}

function applyTheme(payload) {
  const scheme = typeof payload === 'string' ? payload : payload?.colorScheme
  if (scheme !== 'light' && scheme !== 'dark') {
    return
  }
  const isLight = scheme === 'light'
  document.documentElement.classList.toggle('light', isLight)
  document.documentElement.classList.toggle('dark', !isLight)
}

appEl?.addEventListener('click', (e) => void handleClick(e))
appEl?.addEventListener('input', handleInput)
appEl?.addEventListener('change', (e) => void handleChange(e))
appEl?.addEventListener('compositionstart', () => {
  isComposing = true
})
appEl?.addEventListener('compositionend', () => {
  isComposing = false
  if (pendingBackgroundRender && !isUserEditingText()) {
    pendingBackgroundRender = false
    render()
  }
})
appEl?.addEventListener('focusout', () => {
  if (!pendingBackgroundRender) {
    return
  }
  queueMicrotask(() => {
    if (pendingBackgroundRender && !isUserEditingText()) {
      pendingBackgroundRender = false
      render()
    }
  })
})

orcaApi?.on?.('theme', (theme) => applyTheme(theme))
orcaApi?.plugin?.on?.('ledger.changed', () => void load(undefined, { background: true }))

setInterval(updateStopwatchOnly, 1000)
void load()
