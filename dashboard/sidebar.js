// The sidebar's footer, the keyboard shortcuts sheet and the go-to keys, on every page that has a script (the About
// page has none: its footer shows only the version and the links). Kept apart from app.js so the Logbook has them too.

// Project icons and Oberth's mark are asked for in the page's colour scheme, which the service writes into the SVG,
// and asked for again when the scheme changes: an <img> can't be trusted to follow it by itself (WebKit often draws
// an icon's light colours on a dark page). Shared with app.js and logbook.js.
const SCHEME = matchMedia('(prefers-color-scheme: dark)');
const schemeName = () => (SCHEME.matches ? 'dark' : 'light');
const withScheme = (src) => `${src}${src.includes('?') ? '&' : '?'}scheme=${schemeName()}`;
SCHEME.addEventListener('change', () => {
  for (const img of document.querySelectorAll('img[src*="scheme="]')) img.src = img.src.replace(/scheme=(dark|light)/, `scheme=${schemeName()}`);
});

(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const say = (n) => WORDS[n] ?? String(n);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const hm = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  // as the pages say times: words for three days, then the date
  function when(ms) {
    const d = new Date(ms), mid = new Date(); mid.setHours(0, 0, 0, 0);
    if (d >= mid) return `today at ${hm(d)}`;
    const days = Math.ceil((mid - d) / 86_400_000);
    if (days === 1) return `yesterday at ${hm(d)}`;
    if (days <= 3) return `on ${d.toLocaleDateString([], { weekday: 'long' })}`;
    return `on ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
  }
  const size = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`);
  const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I_MEM = I('<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>');
  const I_MORE = I('<path d="m9 6 6 6-6 6"/>');
  const I_BACKUP = I('<path d="M4 7h16v4H4zM5 11v8h14v-8"/><path d="M10 15h4"/>');

  // ---------- status: the service, what the servers use, the last backup ----------
  let down = false;
  async function status() {
    const box = $('#sb-lines');
    if (!box) return;
    let st;
    try { const r = await fetch('/api/status'); st = r.ok ? await r.json() : null; down = !r.ok; } catch { down = true; }
    const lines = [];
    // reachable says nothing; only a service that doesn't answer is worth a line
    if (down) lines.push('<div class="ln bad"><span class="bdot"></span><span>Can\'t reach the Oberth service</span></div>');
    if (st) {
      // only while something runs: the Now column already says when nothing does
      if (st.serving) lines.push(`<button type="button" class="ln stat" data-servers aria-haspopup="dialog" aria-expanded="${!!$('#srv-pop')}" title="${cap(say(st.serving))} dev server${st.serving === 1 ? '' : 's'} Oberth started. Click for details">${I_MEM}<span class="k">Memory</span><span class="v">${st.memory ? size(st.memory) : '—'}</span>${I_MORE}</button>`);
      if (st.backup) lines.push(`<div class="ln${st.backup.ok ? '' : ' warn'}">${I_BACKUP}<span title="From the backup log">${st.backup.at ? `${st.backup.ok ? 'Backed up' : 'Last clean backup'} ${when(st.backup.at)}` : 'No clean backup in the log'}</span></div>`);
    }
    const html = lines.join('');
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }
  status();
  setInterval(status, 10_000);

  // ---------- the servers' details: what each one uses, behind the memory line ----------
  const TOKEN = document.querySelector('meta[name="oberth-token"]')?.content;
  const pct = (n) => (n === undefined ? '—' : `${n < 10 ? n.toFixed(1) : Math.round(n)}%`);
  const mem = (b) => (b === undefined ? '—' : size(b));
  function up(ms) {
    const m = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
    if (m < 1) return 'under 1 min';
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} h ${m % 60} min`;
    return `${Math.floor(h / 24)} d ${h % 24} h`;
  }
  let srvTimer = 0;
  function closeServers() {
    clearInterval(srvTimer); srvTimer = 0;
    $('#srv-pop')?.remove();
    document.querySelector('[data-servers]')?.setAttribute('aria-expanded', 'false');
  }
  function place(pop) {
    const row = document.querySelector('[data-servers]');
    if (!row) return closeServers();
    const r = row.getBoundingClientRect();
    pop.style.left = `${Math.max(8, r.left)}px`;
    pop.style.bottom = `${innerHeight - r.top + 6}px`;
  }
  async function fillServers() {
    const pop = $('#srv-pop');
    if (!pop) return;
    let d;
    try { const r = await fetch('/api/servers', { headers: { 'X-Oberth-Token': TOKEN } }); d = r.ok ? await r.json() : null; } catch { d = null; }
    if (!$('#srv-pop')) return;
    if (!d) { pop.querySelector('.srv-body').innerHTML = '<p class="srv-note">Can\'t reach the Oberth service.</p>'; return; }
    if (!d.servers.length) return closeServers();
    const t = d.total;
    const row = (x) => `<tr><td><button type="button" class="srv-name" data-open="${esc(x.id)}" title="Open ${esc(x.name)}">${esc(x.name)}</button></td><td class="mono">${x.port ?? '—'}</td><td class="mono">${x.pgid ?? '—'}</td><td class="num">${x.processes ?? '—'}</td><td class="num">${pct(x.cpu)}</td><td class="num">${mem(x.memory)}</td><td class="num"${x.startedAt ? ` title="Started ${esc(new Date(x.startedAt).toLocaleString())}"` : ''}>${x.startedAt ? up(x.startedAt) : '—'}</td></tr>`;
    pop.querySelector('.srv-sum').textContent = t.memory !== undefined ? `${size(t.memory)} of ${size(d.macMemory)}` : '';
    pop.querySelector('.srv-body').innerHTML = `<table class="srv"><thead><tr><th>Project</th><th>Port</th><th title="Process group">PGID</th><th class="num" title="Processes in the group">Proc</th><th class="num" title="Percent of one core">CPU</th><th class="num" title="Resident memory">Memory</th><th class="num">Uptime</th></tr></thead><tbody>${d.servers.map(row).join('')}</tbody>${d.servers.length > 1 ? `<tfoot><tr><td>Total</td><td></td><td></td><td class="num">${t.processes ?? '—'}</td><td class="num">${pct(t.cpu)}</td><td class="num">${mem(t.memory)}</td><td></td></tr></tfoot>` : ''}</table><p class="srv-note">Resident memory and CPU of each server's process group, from <code>ps</code>. Updates every few seconds.</p>`;
    place(pop);
  }
  function openServers() {
    if ($('#srv-pop')) return closeServers();
    const pop = document.createElement('div');
    pop.id = 'srv-pop'; pop.className = 'srv-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Dev servers');
    pop.innerHTML = '<header><h3>Dev servers</h3><span class="srv-sum"></span></header><div class="srv-body"><p class="srv-note">Reading…</p></div>';
    document.body.append(pop);
    document.querySelector('[data-servers]')?.setAttribute('aria-expanded', 'true');
    place(pop);
    fillServers();
    srvTimer = setInterval(fillServers, 3000);
  }
  function openProject(id) {
    closeServers();
    if (location.pathname === '/' && typeof window.select === 'function') {
      if (location.hash) { history.pushState(null, '', '/'); dispatchEvent(new HashChangeEvent('hashchange')); }
      window.select(id);
    } else {
      try { localStorage.setItem('selected', id); } catch { /* private window */ }
      location.href = '/';
    }
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-servers]')) { openServers(); return; }
    const o = e.target.closest('#srv-pop [data-open]');
    if (o) { openProject(o.dataset.open); return; }
    if ($('#srv-pop') && !e.target.closest('#srv-pop')) closeServers();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#srv-pop')) { closeServers(); document.querySelector('[data-servers]')?.focus(); } });
  addEventListener('resize', () => { const p = $('#srv-pop'); if (p) place(p); });

  // ---------- the keyboard shortcuts ----------
  const K = (keys, what) => `<div class="k"><span>${what}</span><span>${keys.map((k) => `<kbd>${esc(k)}</kbd>`).join(' ')}</span></div>`;
  function showKeys() {
    if ($('#keys-veil')) return;
    const v = document.createElement('div');
    v.className = 'veil'; v.id = 'keys-veil';
    v.innerHTML = `<div class="sheet-box" role="dialog" aria-label="Keyboard shortcuts"><header><h2>Keyboard shortcuts</h2><button class="btn quiet" data-close-keys>Close</button></header><div class="keys">
      <div><h3>Anywhere</h3>${K(['⌘', 'K'], 'Jump to a project, an action or a filter word')}${K(['/'], 'The same, without ⌘')}${K(['G', 'P'], 'Go to Projects; G then A, S, I, L, W or comma for the others')}${K(['?'], 'This list')}</div>
      <div><h3>On the Projects page</h3>${K(['Space'], 'Hold over a project to peek at it')}${K(['↑', '↓'], 'The previous or next project, with one open')}${K(['L'], 'Launch or stop the open project')}${K(['E'], 'Open it in the editor')}${K(['Esc'], 'Close it')}</div>
      <div><h3>In the palette</h3>${K(['↵'], 'The first action')}${K(['⌘', '↵'], 'The second')}${K(['⌥', '↵'], 'The third')}${K(['⌫'], 'Back to every project, from one project\'s actions')}</div>
      <div><h3>In Ideas</h3>${K(['↵'], 'Save the idea')}${K(['⇧', '↵'], 'Add a note to it')}</div></div></div>`;
    v.addEventListener('click', (e) => { if (e.target === v || e.target.closest('[data-close-keys]')) v.remove(); });
    document.body.append(v);
    v.querySelector('button').focus();
  }
  window.showKeys = showKeys;
  const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '') || document.activeElement?.isContentEditable;
  document.addEventListener('click', (e) => {
    const k = e.target.closest('.keyhelp');
    if (k && location.pathname === '/') { e.preventDefault(); showKeys(); }
  });
  if (location.hash === '#keys') { history.replaceState(null, '', location.pathname); showKeys(); }

  // ---------- go-to keys: G, then a letter ----------
  const GO = { p: '/', a: '/#agenda', s: '/#sessions', i: '/#ideas', l: '/logbook', w: '/#world', ',': '/#settings' };
  let armed = 0;
  function hint(on) {
    $('#go-hint')?.remove();
    if (!on) return;
    const h = document.createElement('div');
    h.id = 'go-hint'; h.className = 'go-hint'; h.setAttribute('role', 'status');
    h.innerHTML = '<span>Go to</span><span><kbd>P</kbd> Projects</span><span><kbd>A</kbd> Agenda</span><span><kbd>S</kbd> Sessions</span><span><kbd>I</kbd> Ideas</span><span><kbd>L</kbd> Logbook</span><span><kbd>W</kbd> Out in the world</span><span><kbd>,</kbd> Settings</span>';
    document.body.append(h);
  }
  document.addEventListener('keydown', (e) => {
    if (typing() || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.veil:not([hidden])')) {
      if (e.key === 'Escape') $('#keys-veil')?.remove();
      return;
    }
    if (armed) {
      clearTimeout(armed); armed = 0; hint(false);
      const to = GO[e.key.toLowerCase()];
      if (!to) return;
      e.preventDefault();
      // on the Projects page its views are hashes: switch in place, without a reload
      if (location.pathname === '/' && to.startsWith('/') && !to.startsWith('/logbook')) {
        const hash = to.slice(1);
        if (location.hash !== hash) { history.pushState(null, '', to); dispatchEvent(new HashChangeEvent('hashchange')); }
      } else if (location.pathname + location.hash !== to) location.href = to;
      return;
    }
    if (e.key === '?') { e.preventDefault(); showKeys(); return; }
    if (e.key === 'g' || e.key === 'G') { hint(true); armed = setTimeout(() => { armed = 0; hint(false); }, 1500); }
  });
})();
