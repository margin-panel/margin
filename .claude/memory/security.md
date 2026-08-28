# Security — the trust boundary

**Load when:** touching how tasks are rendered, how links are handled, or how a page is captured.

## The one thing to understand

**A captured page title is attacker-controlled input.** Every website writes its own `<title>`. When
the user presses *Add this page*, that string crosses into an extension origin that holds `tabs` and
`storage` permissions. If it were ever rendered as HTML, any site could run code there.

Everything below follows from that.

## Rules

| Rule | Where it lives |
|---|---|
| Task text is set with `textContent`, never `innerHTML` | `renderTask` in [view.js](../../src/view.js) |
| `innerHTML` is used once, for the static shell with no user data | `SHELL` in [view.js](../../src/view.js) |
| Links are allowlisted to `http:`/`https:` only | `isSafeLink` in [store.js](../../src/store.js) |
| Unsafe links are stripped on entry AND on load | `addTask` + `normalizeTasks` in [store.js](../../src/store.js) |
| Captured links carry `rel="noopener noreferrer"` and `target="_blank"` | `renderTask` in [view.js](../../src/view.js) |

Stripping at both entry points is deliberate: `addTask` protects new captures, `normalizeTasks`
protects data already in storage from an older build or a hand-edited value.

## Rejected schemes

`javascript:`, `data:`, `blob:`, `file:`, `chrome:`, `vbscript:` — all click-to-run-something. The
check uses `new URL(url).protocol`, which normalises case, so `JavaScript:` is caught too. Anything
that isn't a parseable URL is rejected.

A page that can't be linked (a `chrome://` tab, a PDF viewer) still becomes a task — just plain
text, no anchor. Losing the link is fine; rendering a dangerous one is not.

## Content Security Policy

The manifest declares `script-src 'self'; object-src 'self'; base-uri 'none'` for extension pages.
MV3 already enforces the first two by default — stating them makes the intent explicit and means a
later manifest edit cannot quietly loosen them without someone deleting a line that says what it is.

There is **no `eval`, no `new Function`, no `document.write`, no `insertAdjacentHTML`, and no network
call of any kind** in the shipped extension. The single `innerHTML` assignment takes a module-level
constant with no interpolation. Keep it that way.

## Permissions

`sidePanel`, `storage`, `tabs`. Nothing else, and no host permissions.

`tabs` is what shows the *"read your browsing history"* warning at install. It is used in exactly one
place — reading the active tab's title and URL in `getActiveTab`
([sidepanel.js](../../src/sidepanel.js)). Nothing is transmitted anywhere; there is no network code
in the extension at all.

**Do not add a permission without a concrete need.** Each one widens the install warning and the
blast radius of a rendering mistake.

## Locked by tests

- `security — task text is never treated as markup` in [view.test.js](../../test/view.test.js) —
  feeds `<img src=x onerror=…>` and `<script>` titles through both the typed and the captured path,
  then asserts no element was created and no global was set.
- The `isSafeLink` suite in [store.test.js](../../test/store.test.js) — every rejected scheme,
  case-insensitivity, and non-URL junk.
- `normalizeTasks` tests — a dangerous link already sitting in storage is stripped on load.

A real browser independently confirmed the same behaviour: capturing a `chrome-extension://` page
stored it with `link: null`.
