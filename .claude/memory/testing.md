# Testing

**Load when:** writing or fixing tests, or wondering why a test is shaped the way it is.

```bash
npm test        # all 92 — vitest + jsdom
npm run smoke   # 6 fast "is it on fire?" checks
```

| File | What it covers | Count |
|---|---|---|
| [store.test.js](../../test/store.test.js) | Task rules, pure — unit | 36 |
| [storage.test.js](../../test/storage.test.js) | Persistence, corrupt data, cross-panel events | 13 |
| [view.test.js](../../test/view.test.js) | The panel's real DOM behaviour — integration | 37 |
| [smoke.test.js](../../test/smoke.test.js) | Manifest validity, referenced files exist, core round-trip | 6 |

Automated tests stop at the browser boundary. Everything past it —
does Chrome load the manifest, does the toolbar button open the panel — is covered by
[browser-verification.md](browser-verification.md), and that is not optional for a UI change.

## The fake

[fake-chrome-storage.js](../../test/fake-chrome-storage.js) is an in-memory stand-in for the slice of
`chrome.storage` this extension uses. It **deliberately copies two real behaviours**:

1. `set` fires the change event for your OWN write, not just other windows'. This is what makes the
   "does not redraw the list in response to its own save" test meaningful.
2. `get` resolves to `{}` when the key has never been written.

It lives in `test/`, never in `src/` — test doubles are not shipped code. It also offers
`writeFromAnotherWindow`, `failNextGet` and `failNextSet` so the two-panel and failed-save paths can
be driven directly.

## jsdom quirks that will bite you

- **`import.meta.url` is NOT a `file:` URL under the jsdom environment.** `fileURLToPath` on it
  throws `The URL must be of scheme file`. To locate files on disk in a test, anchor on
  `process.cwd()` — [smoke.test.js](../../test/smoke.test.js) does exactly this, and the comment
  there says why.
- **jsdom cannot drive HTML5 drag-and-drop.** So the drag handlers keep the dragged id in a closure
  variable and use `dataTransfer` only for the browser's benefit (`event.dataTransfer?.setData`).
  That one design choice is what lets `view.test.js` drive the real drag path with plain `Event`
  objects. Do not switch to reading state back out of `dataTransfer`.
- **Keyboard reorder exists partly for testability.** `Alt + ↑/↓` runs through the same pure `move()`
  as dragging, and jsdom *can* dispatch `KeyboardEvent` — so reorder has genuine coverage either way.
  It is also the accessible path; drag-only reordering is unusable by keyboard.

## Conventions

- **Bind to `data-*` attributes, never CSS classes.** Classes are free to change; the `data-`
  attributes are the contract.
- **Assert what a user would notice** — the text on screen, what reached storage, whether a warning
  appeared. Not internal call counts.
- **`vi.waitFor`, not fixed sleeps.** `commit()` renders synchronously then persists asynchronously,
  so anything asserting persistence has to wait for it.
- **Table-drive the repetitive cases** (every rejected URL scheme, every junk value into
  `normalizeTasks`) rather than copy-pasting bodies.
- **Don't test what the language already guarantees.** There are no tests that a function returns an
  array; there are tests that a no-op returns the *same* array, because callers depend on that.
