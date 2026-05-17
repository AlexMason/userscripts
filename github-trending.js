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
        // Avoid duplicates
        if (document.querySelector("#custom-trending-links")) return;

        const linkContainer = document.createElement("div");
        const fragment = document.createDocumentFragment();

        // Get the "since" query parameter from the current URL
        // Default to "daily" if the param is missing
        const sinceParam = getQueryParam("since", "daily");

        // Styling for container
        linkContainer.id = "custom-trending-links"; // Unique ID to prevent duplication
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
    }

    // Run once on initial load
    addTrendingLinks();

    // Watch for changes in the document to handle SPA navigation
    const observer = new MutationObserver(() => {
        if (document.location.href.includes('/trending')) {
            addTrendingLinks();
        }
    });

    observer.observe(document.body, { childList: true, subtree: true });
})();
