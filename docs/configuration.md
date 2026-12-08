# Configuration

Oberth reads one file, `config.json`, from its state folder when the service starts, and again whenever the file changes:

```
~/Library/Application Support/oberth/config.json
```

Every field is optional, and a missing file means every default, so a fresh clone runs as is. Changes to `projects`, `exclude`, `browser` and `editor` apply as soon as the file is saved, and open dashboard pages reload to show them. The other fields decide which parts run and where they listen, so they wait for a restart (`launchctl kickstart -k gui/$UID/local.oberth`, or stop and start `npm start`); until then the dashboard's banner says which ones changed. A file saved while it isn't valid JSON changes nothing: Oberth keeps the last good settings and the banner says so. A field with a wrong value is reported where the service writes its messages (`~/Library/Logs/oberth/service.log` for the installed service, the terminal for `npm start`) and in a banner on the dashboard, and left at its default; the rest of the file still applies.

A project's `name`, `liveUrl` and `openPort` can also be changed in the dashboard (the drawer's Settings tab, Edit), with `oberth settings`, or by an agent with the MCP tool `set_settings`. Each changes only the fields it is given, so two of them at once don't undo each other, and leaves the rest of the file as it was. When `config.json` is a link (to a copy kept with your dotfiles, say), the file it points to is written and the link stays; the file keeps its permissions.

`config.example.json` in the repository is a filled-in example to copy from.

## Fields

| Field | Default | What it does |
|---|---|---|
| `roots` | `["~/Dev"]` | The folders Oberth looks in for projects, each two levels deep. A string, or `{ "path": "...", "label": "..." }`. |
| `exclude` | `[]` | Folders left out: a name matches a folder at the top of any root; a path (`~/...` or absolute) matches that folder anywhere. A project's **Forget** (its Settings tab, or ⌘K) adds its folder here as a path; take the line out to list it again, as new. |
| `projects` | `{}` | Per project id: `name` (shown instead of the folder's), `liveUrl` (where it is deployed), `openPort` (open its dev server's own port, not the stable address). |
| `browser` | `"Safari"` | The app pages open in, by name as `open -a` takes it (`"Google Chrome"`, `"Arc"`, `"Firefox"`), or `"default"` for the system's default browser. |
| `editor` | `"vscode"` | The editor for "Open in …" and for search hits: `vscode`, `cursor`, `windsurf`, `zed`, `sublime`, or `finder` for none. Add others in `service/editors.ts`. |
| `assistant` | `"claude"` | `"claude"` for Claude Code through the Claude desktop app, or `"none"`. Add others in `service/assistant.ts`. |
| `modules` | all on but `backup` | Turn parts of Oberth off: `agenda`, `logbook`, `recall`, `ideas`, `outside`, `proxy`, `backup`. |
| `backup` | `{ "log": "~/Library/Logs/backup.log" }` | The log the `backup` module reads (see below). |
| `mcp` | `"full"` | `"read-only"` leaves out every MCP tool that changes something (`launch`, `stop`, `check`, `set_about`, `set_settings`, `ask`, `close_ask`, `idea`, `forget`), so agent sessions can read Oberth but not change it. See below. |
| `self` | `true` | Whether Oberth itself counts: listed as a project when its folder lies in a root (Launch runs the demo on port 7790), and its work in the Logbook, search and Ideas. |
| `port` | `7777` | The dashboard and API, on `127.0.0.1` only. |
| `proxyPort` | `7700` | The stable addresses, `http://<name>.localhost:<proxyPort>/`. |

## Read-only MCP tools

With `"mcp": "read-only"`, every session's Oberth tools can only read: projects, a project, the Agenda, asks, ideas, search, recap and a dev server's output. The tools that change something are left out of the list, a call to one by name gets a refusal, and the session is told to say what should change to you instead. The MCP server reads this when it starts, so it applies to sessions started after the change.

To make only one agent's tools read-only, leave the field alone and register a second server for that agent with `--read-only` after the script's path, for example `claude mcp add oberth-readonly -- node <oberth>/scripts/mcp.ts --read-only` in that agent's own scope. The flag can only take tools away: with it, the field doesn't matter.

This limits the tools, not what a process on your Mac can do. The CLI and the HTTP API, with the token from the state folder, still change things, so an agent that can run shell commands as you can still reach them.

## Roots and project ids

A project's id is its path inside its root with `/` turned into `__`: `games/arcade` becomes `games__arcade`. Ids key everything Oberth stores (About, settings, the Logbook, ideas, asks), so they must stay put.

The first root's projects keep their bare path. Every other root puts its label in front: a folder `api` in a root labelled `clients` is `clients__api`. That way adding a second root never renames the projects of the first. A label defaults to the folder's name, lower case; give one yourself when two roots share a name. A root inside another root is listed under its own label only.

Two levels deep means `<root>/x` and `<root>/group/x`. A top-level folder that isn't a project itself is a group, and its folders are tried in turn. Anything deeper isn't looked at.

## Modules

| Module | What turning it off removes |
|---|---|
| `agenda` | The Agenda view, the sidebar count, the menu bar's Needs you rows and notifications. |
| `logbook` | The Logbook page, the weekly review, and the recording of commits and sessions (launches still show in today's strip). |
| `recall` | Search across code, docs, Abouts and sessions (⌘K still finds projects and actions). |
| `ideas` | The Ideas view and every way to file one. |
| `outside` | The background checks of released projects on GitHub, PyPI and their live sites. |
| `proxy` | The stable addresses: pages open on their dev server's own port. |
| `backup` | An Agenda item when a backup script's log shows a failed run. Off by default: it needs a script of your own that writes the log in the expected format (`service/backupstatus.ts` describes it). |

## Other files in the state folder

Oberth keeps everything it knows in the same folder. You don't edit these by hand, but they are plain JSON and safe to back up or move to another Mac, except `search.db`, which is a cache.

| File | What |
|---|---|
| `token` | The secret the dashboard, CLI and menu bar send with each request. Created on first start; owner-only permissions. |
| `about.json` | Each project's description, status, Released mark and Next (stored as `notes`). |
| `settings.json` | Hidden and pinned projects, last launches. |
| `agenda.json` | Asks and what was put off with Later. |
| `ideas.json` | The Ideas notebook. |
| `activity/<day>.jsonl` | The Logbook: one file per day of launches, commits and sessions. |
| `logbook.json`, `outside.json`, `review.json`, `scripts.json` | Bookkeeping for the Logbook, the outside checks, the weekly review and script results. |
| `icons/<id>.svg` | Your own project icons. One here is used instead of the project's favicon. |
| `search.db` (and `-wal`, `-shm`) | The search index: what was said in assistant sessions and the projects' docs. A cache, rebuilt in the background if deleted; leave it out of backups. It holds the text of every session, so it keeps the folder's permissions. |

## A second Oberth beside the installed one

`OBERTH_STATE_DIR` moves the state folder, and with it `config.json`, the token and the projects' logs (into `logs/` inside it); the service's own messages go to wherever you started it. Give that config other ports and you can run a second Oberth next to the installed one without either noticing:

```bash
mkdir -p ~/oberth-test && echo '{ "roots": ["~/code"], "port": 7795, "proxyPort": 7805 }' > ~/oberth-test/config.json
OBERTH_STATE_DIR=~/oberth-test npm start
```

`npm run demo` does the same with a folder of made-up projects, on 7790 and 7800. The installed service and the menu bar app always use the default state folder.
