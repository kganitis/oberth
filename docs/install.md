# Installing Oberth

## Requirements

- macOS (Apple silicon or Intel).
- [Node.js](https://nodejs.org) 22.18 or newer, from nodejs.org, Homebrew or nvm (Homebrew installs it for you with the formula). Oberth runs its TypeScript directly, so there is no build step.
- The Xcode Command Line Tools, for git and for building the menu bar app: `xcode-select --install`.
- Optional: [ripgrep](https://github.com/BurntSushi/ripgrep) (`brew install ripgrep`) for search across projects, the [GitHub CLI](https://cli.github.com) signed in for stars and issues on released projects, and Claude Code with the Claude desktop app for the assistant features.

## Install with Homebrew

```bash
brew install kganitis/oberth/oberth
oberth setup
```

`oberth setup` asks which folder holds your projects, builds the menu bar app into `~/Applications` with a login item, registers the MCP server with Claude Code if you have it, and starts Oberth with `brew services`. If Oberth was installed before with the one-line installer, setup removes that copy's launch agent and `~/.local/bin/oberth` so the two don't fight over the port; delete `~/.oberth` afterwards.

To update, run `brew upgrade oberth`, then `oberth setup` again to rebuild the menu bar app. To uninstall:

```bash
brew services stop oberth
bash "$(brew --prefix oberth)/libexec/scripts/uninstall.sh"
brew uninstall oberth
```

With Homebrew, Oberth's code is in `$(brew --prefix oberth)/libexec`, the service's log is `$(brew --prefix)/var/log/oberth.log`, and the state folder is the same as below.

## Install with the one-line installer

```bash
curl -fsSL https://raw.githubusercontent.com/kganitis/oberth/main/scripts/get.sh | bash
```

The installer checks the requirements, downloads the latest release, asks which folder holds your projects (it suggests `~/Dev`, `~/Developer`, `~/Projects` or `~/Code` if you have one), and installs. The dashboard is then on <http://127.0.0.1:7777/>, and the Oberth item in the menu bar opens it. macOS asks once whether the menu bar app may send notifications.

To skip the question or choose a release, set these before `bash`:

| Variable | Default | |
|---|---|---|
| `OBERTH_ROOT` | asked | Your projects folder. |
| `OBERTH_VERSION` | the latest | A release to install, such as `0.9.0`. |
| `OBERTH_DIR` | `~/.oberth` | Where Oberth's code goes. |

```bash
curl -fsSL https://raw.githubusercontent.com/kganitis/oberth/main/scripts/get.sh | OBERTH_ROOT=~/code bash
```

## What it writes

Oberth never writes inside your projects. The one-line installer writes:

| Where | What |
|---|---|
| `~/.oberth/` | Oberth's code, a git checkout of the release. |
| `~/Library/Application Support/oberth/` | The state folder: `config.json`, what you wrote about each project, the Logbook, Ideas, the API token. Only `config.json` is meant to be edited by hand. |
| `~/Library/LaunchAgents/local.oberth.plist` | Starts the service at login and restarts it if it stops. |
| `~/Applications/Oberth.app` | The menu bar app, built on your Mac, plus a login item. |
| `~/.local/bin/oberth` | The `oberth` command. Add `~/.local/bin` to your `PATH` if it isn't there. An existing `oberth` that isn't Oberth's is left alone. |
| Claude Code's user settings | The `oberth` MCP server, when Claude Code is installed. |
| `~/Library/Logs/oberth/` | The service's log, and one log per project it runs. |

## Update

Run the install command again. It moves `~/.oberth` to the latest release, keeps your state folder, and reinstalls. If you have changed files in `~/.oberth`, it stops and says so: commit or stash them first, or update that checkout with git yourself. What changed is in the [changelog](../CHANGELOG.md), and `oberth --version` says which version you have.

## Uninstall

```bash
bash ~/.oberth/scripts/uninstall.sh
```

This removes the launch agent, the menu bar app and its login item, the `oberth` command and the MCP registration, and keeps your state folder and logs, so a later install picks up where you were. To remove everything, delete those and the code too:

```bash
rm -rf ~/.oberth ~/Library/Application\ Support/oberth ~/Library/Logs/oberth
```

## Install from a clone

To change Oberth's code, work in a clone instead. `scripts/install.sh` installs whatever checkout it runs from, and running it again after a change reinstalls:

```bash
git clone https://github.com/kganitis/oberth.git && cd oberth
npm install
npm run demo
bash scripts/install.sh
```

`npm run demo` runs Oberth over made-up projects on port 7790 before you install anything. Without a `config.json`, Oberth looks for projects in `~/Dev`; [configuration.md](configuration.md) has the other settings, and [CUSTOMIZE.md](../CUSTOMIZE.md) walks a coding agent through adapting it.

## When something doesn't work

Start with:

```bash
oberth doctor
```

It checks the service and its launch agent, the Node it runs on, `config.json`, the menu bar app, the `oberth` command, the MCP registration, the Claude sources, the search index and the end of the service log, and gives a fix for each problem. It works while the service is down. The dashboard shows the same under Settings, in Health.

If a fix doesn't help, `oberth report` (or Report a problem in Health) opens a GitHub issue filled in with that report and the end of the service log, with your home folder, user name and email addresses taken out. Nothing is sent until you read it and submit it.

**The dashboard doesn't load.** Check that the service runs and read its log:

```bash
launchctl print gui/$UID/local.oberth | grep state
```

```bash
tail -50 ~/Library/Logs/oberth/service.log
```

`launchctl kickstart -k gui/$UID/local.oberth` restarts it. Mistakes in `config.json` are listed in the log and in a banner on the dashboard, and each field with one falls back to its default.

**Port 7777 or 7700 is taken.** Set `port` or `proxyPort` in `config.json`, then run the install command again so the menu bar app and the launch agent use the new port.

**"Node.js 22.18 or newer is needed".** Oberth looks for `node` on your `PATH`, in nvm's newest version, then in `/opt/homebrew/bin` and `/usr/local/bin`. Install a newer Node in one of those, then install again. After switching Node versions with nvm, install again so the launch agent uses the new one.

**A project is missing or launches the wrong way.** Run `oberth check` in the project's folder: it says how Oberth sees the project and what to fix. Projects are found two levels deep under each root; [integrating-projects.md](integrating-projects.md) lists what is detected and how a `.oberth.json` covers the rest.

**No menu bar item.** Open `~/Applications/Oberth.app`. If it isn't there, the build failed: check `xcode-select -p`, then install again and read the output. The dashboard works without it.

**The Claude features show nothing.** They read the Claude desktop app's private files, which an app update can change. The Agenda says when a source couldn't be read. `oberth doctor` says which. Update to the latest Oberth; if that doesn't fix it, run `oberth report` and add your Claude app version.
