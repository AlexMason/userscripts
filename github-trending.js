// ==UserScript==
// @name         GitHub Trending Links
// @namespace    http://alexmason.me/
// @version      2025-01-13
// @description  Adds links to trending repositories by language
// @author       You
// @match        https://github.com/trending*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=github.com
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const trendingLangs = ["html", "css", "javascript", "typescript", "php", "python", "c++", "go", "rust", "java", "shell"];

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
