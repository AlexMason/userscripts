// ==UserScript==
// @name         r/incremental_games game link scraper
// @namespace    https://github.com/AlexMason
// @version      1.0.0
// @description  Collects the game links posted in an r/incremental_games thread, grouped by Android, iOS, Steam, Itch.io and Other.
// @match        https://www.reddit.com/r/incremental_games/*
// @match        https://old.reddit.com/r/incremental_games/*
// @match        https://sh.reddit.com/r/incremental_games/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const CATEGORIES = ['Android', 'iOS', 'Steam', 'Itch.io', 'Other'];
  const THREAD_PATH = /^\/r\/[^/]+\/comments\/([a-z0-9]+)/i;
  const CONCURRENCY = 3; // parallel requests when expanding collapsed comments

  // Links to these hosts are discussion, media or chat, not games.
  const IGNORED_HOSTS = [
    /(^|\.)reddit\.com$/, /^redd\.it$/, /(^|\.)redditmedia\.com$/, /(^|\.)redditstatic\.com$/,
    /(^|\.)imgur\.com$/, /(^|\.)giphy\.com$/, /(^|\.)youtube\.com$/, /^youtu\.be$/,
    /(^|\.)discord(app)?\.(com|gg)$/, /(^|\.)wikipedia\.org$/, /(^|\.)twitter\.com$/, /^x\.com$/,
  ];

  // Anchor texts that name a platform rather than the game ("Grimoire: [Android](…) [iOS](…)").
  const GENERIC_LABEL = /^(steam|android|ios|iphone|ipad|apple|mac|windows|pc|mobile|web|browser|itch(\.io)?|(google )?play( store)?|app ?store|store|demo|link|here|this|page|site|website|play it|play here)$/i;

  const parser = new DOMParser();

  // ---------- data ----------

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function getJSON(url, attempt = 1) {
    const res = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (res.status === 429 && attempt < 4) {
      await sleep((Number(res.headers.get('Retry-After')) || 5 * attempt) * 1000);
      return getJSON(url, attempt + 1);
    }
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    return res.json();
  }

  async function forEachLimit(items, limit, fn) {
    let next = 0;
    const worker = async () => { while (next < items.length) await fn(items[next++]); };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  }

  const titleCase = (slug) =>
    decodeURIComponent(slug).replace(/[-_+]+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase());

  function labelName(text, href) {
    const t = text.trim().replace(/[\s:,.;!?-]+$/, '');
    if (!t || t === href || /^https?:\/\//i.test(t) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t)) return null;
    return GENERIC_LABEL.test(t) ? null : t;
  }

  // Returns { category, key, url, name, rank } or null for non-game links.
  // rank: 2 = anchor text, 1 = derived from URL slug, 0 = bare id / host fallback.
  function classify(href, text) {
    let u;
    try { u = new URL(href); } catch { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (IGNORED_HOSTS.some((re) => re.test(host))) return null;

    const label = labelName(text, href);
    const make = (category, key, url, slugName) => ({
      category, key, url,
      name: label ?? slugName ?? key.slice(key.indexOf(':') + 1),
      rank: label ? 2 : slugName ? 1 : 0,
    });
    const path = u.pathname;

    if (host === 'play.google.com') {
      const id = u.searchParams.get('id');
      if (id) return make('Android', `android:${id}`, `https://play.google.com/store/apps/details?id=${id}`);
    }

    if (host === 'apps.apple.com' || host === 'itunes.apple.com') {
      const m = path.match(/(?:\/app\/([^/]+))?\/id(\d+)/);
      if (m) return make('iOS', `ios:${m[2]}`, `https://apps.apple.com/app/id${m[2]}`, m[1] && titleCase(m[1]));
    }

    if (host === 'store.steampowered.com' || host === 'steamcommunity.com' || host === 's.team') {
      const m = path.match(/\/(?:app|a)\/(\d+)(?:\/([^/?#]+))?/);
      if (m) {
        // News/community URLs carry the app id but not the game slug.
        const slug = /^\/app\//.test(path) && host === 'store.steampowered.com' ? m[2] : undefined;
        return make('Steam', `steam:${m[1]}`, `https://store.steampowered.com/app/${m[1]}/`, slug && titleCase(slug));
      }
    }

    const cleanPath = path.replace(/\/+$/, '');
    if (host === 'itch.io' || host.endsWith('.itch.io')) {
      const slug = cleanPath.split('/')[1] ?? '';
      const fallback = slug || host.replace(/\.itch\.io$/, '');
      return make('Itch.io', `itch:${host}${cleanPath.toLowerCase()}`, `https://${host}${cleanPath}`, titleCase(fallback));
    }

    const params = new URLSearchParams([...u.searchParams].filter(([k]) => !/^(utm_|ref$|fbclid$)/i.test(k)));
    const search = params.size ? `?${params}` : '';
    return make('Other', `other:${host}${cleanPath.toLowerCase()}${search}`, `${u.protocol}//${u.host}${cleanPath}${search}`);
  }

  async function scrapeThread(postId = location.pathname.match(THREAD_PATH)?.[1], { limit = 500, depth = 100, onProgress } = {}) {
    if (!postId) throw new Error('Not on a Reddit comment thread.');
    const origin = location.origin;
    const seen = new Set();
    const games = new Map();
    const moreQueue = [];

    function addComment(c) {
      if (seen.has(c.id)) return;
      seen.add(c.id);
      const permalink = `https://www.reddit.com${c.permalink}`;
      const doc = parser.parseFromString(c.body_html || '', 'text/html');
      for (const a of doc.querySelectorAll('a[href]')) {
        const hit = classify(new URL(a.getAttribute('href'), 'https://www.reddit.com').href, a.textContent);
        if (!hit) continue;
        const game = games.get(hit.key);
        if (!game) {
          games.set(hit.key, { ...hit, comments: new Set([permalink]) });
          continue;
        }
        game.comments.add(permalink);
        if (hit.rank > game.rank) Object.assign(game, { name: hit.name, rank: hit.rank });
      }
    }

    function walk(things) {
      for (const t of things) {
        if (t.kind === 'more') moreQueue.push(t.data);
        else if (t.kind === 't1') {
          addComment(t.data);
          if (t.data.replies) walk(t.data.replies.data.children);
        }
      }
      onProgress?.(seen.size);
    }

    const query = `limit=${limit}&depth=${depth}&raw_json=1`;
    const [postListing, commentListing] = await getJSON(`${origin}/comments/${postId}.json?${query}`);
    const post = postListing.data.children[0].data;
    walk(commentListing.data.children);

    // /api/morechildren rejects logged-out and cookie-only requests (403), so collapsed
    // comments are loaded through their permalinks, which return the comment and its subtree.
    const loadSubtree = async ([id, isParent]) => {
      if (!isParent && seen.has(id)) return; // arrived inside a sibling's subtree meanwhile
      const [, sub] = await getJSON(`${origin}/comments/${postId}/_/${id}.json?${query}`);
      walk(sub.data.children);
    };
    while (moreQueue.length) {
      const targets = [];
      for (const more of moreQueue.splice(0)) {
        // An empty "more" is "continue this thread": the replies hang off its (already seen) parent.
        if (more.children.length) targets.push(...more.children.map((id) => [id, false]));
        else targets.push([more.parent_id.replace(/^t\d_/, ''), true]);
      }
      await forEachLimit(targets, CONCURRENCY, loadSubtree);
    }

    const categories = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
    for (const g of games.values()) {
      categories[g.category].push({ name: g.name, url: g.url, mentions: g.comments.size, comments: [...g.comments] });
    }
    for (const list of Object.values(categories)) {
      list.sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name));
    }
    return {
      thread: { title: post.title, url: `https://www.reddit.com${post.permalink}` },
      commentsScanned: seen.size,
      categories,
    };
  }

  function toMarkdown(result) {
    const lines = [`# ${result.thread.title}`, result.thread.url, ''];
    for (const [cat, list] of Object.entries(result.categories)) {
      lines.push(`## ${cat} (${list.length})`);
      for (const g of list) lines.push(`- [${g.name}](${g.url})${g.mentions > 1 ? ` ×${g.mentions}` : ''}`);
      lines.push('');
    }
    return lines.join('\n');
  }

  // ---------- UI ----------

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    if (props.style) node.style.cssText = props.style;
    node.append(...children);
    return node;
  };

  const BTN_STYLE = 'font:600 13px system-ui,sans-serif;padding:6px 12px;border-radius:16px;border:1px solid #888;background:#ff4500;color:#fff;cursor:pointer;';

  let panel;
  function showResult(result) {
    panel?.remove();
    const copy = (label, text) => {
      const b = el('button', { textContent: label, style: BTN_STYLE + 'background:#333;margin-right:6px;' });
      b.onclick = async () => {
        await navigator.clipboard.writeText(text);
        b.textContent = 'Copied';
        setTimeout(() => (b.textContent = label), 1200);
      };
      return b;
    };
    const close = el('button', { textContent: '✕', style: BTN_STYLE + 'background:#333;float:right;' });
    close.onclick = () => panel.remove();

    const sections = Object.entries(result.categories).map(([cat, list]) =>
      el('section', {},
        el('h3', { textContent: `${cat} (${list.length})`, style: 'margin:12px 0 4px;font-size:15px;' }),
        list.length
          ? el('ul', { style: 'margin:0;padding-left:18px;' }, ...list.map((g) =>
            el('li', {},
              el('a', { href: g.url, textContent: g.name, target: '_blank', rel: 'noopener', style: 'color:#4ea3ff;' }),
              g.mentions > 1 ? ` ×${g.mentions}` : '')))
          : el('div', { textContent: 'none', style: 'opacity:.6;' })));

    panel = el('div', {
      style: 'position:fixed;top:60px;right:16px;z-index:2147483647;width:380px;max-height:80vh;overflow:auto;padding:12px 16px;background:#1a1a1b;color:#d7dadc;border:1px solid #444;border-radius:10px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 24px #0008;',
    },
    close,
    el('div', { textContent: `${result.commentsScanned} comments scanned`, style: 'margin-bottom:8px;opacity:.8;' }),
    copy('Copy Markdown', toMarkdown(result)),
    copy('Copy JSON', JSON.stringify(result, null, 2)),
    ...sections);
    document.body.append(panel);
  }

  const button = el('button', { textContent: 'Scrape games', style: BTN_STYLE + 'position:fixed;bottom:16px;right:16px;z-index:2147483647;' });
  button.onclick = async () => {
    button.disabled = true;
    try {
      const result = await scrapeThread(undefined, { onProgress: (n) => (button.textContent = `Scraping… ${n} comments`) });
      console.log('[game scraper]', result);
      showResult(result);
    } catch (err) {
      console.error('[game scraper]', err);
      alert(`Game scraper failed: ${err.message}`);
    } finally {
      button.disabled = false;
      button.textContent = 'Scrape games';
    }
  };

  // Reddit navigates client-side, so track the URL instead of relying on page loads.
  const sync = () => {
    const onThread = THREAD_PATH.test(location.pathname);
    if (onThread && !button.isConnected) document.body.append(button);
    if (!onThread) { button.remove(); panel?.remove(); }
  };
  sync();
  setInterval(sync, 1000);

  // Console access: `await scrapeIncrementalGames()` returns the categorized result.
  window.scrapeIncrementalGames = scrapeThread;
})();
