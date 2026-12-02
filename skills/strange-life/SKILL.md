---
name: strange-life
description: >
  Read, summarize, and record personal pure time and local Orca Bot progress
  using the Strange Life (奇特的一生 / Lyubishchev Time Accounting) CLI. Use
  when the user asks to summarize or review their daily/weekly time report,
  check their active timer or today's progress, start/stop/switch a timer,
  confirm an interrupted timer, or backfill/log time entries (e.g. "总结今天日报",
  "本周时间复盘", "开始学习计时", "补录45分钟工作", "Strange Life").
license: MIT
---

# Strange Life · 奇特的一生

Operate the user's local Strange Life time ledger strictly via the `strange-life` CLI. Never read or mutate `ledger.sqlite` with raw SQL — the CLI enforces timer invariants, overlap checks, and syncs live with the Orca plugin panel and status bar.

## Commands

Run `strange-life` (or `node <plugin-dir>/bin/strange-life.mjs` if not on `PATH`):

- **Daily / Weekly report (for summaries & reviews)**
  - `strange-life report` (today's Markdown report; add `--sync` to refresh local Orca Bot items first, `--week` for weekly, `--day YYYY-MM-DD|yesterday`, `--lang zh|en`, `--save` to write to disk, `--json` for structured data)
- **Live status & categories**
  - `strange-life status --json`
  - `strange-life categories --json`
  - `strange-life entries [--day YYYY-MM-DD] [--week] [--json]`
- **Track time**
  - `strange-life start -c <category-id-or-name> [-n "note"] [--switch]`
  - `strange-life stop`
  - `strange-life log -c <category-id-or-name> (-d <minutes> | -s HH:MM -e HH:MM) [-n "note"] [--day YYYY-MM-DD]`
- **Resolve interrupted pending timer**
  - `strange-life confirm --end <HH:MM|now|trusted> [-n "note"]`
  - `strange-life discard`
- **Sync local Orca Bots**
  - `strange-life sync`

## Review Guidelines

When asked to summarize or review a daily/weekly report:
1. Run `strange-life report --sync` (or `strange-life report --week --sync` for weekly). If local Orca CLI is offline, fall back to `strange-life report`.
2. Analyze using the Lyubishchev Time Accounting method (*This Strange Life*): pure-time allocation by category, focus continuity vs. fragmentation, alignment with weekly budgets, and Bot collaboration leverage (keeping Bot durations strictly separate from personal pure time).
3. Close with 2–3 concrete, actionable adjustments for tomorrow or next week.
