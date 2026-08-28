# Margin — memory index

A Chrome/Edge MV3 extension: a to-do column in the browser's native side panel. No framework, no
bundler, no runtime dependencies, no backend.

## Quick rules (the most-violated)

- **Run commands from `margin/`**, not the repo root — this is one project inside a multi-project repo.
- **Never render task data as HTML.** A captured page title is written by whatever site the user was
  on. `textContent` only.
- **Never put `chrome.*` in `store.js`, `view.js` or `storage.js`.** `sidepanel.js` is the only
  composition root.
- **`lastFocusedWindow`, not `currentWindow`,** when finding the user's tab from the panel.
- **A green test suite is not proof for a UI change.** Run `npm run verify:browser`.
- **No build step, and no runtime dependencies.** Both are deliberate.

## Topic files

| File | When to load |
|---|---|
| [architecture.md](architecture.md) | Adding a feature, changing how the panel is wired, or asking why a file is split this way |
| [security.md](security.md) | Touching how tasks render, how links are handled, or how a page is captured |
| [browser-verification.md](browser-verification.md) | Running or changing `scripts/`, debugging why the extension won't load, verifying a UI change |
| [testing.md](testing.md) | Writing or fixing tests, or hitting a jsdom quirk |

## Cross-cutting patterns

- **A no-op returns the SAME list.** Every store function does this, and `view.js` relies on
  `next === tasks` to skip a render and a write.
- **The DOM contract is `data-*` attributes.** Tests and event handlers bind to them; CSS classes are
  free to change.
- **Optimistic render, then persist, then own up.** A rejected save shows an inline warning instead
  of looking like it worked.
- **Bad data recovers, broken I/O reports.** `normalizeTasks` repairs a corrupt stored value silently;
  a failed read or write rejects so the user is told.
- **`chrome.storage.onChanged` fires for your own writes.** Compare before re-rendering or you throw
  away focus on every keystroke's save.
- **Defence at both entry points.** Unsafe links are stripped in `addTask` *and* `normalizeTasks`, so
  data written by an older build is cleaned on load.
- **Don't weaken the extension to suit a test.** The `web_accessible_resources` shortcut was
  available and was rejected; the test was changed instead.

## Current state

Feature-complete for v1 and verified in Chrome 151 and Edge 151: add, complete, delete, drag and
keyboard reorder, clear-completed, capture-this-page, local persistence, light/dark. 92 automated
tests plus three real-browser verification scripts.

Not built: Safari (no `sidePanel` API — the portable modules are ready, the shell is not), accounts,
sync, due dates, tags.
