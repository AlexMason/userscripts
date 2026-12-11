// ==UserScript==
// @name         iSportsurge Theatre Mode
// @namespace    local.isportsurge.theatre
// @version      1.0.0
// @description  Video-only, full-viewport, responsive theatre mode for iSportsurge watch pages. Toggle with "T" or the corner button; state is remembered.
// @include      /^https?:\/\/(www\.)?isportsurge\.[a-z.]+\/watch\/.*$/
// @run-at       document-start
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
  'use strict';

  const CLASS = 'ss-theatre';
  const BTN_ID = 'ss-theatre-toggle';
  const KEY = 't';
  const PLAYER = 'iframe.embed-responsive-item';
  const root = document.documentElement;

  // Hide every element that is neither the player iframe nor one of its ancestors
  // (ancestors must stay rendered or the fixed-position iframe disappears with them).
  // The iframe is then pinned to the viewport, so it tracks any window resize.
  GM_addStyle(`
    html.${CLASS}, html.${CLASS} body {
      overflow: hidden !important;
      background: #000 !important;
    }
    html.${CLASS} body *:not(:has(${PLAYER})):not(${PLAYER}):not(#${BTN_ID}) {
      display: none !important;
    }
    html.${CLASS} ${PLAYER} {
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      height: 100dvh !important;
      max-width: none !important;
      max-height: none !important;
      margin: 0 !important;
      border: 0 !important;
      border-radius: 0 !important;
      background: #000 !important;
      z-index: 2147483646 !important;
    }
    #${BTN_ID} {
      position: fixed;
      top: 8px;
      right: 8px;
      z-index: 2147483647;
      padding: 4px 10px;
      font: 600 12px/1.4 system-ui, sans-serif;
      color: #fff;
      background: rgba(0, 0, 0, 0.65);
      border: 1px solid rgba(255, 255, 255, 0.4);
      border-radius: 4px;
      cursor: pointer;
      opacity: 0.25;
      transition: opacity 0.15s;
    }
    #${BTN_ID}:hover, #${BTN_ID}:focus-visible { opacity: 1; }
  `);

  let button = null;

  function render(on) {
    root.classList.toggle(CLASS, on);
    if (button) {
      button.textContent = on ? 'Exit theatre (T)' : 'Theatre (T)';
      button.setAttribute('aria-pressed', String(on));
    }
  }

  function set(on) {
    GM_setValue('theatre', on);
    render(on);
  }

  const isOn = () => root.classList.contains(CLASS);

  // Apply immediately (document-start) to avoid a flash of the full page.
  render(GM_getValue('theatre', true));

  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== KEY || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    set(!isOn());
  }, true);

  function addButton() {
    if (button || !document.body) return;
    button = document.createElement('button');
    button.id = BTN_ID;
    button.type = 'button';
    button.addEventListener('click', () => set(!isOn()));
    document.body.appendChild(button);
    render(isOn());
  }

  if (document.body) addButton();
  else document.addEventListener('DOMContentLoaded', addButton, { once: true });
})();