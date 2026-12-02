import { esc, STR } from './i18n.js'

export function renderReportDock(data, state, locale) {
  const t = STR[locale]
  const period = data.review.window.period
  const reviewBotId = data.preferences?.reviewBotId ?? null
  const reviewBotName = reviewBotId
    ? (data.collection.bots.find((b) => b.id === reviewBotId)?.name ?? reviewBotId.slice(0, 8))
    : null
  const previewBtnLabel = period === 'week' ? t.reportWeeklyBtn : t.reportDailyBtn

  const dispatchBanner = state.dispatchResult
    ? `<div class="callout ok">
        <div class="callout-title">
          <span>✓ ${esc(t.toastDispatched(state.dispatchResult.botName, state.dispatchResult.chatMode))}</span>
          <button type="button" class="btn xs ghost" data-action="dismiss-dispatch">${esc(t.dismiss)}</button>
        </div>
        <div class="path-box">
          <input class="path-input" readonly value="${esc(state.dispatchResult.reportPath)}" />
          <button type="button" class="btn xs" data-action="copy-path" data-path="${esc(state.dispatchResult.reportPath)}">${esc(t.copyPath)}</button>
        </div>
      </div>`
    : ''

  const savedPathCard =
    state.savedReport && state.savedReport.path !== state.dispatchResult?.reportPath
      ? `<div class="stack-sm">
          <div class="row">
            <span class="muted">${esc(t.savedPathLabel)}</span>
            <button type="button" class="btn xs ghost" data-action="dismiss-saved">${esc(t.dismiss)}</button>
          </div>
          <div class="path-box">
            <input class="path-input" readonly value="${esc(state.savedReport.path)}" />
            <button type="button" class="btn xs" data-action="copy-path" data-path="${esc(state.savedReport.path)}">${esc(t.copyPath)}</button>
          </div>
        </div>`
      : ''

  const drawerHtml =
    state.reportOpen && state.reportData
      ? `<div class="card" style="border-color:var(--hairline-strong);">
          <div class="row">
            <span class="muted mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(state.reportData.name)}</span>
            <button type="button" class="btn xs ghost" data-action="close-report">${esc(t.close)}</button>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn xs primary" data-action="save-copy-path"${state.busy ? ' disabled' : ''}>${esc(t.saveCopyPath)}</button>
            <button type="button" class="btn xs" data-action="copy-markdown"${state.busy ? ' disabled' : ''}>${esc(t.copyMarkdown)}</button>
            <button type="button" class="btn xs" data-action="save-as-report"${state.busy ? ' disabled' : ''}>${esc(t.saveAs)}</button>
          </div>
          <textarea class="textarea mono" rows="10" readonly style="font-size:11px;line-height:1.45;">${esc(state.reportData.markdown)}</textarea>
        </div>`
      : ''

  return `
    <footer class="report-dock">
      ${dispatchBanner}
      ${savedPathCard}
      ${drawerHtml}
      <div class="row" style="gap:6px;">
        <button
          type="button"
          class="btn sm"
          style="flex:0.85;"
          data-action="toggle-report"
          ${state.busy ? ' disabled' : ''}
        ><span class="btn-truncate">${esc(state.reportOpen ? t.close : previewBtnLabel)}</span></button>
        ${
          reviewBotName
            ? `<button
                type="button"
                class="btn sm accent"
                style="flex:1.25;"
                title="${esc(t.sendReviewBtn(reviewBotName))}"
                data-action="send-review"
                ${state.busy ? ' disabled' : ''}
              ><span class="btn-truncate">✦ ${esc(t.sendReviewBtn(reviewBotName))}</span></button>`
            : `<button
                type="button"
                class="btn sm"
                style="flex:1.25;border-color:var(--gold-line);color:var(--gold);"
                title="${esc(t.setupReviewBotBtn)}"
                data-action="go-settings-ai"
                ${state.busy ? ' disabled' : ''}
              ><span class="btn-truncate">✦ ${esc(t.setupReviewBotBtn)}</span></button>`
        }
      </div>
    </footer>`
}
