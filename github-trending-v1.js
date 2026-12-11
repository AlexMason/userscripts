// ==UserScript==
// @name         GitHub Trending — Command Bar
// @namespace    https://github.com/alexmason
// @version      1.4.1
// @description  Command bar above trending repos (language at a glance, quick-switch chips, remembers filters), streamlined list (no Sponsor, compact stats on the title line), and per-repo hide that persists across all future results.
// @author       alexmason
// @match        https://github.com/trending*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  // ---- Config: chips shown in the bar (edit to taste) ----
  const LANGS = [
    'Any', 'Python', 'TypeScript', 'JavaScript', 'Go', 'Rust',
    'Java', 'C++', 'C#', 'C', 'PHP', 'Ruby', 'Swift', 'Kotlin', 'Shell', 'HTML',
  ];
  const RANGES = [
    ['daily', 'Today'],
    ['weekly', 'This week'],
    ['monthly', 'This month'],
  ];

  // ---- Persistence (GM storage with localStorage fallback) ----
  const store = {
    get(key, fallback) {
      try {
        if (typeof GM_getValue === 'function') {
          const v = GM_getValue(key);
          return v === undefined || v === null ? fallback : v;
        }
        const raw = localStorage.getItem('gte:' + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (_) { return fallback; }
    },
    set(key, value) {
      try {
        if (typeof GM_setValue === 'function') GM_setValue(key, value);
        else localStorage.setItem('gte:' + key, JSON.stringify(value));
      } catch (_) { /* ignore */ }
    },
  };

  // ---- Hidden repos (persisted across languages/ranges) + reveal toggle ----
  // Storage format: plain newline-separated "owner/repo" string — single-encoding,
  // safe for both GM storage and the localStorage fallback.
  function loadHidden() {
    const raw = store.get('hidden', '');
    if (!raw) return new Set();
    return new Set(String(raw).split('\n').filter(Boolean));
  }
  function saveHidden(set) { store.set('hidden', [...set].join('\n')); }
  let revealHidden = false; // per-page session state: temporarily show hidden rows

  // ---- URL helpers ----
  function currentLangRaw() {
    const m = location.pathname.match(/^\/trending\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : 'Any';
  }
  function canonicalLang(raw) {
    const hit = LANGS.find(l => l.toLowerCase() === raw.toLowerCase());
    return hit || raw; // unknown language kept as-is (custom filter)
  }
  function currentRange() {
    const s = new URLSearchParams(location.search).get('since');
    return ['daily', 'weekly', 'monthly'].includes(s) ? s : 'daily';
  }
  function buildUrl(lang, range) {
    const parts = ['https://github.com/trending'];
    if (lang && lang !== 'Any') parts.push('/', encodeURIComponent(lang));
    if (range && range !== 'daily') parts.push('?since=', range);
    return parts.join('');
  }

  // ---- Styling (uses GitHub Primer CSS vars → follows light/dark automatically) ----
  const css = `
  .gte-bar {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    position: sticky; top: 62px; z-index: 5;
    margin: 0 0 16px; padding: 10px 14px;
    background: var(--bgColor-default, #ffffff);
    border: 1px solid var(--borderColor-default, #d1d9e0);
    border-radius: 8px;
    box-shadow: 0 1px 0 var(--borderColor-muted, rgba(12,18,24,.06));
    font-size: 12px; line-height: 1.4;
  }
  .gte-badge {
    display: inline-flex; align-items: center; gap: 6px;
    font-size: 14px; font-weight: 600;
    color: var(--fgColor-default, #1f2328);
    margin-right: 4px; white-space: nowrap;
  }
  .gte-badge .gte-dot {
    width: 8px; height: 8px; border-radius: 50%;
    background: var(--brand-linkColor-fg, #0969da);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand-linkColor-fg, #0969da) 20%, transparent);
  }
  .gte-label { color: var(--fgColor-muted, #59636e); font-weight: 400; font-size: 12px; }
  .gte-sep { width: 1px; align-self: stretch; background: var(--borderColor-default, #d1d9e0); margin: 0 4px; }
  .gte-chip {
    display: inline-block; padding: 3px 10px; border-radius: 999px;
    border: 1px solid var(--borderColor-default, #d1d9e0);
    background: var(--bgColor-default, #ffffff);
    color: var(--fgColor-default, #1f2328);
    text-decoration: none; white-space: nowrap;
  }
  .gte-chip:hover {
    background: var(--bgColor-muted, #f6f8fa);
    border-color: var(--borderColor-emphasis, #818b98);
    text-decoration: none;
  }
  .gte-chip.gte-active {
    background: var(--bgColor-emphasis, #1f2328);
    color: var(--fgColor-onEmphasis, #ffffff);
    border-color: transparent; font-weight: 600;
  }
  .gte-restore {
    margin-left: auto; color: var(--fgColor-muted, #59636e);
  }
  .gte-restore a { color: var(--fgColor-link, #0969da); text-decoration: none; font-weight: 600; }
  .gte-restore a:hover { text-decoration: underline; }

  /* ---- Streamlined repository list ---- */
  /* Kill the Sponsor button entirely */
  .Box-row a[href^="/sponsors/"] { display: none !important; }
  /* Logged out: the Star control is just a login link — the row already shows
     a compact "★ count" via the stargazers link, so drop the framed cluster */
  .Box-row .BtnGroup:has(> a[href^="/login"]) { display: none !important; }
  /* Logged in: keep real star button but flatten it to icon + count */
  .Box-row .float-right .btn-sm:not(:has(> a[href^="/login"])) {
    border: 0 !important; background: transparent !important;
    padding: 2px 6px !important;
  }
  .Box-row .float-right .btn-sm .d-none.d-md-inline, /* the "Star" word */
  .Box-row .float-right .btn-sm .d-inline-block.d-md-none { display: none !important; }
  /* Tighter rows */
  article.Box-row { padding-top: 10px !important; padding-bottom: 10px !important; }
  article.Box-row .f6 { line-height: 1.6 !important; }
  article.Box-row p { margin-bottom: 4px !important; }
  /* Trim the avatar clutter in "Built by" — keep it but smaller */
  article.Box-row img.avatar { width: 16px; height: 16px; }
  /* Stats restacked onto the repo title line: title left, stats right */
  .gte-head {
    display: flex; flex-wrap: wrap; align-items: baseline;
    justify-content: space-between; gap: 2px 16px;
  }
  .gte-head h2 { margin: 0 !important; }
  .gte-head .f6 {
    display: flex; align-items: center; gap: 10px; margin-top: 0 !important;
    white-space: nowrap;
  }
  .gte-head .f6 > * { float: none !important; margin-right: 0 !important; }
  .gte-head .f6 .float-sm-right { order: 9; } /* "N stars today" goes last, at the far right */
  /* Hide control + hidden rows */
  .gte-hide-row { display: none !important; }
  .gte-hide-btn {
    order: 10; display: inline-flex; align-items: center; justify-content: center;
    width: 18px; height: 18px; border-radius: 50%; font-size: 14px; line-height: 1;
    color: var(--fgColor-muted, #59636e); text-decoration: none; flex: none;
  }
  .gte-hide-btn:hover {
    color: var(--fgColor-onEmphasis, #ffffff);
    background: var(--bgColor-danger-emphasis, #cf222e); text-decoration: none;
  }
  .gte-hide-btn.gte-restoring { color: var(--fgColor-success, #1a7f37); font-size: 13px; }
  .gte-hide-btn.gte-restoring:hover {
    background: var(--bgColor-success-emphasis, #1f883d);
    color: var(--fgColor-onEmphasis, #ffffff);
  }
  `;

  // ---- Build the bar (state computed fresh from the URL each mount) ----
  function buildBar(lang, range, prev, hiddenCount) {
    const bar = document.createElement('div');
    bar.className = 'gte-bar';
    bar.id = 'gte-command-bar';

    // Language at a glance
    const badge = document.createElement('span');
    badge.className = 'gte-badge';
    badge.innerHTML = '<span class="gte-dot"></span>';
    badge.appendChild(document.createTextNode(lang === 'Any' ? 'All languages' : lang));
    bar.appendChild(badge);

    const label = document.createElement('span');
    label.className = 'gte-label';
    label.textContent = '· trending ' + (RANGES.find(r => r[0] === range)?.[1] || 'Today').toLowerCase();
    bar.appendChild(label);

    bar.appendChild(sep());

    // Language chips
    for (const l of LANGS) {
      bar.appendChild(chip(l, l === lang, buildUrl(l, range)));
    }

    // Custom language not in the chip list → add it so state is honest
    if (!LANGS.some(l => l.toLowerCase() === lang.toLowerCase())) {
      bar.appendChild(chip(lang, true, buildUrl(lang, range)));
    }

    bar.appendChild(sep());

    // Range chips
    for (const [value, text] of RANGES) {
      bar.appendChild(chip(text, value === range, buildUrl(lang, value)));
    }

    // Hidden-repos controls
    if (hiddenCount > 0) {
      bar.appendChild(sep());
      const toggle = document.createElement('a');
      toggle.href = '#';
      toggle.className = 'gte-chip' + (revealHidden ? ' gte-active' : '');
      toggle.dataset.act = 'gte-reveal';
      toggle.textContent = hiddenCount + ' hidden — ' + (revealHidden ? 'showing' : 'show');
      toggle.title = revealHidden ? 'Hide them again'
        : 'Temporarily show hidden repos (un-hide with ↺)';
      bar.appendChild(toggle);
      const clear = document.createElement('a');
      clear.href = '#';
      clear.className = 'gte-chip';
      clear.dataset.act = 'gte-clear';
      clear.textContent = 'clear all';
      clear.title = 'Un-hide every hidden repo';
      bar.appendChild(clear);
    }

    // Restore-last-filters hint when viewing "Any" (uses previously stored filters,
    // captured before this mount overwrote them)
    if (lang === 'Any' && prev.lang && prev.lang !== 'Any') {
      const hint = document.createElement('span');
      hint.className = 'gte-restore';
      hint.appendChild(document.createTextNode('Last: '));
      const a = document.createElement('a');
      a.href = buildUrl(prev.lang, prev.range);
      a.textContent = prev.lang + ' · ' + (RANGES.find(r => r[0] === prev.range)?.[1] || 'Today');
      hint.appendChild(a);
      bar.appendChild(hint);
    }

    return bar;
  }

  function chip(text, active, href) {
    const a = document.createElement('a');
    a.className = 'gte-chip' + (active ? ' gte-active' : '');
    a.textContent = text;
    a.href = href;
    if (active) a.setAttribute('aria-current', 'true');
    return a;
  }

  function sep() {
    const s = document.createElement('span');
    s.className = 'gte-sep';
    return s;
  }

  // ---- Trim stats: no Built by, no forks; fold total stars into "stars today" ----
  function trimStats(article) {
    const today = article.querySelector('.float-sm-right');
    const stargazers = article.querySelector('a[href$="/stargazers"]');
    if (today && stargazers) {
      const total = stargazers.textContent.replace(/\s+/g, ' ').trim(); // "84,908"
      // Rebuild: keep the star icon, text becomes
      // "2,109 stars today (84,908 total)" — idempotent: any prior "(… total)" is stripped first
      const base = today.textContent.replace(/\s+/g, ' ').trim().replace(/\s*\([^)]*total\)\s*$/i, '');
      const svg = today.querySelector('svg');
      today.textContent = '';
      if (svg) today.appendChild(svg);
      today.appendChild(document.createTextNode(base + ' (' + total + ' total)'));
      stargazers.remove(); // total now lives beside "stars today"
    }
    article.querySelectorAll('a[href$="/forks"]').forEach(a => a.remove());
    [...article.querySelectorAll('.f6 > span')]
      .filter(s => /Built by/i.test(s.textContent))
      .forEach(s => s.remove());
  }

  // ---- Restack stats onto the title line (one row per repo header) ----
  function restack(article) {
    const h2 = article.querySelector('h2');
    const meta = article.querySelector('.f6');
    if (!h2 || !meta) return;
    if (h2.parentElement.classList.contains('gte-head')) return; // idempotent
    const head = document.createElement('div');
    head.className = 'gte-head';
    article.insertBefore(head, h2);
    head.appendChild(h2);
    head.appendChild(meta);
  }

  // ---- Per-row hide control + hiding ----
  function repoFullName(article) {
    const a = article.querySelector('h2 a');
    if (!a) return null;
    return (a.getAttribute('href') || '').replace(/^\/+/, '').replace(/\/+$/, '');
  }

  function decorate(article, hidden) {
    const name = repoFullName(article);
    if (!name) return;
    const key = name.toLowerCase();
    const isHidden = hidden.has(key);
    const host = article.querySelector('.f6') || article;
    let btn = article.querySelector('.gte-hide-btn');
    if (!btn) {
      btn = document.createElement('a');
      btn.className = 'gte-hide-btn';
      btn.href = '#';
      host.appendChild(btn);
    }
    const restoring = isHidden && revealHidden;
    btn.dataset.repo = key;
    btn.textContent = restoring ? '↺' : '×';
    btn.classList.toggle('gte-restoring', restoring);
    btn.setAttribute('aria-label', restoring ? 'Show ' + name + ' (currently hidden)' : 'Hide ' + name + ' from trending');
    btn.title = btn.getAttribute('aria-label');
    article.classList.toggle('gte-hide-row', isHidden && !revealHidden);
  }

  // ---- Insert above the repository list ----
  function mount() {
    if (!/^\/trending/.test(location.pathname)) return;

    // Recompute + persist current filters on every mount.
    // Capture the previously stored pair BEFORE overwriting it, so the
    // "Last: …" hint on the Any page shows the last real language used.
    const lang = canonicalLang(currentLangRaw());
    const range = currentRange();
    const prev = { lang: store.get('lang', null), range: store.get('range', 'daily') };
    store.set('lang', lang);
    store.set('range', range);

    const old = document.getElementById('gte-command-bar');
    if (old) old.remove(); // rebuild so chips always reflect the current URL

    let style = document.getElementById('gte-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'gte-style';
      document.head.appendChild(style);
    }
    style.textContent = css; // (re)apply — picks up upgrades on Turbo remounts

    const hidden = loadHidden();
    const bar = buildBar(lang, range, prev, hidden.size);
    const firstArticle = document.querySelector('article.Box-row');
    document.querySelectorAll('article.Box-row').forEach(article => {
      trimStats(article);
      restack(article);
      decorate(article, hidden);
    });
    const card = firstArticle ? firstArticle.closest('.Box') : null;
    if (card) {
      card.parentNode.insertBefore(bar, card);
    } else {
      const container = document.querySelector('main .container-lg') || document.querySelector('main');
      if (container) container.appendChild(bar);
    }
  }

  mount();
  // GitHub uses Turbo Drive: on SPA navigations the userscript body does NOT
  // re-run, so remount from the event and recompute from the new URL.
  document.addEventListener('turbo:load', mount);
  document.addEventListener('pjax:end', mount);
  window.addEventListener('pageshow', mount);

  // ---- Delegated actions: hide (×), restore (↺), reveal toggle, clear all ----
  document.addEventListener('click', e => {
    const el = e.target.closest ? e.target.closest('a') : null;
    if (!el) return;
    if (el.classList.contains('gte-hide-btn')) {
      e.preventDefault();
      const set = loadHidden();
      const key = el.dataset.repo;
      if (set.has(key)) set.delete(key); else set.add(key);
      saveHidden(set);
      mount();
    } else if (el.dataset.act === 'gte-reveal') {
      e.preventDefault();
      revealHidden = !revealHidden;
      mount();
    } else if (el.dataset.act === 'gte-clear') {
      e.preventDefault();
      saveHidden(new Set());
      revealHidden = false;
      mount();
    }
  });
})();