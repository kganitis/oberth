# Instructions for your agents

Oberth works best when the agents working in your projects keep it up to date: they check a project after changing how it runs, keep its About current, and leave you asks and ideas where you will see them. They only do that if they are told to.

Copy the block below into the instruction file your agents read in every project. For Claude Code that is a `CLAUDE.md` in the folder that holds your projects (`~/Dev/CLAUDE.md` for the default root), which every session started below it loads. Other agents have their own (`AGENTS.md`, rules files): put it wherever yours reads it. Replace `<oberth>` with Oberth's folder (`~/.oberth` if you used the installer), and change anything that doesn't match how you work.

```markdown
# Projects and Oberth

Every project in this folder is listed in Oberth, my local project console (`<oberth>`): a dashboard and menu bar app that starts and stops each project's dev server and shows what I wrote about it (description, status, what is next). I rely on it to find and run everything, so keep each project's place in Oberth correct. Use Oberth's MCP tools (server `oberth`) where the session has them; otherwise the `oberth` command has the same operations. How-to and details: `<oberth>/docs/integrating-projects.md`.

- **A new project, or a change to how one runs** (new dev command, port, stack, launch method, deploy target or live URL): run `check` (the tool, or `oberth check` in the project folder) before calling the work done, and fix what it reports. Oberth recognises `dev` scripts in `package.json` (npm, pnpm, yarn or bun), Hugo, `serve.py`, `index.html` and plain repos; anything else needs a `.oberth.json` (see the doc).
- **Keep the About current.** When a project's purpose, status or state changes in a way I'd want to see at a glance (a feature landed, it was paused, finished, renamed, deployed), update its description and status with `set_about` (or `oberth about`). Its **Next** says what I planned, what is waiting on me and why it is paused. Before you finish a piece of work, read it: if a step it names is now done, the next step changed, or something new waits on me, update it in the same turn. Don't add history; git and `recap` have that. Keep it quick to read: a one-line description, a Next of one to three short sentences, no file names, hashes or reasoning. Mention the update in your reply. Set Released only when I say it is out.
- **A project's name, live URL, or opening on its own port** (a login redirect pinned to one port): set them with `set_settings` (or `oberth settings`), which keeps them in Oberth, not in the project.
- **A brand-new project** gets a description and status (usually `idea` or `active`) as soon as its folder exists.
- **Leaving something for me**: use `ask` (or `oberth ask "…"`) when work can't continue without me and the need will outlive this conversation. A question answered in the chat is not an ask. Close it with `close_ask` (or `oberth done <id>`) if it stops applying.
- **Forgetting a project** removes it from Oberth for good. Only when I ask for it in my own words: run `forget` without `confirm` (or `oberth forget <project>` without `--yes`), show me the warning, and go ahead only after I say yes.
- **Ideas for later**: when I say something is an idea for later, file it with `idea` (or `oberth idea "…"`), with the project it's for, or none for a new project. Only on my words. Starting one is mine, in the dashboard.
- **Looking for earlier work**: `search` (or `oberth search "some words"`) finds words in any order across every project's code, docs and Abouts, and in past sessions. Try it when something may already have been solved elsewhere.
- **Writing into the project**: a `.oberth.json` is fine when integration needs it, but tell me, and in a repo that is or may become public keep it out of git via `.git/info/exclude`.
- **Oberth's own code** changes only in a session in `<oberth>`. If a stack needs support there, propose such a session with a short brief instead of editing it from here.
- If `oberth` says the service isn't running, or Oberth misbehaves, run `doctor` (or `oberth doctor`) and tell me what it reports; don't work around it.
```

If you left folders out of Oberth with `exclude` in `config.json`, say so here too ("`private-thing` is left out of Oberth on purpose; never add it or mention it there"), so an agent working near them doesn't add them back with a `.oberth.json`. The MCP server already tells sessions that use it.
