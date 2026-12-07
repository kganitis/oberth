# Contributing

Bug reports, fixes and new launchers are welcome. Changes that only suit your own setup belong in your copy, and [CUSTOMIZE.md](CUSTOMIZE.md) is the way to make them. Upstream takes changes that help most people who use Oberth:

- **Fixes**, especially to readiness, process handling and the private-format readers, with a test that fails without the fix.
- **New launchers, editors, forges and link sources** common enough to ship (a Rails or Go launcher, another editor), each with a test.
- **Better guidance** in the docs or `CUSTOMIZE.md`: if you or your agent got stuck or had to guess, say where.

For anything larger, open an issue first so we can agree on the shape before you build it.

## Working on it

```bash
git clone https://github.com/kganitis/oberth.git && cd oberth
npm install
npm test
npm run typecheck
npm run demo
```

`npm run demo` runs a separate Oberth on port 7790 over made-up projects, so you can try a change without touching an installed one. [AGENTS.md](AGENTS.md) maps the code and lists the rules, and [docs/architecture.md](docs/architecture.md) explains how the parts fit.

## Pull requests

1. `npm test` and `npm run typecheck` pass. CI runs both on macOS, and builds the menu bar app.
2. The change follows the rules in [AGENTS.md](AGENTS.md): nothing written into project folders, no commands or paths accepted from requests, erasable TypeScript, optional parts that hide when missing.
3. Docs that describe what you changed are updated with it (the list is in AGENTS.md).
4. A line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) says what changed for someone using Oberth, under Added, Changed, Fixed or Removed. Say so when it changes `config.json`, the CLI or the MCP tools.
5. Nothing personal in it: your paths, user name, project names. `bash scripts/scrub-check.sh` helps if you keep a word list.

Reviews are best effort. Small, focused pull requests with a clear reason get looked at first.

## Versions and releases

Oberth follows [semantic versioning](https://semver.org). Before 1.0, a minor version (0.10) may change `config.json`, the CLI or the MCP tools, and a patch version (0.9.1) only fixes. A release is cut from `main` with:

```bash
bash scripts/release.sh 0.9.1
```

It runs the checks, moves the Unreleased notes into the new version's section, bumps `package.json`, commits and tags. Pushing the tag (`git push origin main --follow-tags`) has CI test it again and publish the GitHub release with those notes. The one-line installer always fetches the newest tag, and the Homebrew tap moves to it within a day, after installing and testing it.
