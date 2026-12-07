#!/bin/bash
# Prepares a release on this Mac: checks, version bump, changelog, commit and tag. Publishing is pushing the tag:
# the release workflow (.github/workflows/release.yml) then tests it again and creates the GitHub release.
#   bash scripts/release.sh 0.9.1
# What goes in the release is what CHANGELOG.md lists under [Unreleased], which must not be empty.
set -euo pipefail
cd "$(dirname "$0")/.."
NEW="${1:-}"
die() { printf 'release: %s\n' "$*" >&2; exit 1; }

[[ "$NEW" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "give the new version, such as 0.9.1"
[ "$(git branch --show-current)" = "main" ] || die "release from main"
[ -z "$(git status --porcelain)" ] || die "commit or stash your changes first"
git rev-parse -q --verify "refs/tags/v$NEW" >/dev/null && die "v$NEW is already tagged"
OLD="$(node -p 'require("./package.json").version')"
node -e '
  const [a, b] = process.argv.slice(1).map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) process.exit(a[i] > b[i] ? 0 : 1);
  process.exit(1);
' "$NEW" "$OLD" || die "$NEW isn't newer than $OLD"

npm run typecheck >/dev/null || die "typecheck failed"
npm test >/dev/null 2>&1 || die "tests failed (npm test)"
bash scripts/scrub-check.sh >/dev/null || die "scrub-check found something personal (bash scripts/scrub-check.sh)"

# the [Unreleased] notes become this version's, dated today, and the links at the foot follow
node -e '
  const fs = require("fs");
  const [nv, ov, day] = process.argv.slice(1);
  let s = fs.readFileSync("CHANGELOG.md", "utf8");
  const m = /## \[Unreleased\]\n([\s\S]*?)(?=\n## \[)/.exec(s);
  if (!m || !m[1].trim()) { console.error("release: CHANGELOG.md has nothing under [Unreleased]"); process.exit(1); }
  s = s.replace("## [Unreleased]\n", `## [Unreleased]\n\n## [${nv}] - ${day}\n`);
  const base = "https://github.com/kganitis/oberth";
  s = s.replace(/^\[Unreleased\]: .*$/m, `[Unreleased]: ${base}/compare/v${nv}...HEAD\n[${nv}]: ${base}/compare/v${ov}...v${nv}`);
  fs.writeFileSync("CHANGELOG.md", s.replace(/\n{3,}/g, "\n\n"));
' "$NEW" "$OLD" "$(date +%Y-%m-%d)"
npm version "$NEW" --no-git-tag-version >/dev/null

git add package.json package-lock.json CHANGELOG.md
git commit -q -m "Release $NEW"
git tag -a "v$NEW" -m "Oberth $NEW"
echo "Tagged v$NEW. Publish it with: git push origin main --follow-tags"
