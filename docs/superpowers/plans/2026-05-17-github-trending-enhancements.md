# GitHub Trending Enhancements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enhance the GitHub Trending Tampermonkey script with categorization, hiding, caching (pinning), sorting, and a saved repos view.

**Architecture:** Single-file monolith in `github-trending.js`. Clear section separation via comment headers. No build step, no dependencies. Uses `localStorage` for persistence and GitHub Primer CSS + minimal inline styles for UI.

**Tech Stack:** Vanilla JavaScript, Tampermonkey userscript API, localStorage, GitHub Primer CSS (loaded by GitHub)

**Testing:** Manual verification in browser at `https://github.com/trending`. No automated test framework for userscripts. Each task ends with a "Verify" step describing what to check in the browser.

---

## File Structure

- **Modify:** `github-trending.js` — all changes go here, single file

---

### Task 1: Constants, Defaults, and Cache Layer

**Files:**
- Modify: `github-trending.js:1-11` (userscript header — add `@grant GM_getValue`/`@grant GM_setValue` or use localStorage)

This task establishes the data foundation: default categories, localStorage helpers, and the initial data load. Nothing visible changes on the page yet — this is all plumbing.

- [ ] **Step 1: Update userscript header**

Update the metadata block at lines 1-11. Bump version, update description, keep `@grant none` (we'll use localStorage directly):

```js
// ==UserScript==
// @name         GitHub Trending Enhanced
// @namespace    http://alexmason.me/
// @version      2025-01-14
// @description  Categorize, filter, sort, pin, and cache GitHub trending repositories
// @author       You
// @match        https://github.com/trending*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=github.com
// @grant        none
// @run-at       document-idle
// ==/UserScript==
```

- [ ] **Step 2: Add DEFAULT_CATEGORIES constant**

After the `'use strict';` line (line 14), add the default categories constant. Keep the existing `trendingLangs` array (it's still used for the language links). Add the new constant below it:

```js
const DEFAULT_CATEGORIES = {
    "frontend": { langs: ["html", "css", "javascript", "typescript"], keywords: ["react", "vue", "angular", "svelte", "nextjs", "vite"] },
    "systems": { langs: ["c++", "go", "rust", "c"], keywords: ["kernel", "os", "compiler", "runtime"] },
    "ai/ml": { langs: ["python"], keywords: ["ai", "llm", "gpt", "machine-learning", "deep-learning", "neural", "transformer", "ml"] },
    "devtools": { langs: [], keywords: ["cli", "devtools", "developer-tools", "ide", "linter", "formatter"] },
    "web3": { langs: ["solidity"], keywords: ["web3", "blockchain", "crypto", "defi", "nft", "smart-contract"] },
    "mobile": { langs: ["swift", "kotlin", "dart"], keywords: ["ios", "android", "flutter", "react-native", "mobile"] },
    "data": { langs: ["python", "r", "julia"], keywords: ["data-science", "analytics", "visualization", "pandas", "jupyter"] },
};
```

- [ ] **Step 3: Add localStorage helper functions**

Add these after the `DEFAULT_CATEGORIES` block:

```js
const STORAGE_KEY = "gt_data";

function loadData() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return getDefaultData();
        const parsed = JSON.parse(raw);
        return {
            repos: parsed.repos || {},
            categories: parsed.categories || DEFAULT_CATEGORIES,
            hiddenCategories: parsed.hiddenCategories || [],
            settings: parsed.settings || { sortBy: "default", sortOrder: "desc" },
        };
    } catch (e) {
        console.warn("[GT Enhanced] Failed to load data, using defaults:", e);
        return getDefaultData();
    }
}

function getDefaultData() {
    return {
        repos: {},
        categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
        hiddenCategories: [],
        settings: { sortBy: "default", sortOrder: "desc" },
    };
}

function saveData(data) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
        console.warn("[GT Enhanced] Failed to save data:", e);
    }
}
```

- [ ] **Step 4: Add top-level `gtData` variable**

After the helper functions, add:

```js
let gtData = loadData();
```

- [ ] **Step 5: Verify**

Open `https://github.com/trending` in the browser. Open DevTools console. Type `localStorage.getItem("gt_data")` — should see a JSON string with empty repos, default categories, and empty hiddenCategories. The existing language links should still appear normally.

- [ ] **Step 6: Commit**

```bash
git add github-trending.js
git commit -m "feat: add constants, default categories, and localStorage cache layer"
```

---

### Task 2: DOM Parsing — Extract Repo Data

**Files:**
- Modify: `github-trending.js` (add new functions after the cache helpers)

This task adds the DOM parser that reads `.Box-row` elements and turns them into repo data objects. It also handles merging with cached data.

- [ ] **Step 1: Add `parseStarCount` helper**

```js
function parseStarCount(text) {
    if (!text) return 0;
    const cleaned = text.trim().replace(/,/g, "").replace(/\./g, "").replace(/k/i, "000");
    const num = parseInt(cleaned, 10);
    return isNaN(num) ? 0 : num;
}
```

- [ ] **Step 2: Add `extractRepoFromRow` function**

```js
function extractRepoFromRow(row) {
    try {
        const nameLink = row.querySelector("h2 a");
        if (!nameLink) return null;

        const href = nameLink.getAttribute("href") || "";
        const name = href.replace(/^\//, "").trim();
        if (!name) return null;

        const descEl = row.querySelector("p");
        const description = descEl ? descEl.textContent.trim() : "";

        const langEl = row.querySelector('[itemprop="programmingLanguage"]');
        const language = langEl ? langEl.textContent.trim().toLowerCase() : "";

        const starLink = row.querySelector('a[href$="/stargazers"]');
        const stars = parseStarCount(starLink ? starLink.textContent.trim() : "0");

        const starsTodayEl = row.querySelector(".float-sm-right");
        let starsToday = 0;
        if (starsTodayEl) {
            const match = starsTodayEl.textContent.match(/([\d,]+)\s*stars?\s*today/i);
            if (match) starsToday = parseStarCount(match[1]);
        }

        const builtByEls = row.querySelectorAll(".AvatarStack img");
        const builtBy = Array.from(builtByEls).map(img => img.getAttribute("alt") || "").filter(Boolean);

        return {
            id: name,
            name,
            description,
            language,
            stars,
            starsToday,
            url: `https://github.com/${name}`,
            builtBy,
        };
    } catch (e) {
        console.warn("[GT Enhanced] Failed to extract repo from row:", e);
        return null;
    }
}
```

- [ ] **Step 3: Add `extractAllRepos` function**

```js
function extractAllRepos() {
    const rows = document.querySelectorAll(".Box-row");
    const repos = [];
    for (const row of rows) {
        const repo = extractRepoFromRow(row);
        if (repo) {
            repo._rowEl = row;
            repos.push(repo);
        }
    }
    return repos;
}
```

- [ ] **Step 4: Add `mergeReposWithCache` function**

```js
function mergeReposWithCache(extractedRepos) {
    const today = new Date().toISOString().split("T")[0];
    const seenIds = new Set();

    for (const repo of extractedRepos) {
        seenIds.add(repo.id);
        if (gtData.repos[repo.id]) {
            const cached = gtData.repos[repo.id];
            cached.name = repo.name;
            cached.description = repo.description;
            cached.language = repo.language;
            cached.stars = repo.stars;
            cached.starsToday = repo.starsToday;
            cached.url = repo.url;
            cached.builtBy = repo.builtBy;
            cached.lastSeen = today;
            cached._rowEl = repo._rowEl;
        } else {
            gtData.repos[repo.id] = {
                ...repo,
                tags: [],
                pinned: false,
                hidden: false,
                firstSeen: today,
                lastSeen: today,
            };
        }
    }

    saveData(gtData);
    return extractedRepos.map(r => gtData.repos[r.id]);
}
```

- [ ] **Step 5: Verify**

Open `https://github.com/trending` in the browser. Open DevTools console. After the page loads, type:
```js
const rows = document.querySelectorAll(".Box-row"); rows.length
```
This should show ~25 repos. Then check `JSON.parse(localStorage.getItem("gt_data")).repos` — should contain all repos with parsed star counts, languages, etc.

- [ ] **Step 6: Commit**

```bash
git add github-trending.js
git commit -m "feat: add DOM parsing to extract repo data from trending page"
```

---

### Task 3: Categorization Engine

**Files:**
- Modify: `github-trending.js` (add functions after DOM parsing section)

This task adds the logic to compute which categories a repo belongs to based on language groups and keyword matching.

- [ ] **Step 1: Add `getCategoriesForRepo` function**

```js
function getCategoriesForRepo(repo) {
    const categories = new Set();
    const searchTarget = `${repo.name} ${repo.description}`.toLowerCase();

    for (const [catName, catDef] of Object.entries(gtData.categories)) {
        if (catDef.langs && catDef.langs.includes(repo.language)) {
            categories.add(catName);
        }
        if (catDef.keywords) {
            for (const kw of catDef.keywords) {
                if (searchTarget.includes(kw.toLowerCase())) {
                    categories.add(catName);
                    break;
                }
            }
        }
    }

    return Array.from(categories);
}
```

- [ ] **Step 2: Add `getAllCategoryNames` function**

```js
function getAllCategoryNames() {
    const fromCategories = Object.keys(gtData.categories);
    const fromTags = new Set();
    for (const repo of Object.values(gtData.repos)) {
        if (repo.tags) {
            for (const tag of repo.tags) {
                fromTags.add(tag);
            }
        }
    }
    return [...new Set([...fromCategories, ...fromTags])].sort();
}
```

- [ ] **Step 3: Verify**

In the browser console at `https://github.com/trending`, after the script loads:
```js
const repo = Object.values(JSON.parse(localStorage.getItem("gt_data")).repos)[0];
```
Then manually call `getCategoriesForRepo` (it's inside the IIFE so you can't call it directly from console). Instead, verify by checking the saved data looks reasonable — repos with language "python" should exist, repos with "AI" in description should exist, etc. We'll do full verification in Task 4 when the UI renders categories.

- [ ] **Step 4: Commit**

```bash
git add github-trending.js
git commit -m "feat: add categorization engine with language groups and keyword matching"
```

---

### Task 4: Toolbar UI — Sort Controls

**Files:**
- Modify: `github-trending.js` (add toolbar rendering after categorization section)

This task adds the toolbar container and sort controls. This is the first visible UI change.

- [ ] **Step 1: Add CSS styles as a `<style>` injection**

Add a function that injects a `<style>` tag into the page head for our custom UI elements:

```js
function injectStyles() {
    if (document.getElementById("gt-enhanced-styles")) return;
    const style = document.createElement("style");
    style.id = "gt-enhanced-styles";
    style.textContent = `
        .gt-toolbar {
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 8px 16px;
            margin-bottom: 8px;
            border-bottom: 1px solid #30363d;
            flex-wrap: wrap;
        }
        .gt-toolbar .gt-sort-select {
            padding: 4px 8px;
            border-radius: 6px;
            border: 1px solid #30363d;
            background: #0d1117;
            color: #e6edf3;
            font-size: 13px;
        }
        .gt-toolbar .gt-sort-select:focus {
            outline: 2px solid #1f6feb;
        }
        .gt-category-pill {
            display: inline-flex;
            align-items: center;
            padding: 2px 10px;
            border-radius: 16px;
            font-size: 12px;
            cursor: pointer;
            border: 1px solid #30363d;
            background: #161b22;
            color: #e6edf3;
            transition: opacity 0.15s, background 0.15s;
            user-select: none;
        }
        .gt-category-pill:hover {
            background: #21262d;
        }
        .gt-category-pill.gt-hidden-cat {
            opacity: 0.4;
            text-decoration: line-through;
        }
        .gt-view-btn {
            padding: 4px 12px;
            border-radius: 6px;
            border: 1px solid #30363d;
            background: #161b22;
            color: #e6edf3;
            font-size: 13px;
            cursor: pointer;
        }
        .gt-view-btn.gt-active {
            background: #1f6feb;
            border-color: #1f6feb;
            color: #fff;
        }
        .gt-view-btn:hover {
            background: #21262d;
        }
        .gt-pin-btn {
            cursor: pointer;
            opacity: 0.4;
            font-size: 16px;
            margin-left: 8px;
            transition: opacity 0.15s;
            background: none;
            border: none;
            color: #e6edf3;
            padding: 0 4px;
        }
        .gt-pin-btn:hover, .gt-pin-btn.gt-pinned {
            opacity: 1;
        }
        .gt-tag-badge {
            display: inline-block;
            padding: 1px 8px;
            border-radius: 12px;
            font-size: 11px;
            background: #1f6feb22;
            color: #58a6ff;
            margin-right: 4px;
            margin-top: 4px;
        }
        .gt-tag-badge.gt-auto {
            background: #23863622;
            color: #3fb950;
        }
        .gt-add-tag-btn {
            display: inline-block;
            padding: 1px 8px;
            border-radius: 12px;
            font-size: 11px;
            background: #21262d;
            color: #8b949e;
            margin-right: 4px;
            margin-top: 4px;
            cursor: pointer;
            border: 1px dashed #30363d;
        }
        .gt-add-tag-btn:hover {
            color: #e6edf3;
            border-color: #8b949e;
        }
        .gt-tag-input {
            padding: 2px 6px;
            border-radius: 6px;
            border: 1px solid #1f6feb;
            background: #0d1117;
            color: #e6edf3;
            font-size: 12px;
            width: 150px;
        }
        .gt-settings-btn {
            margin-left: auto;
            cursor: pointer;
            font-size: 18px;
            background: none;
            border: none;
            color: #8b949e;
            padding: 4px;
        }
        .gt-settings-btn:hover {
            color: #e6edf3;
        }
        .gt-saved-list {
            padding: 0 16px;
        }
        .gt-saved-item {
            padding: 16px;
            border-bottom: 1px solid #21262d;
        }
        .gt-saved-item:last-child {
            border-bottom: none;
        }
        .gt-saved-item a {
            color: #58a6ff;
            text-decoration: none;
            font-size: 18px;
            font-weight: 600;
        }
        .gt-saved-item a:hover {
            text-decoration: underline;
        }
        .gt-saved-meta {
            color: #8b949e;
            font-size: 12px;
            margin-top: 4px;
        }
        .gt-settings-overlay {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0,0,0,0.6);
            z-index: 9999;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .gt-settings-panel {
            background: #161b22;
            border: 1px solid #30363d;
            border-radius: 12px;
            padding: 24px;
            width: 500px;
            max-height: 80vh;
            overflow-y: auto;
            color: #e6edf3;
        }
        .gt-settings-panel h2 {
            margin: 0 0 16px 0;
            font-size: 18px;
        }
        .gt-settings-panel label {
            display: block;
            font-size: 13px;
            color: #8b949e;
            margin-top: 12px;
            margin-bottom: 4px;
        }
        .gt-settings-panel input, .gt-settings-panel textarea {
            width: 100%;
            padding: 6px 10px;
            border-radius: 6px;
            border: 1px solid #30363d;
            background: #0d1117;
            color: #e6edf3;
            font-size: 13px;
            box-sizing: border-box;
        }
        .gt-settings-panel textarea {
            min-height: 60px;
            resize: vertical;
        }
        .gt-settings-close {
            float: right;
            cursor: pointer;
            background: none;
            border: none;
            color: #8b949e;
            font-size: 20px;
        }
        .gt-settings-close:hover {
            color: #e6edf3;
        }
        .gt-settings-save {
            margin-top: 16px;
            padding: 6px 16px;
            border-radius: 6px;
            border: 1px solid #30363d;
            background: #1f6feb;
            color: #fff;
            cursor: pointer;
            font-size: 13px;
        }
        .gt-settings-save:hover {
            background: #388bfd;
        }
    `;
    document.head.appendChild(style);
}
```

- [ ] **Step 2: Add `renderToolbar` function**

```js
let currentView = "trending";

function renderToolbar() {
    if (document.getElementById("gt-toolbar")) return;

    injectStyles();

    const toolbar = document.createElement("div");
    toolbar.id = "gt-toolbar";
    toolbar.className = "gt-toolbar container-lg";

    const sortLabel = document.createElement("span");
    sortLabel.textContent = "Sort:";
    sortLabel.style.color = "#8b949e";
    sortLabel.style.fontSize = "13px";
    toolbar.appendChild(sortLabel);

    const sortSelect = document.createElement("select");
    sortSelect.className = "gt-sort-select";
    const sortOptions = [
        { value: "default", label: "Default (GitHub)" },
        { value: "stars-desc", label: "Stars (high to low)" },
        { value: "stars-asc", label: "Stars (low to high)" },
        { value: "stars-today", label: "Stars Today" },
        { value: "name-az", label: "Name (A-Z)" },
    ];
    for (const opt of sortOptions) {
        const option = document.createElement("option");
        option.value = opt.value;
        option.textContent = opt.label;
        if (`${gtData.settings.sortBy}-${gtData.settings.sortOrder}` === opt.value ||
            (opt.value === "default" && gtData.settings.sortBy === "default")) {
            option.selected = true;
        }
        sortSelect.appendChild(option);
    }
    sortSelect.addEventListener("change", () => {
        const val = sortSelect.value;
        if (val === "default") {
            gtData.settings.sortBy = "default";
            gtData.settings.sortOrder = "desc";
        } else if (val === "stars-desc") {
            gtData.settings.sortBy = "stars";
            gtData.settings.sortOrder = "desc";
        } else if (val === "stars-asc") {
            gtData.settings.sortBy = "stars";
            gtData.settings.sortOrder = "asc";
        } else if (val === "stars-today") {
            gtData.settings.sortBy = "starsToday";
            gtData.settings.sortOrder = "desc";
        } else if (val === "name-az") {
            gtData.settings.sortBy = "name";
            gtData.settings.sortOrder = "asc";
        }
        saveData(gtData);
        applySortAndFilter();
    });
    toolbar.appendChild(sortSelect);

    const divider = document.createElement("span");
    divider.textContent = "|";
    divider.style.color = "#30363d";
    toolbar.appendChild(divider);

    const trendingBtn = document.createElement("button");
    trendingBtn.className = "gt-view-btn" + (currentView === "trending" ? " gt-active" : "");
    trendingBtn.textContent = "Trending";
    trendingBtn.addEventListener("click", () => {
        currentView = "trending";
        switchView();
    });
    toolbar.appendChild(trendingBtn);

    const savedBtn = document.createElement("button");
    savedBtn.className = "gt-view-btn" + (currentView === "saved" ? " gt-active" : "");
    savedBtn.textContent = "Saved";
    savedBtn.addEventListener("click", () => {
        currentView = "saved";
        switchView();
    });
    toolbar.appendChild(savedBtn);

    const settingsBtn = document.createElement("button");
    settingsBtn.className = "gt-settings-btn";
    settingsBtn.textContent = "\u2699";
    settingsBtn.title = "Settings";
    settingsBtn.addEventListener("click", openSettings);
    toolbar.appendChild(settingsBtn);

    const linkContainer = document.getElementById("custom-trending-links");
    if (linkContainer) {
        linkContainer.insertAdjacentElement("afterend", toolbar);
    } else {
        const header = document.querySelector(".color-bg-subtle");
        if (header) header.insertAdjacentElement("afterend", toolbar);
    }
}
```

- [ ] **Step 3: Add stub functions for sort/filter/view**

These stubs let us verify the toolbar renders. Full implementation comes in Tasks 5 and 6.

```js
function applySortAndFilter() {
    if (currentView === "saved") return;
    const repoList = document.querySelector("div.Box");
    if (!repoList) return;
    const rows = Array.from(repoList.querySelectorAll(".Box-row"));
    const sorted = sortRows(rows);
    for (const row of sorted) {
        repoList.appendChild(row);
    }
}

function sortRows(rows) {
    if (gtData.settings.sortBy === "default") return rows;

    return [...rows].sort((a, b) => {
        const repoA = findRepoForRow(a);
        const repoB = findRepoForRow(b);
        if (!repoA || !repoB) return 0;

        let valA, valB;
        switch (gtData.settings.sortBy) {
            case "stars":
                valA = repoA.stars;
                valB = repoB.stars;
                break;
            case "starsToday":
                valA = repoA.starsToday;
                valB = repoB.starsToday;
                break;
            case "name":
                valA = repoA.name.toLowerCase();
                valB = repoB.name.toLowerCase();
                break;
            default:
                return 0;
        }

        if (typeof valA === "string") {
            return gtData.settings.sortOrder === "asc"
                ? valA.localeCompare(valB)
                : valB.localeCompare(valA);
        }
        return gtData.settings.sortOrder === "asc"
            ? valA - valB
            : valB - valA;
    });
}

function findRepoForRow(row) {
    const nameLink = row.querySelector("h2 a");
    if (!nameLink) return null;
    const name = (nameLink.getAttribute("href") || "").replace(/^\//, "");
    return gtData.repos[name] || null;
}

function switchView() {
    if (currentView === "saved") {
        renderSavedView();
    } else {
        removeSavedView();
        applySortAndFilter();
    }
    updateViewButtons();
}

function updateViewButtons() {
    const btns = document.querySelectorAll(".gt-view-btn");
    btns.forEach(btn => {
        btn.classList.remove("gt-active");
        if (btn.textContent === "Trending" && currentView === "trending") btn.classList.add("gt-active");
        if (btn.textContent === "Saved" && currentView === "saved") btn.classList.add("gt-active");
    });
}

function renderSavedView() {}
function removeSavedView() {}
function openSettings() {}
```

- [ ] **Step 4: Update `addTrendingLinks` to also call toolbar and extract repos**

Modify the `addTrendingLinks` function. After the existing `trendingHeader.insertAdjacentElement("afterend", linkContainer);` call (or the else branch), add calls to our new functions. Replace the entire function body:

```js
function addTrendingLinks() {
    if (document.querySelector("#custom-trending-links")) {
        const extracted = extractAllRepos();
        mergeReposWithCache(extracted);
        renderToolbar();
        renderCategoryPills();
        applySortAndFilter();
        enhanceRows();
        return;
    }

    const linkContainer = document.createElement("div");
    const fragment = document.createDocumentFragment();

    const sinceParam = getQueryParam("since", "daily");

    linkContainer.id = "custom-trending-links";
    linkContainer.style.display = "flex";
    linkContainer.classList.add('container-lg', 'flex-justify-around', 'pt-6');

    fragment.appendChild(
        createLink(
            `https://github.com/trending?since=${sinceParam}`,
            'all',
            `View trending repositories in "all languages" since ${sinceParam}`
        )
    )

    for (const lang of trendingLangs) {
        fragment.appendChild(
            createLink(
                `https://github.com/trending/${lang}?since=${sinceParam}`,
                lang,
                `View trending repositories in ${lang || "all languages"} since ${sinceParam}`
            )
        );
    }

    linkContainer.appendChild(fragment);

    const trendingHeader = document.querySelector(".color-bg-subtle");
    if (trendingHeader) {
        trendingHeader.insertAdjacentElement("afterend", linkContainer);
    } else {
        console.error("Trending header not found! Script might need updating.");
    }

    const extracted = extractAllRepos();
    mergeReposWithCache(extracted);
    renderToolbar();
    renderCategoryPills();
    applySortAndFilter();
    enhanceRows();
}
```

- [ ] **Step 5: Verify**

Open `https://github.com/trending` in the browser. You should see:
- Existing language links (unchanged)
- A new toolbar below them with: Sort dropdown, "|" divider, "Trending" button (active/blue), "Saved" button, and a gear icon on the far right
- Changing the sort dropdown should reorder repos (Stars high-to-low, low-to-high, by name)
- Language links and existing behavior should still work

- [ ] **Step 6: Commit**

```bash
git add github-trending.js
git commit -m "feat: add toolbar UI with sort controls and view toggle"
```

---

### Task 5: Toolbar UI — Category Filter Pills

**Files:**
- Modify: `github-trending.js` (add `renderCategoryPills` and update filter logic)

This task adds clickable category pills that hide/show repos by category.

- [ ] **Step 1: Add `renderCategoryPills` function**

```js
function renderCategoryPills() {
    const toolbar = document.getElementById("gt-toolbar");
    if (!toolbar || document.getElementById("gt-category-pills")) return;

    const pillContainer = document.createElement("span");
    pillContainer.id = "gt-category-pills";
    pillContainer.style.display = "flex";
    pillContainer.style.gap = "6px";
    pillContainer.style.flexWrap = "wrap";
    pillContainer.style.alignItems = "center";

    const label = document.createElement("span");
    label.textContent = "Filter:";
    label.style.color = "#8b949e";
    label.style.fontSize = "13px";
    pillContainer.appendChild(label);

    const allCats = Object.keys(gtData.categories);
    for (const cat of allCats) {
        const pill = document.createElement("span");
        pill.className = "gt-category-pill" + (gtData.hiddenCategories.includes(cat) ? " gt-hidden-cat" : "");
        pill.textContent = cat;
        pill.dataset.category = cat;
        pill.addEventListener("click", () => {
            toggleCategory(cat);
        });
        pillContainer.appendChild(pill);
    }

    const divider = toolbar.querySelector(".gt-view-btn").previousElementSibling;
    toolbar.insertBefore(pillContainer, divider);
}
```

- [ ] **Step 2: Add `toggleCategory` function**

```js
function toggleCategory(catName) {
    const idx = gtData.hiddenCategories.indexOf(catName);
    if (idx === -1) {
        gtData.hiddenCategories.push(catName);
    } else {
        gtData.hiddenCategories.splice(idx, 1);
    }
    saveData(gtData);
    updateCategoryPills();
    applySortAndFilter();
}
```

- [ ] **Step 3: Add `updateCategoryPills` function**

```js
function updateCategoryPills() {
    const pills = document.querySelectorAll(".gt-category-pill");
    pills.forEach(pill => {
        const cat = pill.dataset.category;
        if (gtData.hiddenCategories.includes(cat)) {
            pill.classList.add("gt-hidden-cat");
        } else {
            pill.classList.remove("gt-hidden-cat");
        }
    });
}
```

- [ ] **Step 4: Update `applySortAndFilter` to handle category hiding**

Replace the stub `applySortAndFilter` with the full version:

```js
function applySortAndFilter() {
    if (currentView === "saved") return;
    const repoList = document.querySelector("div.Box");
    if (!repoList) return;
    const rows = Array.from(repoList.querySelectorAll(".Box-row"));

    for (const row of rows) {
        const repo = findRepoForRow(row);
        if (!repo) {
            row.style.display = "";
            continue;
        }
        const cats = getCategoriesForRepo(repo);
        const manualTags = repo.tags || [];
        const allLabels = [...cats, ...manualTags];
        const isHidden = gtData.hiddenCategories.some(hc => allLabels.includes(hc));
        const isExplicitlyHidden = repo.hidden;
        row.style.display = (isHidden || isExplicitlyHidden) ? "none" : "";
    }

    const sorted = sortRows(rows.filter(r => r.style.display !== "none"));
    for (const row of sorted) {
        repoList.appendChild(row);
    }
}
```

- [ ] **Step 5: Verify**

Open `https://github.com/trending`. You should see:
- Category pills between the sort dropdown and the view toggle buttons
- Clicking a pill dims it and hides all repos in that category
- Clicking it again restores them
- Sort still works after filtering
- Try hiding "ai/ml" — python/AI repos should disappear from the list

- [ ] **Step 6: Commit**

```bash
git add github-trending.js
git commit -m "feat: add category filter pills with hide/show toggle"
```

---

### Task 6: Repo Row Enhancements — Pin, Tags, Category Badges

**Files:**
- Modify: `github-trending.js` (add `enhanceRows` function and helpers)

This task adds per-row UI: pin button, category tag badges, and manual tag input.

- [ ] **Step 1: Add `enhanceRows` function**

```js
function enhanceRows() {
    const rows = document.querySelectorAll(".Box-row");
    for (const row of rows) {
        if (row.querySelector(".gt-pin-btn")) continue;
        const repo = findRepoForRow(row);
        if (!repo) continue;

        const pinBtn = document.createElement("button");
        pinBtn.className = "gt-pin-btn" + (repo.pinned ? " gt-pinned" : "");
        pinBtn.textContent = repo.pinned ? "\u2b50" : "\u2606";
        pinBtn.title = repo.pinned ? "Unpin repo" : "Pin repo";
        pinBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            togglePin(repo.id);
        });

        const rowRight = row.querySelector(".d-flex.flex-items-center");
        if (rowRight) {
            rowRight.appendChild(pinBtn);
        }

        const cats = getCategoriesForRepo(repo);
        const tagLine = document.createElement("div");
        tagLine.style.marginTop = "6px";

        for (const cat of cats) {
            const badge = document.createElement("span");
            badge.className = "gt-tag-badge gt-auto";
            badge.textContent = cat;
            tagLine.appendChild(badge);
        }

        for (const tag of (repo.tags || [])) {
            const badge = document.createElement("span");
            badge.className = "gt-tag-badge";
            badge.textContent = tag;
            tagLine.appendChild(badge);
        }

        const addTagBtn = document.createElement("span");
        addTagBtn.className = "gt-add-tag-btn";
        addTagBtn.textContent = "+ tag";
        addTagBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            showTagInput(row, repo.id, tagLine);
        });
        tagLine.appendChild(addTagBtn);

        const descEl = row.querySelector("p");
        if (descEl) {
            descEl.insertAdjacentElement("afterend", tagLine);
        } else {
            row.appendChild(tagLine);
        }
    }
}
```

- [ ] **Step 2: Add `togglePin` function**

```js
function togglePin(repoId) {
    if (!gtData.repos[repoId]) return;
    gtData.repos[repoId].pinned = !gtData.repos[repoId].pinned;
    saveData(gtData);
    reEnhanceRows();
}
```

- [ ] **Step 3: Add `showTagInput` function**

```js
function showTagInput(row, repoId, tagLine) {
    if (tagLine.querySelector(".gt-tag-input")) return;

    const input = document.createElement("input");
    input.className = "gt-tag-input";
    input.placeholder = "tag1, tag2...";
    input.type = "text";

    const existing = (gtData.repos[repoId] && gtData.repos[repoId].tags) || [];
    input.value = existing.join(", ");

    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            const newTags = input.value.split(",").map(t => t.trim().toLowerCase()).filter(Boolean);
            if (gtData.repos[repoId]) {
                gtData.repos[repoId].tags = newTags;
                saveData(gtData);
            }
            reEnhanceRows();
            applySortAndFilter();
        } else if (e.key === "Escape") {
            input.remove();
        }
    });

    input.addEventListener("blur", () => {
        const newTags = input.value.split(",").map(t => t.trim().toLowerCase()).filter(Boolean);
        if (gtData.repos[repoId]) {
            gtData.repos[repoId].tags = newTags;
            saveData(gtData);
        }
        reEnhanceRows();
        applySortAndFilter();
    });

    const addTagBtn = tagLine.querySelector(".gt-add-tag-btn");
    if (addTagBtn) {
        addTagBtn.insertAdjacentElement("beforebegin", input);
    } else {
        tagLine.appendChild(input);
    }
    input.focus();
}
```

- [ ] **Step 4: Add `reEnhanceRows` function**

```js
function reEnhanceRows() {
    document.querySelectorAll(".gt-pin-btn").forEach(el => el.remove());
    document.querySelectorAll(".gt-tag-badge").forEach(el => el.remove());
    document.querySelectorAll(".gt-add-tag-btn").forEach(el => el.remove());
    document.querySelectorAll(".gt-tag-input").forEach(el => el.remove());
    enhanceRows();
}
```

- [ ] **Step 5: Verify**

Open `https://github.com/trending`. You should see:
- Each repo row now has a star outline icon on the right side
- Below each repo description: green category badges (auto-detected) and a "+ tag" button
- Click the star to pin (fills in), click again to unpin
- Click "+ tag", type a tag name, press Enter — badge appears
- Category filter pills should now also filter by manually added tags
- Pinned state persists across page refresh (check localStorage)

- [ ] **Step 6: Commit**

```bash
git add github-trending.js
git commit -m "feat: add pin buttons, category badges, and manual tag input to repo rows"
```

---

### Task 7: Saved View

**Files:**
- Modify: `github-trending.js` (replace `renderSavedView` and `removeSavedView` stubs)

This task implements the "Saved" view that shows all pinned repos from cache.

- [ ] **Step 1: Replace `renderSavedView` stub**

```js
function renderSavedView() {
    removeSavedView();

    const repoList = document.querySelector("div.Box");
    if (repoList) repoList.style.display = "none";

    const savedContainer = document.createElement("div");
    savedContainer.id = "gt-saved-view";
    savedContainer.className = "gt-saved-list Box";

    const pinnedRepos = Object.values(gtData.repos).filter(r => r.pinned);

    if (pinnedRepos.length === 0) {
        const empty = document.createElement("div");
        empty.style.padding = "40px";
        empty.style.textAlign = "center";
        empty.style.color = "#8b949e";
        empty.innerHTML = "No saved repos yet. Click the \u2606 star icon on trending repos to pin them.";
        savedContainer.appendChild(empty);
    } else {
        for (const repo of pinnedRepos) {
            const item = document.createElement("div");
            item.className = "gt-saved-item";

            const link = document.createElement("a");
            link.href = repo.url;
            link.textContent = repo.name;
            link.target = "_blank";
            item.appendChild(link);

            const desc = document.createElement("div");
            desc.style.color = "#8b949e";
            desc.style.fontSize = "13px";
            desc.style.marginTop = "4px";
            desc.textContent = repo.description || "No description";
            item.appendChild(desc);

            const meta = document.createElement("div");
            meta.className = "gt-saved-meta";
            const parts = [];
            if (repo.language) parts.push(repo.language);
            if (repo.stars) parts.push(`\u2b50 ${repo.stars.toLocaleString()}`);
            parts.push(`First seen: ${repo.firstSeen}`);
            parts.push(`Last seen: ${repo.lastSeen}`);
            meta.textContent = parts.join(" \u00b7 ");
            item.appendChild(meta);

            const tagLine = document.createElement("div");
            tagLine.style.marginTop = "6px";
            const cats = getCategoriesForRepo(repo);
            for (const cat of cats) {
                const badge = document.createElement("span");
                badge.className = "gt-tag-badge gt-auto";
                badge.textContent = cat;
                tagLine.appendChild(badge);
            }
            for (const tag of (repo.tags || [])) {
                const badge = document.createElement("span");
                badge.className = "gt-tag-badge";
                badge.textContent = tag;
                tagLine.appendChild(badge);
            }
            item.appendChild(tagLine);

            const unpinBtn = document.createElement("button");
            unpinBtn.className = "gt-pin-btn gt-pinned";
            unpinBtn.textContent = "\u2b50 Unpin";
            unpinBtn.style.fontSize = "12px";
            unpinBtn.style.opacity = "0.8";
            unpinBtn.addEventListener("click", () => {
                togglePin(repo.id);
                renderSavedView();
            });
            item.appendChild(unpinBtn);

            savedContainer.appendChild(item);
        }
    }

    const repoListParent = repoList ? repoList.parentNode : null;
    if (repoListParent) {
        repoListParent.insertBefore(savedContainer, repoList.nextSibling);
    }
}
```

- [ ] **Step 2: Replace `removeSavedView` stub**

```js
function removeSavedView() {
    const savedView = document.getElementById("gt-saved-view");
    if (savedView) savedView.remove();

    const repoList = document.querySelector("div.Box");
    if (repoList) repoList.style.display = "";
}
```

- [ ] **Step 3: Verify**

Open `https://github.com/trending`. You should see:
- Pin a few repos using the star icon
- Click "Saved" button — trending list hides, replaced by a list of pinned repos
- Each pinned repo shows: name (link), description, language, stars, first/last seen dates, category badges, manual tags
- "Unpin" button works to remove repos from saved view
- Click "Trending" to go back to the normal view
- Saved repos persist across page refreshes

- [ ] **Step 4: Commit**

```bash
git add github-trending.js
git commit -m "feat: add saved view for pinned repos with full metadata display"
```

---

### Task 8: Settings Panel

**Files:**
- Modify: `github-trending.js` (replace `openSettings` stub)

This task adds the settings modal for editing categories (language groups and keywords).

- [ ] **Step 1: Replace `openSettings` stub**

```js
function openSettings() {
    const existing = document.querySelector(".gt-settings-overlay");
    if (existing) {
        existing.remove();
        return;
    }

    const overlay = document.createElement("div");
    overlay.className = "gt-settings-overlay";

    const panel = document.createElement("div");
    panel.className = "gt-settings-panel";

    const title = document.createElement("h2");
    title.textContent = "Category Settings";
    panel.appendChild(title);

    const closeBtn = document.createElement("button");
    closeBtn.className = "gt-settings-close";
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", () => overlay.remove());
    title.appendChild(closeBtn);

    const desc = document.createElement("p");
    desc.style.color = "#8b949e";
    desc.style.fontSize = "13px";
    desc.textContent = "Edit category definitions. Languages and keywords are comma-separated.";
    panel.appendChild(desc);

    const catEntries = Object.entries(gtData.categories);
    for (const [catName, catDef] of catEntries) {
        const nameLabel = document.createElement("label");
        nameLabel.textContent = catName;
        panel.appendChild(nameLabel);

        const langsInput = document.createElement("input");
        langsInput.type = "text";
        langsInput.value = (catDef.langs || []).join(", ");
        langsInput.placeholder = "Languages (comma-separated)";
        langsInput.dataset.catName = catName;
        langsInput.dataset.field = "langs";
        panel.appendChild(langsInput);

        const kwLabel = document.createElement("label");
        kwLabel.textContent = `Keywords for ${catName}`;
        panel.appendChild(kwLabel);

        const kwInput = document.createElement("textarea");
        kwInput.value = (catDef.keywords || []).join(", ");
        kwInput.placeholder = "Keywords (comma-separated)";
        kwInput.dataset.catName = catName;
        kwInput.dataset.field = "keywords";
        panel.appendChild(kwInput);
    }

    const addCatLabel = document.createElement("label");
    addCatLabel.textContent = "Add new category";
    panel.appendChild(addCatLabel);

    const addCatRow = document.createElement("div");
    addCatRow.style.display = "flex";
    addCatRow.style.gap = "8px";

    const newCatName = document.createElement("input");
    newCatName.type = "text";
    newCatName.placeholder = "Category name";
    newCatName.id = "gt-new-cat-name";
    addCatRow.appendChild(newCatName);

    const addCatBtn = document.createElement("button");
    addCatBtn.textContent = "Add";
    addCatBtn.style.padding = "4px 12px";
    addCatBtn.style.borderRadius = "6px";
    addCatBtn.style.border = "1px solid #30363d";
    addCatBtn.style.background = "#21262d";
    addCatBtn.style.color = "#e6edf3";
    addCatBtn.style.cursor = "pointer";
    addCatBtn.addEventListener("click", () => {
        const name = newCatName.value.trim().toLowerCase();
        if (!name || gtData.categories[name]) return;
        gtData.categories[name] = { langs: [], keywords: [] };
        saveData(gtData);
        overlay.remove();
        refreshToolbar();
    });
    addCatRow.appendChild(addCatBtn);
    panel.appendChild(addCatRow);

    const saveBtn = document.createElement("button");
    saveBtn.className = "gt-settings-save";
    saveBtn.textContent = "Save Settings";
    saveBtn.addEventListener("click", () => {
        const inputs = panel.querySelectorAll("input[data-cat-name], textarea[data-cat-name]");
        for (const input of inputs) {
            const catName = input.dataset.catName;
            const field = input.dataset.field;
            if (!gtData.categories[catName]) continue;
            const values = input.value.split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
            gtData.categories[catName][field] = values;
        }
        saveData(gtData);
        overlay.remove();
        refreshToolbar();
    });
    panel.appendChild(saveBtn);

    overlay.appendChild(panel);
    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) overlay.remove();
    });
    document.body.appendChild(overlay);
}
```

- [ ] **Step 2: Add `refreshToolbar` function**

```js
function refreshToolbar() {
    const toolbar = document.getElementById("gt-toolbar");
    if (toolbar) toolbar.remove();
    const pills = document.getElementById("gt-category-pills");
    if (pills) pills.remove();
    reEnhanceRows();
    renderToolbar();
    renderCategoryPills();
    applySortAndFilter();
}
```

- [ ] **Step 3: Verify**

Open `https://github.com/trending`. You should see:
- Click the gear icon on the far right of the toolbar
- Settings modal opens showing all categories with editable language lists and keyword lists
- Edit a category's keywords (e.g., add "awesome" to devtools), click Save
- Category pills re-render, repos re-categorize based on new keywords
- Add a new category, click Add — new pill appears in toolbar
- Click outside modal or press X to close without saving
- Settings persist across page refreshes

- [ ] **Step 4: Commit**

```bash
git add github-trending.js
git commit -m "feat: add settings panel for editing category definitions"
```

---

### Task 9: Polish and Edge Cases

**Files:**
- Modify: `github-trending.js`

This task handles edge cases, cleans up the MutationObserver to avoid duplicate enhancement, and ensures the script is robust.

- [ ] **Step 1: Update MutationObserver to handle full re-init**

Replace the existing MutationObserver block at the bottom of the IIFE:

```js
let initTimeout = null;

function init() {
    gtData = loadData();
    addTrendingLinks();
}

init();

const observer = new MutationObserver(() => {
    if (document.location.href.includes('/trending')) {
        if (initTimeout) clearTimeout(initTimeout);
        initTimeout = setTimeout(() => {
            init();
        }, 200);
    }
});

observer.observe(document.body, { childList: true, subtree: true });
```

The debounce prevents rapid re-initialization on multiple DOM mutations.

- [ ] **Step 2: Guard against double toolbar/pills on rapid navigation**

In `renderToolbar`, the `if (document.getElementById("gt-toolbar")) return;` guard already handles this. But the `addTrendingLinks` function also has a guard for `#custom-trending-links`. Verify that the early-return path (when links already exist) still calls all the new functions. This was handled in Task 4 Step 4 — the early return branch does call `extractAllRepos`, `mergeReposWithCache`, `renderToolbar`, `renderCategoryPills`, `applySortAndFilter`, and `enhanceRows`.

However, there's a subtle issue: when `addTrendingLinks` returns early (links already exist), it re-extracts and re-enhances. But `enhanceRows` has a guard (`if (row.querySelector(".gt-pin-btn")) continue;`) so it won't double-inject. This is correct.

- [ ] **Step 3: Verify end-to-end**

Do a full walkthrough:
1. Open `https://github.com/trending`
2. Language links appear at top
3. Toolbar appears with sort, category pills, trending/saved buttons, gear
4. Each repo has pin button, category badges, "+ tag" button
5. Sort by stars — repos reorder
6. Hide "ai/ml" category — AI repos disappear
7. Pin 2-3 repos
8. Switch to Saved view — shows pinned repos with metadata
9. Switch back to Trending
10. Open Settings, edit a category, save — pills and badges update
11. Navigate to a language-specific page (e.g. `/trending/javascript`) — everything still works
12. Refresh the page — all state persists (pinned repos, hidden categories, sort preference, tags)
13. Navigate away from trending and back — script re-initializes correctly

- [ ] **Step 4: Commit**

```bash
git add github-trending.js
git commit -m "feat: polish MutationObserver, add debounce, handle edge cases"
```
