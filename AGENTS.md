# AGENTS.md

Guidance for coding agents working in this repository. People start with `README.md`; to set Oberth up for someone, follow `CUSTOMIZE.md`.

**Oberth** is a local console for every project on one Mac: a Node service with a dashboard on `127.0.0.1:7777`, a menu bar app, a command-line client and an MCP server. It finds projects in the folders `config.json` names, starts and stops their dev servers, and keeps what the person wrote about each one, what is waiting for them, their ideas and a history of their work. `docs/architecture.md` explains how; `docs/configuration.md` lists the settings.

## Commands

- `npm test` runs every test (`node --test 'tests/**/*.test.ts'`). One file or test: `node --test --test-name-pattern="<name>" tests/<file>.test.ts`.
- `npm run typecheck` runs `tsc --noEmit`. There is no build step: Node 22.18+ runs the `.ts` files through type stripping.
- `npm start` runs the service in the foreground. An installed copy holds the port; stop it first (`launchctl bootout gui/$UID/local.oberth`) or use `OBERTH_STATE_DIR` with other ports.
- `npm run demo` runs a separate Oberth on port 7790 over made-up projects, with its own state folder. Use it to try changes and take screenshots without touching anyone's real projects.
- `npm run screenshots` retakes the README's screenshots (`docs/screenshots/*-light.png` and `*-dark.png`) from a fresh demo of its own on port 7791, in headless Chrome at 1280×860 and 2×. `--week this` puts the Logbook on this week instead of the last full one.
- `bash scripts/install.sh` installs or reinstalls the launchd agent (`local.oberth`), the menu bar app (`~/Applications/Oberth.app`, bundle id `local.oberth.menu`), the `oberth` command in `~/.local/bin` and the MCP registration for Claude Code. `bash scripts/uninstall.sh` removes them and keeps the state.
- Homebrew: the formula is in the separate tap repository `homebrew-oberth`. It runs the service with `brew services` and gives a command that sets `OBERTH_BREW`, `OBERTH_HOME`, `OBERTH_NODE_BIN` and `OBERTH_SERVICE_LOG`; `oberth setup` then runs `install.sh --brew` (no launchd agent of its own, no `~/.local/bin` command). The tap moves to each new release by itself within a day.
- `scripts/get.sh` is the one-line installer people run with curl: it puts the latest release tag in `~/.oberth`, writes a first `config.json`, then runs `install.sh`. `docs/install.md` documents it.
- `bash scripts/release.sh X.Y.Z` cuts a release: checks, moves CHANGELOG's Unreleased notes into the version, bumps `package.json`, commits and tags. Pushing the tag publishes the GitHub release (`.github/workflows/release.yml`).
- After changes: under `service/`, restart with `launchctl kickstart -k gui/$UID/local.oberth`; in `dashboard/`, reload the page (files are served from disk); in `menubar/`, run `install.sh` (or `bash menubar/build.sh` to build only).
- `oberth <command>` (or `node scripts/oberth.ts <command>`) is the CLI (`list`, `show`, `check`, `about`, `settings`, `ask`, `asks`, `done`, `idea`, `ideas`, `agenda`, `search`, `recap`, `launch`, `stop`, `output`, `forget`, `setup`, `doctor`, `report`, `--version`); `scripts/mcp.ts` is the same as MCP tools.
- `bash scripts/scrub-check.sh [folder]` looks for personal details (a private word list in the state folder, the home path, git's name and email, email addresses) before anything is published.
- Logs: `~/Library/Logs/oberth/service.log` and `<project id>.log`. State: `~/Library/Application Support/oberth/`.

## Map

| Area | Files |
|---|---|
| Wiring and config | `service/main.ts` (the only place real dependencies are built), `service/config.ts` |
| Projects | `service/discover.ts` (roots, two levels deep), `service/launchers.ts` (one module per stack), `service/commands.ts` (run plans) |
| Running | `service/runner.ts`, `service/readiness.ts`, `service/ports.ts`, `service/conflicts.ts`, `service/preflight.ts`, `service/scripts.ts` |
| HTTP | `service/server.ts` (API and pages), `service/auth.ts` (Host, Origin, token), `service/proxy.ts` (stable addresses) |
| What it remembers | `service/about.ts`, `service/agenda.ts`, `service/activity.ts`, `service/logbook.ts`, `service/week.ts`, `service/review.ts`, `service/recall.ts` (search), `service/searchindex.ts` (its index), `service/ideas.ts`, `service/outside.ts`, `service/recap.ts`, `service/forget.ts` (Forget: all of it, for one project) |
| Checking itself | `service/doctor.ts` (`oberth doctor`, Settings' Health, the bug-report link) |
| Outside itself | `service/effects.ts`, `service/editors.ts`, `service/assistant.ts`, `service/claudesessions.ts`, `service/pricing.ts` |
| Facts and links | `service/facts.ts`, `service/live.ts`, `service/links.ts`, `service/gitinfo.ts`, `service/icons.ts` |
| Pages | `dashboard/app.js` (projects, Where you left off, the Now column, drawer, launch control, Agenda, Sessions, Out in the world, Settings, notices, peek, What's new), `dashboard/sidebar.js` (the sidebar's footer, the shortcuts sheet, the go-to keys), `dashboard/ideas.js`, `dashboard/logbook.js`, `dashboard/sidebar.html` (every page's sidebar), `dashboard/style.css` |
| Menu bar | `menubar/Oberth.swift` (single file, AppKit), `menubar/build.sh` |
| Clients | `scripts/client.ts` (every operation once), `scripts/oberth.ts` (CLI), `scripts/mcp.ts` + `scripts/mcpserver.ts` (MCP, no SDK) |
| Tests | `tests/*.test.ts`; `createApp(deps)` with fakes in `tests/server.test.ts` |

## Rules

- **Never write inside a project folder.** The only exceptions are the install step and a project's own tools when it is launched, and a started idea's new folder (created empty, then `git init`, after the person confirms). Git calls use `--no-optional-locks`.
- **The API never accepts a command, a path or a pid it didn't hand out.** Buttons send back keys from the current list; scripts run by name from the project's own `package.json`. Keep it that way in any new route.
- **Security**: every request must carry an own Host header; every POST and every route returning code, logs, prompts or session titles needs the token and an own or absent Origin. Routes without the token (`/api/projects`, `/api/activity`) leave session text out.
- **TypeScript is erasable only**: no enums, namespaces or parameter properties; imports use `.ts` extensions.
- **Spawned processes** get `BROWSER=/usr/bin/true`, `PYTHONUNBUFFERED=1` and `FORCE_COLOR=1` (`commands.ts`). Logs therefore have ANSI codes: strip them (`ansi.ts`) before parsing.
- **Private formats.** `claudesessions.ts`, `logbook.ts` and `agenda.ts` read the Claude desktop app's session files and Claude Code's transcripts. Anything unexpected must give nothing, never a crash or a wrong item; the Agenda's `health` reports what couldn't be read.
- **Optional parts stay optional.** The assistant's parts and the modules can each be absent. A feature whose part is missing hides; it never shows empty or errors. New features that read the assistant go through `Assistant` (`assistant.ts`), not `claudesessions.ts` directly.
- **Dashboard colours have one meaning each**: orange is Needs you only; green is live (running, up, passed, Released); blue is actions, selection and Oberth at work; red is failed; grey for facts that need nothing; muted yellow for uncommitted changes. Gold is the signature, in exactly two places: the keyboard focus ring and the hairline under a page title. Text pairs meet 4.5:1 contrast.
- **Dashboard shape** (chosen 2026-12-06 from mockups): the Projects page is a title row, then *Where you left off* (the three projects worked on last, the latest large, with its last commit and Next), then one sheet of every project grouped by Kind, Status or Date, beside a **Now** column (Needs you, Running, Worth a look, Coming back). Rows keep their icon slots. The drawer is a docked panel (Overview, Output, Git, Scripts, Settings; ↑ ↓ step through projects). The launch control is one control that changes in place: blue while installing or starting (a bar along its foot, one segment per step, and the row's second line shows the newest output line), green with the address and Stop, red with Retry, grey while stopping. Status shows as the logo's O in five states beside its word. The sidebar runs Projects, Agenda, Sessions, then after a gap Ideas, Logbook, Out in the world, with Settings alone at the foot above a status footer (what the running servers use, the last clean backup, and the version, which is the link to About; `sidebar.js`, also on the Logbook). The Now column says when a source can't be read rather than looking calm, and offers to stop a server unused for hours. Notices come one at a time at the foot, with Undo where it can be undone, and the launch notice changes in place. Keyboard: ⌘K (with a project open, just its actions; ↵ ⌘↵ ⌥↵ for the first three), Space to peek, G then a letter to change page, L and E on an open project, ? for the list. Titles are set in Jost, bundled in `dashboard/fonts/` (it has no Greek, so body text stays in the system face); radius by size: 6px controls, 7px icon tiles, 10px sheets. Motion shows state only: the sweep on a starting launch, the lamp's small pop, and a slow breathing on things at work (a starting lamp, the Output tab's dot, a session working, spinners); everything that loops stops under reduced motion. Monospace is for machine strings only (hashes, paths, commands, log lines), never commit subjects, titles or messages.
- **Dashboard wording**: no bare counts beside labels (a dot, or the number in words in a sentence or tooltip); no "·"-joined fact strings (one fact per part, or a sentence); times read as words for three days, then as a date, with the exact time on hover (`ago`, `timeHtml` in `app.js`). The green lamp shows only while a project runs.
- **Menu bar**: it never blocks on the network (draws from the last data, refreshes in the background). An ⌥ or ⇧ alternate item must directly follow the item it replaces. A running project that serves a page opens it with one click; its ⌥ alternate carries the submenu of actions.
- **Docs move with the code.** When discovery rules, `.oberth.json` fields, `config.json` fields, About fields or the CLI and MCP tools change, update `docs/integrating-projects.md`, `docs/configuration.md`, `CUSTOMIZE.md`, the MCP server's instructions (`scripts/mcpserver.ts`) and `docs/agent-instructions.md` with it.
- **Changelog.** Every change someone using Oberth would notice gets a line under `## [Unreleased]` in `CHANGELOG.md` (Added, Changed, Fixed, Removed), saying so when it changes `config.json`, the CLI or the MCP tools. Before 1.0 such changes need a minor version; fixes go out as a patch.
- **Tests**: add one next to each change. If a runner test fails mid-way, leftover fake servers can keep `node --test` alive: `pkill -9 -f fake-server.ts`. Compare `lsof` paths with `realpathSync`, since temp folders live under `/private/var`.
