import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Project } from './types.ts';

export type IconSource =
  | { type: 'file'; path: string; mime: string }
  | { type: 'bundled'; path: string }
  | { type: 'letter'; svg: string };

const CANDIDATES = [
  'public/favicon.svg', 'public/favicon.ico', 'public/favicon.png', 'public/icons/icon.svg',
  'static/images/favicon.svg', 'static/images/favicon.ico', 'assets/favicon.svg', 'assets/favicon.ico',
];
const MIME: Record<string, string> = { '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const COLORS = ['#5b3cc4', '#127a57', '#d23a6e', '#2563eb', '#b45309', '#0f766e', '#7c2d12', '#4b5563'];

/** Oberth's everyday mark, for its own row: the one the Logbook and Ideas show for it. */
const OWN_LOGO = join(dirname(fileURLToPath(import.meta.url)), '..', 'dashboard', 'logo.svg');

const fileIcon = (path: string): IconSource => ({ type: 'file', path, mime: MIME[extname(path).toLowerCase()] ?? 'application/octet-stream' });

/** True if file (after resolving symlinks) is inside dir: a page's icon link must not reach outside its project. */
function inside(dir: string, file: string): boolean {
  try { return realpathSync(file).startsWith(realpathSync(dir) + sep); } catch { return false; }
}

function linkedIcon(dir: string): string | undefined {
  let html: string;
  try { html = readFileSync(join(dir, 'index.html'), 'utf8'); } catch { return undefined; }
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    if (!/rel=["']?[^"'>]*\bicon\b/i.test(tag)) continue;
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || /^(https?:|data:)/.test(href)) continue;
    const rel = href.replace(/^\.?\//, '').split(/[?#]/)[0];
    for (const base of [dir, join(dir, 'public')]) {
      const file = join(base, rel);
      if (existsSync(file) && inside(dir, file)) return file;
    }
  }
  return undefined;
}

/** Which icon to show for a project; computed fresh on every call so favicon edits show up. */
export function resolveIcon(p: Project, iconsDirs: string | string[]): IconSource {
  // your own icons, by project id: <state dir>/icons/<id>.svg (see CUSTOMIZE.md); chosen on purpose, so they beat the favicon
  for (const dir of typeof iconsDirs === 'string' ? [iconsDirs] : iconsDirs) {
    const bundled = join(dir, `${p.id}.svg`);
    if (existsSync(bundled)) return { type: 'bundled', path: bundled };
  }
  if (p.starter?.type === 'oberth-demo' && existsSync(OWN_LOGO)) return fileIcon(OWN_LOGO);
  for (const c of CANDIDATES) if (existsSync(join(p.dir, c))) return fileIcon(join(p.dir, c));
  const linked = linkedIcon(p.dir);
  if (linked) return fileIcon(linked);
  const hash = [...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const letter = (p.name.trim()[0] ?? '?').toUpperCase().replace(/[<&>]/g, '?');
  return {
    type: 'letter',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${COLORS[hash % COLORS.length]}"/><text x="16" y="22" text-anchor="middle" font-family="-apple-system,Helvetica,sans-serif" font-weight="700" font-size="17" fill="#fff">${letter}</text></svg>`,
  };
}

export type Scheme = 'dark' | 'light';
export const isScheme = (s: string | null): s is Scheme => s === 'dark' || s === 'light';

/**
 * An SVG with its colour scheme settled: each (prefers-color-scheme: …) in its styles becomes a condition that is
 * always true or always false for an image. An <img> can't be trusted to evaluate the scheme itself: WebKit
 * often draws such an image in its light colours on a dark page. Anything that isn't an SVG comes back as it was.
 */
export function withScheme(body: Buffer, mime: string, scheme: Scheme): Buffer {
  if (mime !== 'image/svg+xml') return body;
  const svg = body.toString('utf8');
  if (!/prefers-color-scheme/i.test(svg)) return body;
  return Buffer.from(svg.replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (_, s: string) =>
    (s.toLowerCase() === scheme ? '(min-width:0px)' : '(max-width:0px)')));
}

export function readIcon(icon: IconSource): { mime: string; body: Buffer } {
  if (icon.type === 'letter') return { mime: 'image/svg+xml', body: Buffer.from(icon.svg) };
  if (icon.type === 'bundled') return { mime: 'image/svg+xml', body: readFileSync(icon.path) };
  return { mime: icon.mime, body: readFileSync(icon.path) };
}
