#!/bin/bash
# Installs Oberth on this Mac: a launchd agent that runs the service at login, the menu bar app in ~/Applications
# as a login item, the oberth command in ~/.local/bin, and (when Claude Code is installed) the MCP server for every
# Claude Code session.
# Safe to run again after changes. Undo with scripts/uninstall.sh. Settings live in config.json in the state folder.
#   OBERTH_LABEL   the launchd label (default local.oberth), if you'd rather use your own reverse-DNS name
# With --brew (what `oberth setup` runs for a Homebrew install), Homebrew runs the service and provides the command:
# this asks for the projects folder the first time, removes an Oberth agent installed another way, builds the menu bar
# app, registers the MCP server and starts the service with brew services.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
BREW=""; [ "${1:-}" = "--brew" ] && BREW=1
# Homebrew's stable path to this folder (opt/oberth/libexec), so what is registered survives an upgrade
[ -n "$BREW" ] && [ -n "${OBERTH_HOME:-}" ] && REPO="$OBERTH_HOME"
LABEL="${OBERTH_LABEL:-local.oberth}"
[ -n "$BREW" ] && LABEL="homebrew.mxcl.oberth"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOGS="$HOME/Library/Logs/oberth"
STATE="${OBERTH_STATE_DIR:-$HOME/Library/Application Support/oberth}"

[ "$(uname)" = "Darwin" ] || { echo "Oberth runs on macOS only." >&2; exit 1; }
# the Node that runs Oberth: Homebrew's for a Homebrew install (OBERTH_NODE_BIN, set by the formula), else nvm's or a system one
NODE_BIN="${OBERTH_NODE_BIN:-}"
[ -n "$NODE_BIN" ] || NODE_BIN="$(cd "$REPO" && node --input-type=module -e "import('./service/config.ts').then(m => console.log(m.resolveNodeBin()))" 2>/dev/null)" || {
  echo "Node.js 22.18 or newer is needed (it runs the TypeScript directly). Install it with nvm or Homebrew, then run this again." >&2; exit 1; }
"$NODE_BIN/node" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' || {
  echo "Node.js 22.18 or newer is needed; $("$NODE_BIN/node" --version) was found in $NODE_BIN." >&2; exit 1; }
PATH_ENV="$(cd "$REPO" && "$NODE_BIN/node" --input-type=module -e "import('./service/config.ts').then(m => console.log(m.basePath(m.resolveNodeBin())))")"
PORT="$(cd "$REPO" && "$NODE_BIN/node" --input-type=module -e "import('./service/config.ts').then(m => { for (const p of m.config.problems) console.error('config: ' + p); console.log(m.config.port) })")"
[ -d "$REPO/node_modules" ] || (cd "$REPO" && PATH="$NODE_BIN:$PATH" npm install --omit=dev --no-audit --no-fund >/dev/null)

mkdir -p "$LOGS" "$HOME/Library/LaunchAgents" "$HOME/Applications"

# the first time, where the projects are (a terminal only; otherwise the default, ~/Dev)
if [ -n "$BREW" ] && [ ! -f "$STATE/config.json" ] && { : </dev/tty; } 2>/dev/null; then
  GUESS="$HOME/Dev"
  for d in Dev Developer Projects projects Code code src; do [ -d "$HOME/$d" ] && { GUESS="$HOME/$d"; break; }; done
  printf 'Which folder holds your projects? [%s] ' "${GUESS/#$HOME/~}" >/dev/tty
  read -r ROOT </dev/tty || true
  ROOT="${ROOT:-$GUESS}"; ROOT="${ROOT/#\~/$HOME}"
  if [ -d "$ROOT" ]; then
    mkdir -p "$STATE"
    "$NODE_BIN/node" -e '
      const [file, root, home] = process.argv.slice(1);
      const shown = root.startsWith(home + "/") ? "~" + root.slice(home.length) : root;
      require("fs").writeFileSync(file, JSON.stringify({ roots: [{ path: shown, label: "dev" }] }, null, 2) + "\n");
    ' "$STATE/config.json" "$(cd "$ROOT" && pwd)" "$HOME"
    echo "wrote $STATE/config.json"
  else
    echo "$ROOT isn't a folder; using the default, ~/Dev (set \"roots\" in $STATE/config.json)"
  fi
fi

if [ -n "$BREW" ]; then
  # an Oberth agent installed another way (the one-line installer, a clone) would fight this one for the port
  for old in "$HOME"/Library/LaunchAgents/*.plist; do
    [ -f "$old" ] && [ "$old" != "$PLIST" ] || continue
    if grep -q "/service/main.ts</string>" "$old" 2>/dev/null && grep -q "oberth" "$old" 2>/dev/null; then
      launchctl bootout "gui/$UID/$(basename "$old" .plist)" 2>/dev/null || true
      rm -f "$old"
      echo "removed an Oberth agent installed another way: $(basename "$old")"
    fi
  done
  BREW_BIN="$(command -v brew || echo "${HOMEBREW_PREFIX:-/opt/homebrew}/bin/brew")"
  "$BREW_BIN" services restart oberth >/dev/null || { echo "brew services couldn't start Oberth; try: brew services restart oberth" >&2; exit 1; }
else
sed -e "s#__LABEL__#$LABEL#" -e "s#__NODE__#$NODE_BIN/node#" -e "s#__REPO__#$REPO#g" -e "s#__PATH__#$PATH_ENV#" -e "s#__LOGS__#$LOGS#g" \
  "$REPO/launchd/oberth.plist.template" > "$PLIST"

# an agent installed earlier under another label that runs this same service would fight it for the port
for old in "$HOME"/Library/LaunchAgents/*.plist; do
  [ "$old" = "$PLIST" ] && continue
  if grep -q "$REPO/service/main.ts" "$old" 2>/dev/null; then
    launchctl bootout "gui/$UID/$(basename "$old" .plist)" 2>/dev/null || true
    rm -f "$old"
    echo "removed an older agent: $(basename "$old")"
  fi
done

# stop any hand-started copy, then (re)load the agent
pkill -f "node .*$REPO/service/main.ts" 2>/dev/null || true
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
# bootout returns before the job is fully gone; bootstrapping too early fails with an I/O error
for _ in $(seq 1 50); do launchctl print "gui/$UID/$LABEL" >/dev/null 2>&1 || break; sleep 0.1; done
launchctl bootstrap "gui/$UID" "$PLIST"
fi

# the menu bar app, built here (in a temporary folder for a Homebrew install, whose files Homebrew owns)
BUILD="$REPO/menubar/build"
if [ -n "$BREW" ]; then BUILD="$(mktemp -d)"; trap 'rm -rf "$BUILD"' EXIT; fi
OBERTH_BUILD_DIR="$BUILD" bash "$REPO/menubar/build.sh"
pkill -x Oberth 2>/dev/null || true
rm -rf "$HOME/Applications/Oberth.app"
cp -R "$BUILD/Oberth.app" "$HOME/Applications/"
osascript -e 'tell application "System Events" to delete (every login item whose name is "Oberth")' >/dev/null 2>&1 || true
osascript -e "tell application \"System Events\" to make login item at end with properties {path:\"$HOME/Applications/Oberth.app\", hidden:true}" >/dev/null
open "$HOME/Applications/Oberth.app"

# the MCP server for every Claude Code session (user scope), with node's full path, since the Claude app's
# environment may not have nvm's node on its PATH. Other MCP clients: see CUSTOMIZE.md.
CLAUDE_BIN="$(command -v claude || echo "$HOME/.local/bin/claude")"
if [ -x "$CLAUDE_BIN" ]; then
  "$CLAUDE_BIN" mcp remove --scope user oberth >/dev/null 2>&1 || true
  "$CLAUDE_BIN" mcp add --scope user oberth -- "$NODE_BIN/node" "$REPO/scripts/mcp.ts" >/dev/null
  MCP_NOTE=", MCP server 'oberth' for Claude Code"
else
  MCP_NOTE=" (Claude Code not found, so the MCP server isn't registered: see CUSTOMIZE.md for other clients)"
fi
# the oberth command, in ~/.local/bin; one that isn't Oberth's is left alone (Homebrew provides its own)
BIN="$HOME/.local/bin/oberth"
CLI_NOTE=", command oberth"
mkdir -p "$HOME/.local/bin"
if [ -n "$BREW" ]; then
  grep -q "installed by Oberth" "$BIN" 2>/dev/null && rm -f "$BIN" && echo "removed ~/.local/bin/oberth from an earlier install"
elif [ ! -e "$BIN" ] || grep -q "installed by Oberth" "$BIN" 2>/dev/null; then
  printf '#!/bin/sh\n# oberth: installed by Oberth (scripts/install.sh); removed by scripts/uninstall.sh\nexec "%s" "%s" "$@"\n' "$NODE_BIN/node" "$REPO/scripts/oberth.ts" > "$BIN"
  chmod 755 "$BIN"
  case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) CLI_NOTE=", command ~/.local/bin/oberth (add ~/.local/bin to your PATH to type just oberth)";; esac
else
  CLI_NOTE=" (~/.local/bin/oberth is something else, so it was left alone)"
fi
echo "installed: Oberth $(cd "$REPO" && "$NODE_BIN/node" -p 'require("./package.json").version') on http://127.0.0.1:$PORT/ (${BREW:+brew services, }launchd agent $LABEL), menu bar app ~/Applications/Oberth.app (login item)$CLI_NOTE$MCP_NOTE"
