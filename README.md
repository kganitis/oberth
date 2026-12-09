<p align="center"><img src="docs/logo/oberth-emblem.svg" alt="" width="120"><br><img src="docs/logo/oberth-lockup.svg#gh-light-mode-only" alt="Oberth, Dev Project Console" width="340"><img src="docs/logo/oberth-lockup-on-dark.svg#gh-dark-mode-only" alt="Oberth, Dev Project Console" width="340"></p>

<p align="center"><b>A local console for every project on your Mac.</b><br>
Start and stop dev servers, see what is running and what is waiting for you, and pick work back up where you left it.</p>

<p align="center">
<a href="https://github.com/kganitis/oberth/actions/workflows/ci.yml"><img src="https://github.com/kganitis/oberth/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
<a href="https://github.com/kganitis/oberth/releases"><img src="https://img.shields.io/github/v/release/kganitis/oberth?label=release" alt="Latest release"></a>
<img src="https://img.shields.io/badge/macOS-only-lightgrey" alt="macOS only">
<a href="LICENSE"><img src="https://img.shields.io/github/license/kganitis/oberth" alt="MIT license"></a>
</p>

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png"><img src="docs/screenshots/dashboard-light.png" alt="The Oberth dashboard: projects grouped by kind, two running, an ask from an agent under Needs you" width="900"></picture></p>

If you keep a folder full of side projects, you know the routine: which one was I on, how does this one start, which port did it take, what did I leave half done. Oberth answers that from one page on `127.0.0.1` and a menu bar item, and gives your coding agents the same view through a CLI and an MCP server.

## Install

With [Homebrew](https://brew.sh):

```bash
brew install kganitis/oberth/oberth && oberth setup
```

Or without it, if you have [Node.js](https://nodejs.org) 22.18 or newer:

```bash
curl -fsSL https://raw.githubusercontent.com/kganitis/oberth/main/scripts/get.sh | bash
```

Either way it needs macOS and the Xcode Command Line Tools (`xcode-select --install`) for the menu bar app. It asks which folder holds your projects, then starts Oberth at login and adds it to the menu bar. [docs/install.md](docs/install.md) covers updating, uninstalling and what goes where.

To look around first, `npm run demo` in a clone runs Oberth over made-up projects on port 7790 and touches nothing else.

## What it does

- **Finds your projects**, two levels deep: npm, pnpm, Yarn and Bun dev scripts, Hugo, `serve.py`, static sites, Electron apps, and libraries without a dev server. A `.oberth.json` covers anything else.
- **Runs them** in their own process groups, opens the page once it answers, shows the output in colour, counts errors, and recognises a server you started in a terminal instead of starting a second one.
- **Gives each a stable address**, `http://my-app.localhost:7700/`, whatever port the dev server took, with hot reload passing through.
- **Warns before a launch fails**: dependencies out of date with the lockfile, the wrong Node version, a missing tool or virtual environment, a port already taken. A running server that stops answering is marked as such.
- **Remembers what you wrote**: a description, status and next step per project, and a "Where was I?" card for paused work with your last prompt and what is uncommitted.
- **Collects what waits for you** in the Agenda: a Claude session blocked on a question or a permission, an ask an agent left, unpushed work, an issue from a stranger on a released project, a live site that went down.
- **Keeps a Logbook** of commits, launches and assistant sessions week by week, a notebook of Ideas, and a search over every project's code, docs and past sessions.

<table>
<tr>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/drawer-dark.png"><img src="docs/screenshots/drawer-light.png" alt="A project's drawer open beside the project list, on its Overview tab"></picture></td>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/logbook-dark.png"><img src="docs/screenshots/logbook-light.png" alt="The Logbook: a week in review, then the week's commits by day and by project"></picture></td>
</tr>
</table>

## With your coding agent

Claude Code sessions get Oberth's MCP server at install, so an agent can launch a project and read its output, check that Oberth runs a new project correctly, update its About, or leave you an ask. The same operations are on the command line: `oberth launch`, `oberth output`, `oberth search "words"`, and `oberth` alone lists the rest. Other MCP clients can add `scripts/mcp.ts`. [docs/agent-instructions.md](docs/agent-instructions.md) has a block for your agents' instruction file so they keep Oberth current.

The Claude features are optional. Without Claude Code, they stay hidden and everything else works.

## Make it yours

Settings live in one file, `~/Library/Application Support/oberth/config.json`: more project folders, folders to leave out, your editor and browser, ports, which parts are on ([docs/configuration.md](docs/configuration.md)). For deeper changes, such as a stack Oberth doesn't know or another assistant, clone the repository and have your coding agent follow [CUSTOMIZE.md](CUSTOMIZE.md), a guide written for agents.

## Documentation

| | |
|---|---|
| [docs/install.md](docs/install.md) | Installing, updating and uninstalling, and what to do when something doesn't start. |
| [docs/configuration.md](docs/configuration.md) | Every field of `config.json`, project ids, modules, the state folder. |
| [docs/integrating-projects.md](docs/integrating-projects.md) | How projects are detected, `.oberth.json`, the CLI and MCP tools. |
| [docs/architecture.md](docs/architecture.md) | How it works, part by part, and its security model. |
| [CUSTOMIZE.md](CUSTOMIZE.md) | Adapting Oberth with your coding agent: new stacks, editors, assistants. |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each release. |

## Status and support

Oberth is at 0.9: used every day, but `config.json`, the CLI and the MCP tools may still change in a minor version, and the changelog says when they do. When something doesn't work, `oberth doctor` says what and how to fix it, and `oberth report` opens a bug report filled in from it. Issues and pull requests are welcome ([CONTRIBUTING.md](CONTRIBUTING.md)) and answered on a best-effort basis; security reports go through [SECURITY.md](SECURITY.md).

The Claude integration reads the Claude desktop app's private files, which an app update can change. When that happens, those features show nothing until a patch release fixes the reader, and the rest keeps working.

It listens on `127.0.0.1` only, checks the Host header against DNS rebinding, requires a token for anything that acts or shows code, logs or sessions, and never writes inside your projects.

## License

[MIT](LICENSE). The wordmark is set in [Jost](https://fonts.google.com/specimen/Jost) (SIL Open Font License), interface icons come from [Tabler Icons](https://tabler.io/icons) (MIT), and the Claude mark from [Simple Icons](https://simpleicons.org) (CC0, a trademark of Anthropic).
