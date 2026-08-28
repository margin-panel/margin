# Architecture

**Load when:** adding a feature, changing how the panel is wired, or wondering why a file is split
the way it is.

## The shape

```
manifest.json     MV3: side_panel + storage + tabs + Ctrl+Shift+Y
background.js     service worker — makes the toolbar button toggle the panel
src/
  sidepanel.html  loads the stylesheet and the module entry point. That is the whole build.
  sidepanel.css   Clay design tokens, light + dark
  store.js        PURE task rules — no DOM, no chrome APIs, no I/O
  storage.js      chrome.storage.local adapter, injected not imported
  view.js         renders the column, wires every interaction
  sidepanel.js    composition root — the ONLY file that knows about chrome.*
```

Dependency direction is strictly one-way: `sidepanel.js → view.js → store.js`, with `storage.js`
handed in. Nothing points back up.

## Why it's split this way

The split exists for exactly two reasons, not for tidiness:

1. **`store.js` is pure, so the rules are unit-testable directly** — no DOM to stand up, no browser
   to fake. 36 tests run in ~40ms.
2. **`view.js` takes storage injected, so the panel is integration-testable under jsdom** with an
   in-memory twin and no global stubbing.

A side effect worth keeping: none of the three portable modules mention `chrome.*`, so a Safari
shell could reuse them wholesale. Safari has no `sidePanel` API, so only `sidepanel.js` and
`background.js` would be rewritten.

## Task shape

```js
{ id: string, text: string, done: boolean, link: string | null }
```

- `id` from `crypto.randomUUID()`.
- `text` trimmed, capped at `MAX_TEXT_LENGTH` (500).
- `link` is `null` unless it passed `isSafeLink` — see [security.md](security.md).

## Conventions that matter

- **Every store function returns a NEW list, or the SAME list for a no-op.** `view.js` uses
  `next === tasks` to skip a render and a write. Returning a fresh copy for a no-op would break that.
- **DOM is reached through `data-*` attributes, never CSS classes.** Classes are for styling and can
  be restyled freely; `[data-task-id]`, `[data-composer]`, `[data-error]` and friends are the
  contract the tests bind to.
- **The panel shell is one static template string; task rows are built element-by-element.** The
  shell contains no user data, the rows do — that distinction is a security boundary, not a style
  choice.
- **Optimistic render, then persist.** `commit()` shows the change immediately, then saves, and
  surfaces an inline warning if the save rejects. The user is never told something worked when it
  didn't.

## Design — the Clay direction

Warm cream paper, a slab-ish serif wordmark, burnt umber as the single accent, and a ruled margin
line down the task list that gives the extension its name. All tokens are CSS custom properties at
the top of [sidepanel.css](../../src/sidepanel.css), with a warm — never slate — dark variant under
`prefers-color-scheme`.

Constraints worth remembering: the column is ~360px and sits beside arbitrary websites all day, so
long text and long URLs must wrap (`overflow-wrap: anywhere`), and the palette should stay quiet
rather than compete with the page next to it.

## Deliberately absent

No accounts, no sync, no backend, no due dates, no projects or tags, no notifications, no framework,
no bundler, no runtime dependencies. None were asked for. Adding any of them is a scope decision,
not a refactor.
