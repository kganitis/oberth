// The sidebar's footer, the keyboard shortcuts sheet and the go-to keys, on every page that has a script (the About
// page has none: its footer shows only the version and the links). Kept apart from app.js so the Logbook has them too.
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
      if (st.serving) lines.push(`<div class="ln">${I_MEM}<span title="Memory of the dev servers Oberth started">${cap(say(st.serving))} server${st.serving === 1 ? ' uses' : 's use'} <b>${st.memory ? size(st.memory) : 'some memory'}</b></span></div>`);
      if (st.backup) lines.push(`<div class="ln${st.backup.ok ? '' : ' warn'}">${I_BACKUP}<span title="From the backup log">${st.backup.at ? `${st.backup.ok ? 'Backed up' : 'Last clean backup'} ${when(st.backup.at)}` : 'No clean backup in the log'}</span></div>`);
    }
    const html = lines.join('');
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }
  status();
  setInterval(status, 10_000);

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
