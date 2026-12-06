// The dashboard's own design rules (AGENTS.md, "Dashboard colours" and "Dashboard wording"), checked in its source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f: string) => readFileSync(new URL(`../dashboard/${f}`, import.meta.url), 'utf8');
const css = read('style.css');

/** the custom properties of the light :root block and of the dark one */
function tokens(): { light: Record<string, string>; dark: Record<string, string> } {
  const long = (h: string) => (h.length === 4 ? `#${[...h.slice(1)].map((c) => c + c).join('')}` : h);
  const grab = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6}|#[0-9a-f]{3})\b/gi)].map((m) => [m[1], long(m[2])]));
  const light = css.slice(0, css.indexOf('@media (prefers-color-scheme: dark)'));
  const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
  const dark = css.slice(darkStart, css.indexOf('[hidden]', darkStart));
  return { light: grab(light), dark: { ...grab(light), ...grab(dark) } };
}
function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('contrast: the text tokens meet 4.5:1 on the grounds they sit on, in light and dark', () => {
  const pairs: [string, string][] = [['muted', 'card'], ['muted', 'bg'], ['muted', 'hover'], ['quiet', 'card'], ['chip-text', 'chip'], ['d', 'card'], ['blue', 'u-bg'], ['blue', 'card'],
    ['warm', 'warm-bg'], ['claude', 'claude-bg'], ['red', 'red-bg'], ['red', 'card'], ['green-text', 'card'], ['icon', 'card'],
    // quiet facts also sit on the page, hovered and selected rows (u-bg is as dark), chips and menus; the live launch control
    ['quiet', 'bg'], ['quiet', 'hover'], ['quiet', 'chip'], ['quiet', 'u-bg'], ['muted', 'chip'], ['green-text', 'green-bg']];
  for (const [mode, t] of Object.entries(tokens())) {
    for (const [fg, bg] of pairs) {
      const r = ratio(t[fg], t[bg]);
      assert.ok(r >= 4.5, `${mode}: --${fg} on --${bg} is ${r.toFixed(2)}:1`);
    }
  }
});

test('contrast: green text uses --green-text (--green is for dots and the lamp), and no text is set in --line', () => {
  for (const rule of css.match(/[^}]*\{[^}]*\}/g) ?? []) {
    const [sel, body] = rule.split('{');
    if (/(^|[;\s])color:\s*var\(--green\)/.test(body)) assert.fail(`text in --green: ${sel.trim()}`);
    if (/(^|[;\s])color:\s*var\(--line\)/.test(body) && !/disabled/.test(sel)) assert.fail(`text in --line: ${sel.trim()}`);
  }
});

test('colours: errors from banner() are red, and banners carry no side stripe', () => {
  assert.ok(read('app.js').includes("b.className = 'banner bad'"), 'banner() marks its message as a failure');
  assert.match(css, /\.banner\.bad \{[^}]*var\(--red/);
  assert.doesNotMatch(css, /\.banner \{[^}]*border-left/);
});

test('motion: everything that animates without end stops under reduced motion', () => {
  const reduce = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{(.*)\}\s*$/gm)].map((m) => m[1]).join(' ');
  for (const sel of ['.dot.busy', '.chip.c.work', '.ib.claude .pip.work', '.spin']) assert.ok(reduce.includes(sel), `${sel} holds still with reduced motion`);
  const endless = [...css.matchAll(/([^{}]+)\{[^}]*animation:[^;}]*infinite/g)].map((m) => m[1].trim().split('\n').pop()!.trim());
  for (const sel of endless) assert.ok(reduce.includes(sel), `${sel} animates forever but has no reduced-motion rule`);
});

test('wording: no facts joined with "·" in the scripts, the tab title aside', () => {
  for (const f of ['app.js', 'ideas.js', 'logbook.js']) {
    read(f).split('\n').forEach((line, i) => {
      if (line.trim().startsWith('//') || line.includes('document.title')) return;
      assert.ok(!line.includes(' · '), `${f}:${i + 1} joins facts with "·"`);
    });
  }
});

test('wording: costs show cents under $100, so a column of them lines up', () => {
  const src = read('logbook.js').match(/const usd = .*;/)![0];
  const usd = new Function(`${src} return usd;`)() as (n: number) => string;
  assert.deepEqual([0.34, 1.89, 75.5, 99.994, 126.4, 1234].map(usd), ['$0.34', '$1.89', '$75.50', '$99.99', '$126', '$1,234']);
  assert.equal(usd(0), '');
});

test('wording: how long something has run reads in words', () => {
  const js = read('app.js');
  const src = `${js.match(/const plural = .*;/)![0]}\n${js.match(/const upFor = .*;/)![0]}`;
  const upFor = new Function('Date', `${src} return upFor;`)({ now: () => 10_000 * 60000 }) as (ms: number) => string;
  const ago = (min: number) => (10_000 - min) * 60000;
  assert.deepEqual([0, 1, 38, 60, 61, 158].map((m) => upFor(ago(m))), ['less than a minute', '1 minute', '38 minutes', '1 hour', '1 hour 1 minute', '2 hours 38 minutes']);
});

test('type: Jost, for titles only, is bundled and served by Oberth itself, never fetched from a font service', () => {
  assert.match(css, /@font-face \{ font-family: "Jost"; src: url\("\/fonts\/jost\.woff2"\)/);
  assert.doesNotMatch(css, /https?:\/\//, 'no stylesheet or font from another host');
  const font = readFileSync(new URL('../dashboard/fonts/jost.woff2', import.meta.url));
  assert.equal(font.subarray(0, 4).toString('latin1'), 'wOF2');
  assert.match(read('fonts/OFL.txt'), /SIL Open Font License/);
  assert.match(css, /--head: "Jost"/);
  assert.doesNotMatch(css, /body \{[^}]*Jost/, 'body text stays in the system face, which has Greek');
});

test('colours: the launch control is blue while it works, green once it serves, red when it failed, grey while it stops', () => {
  const rule = (sel: string) => { const at = css.indexOf(`\n${sel} {`); return at < 0 ? '' : css.slice(at, css.indexOf('}', at)); };
  assert.match(rule('.launch.live'), /var\(--green-text\)/);
  assert.match(rule('.launch.failed'), /var\(--red\)/);
  assert.match(rule('.launch.stopping'), /var\(--muted\)/);
  assert.match(css, /\.launch \.sg\.go::after \{[^}]*var\(--blue\)/);
});

test('wording: what comes back from Later reads forward, today and tomorrow by the clock', () => {
  const js = read('app.js');
  const src = `${js.match(/const backOn = .*;/)![0]}\n${js.match(/function backWhen\(ms\) \{[\s\S]*?\n\}/)![0]}`;
  const backWhen = new Function(`${src} return backWhen;`)() as (ms: number) => string;
  const at = (days: number, h: number, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.getTime(); };
  assert.equal(backWhen(at(0, 23, 59)), 'today at 23:59');
  assert.equal(backWhen(at(1, 9)), 'tomorrow at 09:00');
  assert.match(backWhen(at(3, 9)), /^on [A-Z][a-z]+day at 09:00$/);
  assert.match(backWhen(at(20, 9)), /^on [A-Z][a-z]+day, /);
});

test('layout: folding the sidebar hides only its own labels, and a narrow window keeps a way to About', () => {
  assert.doesNotMatch(css, /\.shell:has\(\.body\.open\) \.lbl\b/, 'a bare .lbl would hide labels elsewhere on the page');
  assert.match(css, /\.shell:has\(\.body\.open\) \.side \.lbl/);
  const narrow = css.slice(css.indexOf('@media (max-width: 860px) {\n  .side .gap'));
  assert.match(narrow, /\.sfoot \.ver::after \{ content: "About"/);
  assert.doesNotMatch(narrow.slice(0, narrow.indexOf('\n}\n')), /\.sfoot[^{]*\{[^}]*display: none/, 'the footer stays, as the About link');
});

test('type: monospace only for machine strings, not commit subjects, session titles or the assistant\'s brief', () => {
  for (const sel of ['.rcard .msg', '.srow .sub .stitle', '.askbox pre']) {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    assert.doesNotMatch(css.slice(at, css.indexOf('}', at)), /var\(--mono\)/, `${sel} is prose`);
  }
});
