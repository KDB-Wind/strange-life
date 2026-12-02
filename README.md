# Strange Life · 奇特的一生

> Inspired by Daniil Granin's *This Strange Life* (Alexander Lyubishchev's Time Accounting Method). Track personal pure time, customize colored categories, manage weekly focus budgets, measure local Orca Bot item progress, and dispatch bilingual daily/weekly Markdown reviews to your chosen Bot in one click.
>
> 灵感源自格拉宁《奇特的一生》（柳比歇夫时间统计法）。在 Orca 桌面端记录个人纯时间、管理自定义彩色分类与周重点预算、核算本机 Bot 事项历时，并一键将中英双语日报/周报派发给指定本机 Bot 进行复盘分析。

![Strange Life Today panel with demonstration entries](assets/today-dark.png)

The two panel previews use sample entries from an isolated demo profile. [Light theme](assets/today-light.png).

## Requirements / 运行环境

- The sidebar panel requires Orca Desktop 1.4.274 or later. Version 0.4.1 was checked on Windows with Orca Desktop 1.4.286. The desktop panel uses a local HTML frame.
- Orca runs the plugin in a separate Node.js Worker with built-in SQLite. The standalone CLI and development checks require Node.js 24 or later. The plugin has no third-party runtime dependencies.

## Access and token use / 权限与 Token

The installer requests `trusted-worker` access. That lets Strange Life run Node.js code on the Orca host with your user account's permissions. The manifest requests zero additional Host API capabilities and contributes a sidebar panel, a toggle command, and a status bar item.

Timers, local Bot item reads, report generation, and Markdown export run locally and use no model tokens. If you explicitly choose **Review via Bot**, Orca sends the report to the selected Bot. That Bot's review may use model tokens.

安装时请核对 `trusted-worker` 权限。插件在 Orca 主机上以当前用户身份运行，没有额外的 Host API capability。计时、本机 Bot 事项采集和生成报表均无需模型调用。主动选择「发给 Bot 复盘」会把报表发送给指定 Bot，复盘可能消耗 Token。

## Features / 核心功能

1. **Editorial Bilingual UI (EN / 简体中文)**
   - Adapts automatically to Orca's light & dark theme tokens, follows Orca UI language by default (`zh*` → Chinese, all other locales → English), and offers an instant **EN / 中** switch in the header.
2. **Personal Pure-Time Chronometer & 24h Rhythm (Today / 日记录)**
   - Live `HH:MM:SS` chronometer, colored category pills, inline **+ Category** creator, atomic stop-and-switch, manual backfilling/editing, and two-step deletion.
   - Daily pure-time goal progress bar and 24-hour visual timeline ribbon (`00`–`24`).
   - Automatic crash/sleep guard: if the worker restarts or misses heartbeats for ≥ 60s, the active timer becomes **Needs Review** and never pollutes totals until confirmed or adjusted.
3. **Weekly Focus & Budgets (Week / 周计划)**
   - 7-day category-stacked bar chart, daily average pure time, and weekly focus goals scoped by category and/or Orca item with remaining / met / over-budget tracking.
4. **Local Bot Activity Analytics (Bots / Bot 事项)**
   - Multi-Bot selector with **Select All / Clear All**; reports both **Sum** and deduplicated **Union** durations for *In Progress*, *Waiting on Owner*, and *Waiting on External*, strictly separated from personal pure time.
   - Expand any item to inspect delivery cycles, status timeline, and external PR/URL/file references.
   - Paused local Bots remain selectable. Temporarily unavailable local Bots keep their selection, and Bots connected from another Orca host are excluded once the roster identifies them as paired.
5. **Settings & Automated AI Review (Settings / 设置)**
   - Configure language, daily pure-time goal, default IANA time zone, custom colored categories (up to 16 active categories; deleting a category with history archives it safely), and export folder.
   - Bind any local Orca Bot for one-click review handoff (**New dedicated review chat** via `--chat new`, or **Home Chat**) with customizable daily and weekly prompts, or use **Save & Copy Path** to hand the Markdown file path to any external AI tool.
6. **Agent-Friendly CLI & Live Panel Sync (Zero MCP Needed / 零依赖 CLI)**
   - Built-in zero-dependency CLI (`bin/strange-life.mjs`) for Codex, Claude Code, Antigravity, Pi Agent, or terminal workflows: read daily/weekly reports, start/stop/switch timers, backfill entries, confirm pending timers, and sync local Bots safely through the same `LedgerStore` invariants.
   - The Orca worker monitors SQLite `PRAGMA data_version` automatically, refreshing the panel and status bar within seconds whenever the CLI updates the ledger.

## CLI & Coding Agents / 命令行与 Agent 协同

No MCP server or daemon required. Run directly with Node >= 24 (or link globally with `npm link` inside a local clone):

```bash
# Daily / weekly Markdown report (add --sync to refresh local Orca Bots, --save to write to disk, --json for structured data)
strange-life report
strange-life report --week --sync --save

# Select the local Bots to collect, using comma-separated Orca Bot IDs.
strange-life select-bots --bots "<bot-id-1>,<bot-id-2>"

# Live timer and backfilling (the panel and status bar update automatically)
strange-life status
strange-life categories
strange-life start -c study -n "Read paper"
strange-life stop
strange-life log -c work -d 45 -n "Code review"
strange-life log -c exercise -s 18:00 -e 18:40 -n "Run"
```

If you prefer not to link globally, invoke `node <plugin-dir>/bin/strange-life.mjs ...` directly.

### Optional Cross-Agent Skill (`SKILL.md`)

To let Codex, Claude Code, Antigravity, or Pi Agent invoke `strange-life` automatically from natural language (e.g. *"summarize my daily time report"* or *"start a 30m study timer"*), copy [skills/strange-life/SKILL.md](skills/strange-life/SKILL.md) into your shared agent skills directory (such as `~/.agents/skills/strange-life/SKILL.md`).

## Install / 安装

After the `v0.4.1` tag is published, install that version from GitHub.

```bash
orca plugin install KDB-Wind/strange-life@v0.4.1 --environment local --json
```

To try a local candidate checkout or an extracted release ZIP, pass its folder instead.

```bash
orca plugin validate ./strange-life --json
orca plugin install ./strange-life --environment local --json
```

Review the source and requested access. If you trust both, rerun the install command with the `--approve` fingerprint printed by Orca. Open **Strange Life** in the right sidebar. Under **Bots**, choose the local Bots whose item activity you want to collect.

## Update and uninstall / 更新与卸载

Stop or resolve an active timer and back up the ledger before switching versions. To install a newer tag from the same repository, rerun `orca plugin install KDB-Wind/strange-life@<new-tag> --environment local --json` with the intended tag and check its access receipt.

Version 0.4.1 updates the ledger schema. If you return to an older version that cannot open it, keep a backup of the current ledger and restore the separate backup made before upgrading.

A folder install uses `local.strange-life`. When moving to a GitHub install, disable the folder install first so only one Worker uses the ledger. Use `orca plugin list --environment local --json` to check the installed key and pass that key to `orca plugin uninstall`. Uninstalling removes the plugin and its approval. The ledger and exported reports remain on disk.

```bash
orca plugin disable local.strange-life --environment local --json
orca plugin uninstall local.strange-life --environment local --json
```

## Local data, backup, and restore / 本地数据、备份与恢复

Strange Life stores `ledger.sqlite` and default Markdown exports in `strange-life/` under the Orca data root. The database includes settings, Bot selection, and cached item history. If `ORCA_USER_DATA_PATH` is set, it supplies that root. Otherwise the default paths are:

| Platform | Data folder |
| --- | --- |
| Windows | `%APPDATA%\orca\strange-life\` |
| macOS | `~/Library/Application Support/orca/strange-life/` |
| Linux | `${XDG_CONFIG_HOME:-~/.config}/orca/strange-life/` |

1. Stop or resolve any timer. Disable the plugin and close any standalone Strange Life commands using the same ledger.
2. Back up the data folder as a unit, including any SQLite sidecar files (`-wal` and `-shm`). Back up any separate configured export folder too. For a database still open for writes, use a SQLite online backup tool to create a consistent database copy.
3. To restore, disable the plugin and close other ledger users again. Move the current data folder aside for recovery. Restore the saved folder as a unit or place the online backup at `strange-life/ledger.sqlite` in a fresh data folder.
4. Enable the intended install, review any access prompt, then open the panel and check the entries, settings and Bot selection.

关闭计时并停用插件后，再备份或恢复整个数据目录。数据库仍打开时应使用 SQLite 在线备份。恢复前先移开现有目录，避免混用不同备份里的 SQLite 辅助文件。

### Bot history after an upgrade or profile restore / 升级或还原后核对事项历史

Orca's installation ID and canonical profile path identify the local item source across runtime restarts. The **Archived Items to Review** section keeps older history whose source could not be verified, or whose confirmed copies disagree. Its item intervals and links to personal records and weekly plans remain available. Bot **Sum** and **Union** counts use confirmed, compatible history.

After an Orca runtime restart, collection checks each saved cursor in batches, including items with the same version and cursor. Until verification succeeds, reports retain the previous confirmed observation cutoff.

If sync reports a missing or damaged `host-installation.json`, verify the intended Orca profile and restore its identity metadata from that profile's backup. If sync reports a saved cursor mismatch after an Orca data restore, keep a consistent ledger backup and verify that Orca is using the intended item database. Retry sync after restoring the matching data. To collect against an intentionally different history, retain the original ledger for reference and start with a separate ledger or Orca profile. Incremental verification covers the saved cursor and any subsequently retrieved events.

无法确认来源的旧事项、以及同源副本中不一致的历史会显示在「待核对的历史事项」。旧事项区间、个人记录和周计划仍可核对。Bot 的 Sum / Union 只使用来源已确认且历史相容的数据。Orca runtime 重启后，保存游标会分批核对，核对完成前保留上次已确认的观测截止。遇到来源身份或游标错误时，先保留一致性备份并核对 Orca 配置与事项库，再重试采集。

## Development / 开发与验证

From a fresh clone, install the locked development dependencies. Generate the Orca types with the desktop CLI before running TypeScript.

```bash
npm ci
orca plugin types . --json
npm run typecheck
npm test
orca plugin test . --json
orca plugin validate . --json
```

`orca plugin types` generates ignored files under `.orca/types/` for the installed Orca CLI version. `npm run verify:local` is an optional check against your running local Orca and reads its Bot data into an in-memory test ledger.

## License

[MIT](LICENSE)
