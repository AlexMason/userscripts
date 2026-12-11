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

(function () {
    'use strict';

    const trendingLangs = ["html", "css", "javascript", "typescript", "php", "python", "c++", "go", "rust", "java", "shell"];

    const DEFAULT_CATEGORIES = {
        "frontend": { langs: ["html", "css", "javascript", "typescript"], keywords: ["react", "vue", "angular", "svelte", "nextjs", "vite"] },
        "systems": { langs: ["c++", "go", "rust", "c"], keywords: ["kernel", "os", "compiler", "runtime"] },
        "ai/ml": { langs: ["python"], keywords: ["ai", "llm", "gpt", "machine-learning", "deep-learning", "neural", "transformer", "ml"] },
        "devtools": { langs: [], keywords: ["cli", "devtools", "developer-tools", "ide", "linter", "formatter"] },
        "web3": { langs: ["solidity"], keywords: ["web3", "blockchain", "crypto", "defi", "nft", "smart-contract"] },
        "mobile": { langs: ["swift", "kotlin", "dart"], keywords: ["ios", "android", "flutter", "react-native", "mobile"] },
        "data": { langs: ["python", "r", "julia"], keywords: ["data-science", "analytics", "visualization", "pandas", "jupyter"] },
    };

    const STORAGE_KEY = "gt_data";

    function loadData() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return getDefaultData();
            const parsed = JSON.parse(raw);
            return {
                repos: parsed.repos || {},
                categories: parsed.categories || JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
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

    let gtData = loadData();

    function parseStarCount(text) {
        if (!text) return 0;
        const cleaned = text.trim().replace(/,/g, "").replace(/\./g, "").replace(/k/i, "000");
        const num = parseInt(cleaned, 10);
        return isNaN(num) ? 0 : num;
    }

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

    function removeSavedView() {
        const savedView = document.getElementById("gt-saved-view");
        if (savedView) savedView.remove();

        const repoList = document.querySelector("div.Box");
        if (repoList) repoList.style.display = "";
    }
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

    function togglePin(repoId) {
        if (!gtData.repos[repoId]) return;
        gtData.repos[repoId].pinned = !gtData.repos[repoId].pinned;
        saveData(gtData);
        reEnhanceRows();
    }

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

    function reEnhanceRows() {
        document.querySelectorAll(".gt-pin-btn").forEach(el => el.remove());
        document.querySelectorAll(".gt-tag-badge").forEach(el => el.remove());
        document.querySelectorAll(".gt-add-tag-btn").forEach(el => el.remove());
        document.querySelectorAll(".gt-tag-input").forEach(el => el.remove());
        enhanceRows();
    }

    function getQueryParam(param, defaultVal) {
        const urlParams = new URLSearchParams(window.location.search);
        return urlParams.get(param) || defaultVal;
    }

    function createLink(
         href,
         innerText,
         title
    ) {
        const langLink = document.createElement("a");

        const currLink = document.location.href.includes(innerText);

        langLink.href = href;
        langLink.innerText = innerText; // Display "All Languages" for the empty string
        langLink.style.margin = "0 10px";
        langLink.style.textDecoration = "none";
        langLink.style.color = "#0366d6"; // GitHub link color

        if (currLink) {
            langLink.style.textDecoration = "underline";
            langLink.style.fontWeight = "900"; // GitHub link color
        }

        langLink.setAttribute("aria-label", title);
        langLink.title = title;

        return langLink;
    }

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
})();
