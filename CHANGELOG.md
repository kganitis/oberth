# Changelog

Notable changes to Oberth. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org): before 1.0, a minor version (0.10) may change `config.json`, the CLI or the MCP tools, and a patch (0.9.1) only fixes.

## [Unreleased]

## [0.11.0] - 2026-12-15

### Added

- Drop an idea from a project's Overview tab, with Undo. Dropped ideas can still be restored from Ideas.
- Forget a project (its Settings tab, or ⌘K): Oberth stops it and removes everything it keeps about it (About, asks, ideas, history, logs, its config.json entry), and adds its folder to `exclude` in config.json. The folder itself is not touched. It can't be undone, so the dashboard says what will go first. The CLI has it as `oberth forget <project>`, which asks you to type the project's id (or takes `--yes`), and agents have the `forget` MCP tool, which shows the warning and removes nothing until it is called again with `confirm`.

### Changed

- The small Oberth mark (the tab icon, the folded sidebar, Oberth's ideas) is drawn in the text colour of the theme, near-black in light and near-white in dark, instead of one mid grey that was faint in both.
- The sidebar's footer shows the dev servers' memory as a readout ("Memory 155 MB"). Clicking it lists each running server with its port, process group, processes, CPU, memory and uptime; a project's name there opens it.

### Fixed

- The menu bar no longer says "Oberth service not running" when the service is only slow, as on a very busy Mac. It says "Oberth is slow to answer" and keeps showing the last projects and Needs you items until the service answers again.
- `oberth doctor` (and Health, and the `doctor` MCP tool) says it couldn't check the MCP server when Claude Code takes too long to answer, instead of saying it isn't registered and pointing to the installer.
- `oberth doctor` says the service is slow to answer, as a warning, when its check of the service runs out of time, instead of reporting it as down.
- `oberth doctor` and `oberth report` (and the `doctor` MCP tool) no longer hang when the service is stuck: after 15 seconds without its report they run the checks themselves, leaving out what only the service knows (the Claude sources, the search index, outside checks).
- A launch no longer fails with "not ready after 60s" while the server is still printing, such as a `docker compose up --build` pulling images or building. It now fails after a minute without new output, or after 10 minutes in all. `oberth launch`, `oberth check` and the MCP tools wait the same way, instead of a fixed 3 minutes.
- Project icons that change colour with the theme (an SVG with a dark-mode style, Oberth's own mark among them) showed their light colours on a dark page in Safari, leaving Oberth's mark as a bare green dot. The dashboard now asks for each icon in its current theme and swaps them when the theme changes.

## [0.10.0] - 2026-12-07

### Added

- `oberth doctor` checks Oberth itself (the service, its launch agent and Node, `config.json`, the menu bar app, the `oberth` command, the MCP registration, the Claude sources, the search index and the service log) and gives a fix for each problem. It works while the service is down. The dashboard shows the same under Settings, in Health, and agents get it as the `doctor` MCP tool.
- A Homebrew tap: `brew install kganitis/oberth/oberth`, then `oberth setup` builds the menu bar app, registers the MCP server and starts Oberth with `brew services`. The tap follows each release by itself.
- `oberth report`, and Report a problem in Health, open a GitHub bug report filled in from doctor and the end of the service log, with your home folder, user name and emails taken out, for you to read and submit.

## [0.9.0] - 2026-12-07

The first release.

### Added

- A one-line installer that installs the latest release, or updates to it, and asks for your projects folder the first time.
- The `oberth` command on your PATH, with `oberth --version`.
- Project discovery two levels deep for npm, pnpm, Yarn and Bun dev scripts, Hugo, `serve.py`, static sites, Electron and libraries, with `.oberth.json` for anything else.
- Launch, stop and output for each dev server, with a stable address per project (`http://<name>.localhost:7700/`), pre-flight warnings before a launch fails, and a "Not responding" mark when a running server stops answering.
- The previous run's log, kept through a relaunch.
- An About per project (description, status, Next, Released) and a "Where was I?" card for paused work.
- The Agenda: what waits for you, from Claude sessions, asks from agents, git, released projects and an optional backup log.
- The Logbook, a weekly review, Ideas, and a search index over code, docs, Abouts and past sessions.
- A menu bar app, a CLI and an MCP server, with a read-only mode for the MCP tools.
- Support for Intel Macs and for Node.js from nodejs.org, Homebrew or nvm.

[Unreleased]: https://github.com/kganitis/oberth/compare/v0.11.0...HEAD
[0.11.0]: https://github.com/kganitis/oberth/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/kganitis/oberth/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/kganitis/oberth/releases/tag/v0.9.0
