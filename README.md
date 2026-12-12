# Wayfarer — Smart Trip & Itinerary Planner

An offline-first, collaborative trip planner built with **React 19 + Vite + Tailwind CSS v4**. It has day columns with live time and budget rollups, custom drag-and-drop, URL-synced filters, multi-level undo/redo, optimistic updates backed by a **Mock Service Worker** sync server, and a 409 conflict-resolution flow.

![Board](docs/a11y/01-board-light.png)

## Setup

```bash
npm install
npm run dev        # http://localhost:5173
npm run lint       # ESLint (react, react-hooks, jsx-a11y strict) + Prettier — 0 errors
npm run build      # production build → dist/
npm run preview    # serve the build at http://localhost:4173
```

Requires Node 18+. MSW's worker (`public/mockServiceWorker.js`) is already generated. The app works with no network at all: data lives in IndexedDB, with a localStorage fallback.

### Seeding the 500+ activity dataset

Use either option:

1. **In-app:** open **Dev tools** in the toolbar, choose **Seed 520 activities**, then confirm. Each of the 9 columns gets ~58 cards, so every column is virtualized.
2. **Script:** run `npm run seed`, which writes `public/seed-data.json` (custom size: `npm run seed -- 1000 12`). Then open `http://localhost:5173/?seed`. The app loads the file into IndexedDB and removes the `seed` param from the URL.

### Dev tools panel (for the demo)

The panel lets you:
- set MSW latency (0–3 s);
- inject failures: *500 on next write*, *500 on every write*, *409 on next write*, or *random 500*;
- turn on **Simulate offline**, which dispatches the real `offline`/`online` events;
- **Simulate teammate edit**, which bumps a server version so your next edit gets a real 409;
- seed or reset data;
- trigger a render error to show the ErrorBoundary;
- export the React Profiler data as JSON.

### Keyboard

| Keys | Action |
|---|---|
| Ctrl/⌘+Z · Ctrl/⌘+Y (or Shift+Ctrl/⌘+Z) | Undo · Redo |
| Ctrl/⌘+N · Alt+N | Quick-add activity (only when focus is outside a form field; Chrome reserves Ctrl+N, so Alt+N is the fallback) |
| Enter · E · Delete | Open · edit · delete the focused card |
| Alt+←/→ · Alt+↑/↓ | Move the card to the previous/next day · reorder it within its day |
| Esc | Close a dialog or cancel an inline edit |

## Project structure

```
src/
  components/  ItineraryBoard, DayColumn, ActivityCard, ActivityDetailModal*, ConflictModal*,
               Header, Toolbar, ConfirmDialog, InlineEditor, ErrorBoundary, Toast,
               Modal (shared dialog shell), DevPanel, Icons            (* = React.lazy)
  context/     TripProvider.jsx (contexts + sync engine), tripReducer.js (all mutations)
  mocks/       handlers.js (MSW sync server), browser.js (worker setup)
  services/    api.js (fetch wrappers), storage.js (IndexedDB + localStorage fallback)
  hooks/       useFocusTrap.js
  utils/       validators.js, helpers.js (format, rollups, filters), seed.js, profiler.js
scripts/       seedData.js, a11yAudit.js, perfProfile.js
docs/          axe report, profiler export + analysis, build screenshot
```

## Architecture & Engineering Trade-offs

**Component hierarchy.** `App` mounts `ToastProvider → TripProvider → Workspace`. `Workspace` owns transient UI state with `useState`: theme, currency, filters, which modal is open, and the confirm target. It renders `Header`, `Toolbar` and the `ItineraryBoard` inside an `ErrorBoundary`. The board maps visible columns to `DayColumn`, and each column renders `ActivityCard`s. Modals are portalled. `ActivityDetailModal` and `ConflictModal` are lazy chunks behind `Suspense` fallbacks.

**State and URL synchronization.** Trip data changes only through `tripReducer`, and every action is pure. Ids and timestamps arrive in `action.meta`, so StrictMode's double invocation stays deterministic. There are two contexts. `TripStateContext` changes on every edit. `TripActionsContext` is created once, so memoized children can call actions without subscribing to state. Undo/redo stores immutable snapshots, up to 100 levels. On restore it carries over the *current* server `version`s, so replaying history never causes a conflict with our own earlier writes. Filters are deliberately **not** in the reducer. They live in `useState` and stay in two-way sync with `URLSearchParams`: tag toggles use `pushState` (so Back works), typing uses `replaceState`, and a `popstate` listener feeds back/forward navigation into state. Refreshing or sharing `?tag=Food&q=museum` restores the view without touching stored data.

**Optimistic UI and rollback.** Each user action updates `data` right away, so the rollups move instantly. The reducer then diffs old and new data *by reference* and queues one mutation per changed entity. Each mutation stores a `before` snapshot and shares a `groupId` with the rest of its action. The sync engine sends a whole group in parallel; a cross-day move, for example, sends one card and two columns together. On **HTTP 500** it restores every `before` in the group, which also reverts the derived totals, and shows a Toast. Parts of the group that the server had already accepted get compensating writes. A **409** pauses the queue and opens `ConflictModal`. **Keep My Version** rebases onto the server version and retries. **Use Server Version** adopts the server copy. Offline mutations persist in IndexedDB and flush on `online` events and on a 45 s interval, which also pulls a snapshot merged with **Last-Write-Wins** by `lastModifiedAt`. The async loop has to read the queue between `await`s, before React re-renders. To allow that, every dispatch goes through `dispatchSync`, which runs the same pure reducer on a ref mirror.

**Performance.** `DayColumn` and `ActivityCard` use `React.memo`. Callbacks are `useCallback`ed. The board's `useMemo` selector reuses each column's card array when its contents are unchanged. Profiling shows that a single-card edit renders **1 of 9** columns (see `docs/performance`). Columns with more than 30 cards use custom windowing based on fixed row heights. The same `round(y / rowHeight)` maths also gives the drop index, so drag-and-drop works inside virtualized lists. With 520 activities, 72 cards are mounted.

**UI debugging challenge.** During end-to-end testing, reloading the page right after a drag opened a conflict dialog in which *no fields differed*. The cause was a lost acknowledgement. The server had stored the write, but the tab reloaded before the 200 response arrived, so the persisted queue replayed the write with a stale `baseVersion`. The fix makes writes idempotent. The MSW server acknowledges a replay whose content matches what it already stores, and the client treats a 409 with identical content as a success that only adopts the new version number.

## Accessibility

The axe-core audit reports 0 violations of any impact across 7 states: light, dark, every dialog, and the empty-filter state (`docs/a11y/axe-report.md`). Dialogs trap focus, close on Esc and return focus to where it was. A polite and an assertive live region announce budget thresholds, filter result counts, drag/keyboard moves and sync conflicts. Every interaction also works from the keyboard alone.
