// Oberth dashboard. Polls the service, renders project rows and the detail drawer.
const TOKEN = document.querySelector('meta[name="oberth-token"]').content;
// The setup from config.json (GET /api/config): the assistant or none, the editor, the browser, which modules run
const SETUP = (() => { try { return JSON.parse(document.querySelector('meta[name="oberth-config"]')?.content ?? '{}'); } catch { return {}; } })();
const AI = SETUP.assistant ?? null;            // { id, label, can: { open, openNew, … } } or null
const EDITOR = SETUP.editor?.label ?? 'VS Code';
const mod = (m) => SETUP.modules?.[m] !== false;
const CLAUDE = `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#D97757" d="m4.714 15.956l4.718-2.648l.079-.23l-.08-.128h-.23l-.79-.048l-2.695-.073l-2.337-.097l-2.265-.122l-.57-.121l-.535-.704l.055-.353l.48-.321l.685.06l1.518.104l2.277.157l1.651.098l2.447.255h.389l.054-.158l-.133-.097l-.103-.098l-2.356-1.596l-2.55-1.688l-1.336-.972l-.722-.491L2 6.223l-.158-1.008l.656-.722l.88.06l.224.061l.893.686l1.906 1.476l2.49 1.833l.364.304l.146-.104l.018-.072l-.164-.274l-1.354-2.446l-1.445-2.49l-.644-1.032l-.17-.619a3 3 0 0 1-.103-.729L6.287.133L6.7 0l.995.134l.42.364l.619 1.415L9.735 4.14l1.555 3.03l.455.898l.243.832l.09.255h.159V9.01l.127-1.706l.237-2.095l.23-2.695l.08-.76l.376-.91l.747-.492l.583.28l.48.685l-.067.444l-.286 1.851l-.558 2.903l-.365 1.942h.213l.243-.242l.983-1.306l1.652-2.064l.728-.82l.85-.904l.547-.431h1.032l.759 1.129l-.34 1.166l-1.063 1.347l-.88 1.142l-1.263 1.7l-.79 1.36l.074.11l.188-.02l2.853-.606l1.542-.28l1.84-.315l.832.388l.09.395l-.327.807l-1.967.486l-2.307.462l-3.436.813l-.043.03l.049.061l1.548.146l.662.036h1.62l3.018.225l.79.522l.473.638l-.08.485l-1.213.62l-1.64-.389l-3.825-.91l-1.31-.329h-.183v.11l1.093 1.068l2.003 1.81l2.508 2.33l.127.578l-.321.455l-.34-.049l-2.204-1.657l-.85-.747l-1.925-1.62h-.127v.17l.443.649l2.343 3.521l.122 1.08l-.17.353l-.607.213l-.668-.122l-1.372-1.924l-1.415-2.168l-1.141-1.943l-.14.08l-.674 7.254l-.316.37l-.728.28l-.607-.461l-.322-.747l.322-1.476l.388-1.924l.316-1.53l.285-1.9l.17-.632l-.012-.042l-.14.018l-1.432 1.967l-2.18 2.945l-1.724 1.845l-.413.164l-.716-.37l.066-.662l.401-.589l2.386-3.036l1.439-1.882l.929-1.086l-.006-.158h-.055L4.138 18.56l-1.13.146l-.485-.456l.06-.746l.231-.243l1.907-1.312Z"/></svg>`;
const GITHUB = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" >  <path d="M5.315 2.1c.791 -.113 1.9 .145 3.333 .966l.272 .161l.16 .1l.397 -.083a13.3 13.3 0 0 1 4.59 -.08l.456 .08l.396 .083l.161 -.1c1.385 -.84 2.487 -1.17 3.322 -1.148l.164 .008l.147 .017l.076 .014l.05 .011l.144 .047a1 1 0 0 1 .53 .514a5.2 5.2 0 0 1 .397 2.91l-.047 .267l-.046 .196l.123 .163c.574 .795 .93 1.728 1.03 2.707l.023 .295l.007 .272c0 3.855 -1.659 5.883 -4.644 6.68l-.245 .061l-.132 .029l.014 .161l.008 .157l.004 .365l-.002 .213l-.003 3.834a1 1 0 0 1 -.883 .993l-.117 .007h-6a1 1 0 0 1 -.993 -.883l-.007 -.117v-.734c-1.818 .26 -3.03 -.424 -4.11 -1.878l-.535 -.766c-.28 -.396 -.455 -.579 -.589 -.644l-.048 -.019a1 1 0 0 1 .564 -1.918c.642 .188 1.074 .568 1.57 1.239l.538 .769c.76 1.079 1.36 1.459 2.609 1.191l.001 -.678l-.018 -.168a5.03 5.03 0 0 1 -.021 -.824l.017 -.185l.019 -.12l-.108 -.024c-2.976 -.71 -4.703 -2.573 -4.875 -6.139l-.01 -.31l-.004 -.292a5.6 5.6 0 0 1 .908 -3.051l.152 -.222l.122 -.163l-.045 -.196a5.2 5.2 0 0 1 .145 -2.642l.1 -.282l.106 -.253a1 1 0 0 1 .529 -.514l.144 -.047l.154 -.03z" /> </svg>`;
const GLOBE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>`;
const PHONE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M11 4h2M12 17v.01"/></svg>`;
const EYE_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.4 5.2A9.7 9.7 0 0 1 12 5c4 0 7.3 2.4 9 7a13 13 0 0 1-2.2 3.4M6.6 6.6A13 13 0 0 0 3 12c1.7 4.6 5 7 9 7 1.6 0 3-.4 4.4-1.1"/></svg>`;
const CODE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>`;
const FOLDER = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>`;
const PIN = (on) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4.5l-4 4l-4 1.5l-1.5 1.5l7 7l1.5 -1.5l1.5 -4l4 -4"${on ? ' fill="currentColor"' : ''}/><path d="M9 15l-4.5 4.5"/><path d="M14.5 4l5.5 5.5"/></svg>`;
const EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 12c1.7-4.6 5-7 9-7s7.3 2.4 9 7c-1.7 4.6-5 7-9 7s-7.3-2.4-9-7z"/><circle cx="12" cy="12" r="2.5"/></svg>`;
const WARN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 4 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0Z"/></svg>`;
// a repository on GitHub gets its mark; one on another forge a generic branch icon, and the forge's name
const BRANCH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9a6 6 0 0 1-6 6H6"/></svg>`;
const FORGE_NAMES = { 'github.com': 'GitHub', 'gitlab.com': 'GitLab', 'codeberg.org': 'Codeberg', 'bitbucket.org': 'Bitbucket', 'git.sr.ht': 'SourceHut' };
const forge = (url) => { try { const h = new URL(url).hostname; return FORGE_NAMES[h] ?? h; } catch { return 'Repository'; } };
const repoIcon = (url) => (url.startsWith('https://github.com/') ? GITHUB : BRANCH);
const ACTIVE = ['installing', 'starting', 'running', 'stopping'];
let projects = [];
let agenda = { needs: [], look: [], later: [], count: 0 };
let loaded = false;
const prevStatus = new Map();   // last seen status per id, to notice a fresh failure
const optimistic = new Map();   // id → status shown while a launch/stop request is in flight
const rowError = new Map();     // id → error from a rejected request, shown on its row until the next action
const $ = (s, el = document) => el.querySelector(s);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private window */ } } };
let selected = store.get('selected'); // id shown in the drawer
const TABS = ['about', 'output', 'git', 'scripts', 'info'];
let tab = TABS.includes(store.get('tab')) ? store.get('tab') : 'about';
const STATUSES = { active: 'Active', paused: 'Paused', shelved: 'Shelved', finished: 'Finished', idea: 'Idea' };
// What each status means (owner's definitions, 2026-11-03); shown in the edit form and on the filter buttons.
const STATUS_MEANS = {
  active: 'being built, or being worked on now',
  paused: 'not working on it for now',
  shelved: 'unfinished, set aside for a long while',
  finished: 'does what it was built for and works fully; polish and extras may still come (in its Next)',
  idea: 'not started yet',
  released: 'out where anyone can use it (separate from the status)',
};
// Status marks: the O of the logo in five states, always shown beside the status's word
const MARKS = {
  idea: '<circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="1.6 1.9"/>',
  active: '<circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6 1.4A4.6 4.6 0 0 1 10.6 6H6z" fill="currentColor"/>',
  paused: '<circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4.6 4v4M7.4 4v4" stroke="currentColor" stroke-width="1.3"/>',
  shelved: '<circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".55"/><path d="M3.4 6h5.2" stroke="currentColor" stroke-width="1.3"/>',
  finished: '<circle cx="6" cy="6" r="5.3" fill="currentColor"/><path d="M3.8 6.1l1.5 1.5 2.9-3" fill="none" stroke="var(--card)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
};
const mark = (s) => (MARKS[s] ? `<svg class="mk" viewBox="0 0 12 12" aria-hidden="true">${MARKS[s]}</svg>` : '');
const CARET = '<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const TODO_MEANS = 'something waits for you: an Agenda item (put off with Later too), uncommitted or unpushed work, a failed launch or check';
// filters beyond the buttons, reached from the palette by a word (running, dirty, session); a chip above the list undoes them
const EXTRA_FILTERS = {
  running: { chip: 'Running', of: (p) => ACTIVE.includes(statusOf(p)), kw: 'running live started' },
  dirty: { chip: 'Not committed', of: (p) => !!p.git?.changed, kw: 'dirty uncommitted changed not committed' },
  session: { chip: `Has a ${AI?.label ?? 'assistant'} session`, of: (p) => !!p.assistant, kw: 'session claude assistant' },
};
let statusFilter = Object.hasOwn(STATUSES, store.get('sfilter') ?? '') || Object.hasOwn(EXTRA_FILTERS, store.get('sfilter') ?? '') || ['released', 'todo'].includes(store.get('sfilter')) ? store.get('sfilter') : 'all';
let filter = 'all'; // Output tab: 'all' lines, 'errors' only, or the 'previous' run's log

// Grouping and order of the projects (running ones first in their group, Hidden at the bottom), remembered like the filter.
const dayStart = (back = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime(); };
const weekStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const GROUPINGS = {
  kind: { label: 'Kind', of: (p) => (p.kind === 'site' ? 'sites' : p.kind === 'library' ? 'libraries' : 'apps'),
    groups: { apps: 'Apps', sites: 'Sites', libraries: 'Libraries and tools' }, sub: { libraries: 'no dev server' } },
  // no status counts as active, as in the status filter
  status: { label: 'Status', of: (p) => p.about?.status ?? 'active',
    groups: { active: 'Active', paused: 'Paused', finished: 'Finished', idea: 'Ideas', shelved: 'Shelved' },
    sub: Object.fromEntries(Object.entries(STATUS_MEANS).map(([k, v]) => [k, v.split(';')[0]])) },
  // by when it was last worked on: the timeline, as a grouping
  date: { label: 'Date', of: (p) => (p.recency >= dayStart() ? 'today' : p.recency >= dayStart(1) ? 'yesterday' : p.recency >= Math.min(weekStart(), dayStart(1)) ? 'week' : Date.now() - p.recency < 31 * 86_400_000 ? 'month' : 'older'),
    groups: { today: 'Today', yesterday: 'Yesterday', week: 'This week', month: 'Earlier', older: 'Before' },
    sub: { week: 'since Monday', month: 'in the last month', older: 'more than a month ago' } },
};
// What needs a look: a failed launch, then failing checks or errors, then unpushed, then uncommitted work.
function attention(p) {
  const failedCheck = p.checks.some((n) => p.scripts?.[n]?.status === 'failed');
  return (statusOf(p) === 'failed' ? 8 : 0) + (failedCheck ? 4 : 0) + (p.errors && ACTIVE.includes(statusOf(p)) ? 4 : 0)
    + (p.git?.ahead ? 2 : 0) + (p.git?.changed ? 1 : 0);
}
const newest = (k) => (a, b) => (b[k] ?? 0) - (a[k] ?? 0) || b.recency - a.recency;
const SORTS = {
  recent: { label: 'Recent', head: 'most recent first', cmp: (a, b) => b.recency - a.recency },
  updated: { label: 'Last updated', head: 'last commit or change first', cmp: newest('updated') },
  launched: { label: 'Last launched', head: 'last launched first', cmp: newest('lastLaunched') },
  name: { label: 'Name', head: 'by name', cmp: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) },
  started: { label: 'Started', head: 'newest first', cmp: newest('started') },
  attention: { label: 'Needs attention', head: 'needs attention first', cmp: (a, b) => attention(b) - attention(a) || b.recency - a.recency },
};
let groupBy = Object.hasOwn(GROUPINGS, store.get('group') ?? '') ? store.get('group') : 'kind';
let sortBy = Object.hasOwn(SORTS, store.get('sort') ?? '') ? store.get('sort') : 'recent';
const folded = new Set((() => { try { return JSON.parse(store.get('folded') ?? '[]'); } catch { return []; } })());
// running projects first within their group, then pinned ones, each part in the chosen order
const busyFirst = (a, b) => (ACTIVE.includes(statusOf(b)) ? 1 : 0) - (ACTIVE.includes(statusOf(a)) ? 1 : 0);
const ordered = (list) => [...list].sort((a, b) => busyFirst(a, b) || (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || SORTS[sortBy].cmp(a, b));
// Hidden is a fixed section: always most recent first, no pins
const byRecent = (list) => [...list].sort(SORTS.recent.cmp);
const FILTER_WORDS = { all: 'Show all projects', active: 'Show active projects', paused: 'Show paused projects', shelved: 'Show shelved projects', finished: 'Show finished projects', idea: 'Show projects that are still ideas', released: 'Show released projects', todo: 'Show projects with something to do', running: 'Show only running projects', dirty: 'Show only projects with work not committed', session: `Show only projects with a ${AI?.label ?? 'assistant'} session` };
function setFilter(k) {
  statusFilter = k; store.set('sfilter', k);
  if (location.hash) { history.pushState(null, '', '/'); applyView(); }
  render();
}
function setView(group, sort) {
  if (group && GROUPINGS[group]) { groupBy = group; store.set('group', group); }
  if (sort && SORTS[sort]) { sortBy = sort; store.set('sort', sort); }
  render();
}

const auth = { 'X-Oberth-Token': TOKEN };
const enc = encodeURIComponent;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const statusOf = (p) => optimistic.get(p.id) ?? p.status;

async function post(path, body = {}, id) {
  if (id) rowError.delete(id);
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });
    if (!r.ok) {
      const e = (await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`;
      if (id) rowError.set(id, e); else banner(e);
    }
  } catch { if (id) rowError.set(id, "can't reach Oberth service"); else banner("Can't reach Oberth service."); }
  if (id) optimistic.delete(id);
  await refresh();
}

function banner(msg) {
  const b = document.createElement('div');
  b.className = 'banner bad'; b.textContent = msg;
  $('#banners').prepend(b); setTimeout(() => b.remove(), 8000);
}
// what config.json got wrong, said once on the page until it is fixed (each field fell back to its default)
if (SETUP.problems?.length) {
  const b = document.createElement('div');
  b.className = 'banner';
  b.innerHTML = `<span><b>config.json:</b> ${SETUP.problems.map(esc).join('; ')}</span>`;
  $('#banners').append(b);
}

// Times read as words while they are recent and as a date after three days; the exact time is on hover (timeHtml).
// Lower case, so it fits inside a sentence; capital() starts a line with it.
function ago(ms) {
  const d = new Date(ms), now = new Date();
  const m = Math.round((now - d) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  if (d >= midnight) return `today at ${hm}`;
  const days = Math.ceil((midnight - d) / 86_400_000);
  if (days === 1) return `yesterday at ${hm}`;
  if (days <= 3) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const exactTime = (ms) => new Date(ms).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const timeHtml = (ms, cap) => `<span title="${esc(exactTime(ms))}">${esc(cap ? capital(ago(ms)) : ago(ms))}</span>`;
// small numbers in words, so a count reads as part of a sentence rather than a bare number next to a label
const say = (n) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n] ?? String(n);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// how long something has run, in words: "2 hours 38 minutes"
const upFor = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'less than a minute' : m < 60 ? plural(m, 'minute') : `${plural(Math.floor(m / 60), 'hour')}${m % 60 ? ` ${plural(m % 60, 'minute')}` : ''}`; };

// Pre-flight (preflight.ts): what would make a launch fail, said before it does. Grey: nothing has failed yet.
// Out-of-date dependencies get an install first, like missing ones, with the project's package manager.
const pm = (p) => p.packageManager ?? 'npm';
const installs = (p) => p.needsInstall || (p.preflight ?? []).some((f) => f.check === 'deps');
function preflightNote(p) {
  const all = (p.preflight ?? []).filter((f) => !(f.check === 'deps' && p.needsInstall));
  if (!all.length) return '';
  const more = all.length > 1 ? ` +${all.length - 1}` : '';
  // its own element, since .meta is a flex row whose gap separates its parts
  return `<span class="pre" title="${esc(all.map((f) => f.text).join('\n'))}">${esc(capital(all[0].short))}${more}</span>`;
}

// The lamp on a project's icon is the logo's green dot: lit while it runs, popping on once when it starts (or when
// the page opens on it). Its other looks come from the row's class: a blue ring while starting, red after a failure.
const lit = new Map(); // id → until when the lamp's pop-in and the address's arrival play
function lampHtml(p) {
  const on = statusOf(p) === 'running';
  if (on && !lit.has(p.id)) lit.set(p.id, Date.now() + 1500);
  return `<span class="lamp${on && Date.now() < lit.get(p.id) ? ' warm' : ''}" aria-hidden="true"></span>`;
}
const pic = (p, size = '') => `<span class="pic ${size}"><img src="${iconSrc(p)}" alt="">${lampHtml(p)}</span>`;
const firstSentence = (s) => { const m = String(s ?? '').match(/^.+?[.!?](\s|$)/); return (m ? m[0] : s ?? '').trim(); };

// While a project installs or starts, the newest line of its output stands in for its description, so you see what it
// is doing without opening anything. The lines are fetched incrementally (pollTails) and painted in place (paintTails),
// so the row's markup, and the launch control's animation, stay as they are.
const tails = new Map(); // id → { offset, lines, rest }: the newest output lines of a launch, kept after a failure
const tailLine = (p) => { const t = tails.get(p.id); return t ? (t.rest || t.lines.at(-1) || '') : ''; };

/** The row's second line: what went wrong, what a launch is doing, or the description. */
function rowLine(p) {
  const err = rowError.get(p.id);
  if (err) return `<div class="ds bad">Couldn't do that: ${esc(err)}</div>`;
  const st = statusOf(p);
  if (st === 'failed') return `<div class="ds bad">Failed: ${esc(p.error)}<button class="lnk" data-act="output">Show the output</button>${preflightNote(p)}</div>`;
  if (st === 'installing' || st === 'starting') return `<div class="ds live-line" data-line="${esc(p.id)}"></div>`;
  if (p.foreign.length) return `<div class="ds">Running outside Oberth at ${esc(new URL(p.foreignUrl).host)}</div>`;
  if (st === 'running' && p.mode === 'lan') return '<div class="ds">In phone mode, on the local network</div>';
  const d = p.about?.description;
  return `<div class="ds"${d ? ` title="${esc(d)}"` : ''}>${d ? esc(d) : '<span class="note">No description yet.</span>'}${preflightNote(p)}</div>`;
}

/** The row's time column: how long it has run, or when it was last worked on. */
function whenCell(p) {
  if (statusOf(p) === 'running' && p.startedAt) return `<span class="when" title="${p.kind === 'window' ? 'Open' : 'Running'} for ${esc(upFor(p.startedAt))}">${p.kind === 'window' ? 'Open' : 'Running'} since ${esc(new Date(p.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))}</span>`;
  return `<span class="when">${timeHtml(p.recency, true)}</span>`;
}

// Git only shows when it needs attention.
function gitChips(g) {
  if (!g) return '';
  const out = [];
  if (g.branch !== 'main' && g.branch !== 'master') out.push(`<span class="chip">${esc(g.branch)}</span>`);
  if (g.changed) out.push(`<span class="chip d">${plural(g.changed, 'file')} not committed</span>`);
  if (g.ahead) out.push(`<span class="chip">${plural(g.ahead, 'commit')} not pushed</span>`);
  return out.join('');
}

// The error count only means something while the server runs (it resets on each launch).
// a running server whose address stopped answering (the service checks every minute): red, since it's effectively broken
const hungChip = (p) => (p.notRespondingSince && statusOf(p) === 'running' ? `<span class="chip x" data-act="output" title="${esc(`It stopped answering ${ago(p.notRespondingSince)}, though it is still running. Show the output`)}">Not responding</span>` : '');
const errChip = (p) => (p.errors && ACTIVE.includes(statusOf(p)) ? `<span class="chip x" data-act="errors" title="Show the errors">${p.errors} error${p.errors === 1 ? '' : 's'}</span>` : '');

// A pinned check (test, typecheck, build) whose last run failed; it counts toward Needs attention, so it shows.
function checkChip(p) {
  const bad = p.checks.filter((n) => p.scripts?.[n]?.status === 'failed');
  return bad.length ? `<span class="chip x" data-act="checks" title="Show the scripts">${esc(bad.join(', '))} failed</span>` : '';
}

// The assistant's session for the project (assistant.ts). Its icon shows whether there is one;
// the chip appears only while the assistant is mid-turn, the state worth noticing at a glance.
const short = (s, n = 32) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
// Claude's mark for Claude; a generic spark for any other assistant
const SPARK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5"/></svg>`;
const AI_ICON = AI?.id === 'claude' ? CLAUDE : SPARK;
function claudeChip(p) {
  const c = p.assistant;
  if (!AI || !(c?.working || c?.waiting)) return '';
  const more = c.others ? `, and ${plural(c.others, 'more session')}` : '';
  // waiting is Needs you, so it takes the orange
  if (c.waiting) return `<span class="chip c wait" title="${esc(`${c.title}: waiting for your answer${more}`)}">${AI_ICON}${esc(AI.label)} waiting</span>`;
  return `<span class="chip c work" title="${esc(`${c.title}: working now${more}`)}">${AI_ICON}${esc(AI.label)} working</span>`;
}
const claudeTip = (p) => (p.assistant ? `Open “${p.assistant.title}” in ${AI?.label}` : `New ${AI?.label} session on this project`);

// What the owner wrote about the project (Overview tab): a status chip for anything but active, and the description.
// Status and Released chips open the status menu (no form) when clicked.
const CHANGE = '; click to change';
const releasedChip = (a, id) => (a?.released ? `<button class="chip rel" data-stmenu="${esc(id)}" title="${esc((a.releasedWhere ? `Released: ${a.releasedWhere}` : STATUS_MEANS.released) + CHANGE)}">Released</button>` : '');
const stChip = (status, id) => `<button class="chip st ${status}" data-stmenu="${esc(id)}" title="${esc(STATUS_MEANS[status] + CHANGE)}">${mark(status)}${STATUSES[status]}</button>`;
// on the row, beside the name; the Status grouping says it in its headings instead
const stMark = (p) => (p.about?.status && STATUSES[p.about.status] ? stChip(p.about.status, p.id) : '');
// in the drawer, a button that always shows, "No status" included
const statusBtn = (p) => { const s = p.about?.status; return `<button class="stbtn" data-stmenu="${esc(p.id)}" title="${esc((STATUS_MEANS[s] ?? 'Set a status') + CHANGE)}">${mark(s)}${STATUSES[s] ?? 'No status'}${CARET}</button>`; };

const rowClass = (p) => ({ running: 'live', installing: 'busy', starting: 'busy', stopping: 'stopping', failed: 'failed' })[statusOf(p)] ?? (p.foreign.length ? 'foreign' : '');

/**
 * The launch control: one control that goes through every state in place. Launch (or Install and launch), then
 * Installing and Starting in blue with a bar along its foot (one segment per step) and ✕ to stop, then the address and
 * Stop in green, or Failed and Retry in red, or Stopping in grey. compact: the port instead of the address.
 */
const wasInstalling = new Set(); // projects whose launch began with an install, so Starting shows the install as done
function ctl(p, compact = false) {
  const st = statusOf(p);
  if (st === 'installing') wasInstalling.add(p.id); else if (st !== 'starting') wasInstalling.delete(p.id);
  if (st === 'running') {
    const warm = Date.now() < (lit.get(p.id) ?? 0) ? ' warm' : '';
    const label = p.kind === 'window' ? '<span class="lab">Window open</span>' : p.mode === 'lan' ? '<span class="lab">Phone mode</span>'
      : `<button class="addr" data-act="open" title="Open in the browser">${esc(compact || !p.address ? `:${p.port}` : new URL(p.address).host)}</button>`;
    return `<span class="launch live${warm}">${label}<button class="stop" data-act="stop" title="Stop it">Stop</button></span>`;
  }
  if (st === 'installing' || st === 'starting') {
    const segs = !wasInstalling.has(p.id) ? '<span class="sg go"></span>' : st === 'installing' ? '<span class="sg go"></span><span class="sg"></span>' : '<span class="sg done"></span><span class="sg go"></span>';
    return `<span class="launch working"><span class="lab">${st === 'installing' ? 'Installing…' : 'Starting…'}</span><button class="stop" data-act="stop" title="Stop launching">✕</button><span class="bars" aria-hidden="true">${segs}</span></span>`;
  }
  if (st === 'stopping') return '<span class="launch stopping"><span class="lab">Stopping…</span></span>';
  if (p.foreign.length) return p.kind === 'window' ? '' : '<button class="launch" data-act="open">Open</button>';
  if (st === 'failed') return '<span class="launch failed"><span class="lab">Failed</span><button class="stop" data-act="launch" title="Launch it again">Retry</button></span>';
  if (p.kind === 'library') return '';
  return `<button class="launch" data-act="launch">${installs(p) ? 'Install and launch' : 'Launch'}</button>`;
}

// Live site check (the service asks at most every 10 minutes, only while this page is open).
function liveTip(p) {
  const l = p.liveStatus;
  if (!l) return `Live site: ${p.liveUrl}`;
  const when = ago(l.checkedAt);
  return l.ok ? `Live site: ${p.liveUrl}\nAnswered ${l.status} in ${l.ms} ms, checked ${when}` : `Live site not answering: ${p.liveUrl}\n${l.status ?? l.error}, checked ${when}`;
}

// Fixed icon slots so each kind sits in the same column on every row; a missing one leaves its slot empty.
function iconButtons(p) {
  const slot = (html) => html || '<span></span>';
  return `<div class="icons">${[
    slot(p.liveUrl && `<a class="ib live" href="${esc(p.liveUrl)}" target="_blank" rel="noopener" title="${esc(liveTip(p))}">${GLOBE}${p.liveStatus ? `<span class="pip ${p.liveStatus.ok ? 'up' : 'down'}"></span>` : ''}</a>`),
    slot(p.repoUrl && `<a class="ib" href="${esc(p.repoUrl)}" target="_blank" rel="noopener" title="${esc(forge(p.repoUrl))}: ${esc(p.repoUrl)}">${repoIcon(p.repoUrl)}</a>`),
    slot(p.phone && `<button class="ib" data-act="phone" title="Open on phone (restarts it on the local network)">${PHONE}</button>`),
    // grey: no session yet (a click starts one); in colour: it has one; a pulsing blue dot: the assistant is working in it
    slot(AI?.can.open && `<button class="ib claude${p.assistant ? '' : ' none'}" data-act="assistant" title="${esc(claudeTip(p))}">${AI_ICON}${p.assistant?.waiting ? '<span class="pip wait"></span>' : p.assistant?.working ? '<span class="pip work"></span>' : ''}</button>`),
    `<button class="ib" data-act="editor" title="Open in ${esc(EDITOR)}">${CODE}</button>`,
    `<button class="ib" data-act="finder" title="Show in Finder">${FOLDER}</button>`,
    `<button class="ib pin${p.pinned ? ' on' : ''}" data-act="${p.pinned ? 'unpin' : 'pin'}" title="${p.pinned ? 'Unpin' : 'Pin to the top of its group'}">${PIN(p.pinned)}</button>`,
    `<button class="ib hide" data-act="${p.hidden ? 'unhide' : 'hide'}" title="${p.hidden ? 'Show again' : 'Hide from the dashboard'}">${p.hidden ? EYE : EYE_OFF}</button>`,
  ].join('')}</div>`;
}

const iconSrc = (p) => `/api/icon/${enc(p.id)}?v=${Date.now() >> 14}`;

/** A launch that failed on a taken port: who holds it, and a fix when Oberth may stop the holder. */
function conflictBox(p) {
  const c = p.conflict;
  if (!c || statusOf(p) !== 'failed') return '';
  const h = c.holder;
  const who = h.kind === 'other' ? `<code>${esc(h.command ?? 'a process')}</code> (pid ${h.pid}${h.cwd ? `, in <code>${esc(h.cwd)}</code>` : ''}), which isn't one of Oberth's projects`
    : h.projectId === p.id ? `a leftover server of this project (pid ${h.pid})`
    : h.kind === 'launched' ? `<b>${esc(h.name)}</b>, started here` : `a leftover server of <b>${esc(h.name)}</b> (pid ${h.pid})`;
  const fix = h.kind === 'other' ? '' : `<button class="btn stop" data-act="free-port">${h.kind === 'launched' ? `Stop ${esc(h.name)} and retry` : 'Stop it and retry'}</button>`;
  return `<div class="fix"><span>Port ${c.port} is held by ${who}.</span>${fix}</div>`;
}

// beside the name: whether it needs you, its status (unless the grouping says it), Released, and what needs a look
function nameExtras(p) {
  return `${agenda.needs.some((it) => it.projectId === p.id) ? '<span class="needdot" title="Needs you"></span>' : ''}${groupBy !== 'status' ? stMark(p) : ''}${releasedChip(p.about, p.id)}${hungChip(p)}${errChip(p)}${checkChip(p)}${claudeChip(p)}${gitChips(p.git)}${p.needsInstall && p.kind !== 'library' && !ACTIVE.includes(statusOf(p)) ? `<span class="chip">Needs ${pm(p)} install</span>` : ''}`;
}

function row(p) {
  return `<div class="row ${rowClass(p)}${p.id === selected ? ' sel' : ''}" data-id="${esc(p.id)}">
    ${pic(p)}
    <div class="who"><h3><span class="nm">${esc(p.name)}</span>${nameExtras(p)}</h3>${rowLine(p)}${conflictBox(p)}</div>
    ${iconButtons(p)}${whenCell(p)}<div class="main">${ctl(p, true)}</div></div>`;
}

// Beside the title only what went wrong; what runs is in the Running now section.
function summary(visible) {
  const failed = visible.filter((p) => statusOf(p) === 'failed').length;
  return failed ? `<span class="bad">${capital(say(failed))} launch${failed === 1 ? '' : 'es'} failed</span>` : '';
}

// ---------- the Agenda: what is waiting for the owner (see docs/architecture.md, "The Agenda") ----------

const mainLabel = (it, p) => ({ session: 'Open session', background: 'Open in Terminal', assistant: p?.assistant ? 'Open session' : 'New session', tab: { about: 'About', output: 'Show output' }[it.action.tab] ?? 'Git', 'backup-log': 'Show log', url: it.action.url?.startsWith('https://github.com/') ? 'Open on GitHub' : 'Open site', review: 'Open review' })[it.action.kind];

const backOn = (ms) => new Date(ms).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
// when something put off comes back, read forward: "today at 17:37", "tomorrow at 09:00", "on Monday at 09:00", then the date
function backWhen(ms) {
  const d = new Date(ms), mid = new Date(); mid.setHours(0, 0, 0, 0);
  const days = Math.floor((new Date(d).setHours(0, 0, 0, 0) - mid) / 86_400_000);
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  if (days <= 0) return `today at ${hm}`;
  if (days === 1) return `tomorrow at ${hm}`;
  if (days < 7) return `on ${d.toLocaleDateString([], { weekday: 'long' })} at ${hm}`;
  return `on ${backOn(ms)}`;
}

function agendaRow(it) {
  const p = projects.find((x) => x.id === it.projectId);
  const held = !!it.laterUntil;
  // a held item keeps its level's look, toned down; Needs you is said by its heading, in orange
  const needs = it.level === 'needs' && !held;
  const age = held ? `<span class="age" title="Put off with Later; it comes back by itself then, or sooner if it changes">Back ${esc(backWhen(it.laterUntil))}</span>` : `<span class="age">${timeHtml(it.since, true)}</span>`;
  const acts = held ? '<button class="later" data-ag="back">Bring back</button>'
    : `${it.source === 'ask' ? '<button class="later" data-ag="done">Done</button>' : ''}<button class="later" data-ag="later">Later</button>`;
  return `<div class="arow ${needs ? 'needs' : 'quiet'}${held ? ' held' : ''}" data-agkey="${esc(it.key)}"${p ? ` data-agid="${esc(p.id)}"` : ''}>
    ${p ? `<img src="${iconSrc(p)}" alt="">` : `<span class="badge">${WARN}</span>`}
    <div><div class="t">${esc(it.title)}</div><div class="p"><b>${esc(it.where)}</b>${held && it.level === 'needs' ? '<span>Was in Needs you</span>' : ''}${it.detail ? `<span>${esc(it.detail)}</span>` : ''}</div></div>
    ${age}
    <span class="mains">${it.fix && AI?.can.openNew ? `<button class="btn" data-ag="fix" title="${esc(`A new ${AI.label} session in ${it.where}, with this typed in for you to read and send:\n\n${it.fix}`)}">Ask ${esc(AI.label)}</button>` : ''}
    <button class="btn ${needs ? 'go' : ''}" data-ag="open">${esc(mainLabel(it, p))}</button></span>
    <span class="acts">${acts}</span>
  </div>`;
}

function renderAgenda() {
  const h = agenda.health;
  const notes = [h?.sessions && !h.sessions.ok && `Can't read ${AI?.label ?? 'the assistant'}'s sessions, so this list may be missing items.`, h?.activity && !h.activity.ok && `Can't ask ${AI?.label ?? 'the assistant'} what its sessions are doing, so a permission prompt may show late.`, h?.search && !h.search.ok && "Can't keep the search index up to date, so search may miss what was said recently, or match only one exact phrase.", h?.backup && !h.backup.ok && "Can't read the backup log.", h?.outside && !h.outside.ok && `${h.outside.error}, so issues from others may be missing.`].filter(Boolean);
  const later = agenda.later ?? [];
  $('#agenda').hidden = !agenda.needs.length && !agenda.look.length && !later.length && !notes.length;
  $('#ag-needs-box').hidden = !agenda.needs.length;
  $('#ag-look-box').hidden = !agenda.look.length;
  $('#ag-later-box').hidden = !later.length;
  // no bare counts beside the headings: a folded list says what it holds in words, Later when it comes back
  const things = (n) => `${capital(say(n))} thing${n === 1 ? '' : 's'}`;
  $('#ag-look-note').textContent = agenda.look.length ? things(agenda.look.length) : '';
  const back = later.length ? Math.min(...later.map((it) => it.laterUntil)) : 0;
  $('#ag-later-note').textContent = later.length ? `${things(later.length)}, back from ${backOn(back)}` : '';
  // the Agenda on its own, with nothing that needs you: say so, and when what was put off comes back
  $('#ag-calm').hidden = agenda.needs.length > 0 || (!agenda.look.length && !later.length);
  $('#ag-calm-later').textContent = later.length ? `${capital(say(later.length))} thing${later.length === 1 ? ' is' : 's are'} put off until ${backOn(back)}. ${later.length === 1 ? 'It comes' : 'They come'} back by ${later.length === 1 ? 'itself' : 'themselves'} then, or sooner if ${later.length === 1 ? 'it changes' : 'they change'}.` : '';
  const nNeeds = agenda.needs.length;
  if ($('#nav-need')) { $('#nav-need').textContent = nNeeds || ''; $('#nav-need').title = nNeeds ? `${capital(say(nNeeds))} thing${nNeeds === 1 ? ' needs' : 's need'} you` : ''; }
  $('#ag-health').hidden = !notes.length;
  $('#ag-health').textContent = notes.join(' ');
  // Worth a look starts folded: for this key the remembered set means open
  const shut = !folded.has('agenda:look');
  $('#ag-look-box').classList.toggle('folded', shut);
  $('#ag-look-box h2').setAttribute('aria-expanded', String(!shut));
  // Later starts folded too, by the same rule
  const shutLater = !folded.has('agenda:later');
  $('#ag-later-box').classList.toggle('folded', shutLater);
  $('#ag-later-box h2').setAttribute('aria-expanded', String(!shutLater));
  // rewrite only on change, as with the project rows
  for (const [box, list] of [[$('#ag-needs'), agenda.needs], [$('#ag-look'), agenda.look], [$('#ag-later'), later]]) {
    const html = list.map(agendaRow).join('');
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }
}

async function refreshAgenda() {
  if (!mod('agenda')) return;
  try {
    const r = await fetch('/api/agenda', { headers: auth });
    if (!r.ok) return;
    agenda = await r.json();
    render();
  } catch { /* the offline note already says so */ }
}

async function agendaAct(key, what, anchor) {
  const it = [...agenda.needs, ...agenda.look, ...(agenda.later ?? [])].find((x) => x.key === key);
  if (!it) return;
  if (what === 'open' && it.action.kind === 'tab') return select(it.projectId, it.action.tab);
  if (what === 'open' && it.action.kind === 'review') { location.href = `/logbook?week=${encodeURIComponent(it.action.start)}`; return; }
  if (what === 'open') await post('/api/agenda/open', { key });
  if (what === 'later') return laterMenu(key, anchor);
  if (what === 'back') await post('/api/agenda/back', { key });
  if (what === 'fix') await post('/api/agenda/fix', { key });
  if (what === 'done') await post(`/api/agenda/asks/${enc(key.slice('ask:'.length))}/done`);
  await refreshAgenda();
}

// Projects with something for the owner to do: what the Agenda holds for them, Later included, and what the row's
// chips already show (uncommitted or unpushed work, a failed launch or check) even before the Agenda's thresholds pass.
function toDo(p) {
  if ([...agenda.needs, ...agenda.look, ...(agenda.later ?? [])].some((it) => it.projectId === p.id)) return true;
  return !!(p.git?.changed || p.git?.ahead || statusOf(p) === 'failed' || p.checks.some((n) => p.scripts?.[n]?.status === 'failed'));
}

function render() {
  renderAgenda();
  const running = [], hidden = [];
  const grouping = GROUPINGS[groupBy];
  const groups = Object.fromEntries(Object.keys(grouping.groups).map((k) => [k, []]));
  // the status filter narrows the lists; running projects always show
  const shown = (p) => statusFilter === 'all' || (EXTRA_FILTERS[statusFilter] ? EXTRA_FILTERS[statusFilter].of(p) : statusFilter === 'todo' ? toDo(p) : statusFilter === 'released' ? !!p.about?.released : (p.about?.status ?? 'active') === statusFilter);
  for (const p of projects) {
    if (statusOf(p) !== 'running') lit.delete(p.id);
    if (p.hidden) { hidden.push(p); continue; }
    if (ACTIVE.includes(statusOf(p))) running.push(p);
    // a group the grouping doesn't know (a hand-edited status) falls into its first group rather than vanishing
    if ((ACTIVE.includes(statusOf(p)) && !EXTRA_FILTERS[statusFilter]) || shown(p)) (groups[grouping.of(p)] ?? Object.values(groups)[0]).push(p);
  }
  // no counts beside the headings; only folded Hidden says how many it holds, in words
  const fill = (sec, list, label) => {
    sec.hidden = list.length === 0;
    if (label) $('.count', sec).textContent = label(list.length);
    // rewrite only on change: icons are served no-store, so a rewrite refetches every one of them
    const html = list.map(row).join('');
    if (sec.dataset.html !== html) { $('.list', sec).innerHTML = html; sec.dataset.html = html; }
  };
  fill($('[data-group="hidden"]'), byRecent(hidden), (n) => `Show the ${say(n)} hidden project${n === 1 ? '' : 's'}`);
  // one section per group, made once per grouping and kept, so unchanged lists aren't rewritten
  const box = $('#groups');
  if (box.dataset.by !== groupBy) {
    box.dataset.by = groupBy;
    box.innerHTML = Object.entries(grouping.groups).map(([k, title]) => `<section data-group="${groupBy}:${k}" hidden><h2 class="fold" data-fold="${groupBy}:${k}" tabindex="0" role="button"><span class="caret"></span>${groupBy === 'status' ? mark(k) : ''}${esc(title)}<span class="gsub">${esc(grouping.sub?.[k] ?? '')}</span><span class="order"></span></h2><div class="list"></div></section>`).join('');
  }
  for (const [k, list] of Object.entries(groups)) {
    const key = `${groupBy}:${k}`;
    const sec = $(`[data-group="${key}"]`, box);
    const shut = folded.has(key);
    sec.classList.toggle('folded', shut);
    $('h2', sec).setAttribute('aria-expanded', String(!shut));
    $('.order', sec).textContent = capital(SORTS[sortBy].head);
    fill(sec, ordered(list)); // a folded group keeps its rows; CSS hides them, so unfolding rewrites nothing
  }
  $('#group-by').value = groupBy;
  $('#sort-by').value = sortBy;
  $('#summary').innerHTML = summary(projects.filter((p) => !p.hidden));
  // All and To do always help; the status buttons only once some project has a status or Released
  const statuses = projects.some((p) => p.about?.status || p.about?.released);
  for (const b of document.querySelectorAll('[data-sfilter]')) b.hidden = !statuses && !['all', 'todo'].includes(b.dataset.sfilter);
  $('[data-sfilter="released"]').parentElement.hidden = !statuses;
  for (const b of document.querySelectorAll('[data-sfilter]')) { b.classList.toggle('on', b.dataset.sfilter === statusFilter); b.title = b.dataset.sfilter === 'todo' ? TODO_MEANS : STATUS_MEANS[b.dataset.sfilter] ?? ''; }
  $('#banners').querySelectorAll('.leftover').forEach((e) => e.remove());
  for (const p of projects) for (const f of p.foreign) {
    const b = document.createElement('div');
    b.className = 'banner leftover';
    b.innerHTML = `<span class="dot foreign"></span><span><b>${esc(p.name)}</b> is running on :${f.port}, but Oberth didn't start it (probably an old session).</span>
      <span class="acts">${p.kind === 'window' ? '' : `<a class="btn" href="${esc(p.foreignUrl)}" target="_blank">Open</a>`}<button class="btn stop" data-foreign="${f.pid}">Stop it</button></span>`;
    $('#banners').append(b);
  }
  const fx = EXTRA_FILTERS[statusFilter];
  $('#fchip').hidden = !fx;
  if (fx) $('#fchip').innerHTML = `Showing only: ${esc(fx.chip)}<button data-sfilter="all" aria-label="Show every project">✕</button>`;
  renderResume();
  renderSince();
  renderNow();
  renderDrawer();
  paintTails();
  renderFirstRun();
  renderPageView();
  updateLaunchToast();
  setFavicon();
  if (typeof renderIdeas === 'function') renderIdeas(); // project names and icons in the Ideas view
}

// ---------- Where you left off: the three projects worked on last, the latest large ----------

const commitCache = new Map(); // id → { at, c }: the newest commit, for its card
let commitsLoading = false;
async function loadCommits(ids) {
  if (commitsLoading) return;
  commitsLoading = true;
  for (const id of ids) {
    const old = commitCache.get(id);
    if (old && Date.now() - old.at < 60_000) continue;
    try {
      const r = await fetch(`/api/projects/${enc(id)}/git`);
      commitCache.set(id, { at: Date.now(), c: r.ok ? (await r.json())?.commits?.[0] ?? null : old?.c ?? null });
    } catch { commitCache.set(id, { at: Date.now(), c: old?.c ?? null }); }
  }
  commitsLoading = false;
  renderResume();
}
let resumeHtml = '';
function renderResume() {
  const sec = $('#resume');
  const list = projects.filter((p) => !p.hidden).sort(SORTS.recent.cmp).slice(0, 3);
  // with a project or two the list below says it all
  sec.hidden = list.length < 3;
  if (sec.hidden) return;
  if (list.some((p) => !commitCache.has(p.id) || Date.now() - commitCache.get(p.id).at > 60_000)) loadCommits(list.map((p) => p.id));
  const last = (p) => commitCache.get(p.id)?.c;
  const end = (p) => ctl(p) || `<button class="btn quiet" data-act="editor">Open in ${esc(EDITOR)}</button>`;
  const [p, ...rest] = list;
  const big = `<article class="rcard big ${rowClass(p)}${p.id === selected ? ' sel' : ''}" data-id="${esc(p.id)}">
    <div class="rhead">${pic(p, 'xl')}<div style="min-width:0"><div class="nm">${esc(p.name)}</div>${p.about?.description ? `<p>${esc(firstSentence(p.about.description))}</p>` : ''}</div></div>
    <dl class="said">${last(p) ? `<dt>Last work</dt><dd><span class="msg">${esc(last(p).subject)}</span><br><span class="note">${timeHtml(last(p).time, true)}</span></dd>` : ''}${p.about?.notes ? `<dt>Next</dt><dd>${esc(firstSentence(p.about.notes))}</dd>` : ''}</dl>
    <div class="rfoot">${stMark(p)}<span class="sp"></span>${end(p)}</div></article>`;
  const minis = rest.map((q) => `<article class="rcard mini ${rowClass(q)}${q.id === selected ? ' sel' : ''}" data-id="${esc(q.id)}">
    <div class="rhead">${pic(q, 'lg')}<div style="min-width:0"><div class="nm">${esc(q.name)}</div>${last(q) ? `<div class="msg" title="${esc(last(q).subject)}">${esc(last(q).subject)}</div>` : ''}</div></div>
    <div class="rfoot">${stMark(q)}<span class="when">${timeHtml(q.recency, true)}</span><span class="sp"></span>${ctl(q, true) || end(q)}</div></article>`).join('');
  const html = `${big}<div class="rminis">${minis}</div>`;
  if (html !== resumeHtml) { resumeHtml = html; $('#resume-cards').innerHTML = html; }
}

// ---------- Now: what is live and what waits for you, beside the list (the Agenda in full is at #agenda) ----------

function nowAgenda(it) {
  const p = projects.find((x) => x.id === it.projectId);
  const held = !!it.laterUntil;
  const needs = it.level === 'needs' && !held;
  const age = held ? `Back ${backWhen(it.laterUntil)}` : it.since ? capital(ago(it.since)) : '';
  const acts = held ? '<button class="later" data-ag="back">Bring back</button>'
    : `${needs && it.fix && AI?.can.openNew ? `<button class="btn" data-ag="fix">Ask ${esc(AI.label)}</button>` : ''}<button class="btn${needs ? ' go' : ''}" data-ag="open">${esc(mainLabel(it, p))}</button>${it.source === 'ask' ? '<button class="later" data-ag="done">Done</button>' : ''}<button class="later" data-ag="later">Later</button>`;
  return `<div class="nitem" data-agkey="${esc(it.key)}"${p ? ` data-agid="${esc(p.id)}"` : ''}>${p ? pic(p, 'sm') : `<span class="badge">${WARN}</span>`}<div style="min-width:0"><b class="nm">${esc(it.where)}</b><span class="t">${esc(it.title)}</span>${age ? `<span class="age">${esc(age)}</span>` : ''}<div class="acts">${acts}</div></div></div>`;
}
function nowRunning(p) {
  const st = statusOf(p);
  if (st === 'running' && p.notRespondingSince) return `<div class="nitem nrun ${rowClass(p)}" data-id="${esc(p.id)}">${pic(p, 'sm')}<div style="min-width:0"><b class="nm">${esc(p.name)}</b><span class="sub bad" title="${esc(`Since ${ago(p.notRespondingSince)}; the output may say why`)}">Not responding</span></div>${ctl(p, true)}</div>`;
  const sub = { running: p.startedAt ? `For ${upFor(p.startedAt)}` : 'Running', installing: 'Installing', starting: 'Starting', stopping: 'Stopping', failed: 'Failed' }[st] ?? '';
  return `<div class="nitem nrun ${rowClass(p)}" data-id="${esc(p.id)}">${pic(p, 'sm')}<div style="min-width:0"><b class="nm">${esc(p.name)}</b><span class="sub">${esc(sub)}</span></div>${ctl(p, true)}</div>`;
}
let nowHtml = '';
function renderNow() {
  const later = agenda.later ?? [];
  const live = projects.filter((p) => !p.hidden && (ACTIVE.includes(statusOf(p)) || statusOf(p) === 'failed')).sort(busyFirst);
  const serving = live.filter((p) => statusOf(p) === 'running').length;
  let h = '';
  const hh = agenda.health;
  const unread = [hh?.sessions && !hh.sessions.ok && [`Can't read ${AI?.label ?? 'the assistant'}'s sessions`, 'So asks and waiting sessions may be missing here; the rest of the page is current. Oberth keeps trying.'],
    hh?.activity && !hh.activity.ok && [`Can't ask ${AI?.label ?? 'the assistant'} what its sessions are doing`, 'So a session waiting for your permission may show late, as a guess after 15 minutes.'],
    hh?.backup && !hh.backup.ok && ["Can't read the backup log", 'So a failed backup may not show here.'], hh?.outside && !hh.outside.ok && [hh.outside.error, 'So issues from others may be missing.']].filter(Boolean);
  h += unread.map(([b, t]) => `<div class="unread"><b>${esc(b)}</b>${esc(t)}</div>`).join('');
  if (agenda.needs.length) h += `<section class="box needs"><h2><span class="needdot"></span>Needs you</h2><div class="nlist">${agenda.needs.map(nowAgenda).join('')}</div></section>`;
  h += `<section class="box"><h2>Running${serving > 1 ? '<button class="btn stop" id="stop-all">Stop all</button>' : ''}</h2>${live.length ? `<div class="nlist">${live.map(nowRunning).join('')}</div>` : '<p>Nothing is running.</p>'}</section>`;
  h += idleBox();
  if (agenda.look.length) h += `<section class="box"><h2>Worth a look</h2><div class="nlist">${agenda.look.map(nowAgenda).join('')}</div></section>`;
  if (later.length) h += `<section class="box"><h2>Coming back</h2><div class="nlist">${later.map(nowAgenda).join('')}</div></section>`;
  if (h !== nowHtml) { nowHtml = h; $('#now').innerHTML = h; }
}

// ---------- output tails: the newest lines of a launch, for its row, the Now column and the drawer ----------

let tailBusy = false;
async function pollTails() {
  if (tailBusy) return;
  tailBusy = true;
  let failedNew = false;
  try {
    for (const p of projects) {
      const st = statusOf(p);
      const want = st === 'installing' || st === 'starting' || (st === 'failed' && !tails.has(p.id));
      if (!want) { if (st !== 'failed') tails.delete(p.id); continue; }
      const t = tails.get(p.id);
      const r = await fetch(`/api/projects/${enc(p.id)}/log${t ? `?from=${t.offset}` : ''}`, { headers: auth });
      if (!r.ok) { if (!t) tails.set(p.id, { offset: 0, lines: [], rest: '' }); continue; }
      const start = Number(r.headers.get('X-Log-From'));
      const size = Number(r.headers.get('X-Log-Size'));
      const same = t && start === t.offset; // a new launch rewrites the log from 0: start over
      const parts = ((same ? t.rest : '') + await r.text()).split('\n');
      const rest = parts.pop() ?? '';
      const fresh = ansiLines(parts.join('\n')).map((l) => l.plain.trim()).filter(Boolean);
      tails.set(p.id, { offset: size, lines: [...(same ? t.lines : []), ...fresh].slice(-8), rest: ansiLines(rest)[0]?.plain.trim() ?? '' });
      if (st === 'failed') failedNew = true;
    }
  } catch { /* service briefly unreachable; the next round retries */ }
  tailBusy = false;
  paintTails();
  if (failedNew && selected) renderDrawer(); // the Failed box shows the last lines
}
function paintTails() {
  for (const el of document.querySelectorAll('[data-line]')) {
    const p = projects.find((x) => x.id === el.dataset.line);
    if (!p) continue;
    const l = tailLine(p) || (statusOf(p) === 'installing' ? `${pm(p)} install` : 'Waiting for its first line of output');
    if (el.textContent !== l) { el.textContent = l; el.title = l; }
  }
}

async function refresh() {
  try {
    const r = await fetch('/api/projects?live=1');
    projects = await r.json();
    $('#offline').hidden = true;
  } catch { $('#offline').hidden = false; return; }
  // A launch that just failed opens its output, so the error is in front of you.
  for (const p of projects) {
    const before = prevStatus.get(p.id);
    if (loaded && p.status === 'failed' && before && before !== 'failed') { select(p.id, 'output'); filter = 'errors'; drawnErrors = ''; askBrief = null; }
    prevStatus.set(p.id, p.status);
  }
  if (selected && !projects.some((p) => p.id === selected)) select(null);
  loaded = true;
  render();
}

// ---------- drawer ----------

function select(id, wantTab) {
  if (id !== selected) { resetLog(); filter = 'all'; openLogs.clear(); aboutEditing = false; aboutHtml = ''; infoEditing = false; }
  selected = id;
  if (wantTab) tab = wantTab;
  store.set('selected', id); store.set('tab', tab);
  $('#body').classList.toggle('open', !!id);
  render();
  if (id) tick(true);
}

function renderDrawer() {
  const p = projects.find((x) => x.id === selected);
  $('#drawer').hidden = !p;
  $('#body').classList.toggle('open', !!p);
  if (!p) return;
  const d = $('#drawer');
  d.dataset.id = p.id;
  d.className = rowClass(p); // the lamp on the icon follows the launch, as on the row
  if ($('#d-name').textContent !== p.name) { $('#d-name').textContent = p.name; $('#d-icon').src = iconSrc(p); }
  const lamp = $('#d-icon-btn .lamp');
  const warm = statusOf(p) === 'running' && Date.now() < (lit.get(p.id) ?? 0);
  if (lamp.classList.contains('warm') !== warm) lamp.classList.toggle('warm', warm);
  const desc = p.about?.description ?? '';
  if ($('#d-desc').textContent !== desc) $('#d-desc').textContent = desc;
  const meta = $('#d-status');
  meta.className = `meta${statusOf(p) === 'failed' || rowError.has(p.id) ? ' failed' : ''}`;
  const kind = { window: 'Window app', site: 'Site', library: 'Library or tool' }[p.kind] ?? 'App';
  const err = rowError.get(p.id);
  const line = statusBtn(p) + releasedChip(p.about, p.id) + hungChip(p) + errChip(p) + checkChip(p) + claudeChip(p) + gitChips(p.git)
    + (err ? `<span>Couldn't do that: ${esc(err)}</span>` : `<span>${kind}</span><span>Last worked on ${timeHtml(p.recency)}</span>`);
  if (meta.dataset.html !== line) { meta.innerHTML = line; meta.dataset.html = line; }
  // the launch control, then the row's icons with their words, in the same order as on the row
  const tools = [
    p.liveUrl && `<a class="btn tool" href="${esc(p.liveUrl)}" target="_blank" rel="noopener" title="${esc(liveTip(p))}">${GLOBE}Live${p.liveStatus ? `<span class="pip ${p.liveStatus.ok ? 'up' : 'down'}"></span>` : ''}</a>`,
    p.repoUrl && `<a class="btn tool" href="${esc(p.repoUrl)}" target="_blank" rel="noopener">${repoIcon(p.repoUrl)}${esc(forge(p.repoUrl))}</a>`,
    p.phone && `<button class="btn tool" data-act="phone">${PHONE}Phone</button>`,
    AI?.can.open && `<button class="btn tool claude${p.assistant ? '' : ' none'}" data-act="assistant" title="${esc(claudeTip(p))}">${AI_ICON}${p.assistant ? esc(short(p.assistant.title, 24)) : `New ${esc(AI.label)} session`}</button>`,
    `<button class="btn tool" data-act="editor">${CODE}${esc(EDITOR)}</button>`,
    `<button class="btn tool" data-act="finder">${FOLDER}Finder</button>`,
    `<button class="btn tool" data-act="${p.pinned ? 'unpin' : 'pin'}">${PIN(p.pinned)}${p.pinned ? 'Pinned' : 'Pin'}</button>`,
  ].filter(Boolean).join('');
  const acts = ctl(p) + tools;
  if ($('#d-acts').innerHTML !== acts) $('#d-acts').innerHTML = acts;
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.dataset.tab === tab);
  for (const t of TABS) $(`#p-${t}`).hidden = tab !== t;
  // a dot on Output: blue while it starts, green while it runs, red for errors or a failed launch (the number in words on hover)
  const st = statusOf(p);
  const errs = ACTIVE.includes(st) ? p.errors : 0;
  const nOut = $('#n-output');
  const dot = errs || st === 'failed' ? '' : st === 'running' ? 'ok' : ACTIVE.includes(st) ? 'busy' : null;
  nOut.textContent = dot === null ? '' : '•';
  nOut.className = `n ${dot ?? ''}`;
  nOut.title = errs ? `${capital(plural(errs, 'error'))} since this launch` : st === 'failed' ? 'The launch failed' : st === 'running' ? 'Running' : ACTIVE.includes(st) ? 'Starting' : '';
  $('[data-filter="errors"]').title = errs ? nOut.title : '';
  // the run before this launch, kept by the service, so a crash's output survives the relaunch that tries again
  const prevBtn = $('[data-filter="previous"]');
  prevBtn.hidden = !p.previousRunAt;
  prevBtn.title = p.previousRunAt ? `The output of the run before this launch, which ended ${ago(p.previousRunAt)}` : '';
  if (filter === 'previous' && !p.previousRunAt) filter = 'all';
  for (const b of document.querySelectorAll('[data-filter]')) b.classList.toggle('on', b.dataset.filter === filter);
  const runs = Object.values(p.scripts ?? {});
  const nScripts = $('#n-scripts');
  const failed = p.checks.some((n) => p.scripts?.[n]?.status === 'failed');
  nScripts.textContent = runs.some((r) => r.status === 'running') ? '…' : failed ? '✗' : '';
  nScripts.classList.toggle('run', nScripts.textContent === '…');
  if (tab === 'output') drawOutHead(p);
  const box = runBox(p);
  if ($('#d-run').dataset.html !== box) { $('#d-run').innerHTML = box; $('#d-run').dataset.html = box; paintTails(); }
}

/** The top of Overview: Running with its address, Launching with its steps, or what went wrong. */
function runBox(p) {
  const st = statusOf(p);
  if (st === 'running') {
    return `<div class="runbox"><h4>Running</h4><dl class="kv">${p.address && p.mode === 'local' && p.kind !== 'window' ? `<dt>Address</dt><dd><a href="${esc(p.address)}" target="_blank" rel="noopener">${esc(new URL(p.address).host)}</a></dd>` : ''}${p.port ? `<dt>This launch</dt><dd><code>127.0.0.1:${p.port}</code></dd>` : ''}${p.startedAt ? `<dt>Up</dt><dd title="${esc(exactTime(p.startedAt))}">For ${upFor(p.startedAt)}</dd>` : ''}${p.mode === 'lan' ? '<dt>Mode</dt><dd>Phone mode, on the local network</dd>' : ''}</dl></div>`;
  }
  if (st === 'installing' || st === 'starting') {
    const steps = [...(wasInstalling.has(p.id) ? [['installing', 'Installing packages', `${pm(p)} install`]] : []),
      ['starting', p.kind === 'window' ? 'Starting it, and waiting for its window' : 'Starting the dev server, and waiting for its page', p.kind === 'window' ? '' : 'Ready once the page answers']];
    const at = steps.findIndex(([k]) => k === st);
    const cls = (i) => (i < at ? 'done' : i === at ? 'now' : '');
    return `<div class="workbox"><h4>Launching</h4><ol class="steps">${steps.map(([, b, sub], i) => `<li class="${cls(i)}"><span class="ck ${cls(i)}">${i < at ? '✓' : ''}</span><div><b>${esc(b)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div></li>`).join('')}</ol><div class="live-line" data-line="${esc(p.id)}"></div></div>`;
  }
  if (st === 'failed') {
    const lines = tails.get(p.id)?.lines.slice(-4) ?? [];
    return `<div class="failbox"><h4>It stopped with an error</h4><p>${esc(p.error)}</p>${conflictBox(p)}${lines.length ? `<pre>${lines.map(esc).join('\n')}</pre>` : ''}<div class="acts"><button class="btn" data-act="launch">Retry</button><button class="btn quiet" data-act="output">Show the output</button></div></div>`;
  }
  return '';
}

// Output: the log is fetched incrementally (?from=offset) and kept raw; ANSI colours become spans.
const log = { id: null, text: '', offset: 0, clearedAt: 0, busy: false };
function resetLog() { Object.assign(log, { id: null, text: '', offset: 0, clearedAt: 0 }); $('#term').innerHTML = ''; $('#term').dataset.drawn = ''; $('#out-q').value = ''; drawnErrors = ''; }

async function fetchLog(p) {
  const from = log.id === p.id ? log.offset : null;
  const r = await fetch(`/api/projects/${enc(p.id)}/log${from == null ? '' : `?from=${from}`}`, { headers: auth });
  if (!r.ok) return false;
  const start = Number(r.headers.get('X-Log-From'));
  const chunk = await r.text();
  // a new launch rewrites the log from 0: start over
  const restarted = log.id !== p.id || start !== log.offset;
  if (restarted) { log.text = ''; log.clearedAt = 0; }
  log.id = p.id;
  log.offset = Number(r.headers.get('X-Log-Size'));
  if (!chunk && !restarted) return false;
  log.text = (log.text + chunk).slice(-400_000);
  return true;
}

const FG = ['#777', '#ff7b72', '#7ee07e', '#ffd479', '#79b8ff', '#d2a8ff', '#76e3ea', '#ddd'];
const FG_BRIGHT = ['#999', '#ffa198', '#a5f0a5', '#ffe9a8', '#a5d6ff', '#e2c5ff', '#b3f0ff', '#fff'];
const xterm = (n) => (n < 8 ? FG[n] : n < 16 ? FG_BRIGHT[n - 8] : undefined);

function applySgr(st, params) {
  const c = params ? params.split(';').map(Number) : [0];
  for (let i = 0; i < c.length; i++) {
    const n = c[i];
    if (n === 0) { for (const k in st) delete st[k]; }
    else if (n === 1) st.bold = true; else if (n === 2) st.dim = true; else if (n === 22) { st.bold = false; st.dim = false; }
    else if (n === 3) st.italic = true; else if (n === 23) st.italic = false;
    else if (n === 4) st.under = true; else if (n === 24) st.under = false;
    else if (n >= 30 && n <= 37) st.fg = FG[n - 30]; else if (n >= 90 && n <= 97) st.fg = FG_BRIGHT[n - 90]; else if (n === 39) st.fg = undefined;
    else if (n >= 40 && n <= 47) st.bg = FG[n - 40]; else if (n === 49) st.bg = undefined;
    else if (n === 38 || n === 48) {
      const key = n === 38 ? 'fg' : 'bg';
      if (c[i + 1] === 5) { st[key] = xterm(c[i + 2]); i += 2; }
      else if (c[i + 1] === 2) { st[key] = `rgb(${c[i + 2]},${c[i + 3]},${c[i + 4]})`; i += 4; }
    }
  }
}
const cssOf = (st) => [st.fg && `color:${st.fg}`, st.bg && `background:${st.bg}`, st.bold && 'font-weight:600', st.dim && 'opacity:.6', st.italic && 'font-style:italic', st.under && 'text-decoration:underline'].filter(Boolean).join(';');

/** Splits raw output into lines of { html, plain }, carrying colour state across lines. */
function ansiLines(text, mark) {
  const st = {};
  const lines = [];
  const clean = text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, ''); // OSC (terminal titles, hyperlinks)
  for (let line of clean.split('\n')) {
    // a carriage return redraws the line (spinners, progress): keep what was drawn last
    if (line.includes('\r')) line = line.split('\r').filter(Boolean).pop() ?? '';
    let html = '', plain = '', last = 0, m;
    const push = (t) => {
      if (!t) return;
      plain += t;
      // markers survive esc(), then become <mark> tags, so a search never cuts into an entity
      const h = mark ? esc(t.replace(mark, '\u0000$&\u0001')).replace(/\u0000/g, '<mark>').replace(/\u0001/g, '</mark>') : esc(t);
      const css = cssOf(st);
      html += css ? `<span style="${css}">${h}</span>` : h;
    };
    const re = /\x1b\[([0-9;?]*)([A-Za-z])/g;
    while ((m = re.exec(line))) { push(line.slice(last, m.index)); last = re.lastIndex; if (m[2] === 'm') applySgr(st, m[1]); }
    push(line.slice(last));
    lines.push({ html, plain });
  }
  return lines;
}

// Previous run: fetched once for each run the service kept, then searched like the live output
const prevLog = { key: '', text: '' };
async function fetchPrevious(p) {
  const key = `${p.id}:${p.previousRunAt}`;
  if (prevLog.key === key) return false;
  const r = await fetch(`/api/projects/${enc(p.id)}/log?run=previous`, { headers: auth });
  Object.assign(prevLog, { key, text: r.ok ? await r.text() : '' });
  return true;
}
function drawPrevious(p) {
  const term = $('#term');
  const q = $('#out-q').value.trim();
  let lines = ansiLines(prevLog.text.trimEnd(), searchMark(q));
  if (q) lines = lines.filter((l) => l.plain.toLowerCase().includes(q.toLowerCase()));
  $('#out-n').textContent = q ? `${lines.length} line${lines.length === 1 ? '' : 's'}` : '';
  term.innerHTML = lines.slice(-4000).map((l) => l.html).join('\n') || `<span class="empty">${q ? 'No matching lines.' : 'It printed nothing.'}</span>`;
  if (!term.dataset.drawn) term.scrollTop = term.scrollHeight;
  term.dataset.drawn = '1';
}

function drawLog(p) {
  if (filter === 'errors') return drawErrors(p);
  if (filter === 'previous') return drawPrevious(p);
  const term = $('#term');
  const q = $('#out-q').value.trim();
  const text = log.text.slice(Math.max(0, log.clearedAt - (log.offset - log.text.length)));
  if (!text) {
    $('#out-n').textContent = '';
    const msg = ACTIVE.includes(statusOf(p)) ? 'No output yet.' : log.clearedAt ? 'Cleared.' : 'Not running. Launch it to see its output here.';
    term.innerHTML = `<span class="empty">${msg}</span>`;
    return;
  }
  const mark = searchMark(q);
  let lines = ansiLines(text, mark);
  if (q) lines = lines.filter((l) => l.plain.toLowerCase().includes(q.toLowerCase()));
  $('#out-n').textContent = q ? `${lines.length} line${lines.length === 1 ? '' : 's'}` : '';
  const atBottom = term.scrollTop + term.clientHeight >= term.scrollHeight - 8;
  term.innerHTML = lines.slice(-4000).map((l) => l.html).join('\n') || '<span class="empty">No matching lines.</span>';
  if (atBottom || !term.dataset.drawn) term.scrollTop = term.scrollHeight;
  term.dataset.drawn = '1';
}

const searchMark = (q) => (q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null);
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

// Errors filter: the service's own error groups (each with a line of context), newest last.
let errorsData = { count: 0, groups: [] };
let drawnErrors = '';
async function fetchErrors(p) {
  const r = await fetch(`/api/projects/${enc(p.id)}/errors`, { headers: auth });
  if (r.ok && selected === p.id) errorsData = await r.json();
}
function drawErrors() {
  const term = $('#term');
  const q = $('#out-q').value.trim();
  const key = JSON.stringify([errorsData.count, errorsData.groups.length, errorsData.groups.at(-1)?.lines.length, q]);
  if (key === drawnErrors) return;
  drawnErrors = key;
  const mark = searchMark(q);
  const groups = errorsData.groups.filter((g) => !q || g.lines.some((l) => l.toLowerCase().includes(q.toLowerCase())));
  $('#out-n').textContent = q ? `${groups.length} of ${errorsData.groups.length}` : '';
  // a place in the project's own files (refs, handed out by the service) opens in the editor
  const refsOf = (gi) => (errorsData.refs ?? []).filter((r) => r.group === gi);
  const linkify = (html, gi) => refsOf(gi).reduce((h, r) => h.split(esc(r.text)).join(`<a class="fref" data-ref="${esc(r.id)}" title="Open in ${esc(EDITOR)}">${esc(r.text)}</a>`), html);
  term.innerHTML = groups.length
    ? groups.map((g) => { const gi = errorsData.groups.indexOf(g); return `<span class="group${gi === 0 ? ' first' : ''}">${clock(g.at)}${gi === 0 ? ' <b>the first error</b>' : ''}</span>${linkify(ansiLines(g.lines.join('\n'), mark).map((l) => l.html).join('\n'), gi)}`; }).join('\n')
    : `<span class="empty">${q ? 'No matching errors.' : 'No errors since this launch.'}</span>`;
  // after a failed launch, the first error is what to read: start there, not at the bottom
  const first = term.querySelector('.group.first');
  if (first && statusOf(projects.find((x) => x.id === selected) ?? {}) === 'failed') term.scrollTop = first.offsetTop - 8; else term.scrollTop = term.scrollHeight;
}

async function drawGit(p) {
  const r = await fetch(`/api/projects/${enc(p.id)}/git`);
  if (!r.ok || selected !== p.id || tab !== 'git') return;
  const g = await r.json();
  if (!g) { $('#p-git').innerHTML = '<div class="sec note">Not a git repository.</div>'; return; }
  const sync = !g.upstream ? 'No upstream branch'
    : capital([g.ahead ? `${plural(g.ahead, 'commit')} not pushed` : '', g.behind ? `${g.behind} behind` : '', !g.ahead && !g.behind ? 'up to date' : ''].filter(Boolean).join(', ')) + ' <span class="note">(as of the last fetch)</span>';
  const live = g.liveOnPush && g.ahead ? `<dt>Live site</dt><dd>${capital(plural(g.ahead, 'commit'))} not live yet (it deploys on push)</dd>` : '';
  const files = g.files.length
    ? g.files.map((f) => `<div class="file"><span class="st ${esc(f.status)}">${esc(f.status)}</span><span>${esc(f.path)}</span></div>`).join('') + (g.files.length >= 200 ? '<div class="note">Showing the first 200.</div>' : '')
    : '<div class="note">Working tree clean.</div>';
  const commits = g.commits.length
    ? g.commits.map((c) => `<div class="commit${c.unpushed ? ' up' : ''}"><code>${esc(c.hash)}</code><span class="t" title="${esc(c.subject)}">${esc(c.subject)}</span><span class="w">${c.unpushed ? 'Not pushed' : timeHtml(c.time, true)}</span></div>`).join('')
    : '<div class="note">No commits yet.</div>';
  // each forge has its own commits page; GitLab's sits under /-/
  const commitsAt = g.repoUrl && `${g.repoUrl}${g.repoUrl.startsWith('https://gitlab.com/') ? '/-' : ''}/commits/${enc(g.branch)}`;
  const gh = g.repoUrl ? `<div style="margin-top:8px"><a class="btn" href="${esc(commitsAt)}" target="_blank" rel="noopener">${repoIcon(g.repoUrl)} Commits on ${esc(forge(g.repoUrl))}</a></div>` : '';
  $('#p-git').innerHTML = `<div class="sec"><dl class="kv" style="padding:0"><dt>Branch</dt><dd><code>${esc(g.branch)}</code></dd><dt>Upstream</dt><dd>${g.upstream ? `<code>${esc(g.upstream)}</code><br>` : ''}${sync}</dd>${live}</dl></div>
    <div class="sec"><h4>Not committed</h4>${files}</div>
    <div class="sec"><h4>Recent commits</h4>${commits}${gh}</div>`;
}

// Scripts: the project's own package.json scripts; open logs are refetched while their run goes on.
const openLogs = new Map(); // script name → log text shown under its row
const secs = (ms) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
async function drawScripts(p) {
  const r = await fetch(`/api/projects/${enc(p.id)}/scripts`, { headers: auth });
  if (!r.ok || selected !== p.id || tab !== 'scripts') return;
  const s = await r.json();
  for (const name of openLogs.keys()) {
    const lr = await fetch(`/api/projects/${enc(p.id)}/scripts/${enc(name)}/log`, { headers: auth });
    if (lr.ok) openLogs.set(name, await lr.text());
  }
  const mark = { running: '<span class="spin"></span>', passed: '✓', failed: '✗', cancelled: '–' };
  const one = ({ name, result: res }) => {
    const st = res?.status;
    const text = !res ? 'Not run yet'
      : st === 'running' ? `Running for ${secs(Date.now() - res.startedAt)}`
      : st === 'passed' ? `Passed ${ago(res.endedAt)} in ${secs(res.endedAt - res.startedAt)}`
      : st === 'failed' ? `Failed${res.code != null ? ` (exit ${res.code})` : ''} ${ago(res.endedAt)}`
      : `Cancelled ${ago(res.endedAt)}`;
    const btn = st === 'running' ? '<button class="btn stop" data-sact="cancel">Cancel</button>' : `<button class="btn" data-sact="run"${s.needsInstall ? ` disabled title="Launch it once first: that runs ${pm(s)} install"` : ''}>Run</button>`;
    const shown = openLogs.get(name);
    const tail = shown != null ? shown || '(no output)' : st === 'failed' && res.tail?.length ? res.tail.join('\n') : null;
    const pre = tail == null ? '' : `<pre>${ansiLines(tail.slice(-60_000)).map((l) => l.html).join('\n')}</pre>`;
    const logLink = res ? `<button class="link" data-sact="log">${shown != null ? 'hide log' : 'full log'}</button>` : '';
    return `<div class="script" data-script="${esc(name)}"><span class="mk ${st ?? ''}">${mark[st] ?? '○'}</span><code title="${pm(s)} run ${esc(name)}">${esc(name)}</code><span class="res ${st ?? ''}">${text}</span>${btn}${pre}${logLink}</div>`;
  };
  const pinned = s.pinned.length ? s.pinned.map(one).join('') : '<div class="note">No test, typecheck, build or lint script.</div>';
  const other = s.other.length ? `<div class="sec"><h4>Other scripts</h4>${s.other.map(one).join('')}</div>` : '';
  const html = `<div class="sec"><h4>Checks</h4>${pinned}</div>${other}<div class="sec note">Only scripts from this project's package.json run here, with <code>${pm(s)} run</code>.</div>`;
  const pane = $('#p-scripts');
  if (pane.dataset.html !== html) { const top = pane.scrollTop; pane.innerHTML = html; pane.dataset.html = html; pane.scrollTop = top; }
}

// About: what the owner wrote (editable here) and what Oberth can read for itself.
let aboutEditing = false;
let aboutHtml = '';
const dateOf = (ms) => new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
async function drawAbout(p) {
  if (aboutEditing) return; // never redraw over a form being typed in
  const r = await fetch(`/api/projects/${enc(p.id)}/about`);
  if (!r.ok || selected !== p.id || tab !== 'about' || aboutEditing) return;
  const { about: a, facts: f, outside: o } = await r.json();
  // the newest commits, for Recent work (null: not a git repository)
  const gr = await fetch(`/api/projects/${enc(p.id)}/git`).catch(() => null);
  const g = gr?.ok ? await gr.json() : null;
  // its open ideas (ideas.js): token-guarded, as they are the owner's own text
  const ir = mod('ideas') ? await fetch(`/api/ideas?project=${enc(p.id)}`, { headers: auth }).catch(() => null) : null;
  const pideas = ir?.ok ? (await ir.json()).forProjects : [];
  if (selected !== p.id || tab !== 'about' || aboutEditing) return;
  // a paused or shelved project gets a "where was I?" card; its route needs the token, as it carries prompts and session titles
  let recap;
  if (a.status === 'paused' || a.status === 'shelved') {
    const rr = await fetch(`/api/projects/${enc(p.id)}/recap`, { headers: auth }).catch(() => null);
    if (rr?.ok) recap = await rr.json();
    if (selected !== p.id || tab !== 'about' || aboutEditing) return;
  }
  const vis = f.visibility === 'local' ? 'Local only, no remote'
    : f.repoUrl ? `<a href="${esc(f.repoUrl)}" target="_blank" rel="noopener">${f.visibility ?? 'online'}</a>` : '';
  const links = (f.links ?? []).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join(', ');
  // what the row no longer says: the kind of project; dates as a month or a day, the exact one on hover
  const kind = { window: 'Window app', site: 'Site', library: 'Library or tool' }[p.kind] ?? 'App';
  const facts = [
    ['Kind', kind],
    f.stack?.length && ['Stack', f.stack.map((s) => `<span class="tag">${esc(s)}</span>`).join('')],
    ['Ships to', f.deploy ? esc(f.deploy) : '<span class="note">Nothing set up</span>'],
    f.startedAt && ['Started', `<span title="${esc(dateOf(f.startedAt))}">${esc(new Date(f.startedAt).toLocaleDateString([], { month: 'long', year: 'numeric' }))}</span>`],
    f.commits && ['Commits', f.commits.toLocaleString()],
    f.lastWorkedOn && ['Last worked on', timeHtml(f.lastWorkedOn, true)],
    vis && ['Repository', vis],
    links && ['Links', links],
  ].filter(Boolean);
  const commits = g?.commits?.slice(0, 5) ?? [];
  const html = `${recap ? recapCard(recap) : ''}<div class="sec about">
      <h4>Next<button class="btn quiet" data-about="edit" title="Edit the description, status and Next">Edit</button></h4>
      ${a.notes ? `<p class="next">${esc(a.notes)}</p>` : '<p class="next empty">Nothing written yet. What comes next, what it waits on, or why it is paused goes here.</p>'}
      ${a.description ? '' : '<p class="note">No description yet: Edit adds one.</p>'}${a.released && a.releasedWhere ? `<p class="note">Released: ${esc(a.releasedWhere)}</p>` : ''}
    </div>
    <div class="sec"><h4>Recent work${g ? `<span class="aside">on ${esc(g.branch)}</span>` : ''}</h4>${commits.length ? commits.map((c) => `<div class="commit${c.unpushed ? ' up' : ''}"><code>${esc(c.hash)}</code><span class="t" title="${esc(c.subject)}">${esc(c.subject)}</span><span class="w">${c.unpushed ? 'Not pushed' : timeHtml(c.time, true)}</span></div>`).join('') : `<p class="note">${g ? 'No commits yet.' : 'Not a git repository.'}</p>`}</div>
    <div class="sec"><h4>Ideas</h4>
      ${pideas.length ? `<div class="pideas">${pideas.map((i) => `<div class="pidea"><button data-ishow="${esc(i.id)}"><span class="ibulb">${typeof BULB === 'string' ? BULB : ''}</span><span>${esc(i.title)}</span><span class="note">${esc(ago(i.updatedAt))}</span></button><button class="pdrop" data-idrop="${esc(i.id)}" title="Drop this idea (you can restore it from Ideas)" aria-label="Drop ${esc(i.title)}">Drop</button></div>`).join('')}</div>` : ''}
      <form class="iadd" data-iproject="${esc(p.id)}" autocomplete="off"><input maxlength="120" placeholder="Add an idea for ${esc(p.name)}…" aria-label="New idea for ${esc(p.name)}"><button class="btn">Add</button></form>
    </div>
    ${o ? outsideCard(o) : ''}
    <div class="sec"><h4>From the project</h4><dl class="kv">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`;
  if (html !== aboutHtml) { aboutHtml = html; $('#d-about').innerHTML = html; }
  lastHints = f.hints;
}
// Released work seen from outside (outside.ts): GitHub, PyPI and the live site, as the background checks last found them
function outsideCard(o) {
  const n = (x) => Number(x).toLocaleString();
  // each row's name links to the place it describes
  const at = (label, url) => (url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${label}</a>` : label);
  const rows = [
    o.stars !== undefined && [at('GitHub', o.repo), `★ ${n(o.stars)}, ${n(o.forks)} fork${o.forks === 1 ? '' : 's'}${o.openFromOthers ? `, ${o.openFromOthers} open from others${o.waiting ? `, <b>${o.waiting} waiting for you</b>` : ''}` : ''}`],
    o.downloads && [at('PyPI', o.pypi), `${n(o.downloads.week)} downloads last week, ${n(o.downloads.month)} last month`],
    o.site && [at('Live site', o.liveUrl), o.site.downSince ? `<span class="down">down since ${esc(dateOf(o.site.downSince))}, ${esc(new Date(o.site.downSince).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</span>`
      : o.site.ok ? `<span class="up">● up</span>${o.site.status ? ` (${o.site.status})` : ''}` : `<span class="note">one failed check (${esc(o.site.error ?? o.site.status)}), checking again</span>`],
  ].filter(Boolean);
  if (!rows.length) return '';
  const when = o.checkedAt ?? o.site?.checkedAt;
  return `<div class="sec"><h4>Outside</h4><dl class="kv" style="padding:0">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${when ? `<p class="note">Checked ${esc(ago(when))}</p>` : ''}</div>`;
}

// What the latest work was, from the newest commit or session, so "where was I" needs no notes kept by hand
function lastDone(r) {
  const c = r.commits[0], s = r.sessions[0];
  if (c && (!s || c.time >= s.at)) return c.subject;
  return s?.title;
}

function recapCard(r) {
  const left = r.left && [
    r.left.branch !== 'main' && r.left.branch !== 'master' && `on branch <code>${esc(r.left.branch)}</code>`,
    r.left.changed && `${r.left.changed} file${r.left.changed === 1 ? '' : 's'} not committed`,
    r.left.ahead && `${r.left.ahead} commit${r.left.ahead === 1 ? '' : 's'} not pushed`,
    r.left.stashes && `${r.left.stashes} stash${r.left.stashes === 1 ? '' : 'es'}`,
  ].filter(Boolean);
  if (!r.lastWorkAt && !r.prompt && !left?.length) return '';
  const mins = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? '' : m < 60 ? `${m} m` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`; };
  const row = (text, note) => `<li><span>${text}</span><span class="note">${esc(note)}</span></li>`;
  return `<div class="recap">
    <h4>Where was I?${AI?.can.openNew ? `<button class="btn" data-act="resume" title="A new ${esc(AI.label)} session with this card and what you want next typed in, ready to send">${AI_ICON} Resume in ${esc(AI.label)}</button>` : ''}</h4>
    ${r.lastWorkAt ? `<p class="recap-when">Last worked on ${timeHtml(r.lastWorkAt)}${lastDone(r) ? `: ${esc(lastDone(r))}` : ''}</p>` : ''}
    ${r.prompt ? `<blockquote title="What you last asked ${esc(AI?.label ?? 'the assistant')} here">${esc(r.prompt.text)}</blockquote>` : ''}
    ${left?.length ? `<p class="recap-left">Left behind: ${left.join(', ')}</p>` : ''}
    ${r.sessions.length ? `<h5>Sessions</h5><ul>${r.sessions.map((s) => row(esc(s.title), mins(s.ms))).join('')}</ul>` : ''}
    ${r.commits.length ? `<h5>Commits</h5><ul>${r.commits.map((c) => row(`<code>${esc(c.hash)}</code> ${esc(c.subject)}`, dateOf(c.time))).join('')}</ul>` : ''}
  </div>`;
}
let lastHints;
// What Oberth can see that suggests a release, shown next to the Released checkbox. The mark stays the owner's call.
function hintText(h) {
  if (!h) return '';
  const seen = [h.publicRepo && 'a public GitHub repo', h.pypi && `${h.pypi.name} ${h.pypi.version} on PyPI`, h.liveUrl && `a live site (${new URL(h.liveUrl).host})`].filter(Boolean);
  return seen.length ? `Seen: ${seen.join(', ')}.` : 'Nothing public seen.';
}
function editAbout(p) {
  aboutEditing = true; aboutHtml = '';
  const a = p.about ?? {};
  $('#d-about').innerHTML = `<form class="sec about-form" id="about-form">
      <label>Description <span class="note">one line, so you remember what it is</span><input name="description" maxlength="${a.description?.length > 120 ? a.description.length : 120}" value="${esc(a.description ?? '')}"></label>
      <label>Status <select name="status"><option value="">No status</option>${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}"${a.status === k ? ' selected' : ''}>${v}: ${STATUS_MEANS[k]}</option>`).join('')}</select></label>
      <div class="rel-row"><label class="check"><input type="checkbox" name="released"${a.released ? ' checked' : ''}> Released <span class="note">anyone can use it</span></label>
        <label class="where">Where <input name="releasedWhere" maxlength="80" placeholder="PyPI, a website, an app store…" value="${esc(a.releasedWhere ?? '')}"></label></div>
      <div class="note hint">${esc(hintText(lastHints))}</div>
      <label>Next <span class="note">what you plan, what is waiting on you, why it is paused; the history is in Where was I?</span><textarea name="notes" rows="3" maxlength="${a.notes?.length > 240 ? a.notes.length : 240}">${esc(a.notes ?? '')}</textarea></label>
      <div class="about-actions"><button class="btn go" type="submit">Save</button><button class="btn" type="button" data-about="cancel">Cancel</button></div>
    </form>`;
  $('#about-form [name=description]').focus();
}

let infoEditing = false;
let lastInfo;
/** the settings form's values when it opened: only what the person changed is sent, so a change made meanwhile elsewhere stays */
let psetStart;
async function drawInfo(p) {
  if (infoEditing) return; // never redraw over the settings form
  const r = await fetch(`/api/projects/${enc(p.id)}/info`, { headers: auth });
  if (!r.ok || selected !== p.id || tab !== 'info' || infoEditing) return;
  const i = await r.json();
  lastInfo = i;
  const mb = (b) => `${Math.round(b / 1048576)} MB`;
  const rows = [
    ['Folder', `<code>${esc(i.folder)}</code>`],
    ['Command', `<code>${esc(i.command)}</code>`],
    i.address && ['Address', `<a href="${esc(i.address)}" target="_blank">${esc(i.address)}</a>${i.url ? '' : ' <span class="note">when running</span>'}`],
    i.url && ['Local', `<a href="${esc(i.url)}" target="_blank">${esc(i.url)}</a>${i.address ? ' <span class="note">this launch\'s port</span>' : ''}`],
    i.pgid && ['Process', [`Group ${i.pgid}`, i.memory && mb(i.memory), i.startedAt && `running for ${upFor(i.startedAt)}`].filter(Boolean).join(', ')],
    i.node && ['Node', `${esc(i.node)} (nvm)`],
    p.preflight?.length && ['Before launch', p.preflight.map((f) => esc(f.text)).join('<br>')],
    i.liveUrl && ['Live', `<a href="${esc(i.liveUrl)}" target="_blank" rel="noopener">${esc(i.liveUrl)}</a>${p.liveStatus ? `<br><span class="${p.liveStatus.ok ? 'up' : 'down'}">● ${p.liveStatus.ok ? `Answered ${p.liveStatus.status} in ${p.liveStatus.ms} ms` : `Not answering (${esc(p.liveStatus.status ?? p.liveStatus.error)})`}</span> <span class="note">checked ${ago(p.liveStatus.checkedAt)}</span>` : ''}`],
    AI?.can.states && [AI.label, p.assistant ? `${esc(p.assistant.title)}: ${p.assistant.waiting ? '<b>waiting for your answer</b>' : p.assistant.working ? '<b>working now</b>' : `idle, last active ${ago(p.assistant.at)}`}${p.assistant.others ? `, and ${plural(p.assistant.others, 'more session')}` : ''}` : `No ${esc(AI.label)} session`],
    ['Log', `<code>${esc(i.logPath)}</code>`],
  ].filter(Boolean);
  const forget = i.settings?.editable && !p.self ? `<div class="sec pforget"><h4>Forget this project</h4><p class="note">Removes everything Oberth keeps about it and leaves its folder out from now on. The folder itself stays as it is.</p><button class="btn" data-forget="${esc(p.id)}">Forget…</button></div>` : '';
  $('#p-info').innerHTML = `${settingsCard(p, i)}<div class="sec"><h4>How it runs</h4><dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>${forget}`;
}
// What config.json says for this project, kept by Oberth and changed here or in the file; the rest of the file is the
// person's to edit (docs/configuration.md)
const servesPage = (p) => p.kind !== 'window' && p.kind !== 'library';
function settingsCard(p, i) {
  const s = i.settings ?? {};
  const rows = [
    ['Name', s.name ? esc(s.name) : '<span class="note">The one Oberth found</span>'],
    ['Live site', s.liveUrl ? `<a href="${esc(s.liveUrl)}" target="_blank" rel="noopener">${esc(s.liveUrl)}</a>` : i.liveUrl ? '<span class="note">Found by Oberth</span>' : '<span class="note">None</span>'],
    servesPage(p) && ['Opens at', s.openPort ? 'Its own port' : '<span class="note">Its stable address</span>'],
  ].filter(Boolean);
  return `<div class="sec pset"><h4>Settings${s.editable ? '<button class="btn quiet" data-pset="edit">Edit</button>' : ''}</h4><dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`;
}
function editSettings(p) {
  if (!p) return;
  const s = lastInfo?.id === p.id ? lastInfo.settings ?? {} : {};
  infoEditing = true;
  psetStart = { name: s.name ?? '', liveUrl: s.liveUrl ?? '', openPort: !!s.openPort };
  $('#p-info').innerHTML = `<form class="sec about-form" id="pset-form" autocomplete="off">
      <label>Name <span class="note">left empty, the one Oberth found</span><input name="name" maxlength="80" value="${esc(s.name ?? '')}" placeholder="${esc(p.name)}"></label>
      <label>Live site <span class="note">where it is deployed; left empty, Oberth looks for a CNAME or GitHub Pages</span><input name="liveUrl" maxlength="500" type="url" placeholder="https://…" value="${esc(s.liveUrl ?? '')}"></label>
      ${servesPage(p) ? `<label class="check"><input type="checkbox" name="openPort"${s.openPort ? ' checked' : ''}> Open on its own port <span class="note">for a login pinned to one address, such as an OAuth redirect</span></label>` : ''}
      <div class="note">Saved in config.json, which you can also edit by hand.</div>
      <div class="about-actions"><button class="btn go" type="submit">Save</button><button class="btn" type="button" data-pset="cancel">Cancel</button></div>
    </form>`;
  $('#pset-form [name=name]').focus();
}

// Forget: everything Oberth keeps about a project goes, and its folder is left out. Says exactly what, and that only
// a backup of the state folder brings it back.
async function showForget(id) {
  const p = projects.find((x) => x.id === id);
  if (!p || $('#forget-veil')) return;
  const r = await fetch(`/api/projects/${enc(id)}/forget`, { headers: auth }).catch(() => null);
  const f = r?.ok ? await r.json() : null;
  if (!f?.available) return toast(`Oberth can't forget <b>${esc(p.name)}</b> here.`);
  const items = [
    (p.status === 'running' || p.status === 'starting') && 'Its dev server is stopped first.',
    f.about && 'Its About: the description, status and Next you wrote.',
    f.asks && `${capital(plural(f.asks, 'ask'))} waiting for you.`,
    f.ideas && `${capital(plural(f.ideas, 'idea'))} for it.`,
    f.events && `Its history: ${plural(f.events, 'event')} behind the Logbook, Recap and Where you left off.`,
    f.logs && `${capital(plural(f.logs, 'log file'))} of its dev server and scripts.`,
    f.settings && 'Its name, live site and port in config.json.',
    f.pinnedOrHidden && 'Its place among pinned or hidden projects.',
  ].filter(Boolean);
  const state = SETUP.configFile ? SETUP.configFile.replace(/\/[^/]*$/, '') : "Oberth's state folder";
  const v = document.createElement('div');
  v.className = 'veil'; v.id = 'forget-veil';
  v.innerHTML = `<div class="sheet-box forget" role="alertdialog" aria-modal="true" aria-labelledby="forget-title">
    <header><h2 id="forget-title">Forget ${esc(p.name)}?</h2></header>
    <div class="fbody">
      <p>Oberth removes everything it keeps about ${esc(p.name)}, as if it had never been added:</p>
      ${items.length ? `<ul>${items.map((t) => `<li>${t}</li>`).join('')}</ul>` : '<p class="note">It keeps nothing about it yet beyond the listing.</p>'}
      <p>Its folder, <code>${esc(f.folder)}</code>, stays as it is, and nothing inside it changes. Oberth leaves it out from now on through <code>exclude</code> in config.json; taking it out of there lists it again, as new.</p>
      <p class="fwarn"><b>This can't be undone.</b> Only a backup of <code>${esc(state)}</code> brings back what is listed above.</p>
      <p class="ferr" hidden></p>
    </div>
    <footer><button type="button" class="btn" data-forget-cancel>Cancel</button><button type="button" class="btn go" data-forget-go>Forget ${esc(p.name)}</button></footer>
  </div>`;
  const close = () => { v.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  v.addEventListener('click', async (e) => {
    if (e.target === v || e.target.closest('[data-forget-cancel]')) return close();
    const go = e.target.closest('[data-forget-go]');
    if (!go) return;
    go.disabled = true; go.textContent = 'Forgetting…';
    const res = await fetch(`/api/projects/${enc(id)}/forget`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null);
    if (!res?.ok) {
      const er = v.querySelector('.ferr');
      er.textContent = (await res?.json().catch(() => null))?.error ?? "Couldn't reach the Oberth service.";
      er.hidden = false; go.disabled = false; go.textContent = `Forget ${p.name}`;
      return;
    }
    close();
    if (selected === id) select(null);
    toast(`Forgot <b>${esc(p.name)}</b>.`);
    refresh();
  });
  document.body.append(v);
  v.querySelector('[data-forget-cancel]').focus();
}

// How often each tab refetches while it is open (git runs real git commands).
const PACE = { about: 5000, output: 0, git: 4000, scripts: 1000, info: 3000 };
let lastFetch = 0;
async function tick(force = false) {
  const p = projects.find((x) => x.id === selected);
  if (!p || log.busy) return;
  if (!force && Date.now() - lastFetch < (filter === 'errors' && tab === 'output' ? 1500 : PACE[tab])) return;
  log.busy = true;
  lastFetch = Date.now();
  try {
    if (tab === 'output' && filter === 'errors') { await fetchErrors(p); drawErrors(); }
    else if (tab === 'output' && filter === 'previous') { if (await fetchPrevious(p) || !$('#term').innerHTML) drawPrevious(p); }
    else if (tab === 'output') { if (await fetchLog(p) || !$('#term').innerHTML) drawLog(p); }
    else if (tab === 'about') await drawAbout(p);
    else if (tab === 'git') await drawGit(p);
    else if (tab === 'scripts') await drawScripts(p);
    else await drawInfo(p);
  } catch { /* service briefly unreachable; the next tick retries */ }
  log.busy = false;
}

// ---------- status menu: pick a status (or Released) straight from a chip ----------

function openStatusMenu(id, anchor) {
  const p = projects.find((x) => x.id === id);
  if (!p) return;
  const a = p.about ?? {};
  const menu = $('#stmenu');
  menu.dataset.id = id;
  menu.innerHTML = Object.entries(STATUSES).map(([k, v]) => `<button role="menuitemradio" aria-checked="${a.status === k}" data-stpick="${k}" title="${esc(STATUS_MEANS[k])}"><span class="mark">${a.status === k ? '✓' : ''}</span>${mark(k)}<span>${v}</span><span class="means">${esc(STATUS_MEANS[k].split(';')[0])}</span></button>`).join('')
    + `<button role="menuitemradio" aria-checked="${!a.status}" data-stpick=""><span class="mark">${a.status ? '' : '✓'}</span><span></span><span class="note">No status</span><span></span></button>`
    + `<hr><button role="menuitemcheckbox" aria-checked="${!!a.released}" data-stpick="released"><span class="mark">${a.released ? '✓' : ''}</span><span></span><span class="rel">Released</span><span class="means">anyone can use it</span></button>`;
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${r.bottom + 4 + menu.offsetHeight > innerHeight ? r.top - menu.offsetHeight - 4 : r.bottom + 4}px`;
  menu.querySelector('[aria-checked="true"]')?.focus();
}
const closeStatusMenu = () => { $('#stmenu').hidden = true; };

/** Saves one change to a project's About (status or Released), keeping every other field as it was. */
async function changeAbout(id, change) {
  const p = projects.find((x) => x.id === id);
  if (!p) return;
  const { updatedAt, ...about } = p.about ?? {};
  const next = { ...about, ...change };
  p.about = next; // show it at once; the refresh confirms it
  render();
  const r = await fetch(`/api/projects/${enc(id)}/about`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(next) });
  if (!r.ok) banner((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
  aboutHtml = '';
  await refresh();
  if (selected === id && tab === 'about' && !aboutEditing) tick(true);
}

// ---------- phone ----------

function showPhone(p, anchor) {
  const pop = $('#popover');
  const rect = anchor.getBoundingClientRect();
  pop.style.left = `${Math.min(rect.left, innerWidth - 260)}px`;
  pop.style.top = `${Math.min(rect.bottom + 6, innerHeight - 300)}px`;
  pop.hidden = false;
  // the click that opened it is still on its way up to the document handler, which closes popovers on outside clicks
  pop.dataset.opening = '1';
  setTimeout(() => { delete pop.dataset.opening; });
  pop.innerHTML = 'Starting phone mode…';
  const poll = async () => {
    if (pop.hidden) return;
    const cur = projects.find((x) => x.id === p.id);
    if (cur?.status === 'failed') { pop.innerHTML = `Phone mode failed: ${esc(cur.error)}<br><button class="btn" data-close>Close</button>`; return; }
    const r = await fetch(`/api/projects/${enc(p.id)}/qr`);
    if (!r.ok) { setTimeout(poll, 800); return; }
    const svg = await r.text();
    const url = r.headers.get('X-Phone-Url');
    pop.innerHTML = `${svg}<div>Scan on your phone (same Wi-Fi)</div><b>${esc(url)}</b>${cur?.lanNote ? `<div>${esc(cur.lanNote)}</div>` : ''}<button class="btn" data-close>Close</button>`;
  };
  poll();
}

// ---------- events ----------

function toggleFold(key) {
  if (folded.has(key)) folded.delete(key); else folded.add(key);
  store.set('folded', JSON.stringify([...folded]));
  render();
}
$('#group-by').addEventListener('change', (e) => setView(e.target.value));
$('#sort-by').addEventListener('change', (e) => setView(undefined, e.target.value));
document.addEventListener('keyup', (e) => { if (e.key === ' ' && peekOn) { e.preventDefault(); hidePeek(); } });
document.addEventListener('keydown', (e) => {
  const fold = e.target.closest?.('[data-fold]');
  if (fold && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleFold(fold.dataset.fold); }
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act],[data-foreign],[data-close],[data-tab],[data-filter],[data-sact],[data-about],[data-pset],[data-sfilter],[data-step],#stop-all,#d-close,#out-copy,#out-clear');
  const st = e.target.closest('[data-stmenu],[data-stpick]');
  if (st?.dataset.stmenu) { const m = $('#stmenu'); if (!m.hidden && m.dataset.id === st.dataset.stmenu) return closeStatusMenu(); return openStatusMenu(st.dataset.stmenu, st); }
  if (st && st.dataset.stpick !== undefined) {
    const id = $('#stmenu').dataset.id;
    const pick = st.dataset.stpick;
    const cur = projects.find((x) => x.id === id)?.about ?? {};
    closeStatusMenu();
    return changeAbout(id, pick === 'released' ? { released: !cur.released } : { status: pick || undefined });
  }
  const fg = e.target.closest('[data-forget]');
  if (fg) return showForget(fg.dataset.forget);
  closeStatusMenu();
  if (!e.target.closest('#lmenu')) closeLaterMenu();
  const extra = e.target.closest('[data-idle],[data-ref],[data-askfail],[data-config],[data-released],[data-firstrun],[data-doctor]');
  if (extra) {
    const d = extra.dataset;
    if (d.idle) return idleAct(extra.closest('[data-id]').dataset.id, d.idle);
    if (d.ref) return post(`/api/projects/${enc(selected)}/open-ref`, { ref: d.ref });
    if (d.askfail) return askFailure(d.askfail);
    if (d.config) return post('/api/config/reveal');
    if (d.doctor === 'again') return loadDoctor();
    if (d.doctor === 'report' && doctor?.issueUrl) return void window.open(doctor.issueUrl, '_blank', 'noopener');
    if (d.released) return changeAbout(d.released, { released: true });
    if (d.firstrun === 'hide') { store.set('firstrun-hidden', '1'); return render(); }
    if (d.firstrun === 'palette') return openPalette();
  }
  const fold = e.target.closest('[data-fold]');
  if (fold) return toggleFold(fold.dataset.fold);
  if (!el) {
    if (!e.target.closest('#popover') && !$('#popover').dataset.opening) $('#popover').hidden = true;
    // a click on a row (outside its buttons) selects it
    const ag = e.target.closest('[data-ag]');
    if (ag) return agendaAct(ag.closest('[data-agkey]').dataset.agkey, ag.dataset.ag, ag);
    const arow = e.target.closest('[data-agid]');
    if (arow && !e.target.closest('a')) return select(arow.dataset.agid);
    const rowEl = e.target.closest('.row[data-id], .rcard[data-id], .nrun[data-id]');
    if (rowEl && !e.target.closest('a')) select(rowEl.dataset.id === selected ? null : rowEl.dataset.id);
    return;
  }
  if (el.id === 'd-close') return select(null);
  if (el.dataset.step) return step(Number(el.dataset.step));
  if (el.id === 'stop-all') return post('/api/stop-all');
  if (el.id === 'out-copy') return navigator.clipboard.writeText([...$('#term').childNodes].map((n) => n.textContent).join(''));
  if (el.id === 'out-clear') { log.clearedAt = log.offset; return drawLog(projects.find((x) => x.id === selected)); }
  if (el.dataset.about === 'edit') return editAbout(projects.find((x) => x.id === selected));
  if (el.dataset.about === 'cancel') { aboutEditing = false; aboutHtml = ''; return tick(true); }
  if (el.dataset.pset === 'edit') return editSettings(projects.find((x) => x.id === selected));
  if (el.dataset.pset === 'cancel') { infoEditing = false; return tick(true); }
  if (el.dataset.sfilter) return setFilter(el.dataset.sfilter);
  if (el.dataset.tab) { if (el.dataset.tab !== 'info') infoEditing = false; if (el.dataset.tab !== 'about') aboutEditing = false; aboutHtml = ''; tab = el.dataset.tab; store.set('tab', tab); renderDrawer(); $('#term').dataset.drawn = ''; $('#term').innerHTML = ''; drawnErrors = ''; return tick(true); }
  if (el.dataset.filter) { filter = el.dataset.filter; renderDrawer(); $('#term').dataset.drawn = ''; $('#term').innerHTML = ''; drawnErrors = ''; return tick(true); }
  if (el.dataset.sact) {
    const name = el.closest('[data-script]').dataset.script;
    const sbase = `/api/projects/${enc(selected)}/scripts/${enc(name)}`;
    if (el.dataset.sact === 'log') { if (openLogs.has(name)) openLogs.delete(name); else openLogs.set(name, ''); return tick(true); }
    if (el.dataset.sact === 'run') { el.disabled = true; el.textContent = 'Starting…'; }
    await post(`${sbase}/${el.dataset.sact}`, {});
    return tick(true);
  }
  if (el.dataset.close !== undefined) { $('#popover').hidden = true; return; }
  if (el.dataset.foreign) return post(`/api/foreign/${el.dataset.foreign}/stop`);
  return doAct(el.closest('[data-id]').dataset.id, el.dataset.act, el);
});

/** One action on one project, from a button or the palette. anchor: where the phone QR popover appears. */
function doAct(id, act, anchor) {
  const p = projects.find((x) => x.id === id);
  if (!p) return;
  const base = `/api/projects/${enc(id)}`;
  // show the new state at once; the request's answer (and the next poll) replace it
  const now = (st) => { optimistic.set(id, st); rowError.delete(id); render(); };
  switch (act) {
    case 'launch': if (!p.foreign.length) { now(installs(p) ? 'installing' : 'starting'); launchToast(p); } return post(`${base}/launch`, { mode: 'local' }, id);
    case 'open': return post(`${base}/launch`, { mode: 'local' }, id);
    case 'stop': now('stopping'); return post(`${base}/stop`, {}, id);
    case 'assistant': return post(`${base}/assistant`, {}, id);
    case 'resume': return post(`${base}/resume`, {}, id);
    case 'hide': toast(`<b>${esc(p.name)}</b> is hidden.`, { undo: () => doAct(id, 'unhide') }); return post(`${base}/hide`, {}, id);
    case 'unhide': return post(`${base}/unhide`, {}, id);
    case 'pin': toast(`<b>${esc(p.name)}</b> is pinned to the top of its group.`, { undo: () => doAct(id, 'unpin') }); return post(`${base}/pin`, {}, id);
    case 'unpin': return post(`${base}/unpin`, {}, id);
    case 'editor': return post(`${base}/editor`, {}, id);
    case 'finder': return post(`${base}/finder`, {}, id);
    case 'free-port': {
      // the service retries in the mode that failed: a phone-mode retry needs its QR code again
      const lan = p.mode === 'lan';
      now('starting');
      const done = post(`${base}/free-port`, {}, id);
      if (lan) showPhone(p, anchor ?? $('#kbar'));
      return done;
    }
    case 'checks': return select(id, 'scripts');
    case 'output': return select(id, 'output');
    case 'errors': filter = 'errors'; drawnErrors = ''; return select(id, 'output');
    case 'phone': now('starting'); post(`${base}/launch`, { mode: 'lan' }, id); return showPhone(p, anchor ?? $('#kbar'));
  }
}

/** The drawer's ↑ and ↓: the previous or next project in the list as it shows, without closing the drawer. */
function step(n) {
  const ids = [...document.querySelectorAll('#groups .row, details[data-group="hidden"] .row')].filter((r) => r.offsetParent).map((r) => r.dataset.id);
  if (!ids.length) return;
  const i = ids.indexOf(selected);
  select(ids[i < 0 ? 0 : (i + n + ids.length) % ids.length]);
  document.querySelector(`.row[data-id="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest' });
}


// ---------- ⌘K palette: every project action, by typing a few letters of the project and the action ----------

function commands() {
  const out = [];
  for (const p of projects) {
    const add = (label, hint, run) => out.push({ p, label, hint, run });
    const st = statusOf(p);
    if (st === 'running') {
      if (p.kind !== 'window' && p.mode === 'local') add('Open', p.port ? `:${p.port}` : '', () => doAct(p.id, 'open'));
      add('Stop', '', () => doAct(p.id, 'stop'));
    } else if (st === 'starting' || st === 'installing') add('Stop', st, () => doAct(p.id, 'stop'));
    else if (p.foreign.length) { if (p.kind !== 'window') add('Open', 'started outside Oberth', () => doAct(p.id, 'open')); }
    else if (st !== 'stopping' && p.kind !== 'library') add(st === 'failed' ? 'Retry' : 'Launch', installs(p) ? `runs ${pm(p)} install first` : (p.preflight?.[0]?.short ?? ''), () => doAct(p.id, 'launch'));
    if (p.conflict && p.conflict.holder.kind !== 'other' && st === 'failed') add('Stop it and retry', `frees :${p.conflict.port}`, () => doAct(p.id, 'free-port'));
    if (p.errors && ACTIVE.includes(st)) add('Show errors', `${p.errors}`, () => doAct(p.id, 'errors'));
    add('Overview', short(p.about?.description ?? '', 44), () => select(p.id, 'about'));
    add('Show output', '', () => select(p.id, 'output'));
    for (const n of p.checks) add(`Run ${n}`, p.scripts?.[n]?.status ?? '', async () => { select(p.id, 'scripts'); await post(`/api/projects/${enc(p.id)}/scripts/${enc(n)}/run`); tick(true); });
    add('Git', p.git ? [p.git.changed && `${p.git.changed} changed`, p.git.ahead && `${p.git.ahead} not pushed`].filter(Boolean).join(', ') : 'no git', () => select(p.id, 'git'));
    add('Scripts', '', () => select(p.id, 'scripts'));
    add('Settings', 'how it runs, its name and live site', () => select(p.id, 'info'));
    if (AI?.can.open) add(AI.label, p.assistant ? `open “${short(p.assistant.title, 28)}”` : 'new session', () => doAct(p.id, 'assistant'));
    add(EDITOR, '', () => doAct(p.id, 'editor'));
    add('Finder', '', () => doAct(p.id, 'finder'));
    if (p.liveUrl) add('Live site', new URL(p.liveUrl).host, () => window.open(p.liveUrl, '_blank', 'noopener'));
    if (p.repoUrl) add(forge(p.repoUrl), '', () => window.open(p.repoUrl, '_blank', 'noopener'));
    if (p.phone && st !== 'stopping') add('Open on phone', '', () => doAct(p.id, 'phone'));
    add(p.pinned ? 'Unpin' : 'Pin', p.pinned ? '' : 'to the top of its group', () => doAct(p.id, p.pinned ? 'unpin' : 'pin'));
    add(p.hidden ? 'Unhide' : 'Hide', '', () => doAct(p.id, p.hidden ? 'unhide' : 'hide'));
    if (!p.self) add('Forget…', 'remove it from Oberth for good', () => showForget(p.id));
  }
  for (const it of [...agenda.needs, ...agenda.look]) {
    const needs = it.level === 'needs';
    out.push({ p: projects.find((x) => x.id === it.projectId), agenda: needs, view: !needs, label: short(it.title, 60), hint: needs ? 'Needs you' : 'Worth a look', run: () => agendaAct(it.key, 'open') });
  }
  // filter words: typing paused, shelved, finished or to do finds the filter that shows them
  for (const [k, label] of Object.entries(FILTER_WORDS)) out.push({ view: true, label, kw: EXTRA_FILTERS[k]?.kw, hint: statusFilter === k ? 'current' : '', run: () => setFilter(k) });
  for (const [k, g] of Object.entries(GROUPINGS)) out.push({ view: true, label: `Group by ${g.label.toLowerCase()}`, hint: groupBy === k ? 'current' : '', run: () => setView(k) });
  for (const [k, o] of Object.entries(SORTS)) out.push({ view: true, label: `Sort by ${o.label.toLowerCase()}`, hint: sortBy === k ? 'current' : o.head, run: () => setView(undefined, k) });
  if (mod('agenda')) out.push({ view: true, label: 'Agenda', hint: 'what is waiting for you', run: () => { location.hash = 'agenda'; } });
  if (mod('ideas')) out.push({ view: true, label: 'Ideas', hint: 'your notebook', run: () => { location.hash = 'ideas'; } });
  if (mod('ideas')) out.push({ view: true, label: 'New idea', hint: 'for a new project or an existing one', run: () => { location.hash = 'ideas'; setTimeout(() => $('#idea-title').focus(), 50); } });
  if (mod('logbook')) out.push({ view: true, label: 'Logbook', hint: 'where the time went', run: () => { location.href = '/logbook'; } });
  out.push({ view: true, label: 'About Oberth', hint: '', run: () => { location.href = '/about'; } });
  if (projects.some((p) => ACTIVE.includes(statusOf(p)))) out.push({ label: 'Stop all', hint: '', run: () => post('/api/stop-all') });
  return out;
}

// Recall: what the typed words find across projects, listed after the commands, which arrive at once and stay on top
const RECALL_MIN = 3;
const RECALL_LABEL = { notes: 'About', ideas: 'idea', sessions: 'session', code: 'code', docs: 'docs' };
let recall = { q: '', hits: [], note: '' };
let recallTimer;
function recallRows() {
  return recall.hits.map((h) => ({
    p: projects.find((x) => x.id === h.projectId), recallProject: h.project, label: h.title, snip: h.snippet,
    hint: h.at ? `${RECALL_LABEL[h.kind]}, ${new Date(h.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : RECALL_LABEL[h.kind],
    run: () => (h.kind === 'notes' ? select(h.projectId, 'about') : h.kind === 'ideas' ? showIdea(h.key.slice('ideas:'.length)) : post('/api/recall/open', { key: h.key })),
  }));
}
function searchRecall() {
  const q = $('#pal-q').value.replace(/\s+/g, ' ').trim();
  clearTimeout(recallTimer);
  recall = { q, hits: [], note: q.length >= RECALL_MIN && mod('recall') ? 'Searching…' : '' };
  if (q.length < RECALL_MIN || !mod('recall')) return; // search is a module that can be off
  recallTimer = setTimeout(async () => {
    let r;
    try {
      const res = await fetch(`/api/recall?q=${enc(q)}`, { headers: auth });
      r = res.ok ? await res.json() : { hits: [], error: 'Search failed' };
    } catch { r = { hits: [], error: 'Search failed' }; }
    if (recall.q !== q || $('#veil').hidden) return; // the words have changed since
    recall = { q, hits: r.hits, note: r.error ?? (r.cut ? 'Ran out of time, there may be more' : '') };
    drawPalette();
  }, 250);
}

// letters of any alphabet, so Greek typed in the palette is words too
const words = (s) => s.toLowerCase().split(/[^\p{L}\p{N}.:]+/u).filter(Boolean);
let palHits = [];
let palIndex = 0;
function drawPalette() {
  const q = words($('#pal-q').value);
  const all = commands();
  // every typed word must start a word of "project action" (or appear in the project's name)
  const matches = (c, text) => {
    const hay = words(text);
    const name = (c.p?.name ?? '').toLowerCase();
    return q.every((w) => hay.some((h) => h.startsWith(w)) || name.includes(w));
  };
  const named = (c) => `${c.p?.name ?? ''} ${c.p?.id ?? ''} ${c.label}`;
  palHits = all.filter((c) => matches(c, `${named(c)} ${c.kw ?? ''} ${c.p?.about?.description ?? ''} ${(c.p?.stack ?? []).join(' ')}`));
  const scoped = palScope && projects.find((x) => x.id === palScope);
  $('#pal-scope').hidden = !scoped;
  if (scoped) {
    $('#pal-scope').innerHTML = `<img src="${iconSrc(scoped)}" alt=""><span>Actions for <b>${esc(scoped.name)}</b></span><span class="k"><kbd>⌫</kbd> for everything</span>`;
    palHits = palHits.filter((c) => c.p?.id === palScope && !c.agenda && !c.view);
  } else if (!q.length) palHits = palHits.filter((c) => (c.p ? c.agenda || ACTIVE.includes(statusOf(c.p)) || c.p.id === selected || ['Launch', 'Retry'].includes(c.label) : !c.view));
  // hits on the name or the action first, then those found only in a description or stack ("sort" vs a
  // description that says "sorts"); the sort is stable, so general commands stay after the projects' own
  const strong = new Set(palHits.filter((c) => matches(c, named(c))));
  palHits = palHits.filter((c) => !c.p?.hidden || q.length).sort((a, b) => (strong.has(b) ? 1 : 0) - (strong.has(a) ? 1 : 0)).slice(0, 40).concat(recallRows());
  palIndex = Math.min(palIndex, Math.max(0, palHits.length - 1));
  $('#pal-res').innerHTML = palHits.map((c, i) => {
    const name = c.p?.name ?? c.recallProject;
    const icon = c.p ? `<img src="${iconSrc(c.p)}" alt="">` : c.recallProject ? OMARK() : '<span></span>';
    const keys = scoped && i < 3 ? `<span class="pk">${[['↵'], ['⌘', '↵'], ['⌥', '↵']][i].map((k) => `<kbd>${k}</kbd>`).join('')}</span>` : '';
    return `<li class="${i === palIndex ? 'on' : ''}" data-pal="${i}">${icon}<span>${name && !scoped ? `${esc(name)} <span class="sep">—</span> ` : ''}<b>${esc(c.label)}</b>${c.snip ? `<span class="snip">${esc(c.snip)}</span>` : ''}</span><span class="k">${esc(c.hint || '')}${keys}</span></li>`;
  }).join('') || `<li class="none"><span></span><span>${recall.note === 'Searching…' ? 'Searching…' : 'No match'}</span><span></span></li>`;
  $('#pal-note').textContent = recall.note;
  $('#pal-res .on')?.scrollIntoView({ block: 'nearest' });
}
// with a project open, ⌘K starts with just its actions; Backspace in the empty box widens it to everything
let palScope = null;
function openPalette() { palScope = selected; store.set('used-palette', '1'); $('#veil').hidden = false; $('#pal-q').value = ''; palIndex = 0; searchRecall(); drawPalette(); $('#pal-q').focus(); }
function closePalette() { $('#veil').hidden = true; }
function runPalette(i) { const c = palHits[i]; if (!c) return; closePalette(); c.run(); }
$('#kbar').addEventListener('click', openPalette);

// three views of one page: Projects, the Agenda on its own (#agenda), and Ideas (#ideas, drawn by ideas.js)
// ---------- notices: one at a time, with Undo, and the launch notice that changes in place ----------

let toastTimer;
/** opts: undo (a function), acts ([label, run] pairs), spin, ms (how long it stays; 0 keeps it) */
function toast(html, opts = {}) {
  clearTimeout(toastTimer);
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  const acts = [...(opts.undo ? [['Undo', opts.undo]] : []), ...(opts.acts ?? [])];
  t.innerHTML = `${opts.spin ? '<span class="tspin"></span>' : opts.ok ? '<span class="tok"></span>' : ''}<span class="tx">${html}</span>${acts.map(([l], i) => `<button data-t="${i}">${esc(l)}</button>`).join('')}<button class="x" data-t="x" aria-label="Dismiss">✕</button>${opts.ms === 0 ? '' : '<span class="tline"></span>'}`;
  t.onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; if (b.dataset.t !== 'x') acts[+b.dataset.t][1](); t.remove(); launchWatch = null; };
  if (opts.ms !== 0) toastTimer = setTimeout(() => { t.remove(); launchWatch = null; }, opts.ms ?? 6000);
  return t;
}
let launchWatch = null; // the project whose launch the notice follows
function launchToast(p) {
  launchWatch = p.id;
  toast(`Starting <b>${esc(p.name)}</b>…`, { spin: true, ms: 0, acts: [['Stop', () => doAct(p.id, 'stop')]] });
}
function updateLaunchToast() {
  if (!launchWatch || !$('#toast')) return;
  const p = projects.find((x) => x.id === launchWatch);
  if (!p) return;
  const st = statusOf(p);
  if (st === 'running') {
    launchWatch = null;
    const where = p.kind === 'window' ? 'its window is open' : `running at ${p.address && p.mode === 'local' ? new URL(p.address).host : `:${p.port}`}`;
    toast(`<b>${esc(p.name)}</b> is ${esc(where)}`, { ok: true, acts: p.kind === 'window' ? [] : [['Open', () => doAct(p.id, 'open')]] });
  } else if (st === 'failed') {
    launchWatch = null;
    toast(`<b>${esc(p.name)}</b> stopped with an error.`, { acts: [['Show the output', () => doAct(p.id, 'output')]], ms: 10_000 });
  } else if (st === 'installing') $('#toast .tx').innerHTML = `Installing packages for <b>${esc(p.name)}</b>…`;
  else if (st === 'stopped' || st === 'stopping') { launchWatch = null; $('#toast')?.remove(); }
}

// Oberth's small mark, inline so it takes the text colour: an <img> of logo.svg can't follow the page's
// theme in every browser (WebKit renders its dark-mode rule as light, leaving only the dot on a dark page)
const OMARK = (cls = '') => `<svg class="omark ${cls}" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M2 16a14 14 0 1 0 28 0a14 14 0 1 0 -28 0zM9.52 18.12a8.6 8.6 0 1 0 17.2 0a8.6 8.6 0 1 0 -17.2 0z"/><circle cx="20.67" cy="20.67" r="3.4" fill="#2fb344"/></svg>`;

// ---------- the tab's icon: the logo's dot in Oberth's state ----------

let favState = '';
// the mark in the text colour of the theme, as logo.svg has it
const darkScheme = matchMedia('(prefers-color-scheme: dark)');
darkScheme.addEventListener('change', () => { favState = ''; setFavicon(); });
function setFavicon() {
  const st = agenda.needs.length ? 'needs' : projects.some((p) => statusOf(p) === 'failed' && !p.hidden) ? 'failed' : projects.some((p) => statusOf(p) === 'running') ? 'live' : 'calm';
  const key = `${st}:${darkScheme.matches ? 'dark' : 'light'}`;
  if (key === favState) return;
  favState = key;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = darkScheme.matches ? '#ececee' : '#16171a'; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.arc(38, 38, 17, 0, Math.PI * 2, true); g.fill('evenodd');
  g.fillStyle = { needs: '#f0791a', failed: '#e5483b', live: '#2fb344', calm: '#2fb344' }[st];
  g.beginPath(); g.arc(41.3, 41.3, st === 'calm' ? 7 : 12, 0, Math.PI * 2); g.fill();
  const link = document.querySelector('link[rel="icon"]');
  if (link) { link.type = 'image/png'; link.href = c.toDataURL(); }
}

// ---------- Since yesterday: what changed, in a sentence ----------

let sinceEvents = [];
async function refreshSince() {
  try { const r = await fetch('/api/activity?days=2'); if (r.ok) sinceEvents = await r.json(); } catch { return; }
  renderSince();
}
function renderSince() {
  const el = $('#since');
  if (!projects.length) { el.hidden = true; return; }
  const named = new Map(projects.filter((p) => !p.hidden).map((p) => [p.id, p.name]));
  const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  const committed = [...new Set(sinceEvents.filter((e) => e.kind === 'commit' && named.has(e.id)).map((e) => e.id))];
  const failed = [...new Set(sinceEvents.filter((e) => (e.kind === 'failed' || e.kind === 'crashed') && named.has(e.id)).map((e) => e.id))];
  const names = (ids) => { const shown = ids.slice(0, 4).map((id) => `<b>${esc(named.get(id))}</b>`); return list(ids.length > 4 ? [...shown.slice(0, 3), `${say(ids.length - 3)} more`] : shown); };
  const parts = [committed.length ? `New commits in ${names(committed)}.` : 'No new commits.', failed.length ? `${names(failed)} stopped with an error.` : 'Nothing failed.'];
  if (agenda.needs.length) parts.push(`${capital(say(agenda.needs.length))} thing${agenda.needs.length === 1 ? ' needs' : 's need'} you.`);
  const later = agenda.later ?? [];
  if (later.length) parts.push(`${capital(say(later.length))} thing${later.length === 1 ? '' : 's'} you put off come${later.length === 1 ? 's' : ''} back ${backWhen(Math.min(...later.map((it) => it.laterUntil)))}.`);
  const html = `<span class="lbl">Since yesterday</span>${parts.join(' ')}`;
  if (el.innerHTML !== html) el.innerHTML = html;
  el.hidden = false;
}

// ---------- the offer to stop a server nobody has used for hours (never stops it by itself) ----------

const IDLE_MS = 3 * 3_600_000;
const storeJson = (k, d) => { try { return JSON.parse(store.get(k) ?? '') ?? d; } catch { return d; } };
function idleProject() {
  const never = storeJson('idle-never', []), kept = storeJson('idle-kept', {});
  return projects.find((p) => !p.hidden && statusOf(p) === 'running' && p.kind !== 'window' && p.startedAt && Date.now() - p.startedAt > IDLE_MS
    && Date.now() - (p.lastUsedAt ?? p.startedAt) > IDLE_MS && !never.includes(p.id) && kept[p.id] !== p.startedAt);
}
function idleBox() {
  const p = idleProject();
  if (!p) return '';
  const hm = new Date(p.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `<section class="box idle" data-id="${esc(p.id)}"><h2>${esc(p.name)} has run since ${hm}</h2><p>Nothing has opened it from Oberth or its address for ${upFor(p.lastUsedAt ?? p.startedAt)}. Stop it to free its port and memory?</p>
    <div class="acts"><button class="btn" data-idle="stop">Stop it</button><button class="later" data-idle="keep">Keep it running</button><button class="later" data-idle="never">Don't ask for ${esc(p.name)}</button></div></section>`;
}
function idleAct(id, what) {
  const p = projects.find((x) => x.id === id);
  if (!p) return;
  if (what === 'stop') return doAct(id, 'stop');
  if (what === 'keep') { store.set('idle-kept', JSON.stringify({ ...storeJson('idle-kept', {}), [id]: p.startedAt })); nowHtml = ''; return render(); }
  const never = storeJson('idle-never', []);
  store.set('idle-never', JSON.stringify([...never, id]));
  nowHtml = ''; render();
  toast(`Oberth won't ask about <b>${esc(p.name)}</b> again.`, { undo: () => { store.set('idle-never', JSON.stringify(storeJson('idle-never', []).filter((x) => x !== id))); nowHtml = ''; render(); } });
}

// ---------- Later: how long, or until it changes or gets worse ----------

function laterMenu(key, anchor) {
  closeLaterMenu();
  const it = [...agenda.needs, ...agenda.look].find((x) => x.key === key);
  if (!it || !anchor) return;
  const at = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const opts = [['hour', 'For an hour', `back at ${at(Date.now() + 3_600_000)}`], ['tomorrow', 'Until tomorrow', `${tomorrow.toLocaleDateString([], { weekday: 'long' })} morning`], ['monday', 'Until Monday', 'Monday morning'],
    null, ['week', 'Until it changes', 'for a week at most'], ...(it.source === 'git' ? [['worse', 'Until it gets worse', 'only if the count grows']] : [])];
  const m = document.createElement('div');
  m.className = 'lmenu'; m.id = 'lmenu'; m.setAttribute('role', 'menu');
  m.innerHTML = '<div class="lt">Put it off</div>' + opts.map((o) => (o ? `<button role="menuitem" data-lf="${o[0]}">${o[1]}<span>${esc(o[2])}</span></button>` : '<hr><div class="lt">Or until it comes back by itself</div>')).join('');
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8))}px`;
  m.style.top = `${r.bottom + 6 + m.offsetHeight > innerHeight ? r.top - m.offsetHeight - 6 : r.bottom + 6}px`;
  m.querySelector('button').focus();
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-lf]');
    if (!b) return;
    closeLaterMenu();
    await post('/api/agenda/later', { key, for: b.dataset.lf });
    await refreshAgenda();
    toast(`Put off: <b>${esc(it.title)}</b>`, { undo: async () => { await post('/api/agenda/back', { key }); refreshAgenda(); } });
  });
}
const closeLaterMenu = () => $('#lmenu')?.remove();

// ---------- peek: hold Space over a project ----------

let hoverId = null, hoverEl = null;
let peekOn = false;
document.addEventListener('mouseover', (e) => { hoverEl = e.target.closest('.row[data-id], .rcard[data-id], .nrun[data-id]'); hoverId = hoverEl ? hoverEl.dataset.id : null; });
async function showPeek(id) {
  const p = projects.find((x) => x.id === id);
  // beside the thing pointed at; a re-render may have replaced it, so fall back to its row
  const anchor = hoverEl?.isConnected && hoverEl.dataset.id === id ? hoverEl : document.querySelector(`.row[data-id="${CSS.escape(id)}"]`);
  if (!p || !anchor) return;
  peekOn = true;
  const k = document.createElement('div');
  k.className = 'peek'; k.id = 'peek';
  const fill = () => {
    const c = commitCache.get(id)?.c;
    const t = tails.get(id);
    k.innerHTML = `<div class="ph">${pic(p, 'sm')}<b>${esc(p.name)}</b>${stMark(p)}</div><dl>${p.about?.notes ? `<dt>Next</dt><dd>${esc(firstSentence(p.about.notes))}</dd>` : ''}${c ? `<dt>Last work</dt><dd>${esc(c.subject)}<span class="note">${timeHtml(c.time, true)}</span></dd>` : ''}${!p.about?.notes && !c ? `<dt>About</dt><dd>${esc(p.about?.description ?? 'Nothing written yet.')}</dd>` : ''}</dl>${t?.lines?.length ? `<pre>${t.lines.slice(-3).map(esc).join('\n')}</pre>` : ''}<div class="pk">Let go of Space to close it; click to open the project.</div>`;
  };
  fill();
  document.body.append(k);
  const r = anchor.getBoundingClientRect();
  k.style.left = `${Math.max(8, Math.min(r.left + Math.min(260, r.width / 2), innerWidth - k.offsetWidth - 12))}px`;
  k.style.top = `${Math.max(12, Math.min(r.top - 10, innerHeight - k.offsetHeight - 12))}px`;
  // the newest commit and, for a running server, its newest lines, fetched once
  if (!commitCache.has(id)) { await loadCommits([id]); if (peekOn) fill(); }
  if (statusOf(p) === 'running' && !tails.get(id)?.lines?.length) {
    try {
      const lr = await fetch(`/api/projects/${enc(id)}/log`, { headers: auth });
      if (lr.ok && peekOn) { tails.set(id, { offset: Number(lr.headers.get('X-Log-Size')), lines: ansiLines((await lr.text()).slice(-4000)).map((l) => l.plain.trim()).filter(Boolean).slice(-8), rest: '' }); fill(); }
    } catch { /* the peek shows what it has */ }
  }
}
function hidePeek() { peekOn = false; $('#peek')?.remove(); }

// ---------- the drawer's Output: the command pinned above it, and asking the assistant about a failure ----------

let outInfo = { id: null, command: '' };
async function drawOutHead(p) {
  const head = $('#out-head');
  if (outInfo.id !== p.id) {
    outInfo = { id: p.id, command: '' };
    try { const r = await fetch(`/api/projects/${enc(p.id)}/info`, { headers: auth }); if (r.ok) outInfo.command = (await r.json()).command; } catch { /* no command shown */ }
  }
  const st = statusOf(p);
  // the run shown is the one before this launch: say that, not this run's state
  const state = filter === 'previous' && p.previousRunAt ? `<span>the run before this launch, ended ${ago(p.previousRunAt)}</span>`
    : st === 'running' && p.notRespondingSince ? `<span>started ${ago(p.startedAt ?? Date.now())}</span><span class="st bad">not responding</span>`
    : st === 'running' ? `<span>started ${ago(p.startedAt ?? Date.now())}</span><span class="st ok">running</span>` : ACTIVE.includes(st) ? `<span class="st busy">${st}…</span>` : st === 'failed' ? '<span class="st bad">stopped with an error</span>' : '<span>not running</span>';
  const html = `<b>${esc(outInfo.command || 'Output')}</b>${state}`;
  if (head.innerHTML !== html) head.innerHTML = html;
  head.hidden = !outInfo.command && st === 'stopped';
  // with a failed launch and an assistant, an offer to ask it, its message shown before anything is sent
  const box = $('#ask-box');
  const can = st === 'failed' && AI?.can.openNew;
  const want = !can ? '' : askBrief?.id === p.id ? `<div class="askbox"><b>A new ${esc(AI.label)} session in ${esc(p.name)}, with this typed in for you to read and send:</b><pre>${esc(askBrief.text)}</pre><div class="acts"><button class="btn go" data-askfail="send">Open the session</button><button class="btn quiet" data-askfail="no">Not now</button></div></div>`
    : `<div class="askbar"><span>It stopped with an error.</span><button class="btn" data-askfail="show">Ask ${esc(AI.label)} about this failure</button></div>`;
  if (box.dataset.html !== want) { box.innerHTML = want; box.dataset.html = want; }
}
let askBrief = null;
async function askFailure(what) {
  const p = projects.find((x) => x.id === selected);
  if (!p) return;
  if (what === 'no') { askBrief = null; }
  else if (what === 'show') {
    const r = await fetch(`/api/projects/${enc(p.id)}/failure-brief`, { headers: auth });
    if (!r.ok) return banner((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
    askBrief = { id: p.id, text: (await r.json()).text };
  } else if (what === 'send') { askBrief = null; await post(`/api/projects/${enc(p.id)}/ask-failure`, {}); }
  drawOutHead(p);
}

// ---------- first run, and What's new after an update ----------

function renderFirstRun() {
  const el = $('#firstrun');
  const fresh = projects.length && !projects.some((p) => p.about?.description) && !projects.some((p) => p.lastLaunched) && !store.get('firstrun-hidden');
  el.hidden = !fresh;
  if (!fresh) return;
  const step = (done, b, s, btn) => `<li class="${done ? 'done' : ''}"><span class="ck2">${done ? '✓' : ''}</span><b>${b}</b><span class="sub">${s}</span>${btn && !done ? btn : ''}</li>`;
  const roots = (SETUP.roots ?? []).map((r) => r.path).join(', ') || 'your project folders';
  const html = `<div class="frhead"><h2>Oberth found ${say(projects.length)} project${projects.length === 1 ? '' : 's'} in ${esc(roots)}</h2><button class="btn quiet" data-firstrun="hide">Hide this</button></div>
    <p>Three more steps make it yours. This card goes away once they are done, or when you hide it.</p>
    <ol class="fsteps">${step(true, 'Project folders', `${esc(roots)}, two folders deep.`)}${step(false, 'Launch a project', 'Pick an app or a site below and press Launch.')}${step(false, 'Say what each one is', 'A line of description and its Next, in a project\'s Overview.')}${step(!!store.get('used-palette'), 'Try ⌘K', 'Jump to any project or action by typing a few letters.', '<button class="btn" data-firstrun="palette">Open it</button>')}</ol>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}

// What's new: shown once after an update; its id changes with each entry
const WHATS_NEW = { id: '2026-12-06', items: [
  ['A new Projects page', 'Where you left off at the top, every project on one sheet, and a Now column with what needs you and what runs.'],
  ['Launch shows each step', 'Installing and starting in blue, with the newest output line on the row, then the address in green, or what went wrong in red.'],
  ['The sidebar, reordered', 'Sessions, Out in the world and Settings are new pages; the status of Oberth and your last backup sit at its foot, and About behind the version.'],
  ['Faster by keyboard', '⌘K on an open project lists just its actions; hold Space to peek at a project; G then a letter changes page; ? lists them all.'],
  ['Later for a set time, or until it changes', 'Put an Agenda item off for an hour, until tomorrow or Monday, until it changes, or until it gets worse.'],
] };
function showWhatsNew() {
  if (store.get('seen-new') === WHATS_NEW.id || !$('#firstrun').hidden) { store.set('seen-new', WHATS_NEW.id); return; }
  const v = document.createElement('div');
  v.className = 'veil'; v.id = 'new-veil';
  v.innerHTML = `<div class="sheet-box" role="dialog" aria-label="What's new"><header><h2>What's new in Oberth</h2><button class="btn quiet" data-close-new>Close</button></header><div class="whatsnew"><p class="wver">This update, ${new Date(`${WHATS_NEW.id}T12:00`).toLocaleDateString([], { day: 'numeric', month: 'long' })}</p><ul>${WHATS_NEW.items.map(([b, t]) => `<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg><div><b>${esc(b)}</b><span>${esc(t)}</span></div></li>`).join('')}</ul><footer><span class="note">Shown once after an update.</span><button class="btn go" data-close-new>Got it</button></footer></div></div>`;
  v.addEventListener('click', (e) => { if (e.target === v || e.target.closest('[data-close-new]')) { v.remove(); store.set('seen-new', WHATS_NEW.id); } });
  document.body.append(v);
  v.querySelector('.btn.go').focus();
}

// ---------- the pages: Sessions, Out in the world, Settings ----------

let pageHtml = '';
function renderPageView() {
  if (!loaded && view !== 'settings') return; // nothing to say before the list has come in
  const html = view === 'sessions' ? sessionsHtml() : view === 'world' ? worldHtml() : view === 'settings' ? settingsHtml() : null;
  if (html === null || html === pageHtml) return;
  pageHtml = html;
  $(`#${view}-view`).innerHTML = html;
}
const srow = (p, sub, meta, acts, extra = '') => `<div class="srow" data-id="${esc(p.id)}"${extra}>${pic(p, 'sm')}<div class="who"><div class="nm">${esc(p.name)}</div><div class="sub">${sub}</div></div><span class="meta">${meta}</span><div class="acts">${acts}</div></div>`;
function sessionsHtml() {
  const mine = projects.filter((p) => p.assistant && !p.hidden).sort((a, b) => b.assistant.at - a.assistant.at);
  const waiting = agenda.needs.filter((it) => it.source === 'session');
  const working = mine.filter((p) => p.assistant.working);
  const open = `<button class="btn" data-act="assistant">Open</button>`;
  const sec = (title, sub, rows, calm) => `<div class="lsheet"><h2>${title}${sub ? `<span class="gsub">${sub}</span>` : ''}</h2>${rows.length ? rows.join('') : `<p class="calm">${calm}</p>`}</div>`;
  return sec('Waiting for your answer', '', waiting.map((it) => { const p = projects.find((x) => x.id === it.projectId); return p ? srow(p, esc(it.title), it.since ? timeHtml(it.since, true) : '', `<button class="btn go" data-ag="open">Answer</button>`, ` data-agkey="${esc(it.key)}"`) : ''; }).filter(Boolean), 'No session is waiting for you.')
    + sec('Working now', '', working.map((p) => srow(p, `<span class="pulse"></span>${esc(p.assistant.title)}`, timeHtml(p.assistant.at, true), open)), `${esc(AI?.label ?? 'The assistant')} isn't working in any project right now.`)
    + sec('Recent', 'the newest session of each project', mine.map((p) => srow(p, `<span class="stitle">${esc(p.assistant.title)}</span>${p.assistant.others ? `, and ${say(p.assistant.others)} more session${p.assistant.others === 1 ? '' : 's'}` : ''}`, timeHtml(p.assistant.at, true), `${open}${AI?.can.openNew ? '<button class="btn quiet" data-act="resume">Resume with a recap</button>' : ''}`)), 'No project has a session yet. Start one from a project\'s row or drawer.');
}
const worldFacts = new Map(); // id → { at, a }: the Overview's facts, for the cards
let worldLoading = false;
async function loadWorld(ids) {
  if (worldLoading) return;
  worldLoading = true;
  for (const id of ids) {
    if (worldFacts.has(id) && Date.now() - worldFacts.get(id).at < 300_000) continue;
    try { const r = await fetch(`/api/projects/${enc(id)}/about`); worldFacts.set(id, { at: Date.now(), a: r.ok ? await r.json() : null }); } catch { worldFacts.set(id, { at: Date.now(), a: null }); }
  }
  worldLoading = false;
  pageHtml = ''; renderPageView();
}
function worldHtml() {
  const out = projects.filter((p) => !p.hidden && (p.about?.released || p.liveUrl)).sort((a, b) => (b.about?.released ? 1 : 0) - (a.about?.released ? 1 : 0) || b.recency - a.recency);
  if (!out.length) return '<p class="calm big">Nothing is out yet. A project shows here once it is marked Released, or has a live site.</p>';
  if (out.some((p) => !worldFacts.has(p.id))) loadWorld(out.map((p) => p.id));
  const n = (x) => Number(x).toLocaleString();
  return `<div class="world">${out.map((p) => {
    const w = worldFacts.get(p.id)?.a, o = w?.outside, f = w?.facts ?? {};
    const live = p.liveUrl && (p.liveStatus ? `<span class="${p.liveStatus.ok ? 'up' : 'down'}">●</span> ${p.liveStatus.ok ? `Answering (${p.liveStatus.status})` : `Not answering (${esc(String(p.liveStatus.status ?? p.liveStatus.error))})`}, <a href="${esc(p.liveUrl)}" target="_blank" rel="noopener">${esc(new URL(p.liveUrl).host)}</a>` : `<a href="${esc(p.liveUrl)}" target="_blank" rel="noopener">${esc(new URL(p.liveUrl).host)}</a>, not checked yet`);
    const facts = [
      live && ['Live site', live],
      ['Ships to', f.deploy ? esc(f.deploy) : '<span class="note">Nothing set up</span>'],
      o?.stars !== undefined && ['GitHub', `<a href="${esc(o.repo)}" target="_blank" rel="noopener">Public repository</a>: ${o.stars ? plural(o.stars, 'star') : 'no stars yet'}${o.forks ? `, ${plural(o.forks, 'fork')}` : ''}, ${o.openFromOthers ? `${say(o.openFromOthers)} open from others` : 'nothing open from others'}`],
      o?.downloads && ['PyPI', `<a href="${esc(o.pypi)}" target="_blank" rel="noopener">${esc(o.pypi.split('/project/')[1]?.replace(/\/$/, '') ?? 'PyPI')}</a>: ${n(o.downloads.week)} downloads last week, ${n(o.downloads.month)} last month`],
      o?.waiting !== undefined && ['Waiting for you', o.waiting ? `<b>${say(o.waiting)} from others</b>` : 'Nothing'],
      !p.about?.released && ['Is it out?', `<button class="btn" data-released="${esc(p.id)}">Mark as released</button>`],
    ].filter(Boolean);
    const checked = o?.checkedAt ?? o?.site?.checkedAt ?? p.liveStatus?.checkedAt;
    return `<article class="wcard${p.about?.released ? '' : ' quiet'}" data-id="${esc(p.id)}">${pic(p, 'lg')}<div><h3>${esc(p.name)}<span class="where">${p.about?.released ? `Released${p.about.releasedWhere ? `: ${esc(p.about.releasedWhere)}` : ''}` : 'Deployed, not marked Released'}</span></h3><dl class="wfacts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>${checked ? `<div class="note">Checked ${ago(checked)}</div>` : ''}</div></article>`;
  }).join('')}</div>`;
}
// Oberth checking itself (/api/doctor), for the Settings page's Health; checked when the page opens, then on request
let doctor = null, doctorLoading = false;
async function loadDoctor() {
  if (doctorLoading) return;
  doctorLoading = true; pageHtml = ''; renderPageView();
  try { const r = await fetch('/api/doctor', { headers: auth }); doctor = r.ok ? { at: Date.now(), ...(await r.json()) } : { at: Date.now(), error: `HTTP ${r.status}` }; } catch (e) { doctor = { at: Date.now(), error: String(e.message ?? e) }; }
  doctorLoading = false; pageHtml = ''; renderPageView();
}
const HSTATE = { ok: ['on', 'Works'], warn: ['', 'Check'], fail: ['bad', 'Failing'], off: ['', 'Off'] };
function healthHtml() {
  if (!doctor && !doctorLoading) loadDoctor();
  const acts = `<span class="hacts"><button class="btn quiet" data-doctor="again"${doctorLoading ? ' disabled' : ''}>Check again</button>${doctor?.issueUrl ? '<button class="btn" data-doctor="report">Report a problem</button>' : ''}</span>`;
  if (!doctor) return `<section class="sset"><h2>Health${acts}</h2><p class="calm">Checking Oberth…</p></section>`;
  if (doctor.error) return `<section class="sset"><h2>Health${acts}</h2><p class="calm">Couldn't check: ${esc(doctor.error)}. In a terminal, <code>oberth doctor</code> checks from outside the service.</p></section>`;
  const cs = doctor.report.checks;
  const bad = cs.filter((c) => c.state === 'fail').length, warn = cs.filter((c) => c.state === 'warn').length;
  const sum = bad || warn ? `${capital([bad && `${say(bad)} ${bad === 1 ? 'check fails' : 'checks fail'}`, warn && `${say(warn)} ${warn === 1 ? 'needs' : 'need'} a look`].filter(Boolean).join(', and '))}. If a fix doesn't help, Report a problem opens a GitHub issue filled in from this, for you to read and submit.` : 'Everything Oberth needs works.';
  const rows = cs.map((c) => { const [cls, word] = HSTATE[c.state]; return [esc(c.label), `<span class="hs ${cls}">${word}</span> ${esc(c.detail)}${c.fix && c.state !== 'ok' ? `<div class="note">${esc(c.fix)}</div>` : ''}`]; });
  return `<section class="sset"><h2>Health${acts}</h2><p class="calm">${sum} Checked ${timeHtml(doctor.at)}.</p><dl class="skv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></section>`;
}
function settingsHtml() {
  const c = SETUP;
  const on = (m) => c.modules?.[m] !== false;
  const MODS = [['agenda', 'Agenda', 'What is waiting for you'], ['logbook', 'Logbook', 'Where the time went, week by week'], ['recall', 'Search', 'Code, docs, Abouts and past sessions, from ⌘K'], ['ideas', 'Ideas', 'Your notebook of ideas'], ['outside', 'Outside checks', 'GitHub, PyPI and live sites, for released work'], ['proxy', 'Stable addresses', `name.localhost on :${c.proxyPort}`], ['backup', 'Backup', 'Reads your backup script\'s log']];
  const kv = (rows) => `<dl class="skv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  return `<p class="calm">These come from config.json${c.configFile ? `, at <code>${esc(c.configFile)}</code>` : ''}; Oberth takes up a change as soon as the file is saved. A project's own name, live site and port are in its Settings tab.${c.configFile ? ' <button class="btn" data-config="reveal">Show config.json in Finder</button>' : ''}</p>
    <section class="sset"><h2>Projects</h2>${kv([['Project folders', (c.roots ?? []).map((r) => `<code>${esc(r.path)}</code> <span class="note">labelled ${esc(r.label)}</span>`).join('<br>') || '<span class="note">None</span>'], ['Left out on purpose', c.excluded ? `${capital(say(c.excluded))} folder${c.excluded === 1 ? '' : 's'} <span class="note">(named in config.json)</span>` : 'None'], ['Found', `${capital(say(projects.length))} project${projects.length === 1 ? '' : 's'}${(() => { const h = projects.filter((p) => p.hidden).length; return h ? `, ${say(h)} of them hidden` : ', none hidden'; })()}`]])}</section>
    <section class="sset"><h2>Opens with</h2>${kv([['Editor', esc(c.editor?.label ?? 'VS Code')], ['Browser', esc(c.browser ?? 'Safari')], ['Assistant', AI ? `${esc(AI.label)} <span class="note">sessions, asks and recaps</span>` : '<span class="note">None</span>']])}</section>
    <section class="sset"><h2>Modules</h2><p class="calm">Each one can be off; what it shows then hides.</p><div class="mods">${MODS.map(([k, n, d]) => `<div><span class="mstate ${on(k) ? 'on' : ''}">${on(k) ? 'On' : 'Off'}</span><b>${n}</b><span class="note">${esc(d)}</span></div>`).join('')}</div></section>
    ${healthHtml()}
    <section class="sset"><h2>Service</h2>${kv([['Dashboard', `<code>127.0.0.1:${c.port}</code>`], ['Stable addresses', `<code>:${c.proxyPort}</code>`], ['Agent tools', c.mcp === 'read-only' ? 'Read-only <span class="note">sessions can read Oberth but not change it; applies to sessions started after a change</span>' : 'Full <span class="note">sessions can launch, stop and write Abouts, asks and ideas</span>'], ...(c.version ? [['Version', esc(c.version)]] : [])])}</section>`;
}

// the views of this one page: Projects, the Agenda, Ideas (ideas.js), Sessions, Out in the world and Settings
const VIEWS = { projects: 'Projects', agenda: 'Agenda', ideas: 'Ideas', sessions: 'Sessions', world: 'Out in the world', settings: 'Settings' };
const viewOn = (v) => (v === 'agenda' ? mod('agenda') : v === 'ideas' ? mod('ideas') : v === 'world' ? mod('outside') : v === 'sessions' ? !!AI : true);
let view = 'projects';
function applyView() {
  const want = location.hash.slice(1);
  view = Object.hasOwn(VIEWS, want) && viewOn(want) ? want : 'projects';
  for (const v of Object.keys(VIEWS)) document.body.classList.toggle(`v-${v}`, view === v);
  $('#ideas-view').hidden = view !== 'ideas';
  for (const v of ['sessions', 'world', 'settings']) $(`#${v}-view`).hidden = view !== v;
  $('#view-title').textContent = VIEWS[view];
  document.title = view === 'projects' ? 'Oberth · Dev Project Console' : `${VIEWS[view]} · Oberth`;
  if ($('#nav-sessions')) $('#nav-sessions').hidden = !AI;
  for (const [id, on] of [['#nav-projects', view === 'projects'], ['#nav-agenda', view === 'agenda'], ['#nav-ideas', view === 'ideas'], ['#nav-sessions', view === 'sessions'], ['#nav-world', view === 'world'], ['#nav-settings', view === 'settings']]) {
    if (!$(id)) continue; // a module that is off has no link
    $(id).classList.toggle('on', on);
    if (on) $(id).setAttribute('aria-current', 'page'); else $(id).removeAttribute('aria-current');
  }
  if (view === 'ideas' && typeof renderIdeas === 'function') renderIdeas(true);
  pageHtml = '';
  renderPageView();
}
$('#nav-projects').addEventListener('click', (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  if (location.hash) { history.pushState(null, '', '/'); applyView(); }
  scrollTo(0, 0);
});
addEventListener('hashchange', applyView);
applyView();
$('#pal-q').addEventListener('input', () => { palIndex = 0; searchRecall(); drawPalette(); });
$('#pal-q').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { palIndex = Math.min(palIndex + 1, palHits.length - 1); drawPalette(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { palIndex = Math.max(palIndex - 1, 0); drawPalette(); e.preventDefault(); }
  else if (e.key === 'Enter') { runPalette(palScope && (e.metaKey || e.altKey) ? (e.metaKey ? 1 : 2) : palIndex); e.preventDefault(); }
  else if (e.key === 'Backspace' && !$('#pal-q').value && palScope) { palScope = null; palIndex = 0; drawPalette(); e.preventDefault(); }
});
$('#veil').addEventListener('click', (e) => {
  const li = e.target.closest('[data-pal]');
  if (li) runPalette(Number(li.dataset.pal)); else if (e.target === $('#veil')) closePalette();
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'pset-form') return;
  e.preventDefault();
  const f = e.target;
  const now = { name: f.elements.name.value.trim(), liveUrl: f.elements.liveUrl.value.trim(), ...(f.elements.openPort ? { openPort: f.elements.openPort.checked } : {}) };
  const body = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== psetStart?.[k]));
  if (!Object.keys(body).length) { infoEditing = false; return tick(true); }
  const r = await fetch(`/api/projects/${enc(selected)}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });
  if (!r.ok) { banner((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`); return; }
  infoEditing = false;
  await refresh();
  tick(true);
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'about-form') return;
  e.preventDefault();
  const form = new FormData(e.target);
  const id = selected;
  const body = { released: form.get('released') === 'on', releasedWhere: form.get('releasedWhere'), description: form.get('description'), status: form.get('status'), notes: form.get('notes') };
  const r = await fetch(`/api/projects/${enc(id)}/about`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) });
  if (!r.ok) { banner((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`); return; }
  aboutEditing = false; aboutHtml = '';
  await refresh();
  tick(true);
});

// The drawer's icon opens it at full size, with the sizes Oberth shows it at beside its name.
$('#d-icon-btn').addEventListener('click', () => {
  const p = projects.find((x) => x.id === selected);
  if (!p) return;
  const d = $('#iconview'), src = iconSrc(p);
  d.querySelectorAll('img').forEach((img) => { img.src = src; });
  d.querySelector('.iv-name').textContent = p.name;
  d.showModal();
});
$('#iconview').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

$('#out-head').addEventListener('click', () => { $('#term').scrollTop = 0; });
$('#out-q').addEventListener('input', () => { const p = projects.find((x) => x.id === selected); if (p) drawLog(p); });
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return $('#veil').hidden ? openPalette() : closePalette(); }
  if (e.key === '/' && $('#veil').hidden && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) { e.preventDefault(); return openPalette(); }
  if (e.defaultPrevented) return; // the go-to keys (sidebar.js) took it
  const free = $('#veil').hidden && $('#stmenu').hidden && !$('#iconview').open && !document.querySelector('#keys-veil, #new-veil') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');
  if (e.key === ' ' && free && view === 'projects' && (hoverId || peekOn)) { e.preventDefault(); if (!e.repeat && !peekOn) showPeek(hoverId); return; }
  if (free && selected && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'l' || e.key === 'e')) {
    const p = projects.find((x) => x.id === selected);
    if (!p) return;
    if (e.key === 'e') return doAct(p.id, 'editor');
    const st = statusOf(p);
    if (st === 'running' || st === 'starting' || st === 'installing') return doAct(p.id, 'stop');
    if (p.kind !== 'library' && st !== 'stopping') return doAct(p.id, 'launch');
    return;
  }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && selected && !e.metaKey && !e.altKey && $('#veil').hidden && $('#stmenu').hidden && !$('#iconview').open
    && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) { e.preventDefault(); return step(e.key === 'ArrowDown' ? 1 : -1); }
  if (e.key !== 'Escape') return;
  if ($('#iconview').open) return; // the dialog closes itself; the drawer stays
  if ($('#lmenu')) return closeLaterMenu();
  if (!$('#stmenu').hidden) return closeStatusMenu();
  if (!$('#veil').hidden) return closePalette();
  if (!$('#popover').hidden) $('#popover').hidden = true;
  else if (document.activeElement === $('#out-q') && $('#out-q').value) { $('#out-q').value = ''; $('#out-q').dispatchEvent(new Event('input')); }
  else if (selected) select(null);
});

// Links from the menu bar app and its notifications: /?p=<id>&tab=output&filter=errors
const params = new URLSearchParams(location.search);
if (params.has('p')) {
  selected = params.get('p');
  if (TABS.includes(params.get('tab'))) tab = params.get('tab');
  if (params.get('filter') === 'errors') filter = 'errors';
  history.replaceState(null, '', '/');
}
refresh().then(() => {
  refreshAgenda().then(() => { refreshSince(); showWhatsNew(); });
  if (!selected) return;
  const f = filter;
  select(selected, tab); filter = f; renderDrawer(); tick(true);
  // the menu's "Restart for phone…" lands here to show the QR code
  if (params.get('phone') === '1') $('#d-acts [data-act="phone"]')?.click();
});
// When the dashboard's own files change on disk (an update), the page reloads itself, unless something is being
// typed or a sheet is open; it tries again on the next check.
const UI_VERSION = document.querySelector('meta[name="oberth-ui"]')?.content;
async function checkUi() {
  if (!UI_VERSION) return;
  try { const r = await fetch('/api/ui'); if (!r.ok || (await r.json()).version === UI_VERSION) return; } catch { return; }
  const busy = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '') || aboutEditing || infoEditing || !$('#veil').hidden || !$('#idea-veil').hidden || [...document.querySelectorAll('textarea')].some((t) => t.value);
  if (!busy) location.reload();
}
setInterval(checkUi, 5000);
setInterval(refresh, 2000);
setInterval(pollTails, 700);
setInterval(refreshSince, 60_000);
setInterval(refreshAgenda, 5000);
setInterval(tick, 700);
