# GitHub Trending Enhancements - Design Spec

## Goal

Enhance the `github-trending.js` Tampermonkey script with categorization, hiding, caching (pinning), and sorting of GitHub trending repositories.

## Architecture

**Single-file monolith** in `github-trending.js`. Clear function/section separation via comment headers. No build step, no dependencies. Uses `localStorage` for persistence and GitHub's Primer CSS for styling.

## Data Model

### Repo Object

Each repo extracted from the trending page:

```js
{
  id: "owner/repo",
  name: "owner/repo",
  description: "...",
  language: "typescript",
  stars: 1234,
  starsToday: 56,
  url: "https://github.com/owner/repo",
  builtBy: ["user1", "user2"],
  // User-assigned (persisted):
  tags: ["ai", "devtools"],
  pinned: false,
  hidden: false,
  firstSeen: "2025-01-13",
  lastSeen: "2025-01-15",
}
```

### localStorage Schema

Key: `gt_data`

```js
{
  repos: { "owner/repo": { ...repoData } },
  categories: {
    "frontend": { langs: ["html", "css", "javascript", "typescript"], keywords: [] },
    "systems": { langs: ["c++", "go", "rust"], keywords: [] },
    "ai": { langs: [], keywords: ["ai", "llm", "machine-learning", "gpt"] },
    "web3": { langs: [], keywords: ["web3", "blockchain", "crypto", "defi"] }
  },
  hiddenCategories: ["web3"],
  settings: { sortBy: "stars", sortOrder: "desc" }
}
```

## Categorization

Three mechanisms, all active simultaneously:

1. **Language groups**: User-defined mappings of languages to category names. A repo's language is matched against these groups.
2. **Keyword matching**: Scans repo name + description for configurable keywords per category.
3. **Manual tags**: User adds arbitrary tags to individual repos via UI.

A repo can belong to multiple categories. Category membership is computed on each page load (not persisted) for language/keyword matches, while manual tags are persisted.

## DOM Parsing

Parse `.Box-row` elements on the trending page:

- **Repo name**: `h2 > a` text content (cleaned of whitespace/newlines)
- **Description**: First `p` child text
- **Language**: `[itemprop="programmingLanguage"]` span text
- **Stars total**: Parse `/stargazers` link text (strip commas, convert to int)
- **Stars today**: Parse `.float-sm-right` span (e.g. "56 stars today" -> 56)
- **Built by**: Avatar `img` alt attributes from avatar stack

Extraction runs on initial load and on MutationObserver triggers. Each extraction merges with cached data, preserving tags/pin/hidden status, updating `lastSeen` for repos still present.

## UI Components

### Toolbar (above repo list, below language links)

1. **Sort control**: Button group or dropdown with options: Stars (desc), Stars (asc), Stars Today, Name (A-Z), Default (GitHub order).
2. **Category filter pills**: Colored pills for each category. Click toggles visibility. Hidden categories are dimmed/crossed. Repos in hidden categories are removed from DOM entirely.
3. **View toggle**: "Trending" (default) | "Saved" (pinned repos only).
4. **Settings gear**: Opens config panel to define/edit language groupings and keyword categories.

Styling uses GitHub Primer CSS classes already on the page, with minimal inline styles as fallback.

### Repo Row Enhancements

Each `.Box-row` gets injected:

- **Pin/bookmark icon**: Small icon on the right side of the row. Click toggles pinned status.
- **Tag badges**: Auto-detected categories and manual tags shown as small colored badges below the description.
- **Manual tag input**: Clicking a "+" tag button shows an inline input for adding comma-separated tags.

### Saved View

When "Saved" tab is active:

- Trending repos are hidden.
- All pinned repos render from `localStorage` in a list styled similarly to the trending page.
- Each entry shows: repo name, description, stars, language, tags, firstSeen/lastSeen dates.
- Unpin button available on each entry.

## State Management

- On page load: parse DOM -> merge with cache -> render toolbar -> apply filters/sort -> inject row enhancements.
- On sort change: re-order `.Box-row` elements in the DOM.
- On category toggle: hide/show repos by removing/adding them to the DOM (with a reference to their original position stored for restoration).
- On pin toggle: update repo data in cache, re-render row enhancements.
- On tag add: update repo data, re-render badges.
- MutationObserver handles SPA navigation, re-running the full initialization flow.

## Default Categories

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

## Error Handling

- Graceful degradation if DOM structure changes (log warnings, don't crash).
- `localStorage` quota exceeded: catch and warn user.
- Missing elements: skip extraction of that field rather than fail entirely.
