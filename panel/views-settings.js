import { catName, defaultPromptPreview, esc, PALETTE, STR } from './i18n.js'

function activeCategoryCount(categories) {
  return categories.filter((c) => !c.archived).length
}

export function renderSettingsView(data, state, locale) {
  const t = STR[locale]
  const draft = state.settingsDraft ?? data.preferences
  const bots = data.collection.bots
  const hasSelectedBot = !draft.reviewBotId || bots.some((b) => b.id === draft.reviewBotId)
  const activeCount = activeCategoryCount(data.categories)
  const canAddCategory = activeCount < 16 && data.categories.length < 64

  const langOptions = [
    { value: 'auto', label: t.langAuto },
    { value: 'zh-CN', label: t.langZh },
    { value: 'en-US', label: t.langEn }
  ]

  const catRows = data.categories
    .map((cat, index) => {
      const editVal = state.catEditNames[cat.id] ?? cat.name
      const changed = editVal.trim().length > 0 && editVal.trim() !== cat.name
      const isLastActive = !cat.archived && activeCount <= 1
      return `
        <div class="cat-mgr-row${cat.archived ? ' archived' : ''}">
          <div class="row" style="gap:6px;">
            <span class="swatch-dot" style="background:${esc(cat.color)}"></span>
            <input
              class="input"
              style="padding:5px 8px;font-size:12px;"
              data-field="cat-rename"
              data-id="${esc(cat.id)}"
              maxlength="24"
              placeholder="${esc(t.renamePlaceholder)}"
              value="${esc(editVal)}"
              ${state.busy ? ' disabled' : ''}
            />
            <button
              type="button"
              class="btn xs primary"
              data-action="rename-cat"
              data-id="${esc(cat.id)}"
              ${state.busy || !changed ? ' disabled' : ''}
            >${esc(t.save)}</button>
            <button
              type="button"
              class="btn xs icon-only"
              data-action="move-cat"
              data-id="${esc(cat.id)}"
              data-dir="-1"
              title="↑"
              ${state.busy || index === 0 ? ' disabled' : ''}
            >↑</button>
            <button
              type="button"
              class="btn xs icon-only"
              data-action="move-cat"
              data-id="${esc(cat.id)}"
              data-dir="1"
              title="↓"
              ${state.busy || index === data.categories.length - 1 ? ' disabled' : ''}
            >↓</button>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;">
            <div class="swatch-row">
              ${PALETTE.map(
                (color) =>
                  `<button
                    type="button"
                    class="swatch-btn${cat.color.toLowerCase() === color ? ' selected' : ''}"
                    style="background:${color}"
                    data-action="recolor-cat"
                    data-id="${esc(cat.id)}"
                    data-color="${color}"
                    aria-label="${esc(catName(cat, locale))} ${color}"
                    ${state.busy ? ' disabled' : ''}
                  ></button>`
              ).join('')}
            </div>
            <div class="row-wrap" style="gap:4px;">
              ${cat.archived ? `<span class="badge">${esc(t.archivedTag)}</span>` : ''}
              <button
                type="button"
                class="btn xs ghost"
                data-action="toggle-archive-cat"
                data-id="${esc(cat.id)}"
                ${state.busy || isLastActive ? ' disabled' : ''}
              >${esc(cat.archived ? t.restoreBtn : t.archiveBtn)}</button>
              <button
                type="button"
                class="btn xs ghost"
                style="color:var(--danger);"
                data-action="delete-cat"
                data-id="${esc(cat.id)}"
                ${state.busy || isLastActive ? ' disabled' : ''}
              >${esc(t.deleteBtn)}</button>
            </div>
          </div>
        </div>`
    })
    .join('')

  return `
    <div class="stack-md">
      <div class="card">
        <span class="sec-title">${esc(t.settingsLangSec)}</span>
        <div class="field">
          <span class="field-label">${esc(t.langPrefLabel)}</span>
          <div class="row-wrap">
            ${langOptions
              .map(
                (opt) =>
                  `<button
                    type="button"
                    class="btn sm${draft.locale === opt.value ? ' primary' : ''}"
                    data-action="pref-locale"
                    data-value="${opt.value}"
                    ${state.busy ? ' disabled' : ''}
                  >${esc(opt.label)}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="grid-2">
          <div class="field">
            <span class="field-label">${esc(t.dailyGoalLabel)}</span>
            <input
              class="input mono"
              type="number"
              min="0"
              max="1440"
              step="15"
              data-field="pref-daily-goal"
              value="${esc(draft.dailyGoalMinutes)}"
              ${state.busy ? ' disabled' : ''}
            />
          </div>
          <div class="field">
            <span class="field-label">${esc(t.defaultTzLabel)}</span>
            <input
              class="input mono"
              data-field="pref-default-tz"
              maxlength="100"
              placeholder="${esc(data.timeZone)}"
              value="${esc(draft.defaultTimeZone)}"
              ${state.busy ? ' disabled' : ''}
            />
          </div>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn sm primary" data-action="save-settings"${state.busy ? ' disabled' : ''}>${esc(t.saveSettings)}</button>
        </div>
      </div>

      <div class="card">
        <div class="row">
          <span class="sec-title">${esc(t.settingsCatSec)}</span>
          <span class="muted num">${activeCount} / 16</span>
        </div>
        <div class="muted">${esc(t.settingsCatHint)}</div>
        ${
          canAddCategory
            ? `<div class="card-subtle">
                <div class="row" style="gap:6px;">
                  <input
                    class="input"
                    data-field="settings-new-cat-name"
                    maxlength="24"
                    placeholder="${esc(t.newCatPlaceholder)}"
                    value="${esc(state.settingsNewCatName)}"
                    ${state.busy ? ' disabled' : ''}
                  />
                  <button
                    type="button"
                    class="btn sm primary"
                    data-action="add-settings-cat"
                    ${state.busy || !state.settingsNewCatName.trim() ? ' disabled' : ''}
                  >${esc(t.addBtn)}</button>
                </div>
                <div class="swatch-row">
                  ${PALETTE.map(
                    (color) =>
                      `<button
                        type="button"
                        class="swatch-btn${state.settingsNewCatColor === color ? ' selected' : ''}"
                        style="background:${color}"
                        data-action="pick-settings-cat-color"
                        data-color="${color}"
                        aria-label="${color}"
                      ></button>`
                  ).join('')}
                </div>
              </div>`
            : ''
        }
        <div class="stack-sm">${catRows}</div>
      </div>

      <div class="card">
        <div class="row">
          <span class="sec-title">${esc(t.settingsAiSec)}</span>
          <span class="badge ok">0 Token</span>
        </div>
        <div class="card-subtle">
          <div class="muted">${esc(t.zeroTokenNote)}</div>
        </div>
        <div class="field">
          <span class="field-label">${esc(t.reviewBotLabel)}</span>
          <select class="select" data-field="pref-review-bot"${state.busy ? ' disabled' : ''}>
            <option value="">${esc(t.noReviewBot)}</option>
            ${
              !hasSelectedBot && draft.reviewBotId
                ? `<option value="${esc(draft.reviewBotId)}" selected>${esc(draft.reviewBotId)}</option>`
                : ''
            }
            ${bots
              .map(
                (bot) =>
                  `<option value="${esc(bot.id)}"${bot.id === draft.reviewBotId ? ' selected' : ''}>${esc(bot.name)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="field">
          <span class="field-label">${esc(t.chatModeLabel)}</span>
          <select class="select" data-field="pref-chat-mode"${state.busy ? ' disabled' : ''}>
            <option value="new"${draft.reviewChatMode === 'new' ? ' selected' : ''}>${esc(t.chatModeNew)}</option>
            <option value="home"${draft.reviewChatMode === 'home' ? ' selected' : ''}>${esc(t.chatModeHome)}</option>
          </select>
        </div>
        <div class="field">
          <span class="field-label">${esc(t.exportDirLabel)}</span>
          <input
            class="input mono"
            data-field="pref-export-dir"
            maxlength="400"
            placeholder="${esc(data.defaultExportDir)}"
            value="${esc(draft.exportDir)}"
            ${state.busy ? ' disabled' : ''}
          />
        </div>
        <div class="field">
          <span class="field-label">${esc(t.promptDailyLabel)}</span>
          <textarea
            class="textarea"
            rows="3"
            data-field="pref-prompt-daily"
            maxlength="4000"
            placeholder="${esc(defaultPromptPreview('day', locale))}"
            ${state.busy ? ' disabled' : ''}
          >${esc(draft.reviewPromptDaily)}</textarea>
        </div>
        <div class="field">
          <span class="field-label">${esc(t.promptWeeklyLabel)}</span>
          <textarea
            class="textarea"
            rows="3"
            data-field="pref-prompt-weekly"
            maxlength="4000"
            placeholder="${esc(defaultPromptPreview('week', locale))}"
            ${state.busy ? ' disabled' : ''}
          >${esc(draft.reviewPromptWeekly)}</textarea>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn sm primary" data-action="save-settings"${state.busy ? ' disabled' : ''}>${esc(t.saveSettings)}</button>
          <button type="button" class="btn sm ghost" data-action="reset-prompts"${state.busy ? ' disabled' : ''}>${esc(t.resetPrompts)}</button>
        </div>
      </div>
    </div>`
}
