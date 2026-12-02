import { catName, esc, fmtHoursMin, fmtMin, STR } from './i18n.js'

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

function renderPlanEditor(data, state, locale, t) {
  const draft = state.planDraft
  if (!draft) {
    return ''
  }
  const activeCats = data.categories.filter((c) => !c.archived || c.id === draft.categoryId)
  const armed = draft.id && state.planDeleteArmed === draft.id
  const selItemKey = itemKey(draft.itemRef)
  return `
    <div class="card" style="border-color:var(--gold-line);">
      <div class="row">
        <span class="sec-title">${esc(draft.id ? t.editPlanTitle : t.addPlan)}</span>
        <button type="button" class="btn xs ghost" data-action="close-plan">${esc(t.cancel)}</button>
      </div>
      <div class="field">
        <span class="field-label">${esc(t.planGoalLabel)}</span>
        <input class="input" data-field="plan-goal" maxlength="120" placeholder="${esc(t.planGoalPlaceholder)}" value="${esc(draft.goal)}" />
      </div>
      <div class="field">
        <span class="field-label">${esc(t.planBudgetLabel)}</span>
        <input class="input mono" data-field="plan-budget" maxlength="5" placeholder="90" value="${esc(draft.budget)}" />
      </div>
      <div class="grid-2">
        <div class="field">
          <span class="field-label">${esc(t.planCatLabel)}</span>
          <select class="select" data-field="plan-cat">
            <option value="">${esc(t.anyCat)}</option>
            ${activeCats
              .map(
                (c) =>
                  `<option value="${esc(c.id)}"${c.id === draft.categoryId ? ' selected' : ''}>${esc(catName(c, locale))}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="field">
          <span class="field-label">${esc(t.planItemLabel)}</span>
          <select class="select" data-field="plan-item">
            <option value="">${esc(t.anyItem)}</option>
            ${data.itemChoices
              .map((c) => {
                const k = itemKey(c.ref)
                return `<option value="${esc(k)}"${k === selItemKey ? ' selected' : ''}>${esc(c.label)}</option>`
              })
              .join('')}
          </select>
        </div>
      </div>
      <div class="row-wrap">
        <button type="button" class="btn sm primary" data-action="save-plan"${state.busy || !draft.goal.trim() ? ' disabled' : ''}>${esc(t.save)}</button>
        <button type="button" class="btn sm ghost" data-action="close-plan">${esc(t.cancel)}</button>
        ${
          draft.id
            ? `<button type="button" class="btn sm ${armed ? 'danger' : 'ghost'}" data-action="delete-plan"${state.busy ? ' disabled' : ''}>${esc(armed ? t.deleteConfirm : t.deletePlan)}</button>`
            : ''
        }
      </div>
    </div>`
}

export function renderWeekView(data, state, locale) {
  const t = STR[locale]
  const { review, byDay, categories, date } = data
  const catMap = new Map(categories.map((c) => [c.id, c]))
  const maxDayMs = Math.max(60 * 60000, ...byDay.map((d) => d.actualMs))
  const avgMs = Math.round(review.personalMs / 7)

  const chartCols = byDay
    .map((dayRow, index) => {
      const isToday = dayRow.day === date
      const totalH = Math.min(100, Math.round((dayRow.actualMs / maxDayMs) * 100))
      const rawSegs = (dayRow.byCategory ?? [])
        .filter((b) => b.actualMs > 0)
        .map((b) => ({
          ...b,
          h: Math.max(3, (b.actualMs / maxDayMs) * 100)
        }))
      const segSum = rawSegs.reduce((acc, s) => acc + s.h, 0)
      const cap = Math.min(100, Math.max(totalH, segSum > 100 ? 100 : segSum))
      const scale = segSum > cap && segSum > 0 ? cap / segSum : 1
      const segs = rawSegs
        .map((b) => {
          const cat = catMap.get(b.id)
          const h = (b.h * scale).toFixed(2)
          return `<div class="day-bar-seg" style="height:${h}%;background:${esc(cat?.color ?? '#c98a3a')}" title="${esc(catName(cat, locale))} ${esc(fmtMin(b.actualMs, locale))}"></div>`
        })
        .join('')
      const valText = dayRow.actualMs > 0 ? `${Math.round(dayRow.actualMs / 60000)}` : ''
      return `
        <div class="day-col${isToday ? ' today' : ''}" title="${esc(dayRow.day)} · ${esc(fmtMin(dayRow.actualMs, locale))}">
          <span class="day-val num">${esc(valText)}</span>
          <div class="day-bar-slot">${segs || (totalH > 0 ? `<div class="day-bar-seg" style="height:${totalH}%;background:var(--gold)"></div>` : '')}</div>
          <span class="day-name">${esc(t.weekdaysShort[index])}</span>
        </div>`
    })
    .join('')

  const activeCats = review.categories.filter((c) => c.actualMs > 0)

  const planCards = review.plans.length
    ? review.plans
        .map(({ plan, actualMs }) => {
          const cat = plan.categoryId ? catMap.get(plan.categoryId) : null
          const itemText = itemLabel(plan.itemRef, data.itemChoices)
          const scope =
            [cat ? catName(cat, locale) : '', itemText].filter(Boolean).join(' · ') || t.allPersonal
          const budgetMs = plan.budgetMinutes === null ? null : plan.budgetMinutes * 60000
          const pct = budgetMs ? Math.min(100, Math.round((actualMs / budgetMs) * 100)) : null
          let badgeHtml = ''
          let barClass = ''
          if (budgetMs !== null) {
            if (actualMs > budgetMs) {
              badgeHtml = `<span class="badge warn num">${esc(t.over)} ${esc(fmtMin(actualMs - budgetMs, locale))}</span>`
              barClass = 'warn'
            } else if (actualMs === budgetMs) {
              badgeHtml = `<span class="badge ok">${esc(t.met)}</span>`
              barClass = 'ok'
            } else {
              badgeHtml = `<span class="badge num">${esc(t.remaining)} ${esc(fmtMin(budgetMs - actualMs, locale))}</span>`
            }
          }
          return `
            <div class="card plan-card" style="--plan-color:${esc(cat?.color ?? 'var(--gold)')}">
              <div class="row">
                <span class="sec-title">${esc(plan.goal)}</span>
                <button type="button" class="btn xs ghost" data-action="edit-plan" data-id="${esc(plan.id)}"${state.busy ? ' disabled' : ''}>${esc(t.edit)}</button>
              </div>
              <div class="muted">${esc(scope)}</div>
              <div class="row">
                <span class="sub num">${esc(t.actualLabel)} ${esc(fmtMin(actualMs, locale))} · ${esc(t.budgetLabel)} ${plan.budgetMinutes === null ? esc(t.unset) : esc(fmtMin(budgetMs, locale))}</span>
                ${badgeHtml}
              </div>
              ${pct !== null ? `<div class="progress-track"><div class="progress-fill ${barClass}" style="width:${pct}%"></div></div>` : ''}
            </div>`
        })
        .join('')
    : `<div class="empty-box"><div class="empty-title">${esc(t.noPlansTitle)}</div><div class="muted">${esc(t.noPlansDesc)}</div></div>`

  return `
    <div class="stack-md">
      <div class="card">
        <div class="row">
          <div>
            <div class="muted">${esc(t.weekPureTime)}</div>
            <div class="num" style="font-size:20px;font-weight:700;line-height:1.2;">${esc(fmtHoursMin(review.personalMs, locale))}</div>
          </div>
          <span class="badge num">${esc(t.dailyAvg)} ${esc(fmtMin(avgMs, locale))}</span>
        </div>
        <div class="week-chart">${chartCols}</div>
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
      </div>
      <div class="stack-sm">
        <div class="row">
          <span class="sec-title">${esc(t.weekPlansTitle)}</span>
          <button type="button" class="btn sm" data-action="open-plan"${state.busy || review.plans.length >= 8 ? ' disabled' : ''}>+ ${esc(t.addPlan)}</button>
        </div>
        ${renderPlanEditor(data, state, locale, t)}
        ${planCards}
      </div>
    </div>`
}
