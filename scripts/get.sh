#!/bin/bash
# Oberth's installer. Installs the latest release, or updates to it when Oberth is already installed:
#
#   curl -fsSL https://raw.githubusercontent.com/kganitis/oberth/main/scripts/get.sh | bash
#
# It checks for macOS, Node.js 22.18+ and the Xcode Command Line Tools, puts the release in ~/.oberth, asks for your
# projects folder the first time (writing config.json), then runs scripts/install.sh. It never touches your projects.
#   OBERTH_DIR      where Oberth's code goes (default ~/.oberth)
#   OBERTH_VERSION  a release to install instead of the latest, such as 0.9.0
#   OBERTH_ROOT     your projects folder, so it doesn't ask
set -euo pipefail
REPO_URL="${OBERTH_REPO:-https://github.com/kganitis/oberth.git}"
DIR="${OBERTH_DIR:-$HOME/.oberth}"
STATE="${OBERTH_STATE_DIR:-$HOME/Library/Application Support/oberth}"

say() { printf '%s\n' "$*"; }
die() { printf 'oberth: %s\n' "$*" >&2; exit 1; }

# ---------- what it needs ----------

[ "$(uname)" = "Darwin" ] || die "Oberth runs on macOS only."
xcode-select -p >/dev/null 2>&1 || die "it needs the Xcode Command Line Tools (git, and Swift for the menu bar app). Install them with: xcode-select --install, then run this again."
command -v git >/dev/null 2>&1 || die "it needs git, which comes with the Xcode Command Line Tools: xcode-select --install"

# node may not be on this shell's PATH (nvm loads in interactive shells only): look where it is usually installed
find_node() {
  if command -v node >/dev/null 2>&1; then dirname "$(command -v node)"; return; fi
  local d
  for d in $(ls -d "$HOME"/.nvm/versions/node/v*/bin 2>/dev/null | sort -V -r) /opt/homebrew/bin /usr/local/bin; do
    [ -x "$d/node" ] && { echo "$d"; return; }
  done
  return 1
}
NODE_DIR="$(find_node)" || die "it needs Node.js 22.18 or newer. Install it from https://nodejs.org or with Homebrew (brew install node), then run this again."
export PATH="$NODE_DIR:$PATH"
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' ||
  die "it needs Node.js 22.18 or newer; $(node --version) is installed in $NODE_DIR."

# ---------- the release ----------

if [ -n "${OBERTH_VERSION:-}" ]; then
  VERSION="${OBERTH_VERSION#v}"
else
  VERSION="$(git ls-remote --tags --refs "$REPO_URL" 'v*' 2>/dev/null | sed -n 's#.*refs/tags/v\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$#\1#p' | sort -t . -k1,1n -k2,2n -k3,3n | tail -1)"
  [ -n "$VERSION" ] || die "couldn't find a release at $REPO_URL (offline?)."
fi

if [ -d "$DIR/.git" ]; then
  BEFORE="$(node -p 'require(process.argv[1]).version' "$DIR/package.json" 2>/dev/null || echo '?')"
  if ! git -C "$DIR" diff --quiet || ! git -C "$DIR" diff --cached --quiet; then
    die "$DIR has changes of your own. Commit or stash them, then run this again, or update it yourself with git."
  fi
  git -C "$DIR" fetch --quiet --tags "$REPO_URL" || die "couldn't fetch the releases from $REPO_URL."
  if [ "$BEFORE" = "$VERSION" ]; then say "Oberth $VERSION is the latest; reinstalling it."; else say "Updating Oberth $BEFORE to $VERSION…"; fi
elif [ -e "$DIR" ]; then
  die "$DIR exists and isn't an Oberth checkout. Choose another folder with OBERTH_DIR=…"
else
  say "Installing Oberth $VERSION in $DIR…"
  git clone --quiet "$REPO_URL" "$DIR" || die "couldn't download Oberth from $REPO_URL."
fi
git -C "$DIR" -c advice.detachedHead=false checkout --quiet "v$VERSION" || die "there is no release $VERSION."

# ---------- the first time: where the projects are ----------

if [ ! -f "$STATE/config.json" ]; then
  ROOT="${OBERTH_ROOT:-}"
  if [ -z "$ROOT" ]; then
    GUESS="$HOME/Dev"
    for d in Dev Developer Projects projects Code code src; do [ -d "$HOME/$d" ] && { GUESS="$HOME/$d"; break; }; done
    if { : </dev/tty; } 2>/dev/null; then
      printf 'Which folder holds your projects? [%s] ' "${GUESS/#$HOME/~}" >/dev/tty
      read -r ROOT </dev/tty || true
    fi
    ROOT="${ROOT:-$GUESS}"
  fi
  ROOT="${ROOT/#\~/$HOME}"
  [ -d "$ROOT" ] || die "$ROOT isn't a folder. Run this again with OBERTH_ROOT=/path/to/your/projects."
  mkdir -p "$STATE"
  node -e '
    const [file, root, home] = process.argv.slice(1);
    const shown = root.startsWith(home + "/") ? "~" + root.slice(home.length) : root;
    require("fs").writeFileSync(file, JSON.stringify({ roots: [{ path: shown, label: "dev" }] }, null, 2) + "\n");
  ' "$STATE/config.json" "$(cd "$ROOT" && pwd)" "$HOME"
  say "Wrote $STATE/config.json: your projects are in ${ROOT/#$HOME/~}. Everything else can be set there later."
fi

# ---------- install ----------

(cd "$DIR" && npm ci --omit=dev --no-audit --no-fund --loglevel=error >/dev/null) || die "npm couldn't install Oberth's one dependency."
[ -n "${OBERTH_SKIP_INSTALL:-}" ] && { say "Fetched and configured; OBERTH_SKIP_INSTALL is set, so nothing was installed."; exit 0; }
bash "$DIR/scripts/install.sh"
say ""
say "Open the dashboard from the Oberth item in the menu bar. To update later, run the same command again."
say "To uninstall: bash ${DIR/#$HOME/~}/scripts/uninstall.sh"
