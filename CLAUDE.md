# Margin — project rules

A Chrome/Edge MV3 extension: a to-do column that lives in the browser's native side panel.
No framework, no bundler, no backend. See [README.md](README.md) for what it does and how to install it.

## Architectural rules

- **NEVER add a build step.** Extension pages load native ES modules directly. A bundler here buys
  nothing and costs a whole toolchain — [src/sidepanel.html](src/sidepanel.html) loads
  `<script type="module">` and that is the entire "build".
- **NEVER put a `chrome.*` call in [store.js](src/store.js), [view.js](src/view.js) or
  [storage.js](src/storage.js).** [sidepanel.js](src/sidepanel.js) is the only composition root and
  the only file allowed to know this is a browser extension. This is what keeps the panel testable
  in jsdom and portable to a future Safari shell.
- **ALWAYS keep [store.js](src/store.js) pure** — no DOM, no I/O, no clock. Every state transition
  returns a NEW list, or the SAME list when the change is a no-op. Callers rely on that identity
  check (`next === tasks`) to skip pointless work.
- **NEVER add a dependency to the shipped extension.** `vitest` and `jsdom` are dev-only. Runtime
  dependencies: zero, deliberately.
- **Storage is a seam, not a global.** `createStorage({ area, onChanged })` takes what it needs
  injected. Do not reach for `chrome.storage` from inside it.

## Security rules — the trust boundary

Task text is **untrusted input**. A captured page title is written by whatever website the user was
looking at, and it lands inside an extension origin holding `tabs` and `storage` permissions.

- **NEVER render task data as HTML.** Task rows are built element-by-element with `textContent`.
  `innerHTML` is used exactly once, for the static panel shell that contains no user data
  ([view.js](src/view.js), `SHELL`). Adding user data there is a stored-XSS hole.
- **NEVER widen the link scheme allowlist** beyond `http:`/`https:` (`isSafeLink` in
  [store.js](src/store.js)). `javascript:`, `data:`, `blob:` and `file:` are all click-to-run.
  Unsafe links are stripped at BOTH entry points — `addTask` and `normalizeTasks` — so old stored
  data is cleaned too.
- **ALWAYS keep `rel="noopener noreferrer"`** on captured links.
- **NEVER add `web_accessible_resources` to make testing easier.** It was tempting when CDP refused
  to navigate to the panel page; opening the target *at* that URL solves it without loosening the
  extension. See [browser-verification.md](.claude/memory/browser-verification.md).
- Locked by `security — task text is never treated as markup` in
  [test/view.test.js](test/view.test.js) and the `isSafeLink` suite in
  [test/store.test.js](test/store.test.js).

## Browser API rules

- **ALWAYS use `chrome.tabs.query({ active: true, lastFocusedWindow: true })`** to find the user's
  tab. A side panel is NOT a tab and survives tab switches, so `currentWindow` is not dependable
  from it. Verified in a real browser: with `lastFocusedWindow`, the panel resolves the page the
  user is on, not itself.
- **`chrome.storage.onChanged` fires for your OWN writes too.** [view.js](src/view.js) compares the
  incoming list against current state and skips the redraw when they match — otherwise every save
  would throw away focus and selection.
- **MV3 service workers are torn down when idle.** [background.js](background.js) calls
  `setPanelBehavior` at the top level on every start, not on `onInstalled`. It is idempotent.
- **A corrupt stored value must never brick the panel.** `normalizeTasks` repairs what it can and
  drops what it can't. An I/O *failure* rejects (the user is told); bad *data* recovers silently.

## Working on this project

- **Run commands from `margin/`**, not the repo root — this is a subdirectory project in a
  multi-project repo.
- **ALWAYS verify in a real browser before claiming a UI change works.** jsdom cannot tell you
  whether Chrome will load the manifest. `npm run verify:browser` — and if you touched the panel
  opening path, `npm run verify:panel`.
- **Regenerate icons with `npm run icons`** after editing the mark; do not hand-edit the PNGs.
- Tests are required for behaviour changes. See [testing.md](.claude/memory/testing.md).

## Documentation

Tiered system: CLAUDE.md → [MEMORY.md](.claude/memory/MEMORY.md) → topic files (`.claude/memory/*.md`). Max 2 hops from cold start.

**Placement rule**: Prevents mistakes on ANY task → CLAUDE.md. Spans features → MEMORY.md. One feature → topic file.

**Updating docs**: When code changes affect a rule in CLAUDE.md, update CLAUDE.md. When code changes affect a feature covered by a memory file, update that file.
