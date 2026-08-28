# Browser verification — the gotchas that cost hours

**Load when:** running or changing anything under [scripts/](../../scripts/), debugging why the
extension won't load, or verifying a UI change in a real browser.

jsdom cannot tell you whether Chrome will load your manifest. Three scripts drive a real browser
over raw CDP (Node's built-in `WebSocket` — zero dependencies):

| Script | Proves |
|---|---|
| `npm run verify:browser` | Panel renders from native ES modules, both colour palettes, storage round-trip, reload survival, page capture, clean console |
| `npm run verify:panel` | The **real toolbar button** opens the docked side panel, and it stays open across a tab switch and a navigation |
| `npm run verify:shortcut` | A **real `Ctrl+Shift+Y` keystroke** opens the panel, and pressing it again closes it |
| `npm run verify:restart` | Tasks survive quitting and reopening the browser (two separate processes, one profile) |

The browser is located by [find-browser.mjs](../../scripts/lib/find-browser.mjs), which checks the
usual Chrome and Edge install paths on Windows, macOS and Linux. `MARGIN_BROWSER=<path>` overrides it;
`MARGIN_HEADED=1` shows the window (`verify:panel` and `verify:shortcut` are always headed — they
drive real desktop input).

Everything else in each script is intentionally self-contained: the CDP `connect()` helper is
duplicated rather than shared, so any one script can be read and run on its own. Only the
browser-path lookup is shared, because a hardcoded path meant these checks ran on exactly one
machine.

## Chrome behaviours you must work around

These are current as of Chrome/Edge 151 and each one produced a confusing failure before being
root-caused.

- **`--load-extension` has been ignored since Chrome 137.** Use the CDP command
  `Extensions.loadUnpacked` instead. It returns the extension id directly.
- **`--disable-extensions-except` BLOCKS a CDP-loaded extension.** Symptom: everything looks like it
  loaded, then every extension URL fails with `ERR_BLOCKED_BY_CLIENT`. Do not pass this flag at all.
- **A fresh profile has Developer mode OFF,** and unpacked extensions need it. Seed
  `<profile>/Default/Preferences` with `{"extensions":{"ui":{"developer_mode":true}}}` before launch.
- **A tab may not NAVIGATE to an extension page.** `Page.navigate` to `chrome-extension://…` lands on
  `chrome-error://chromewebdata/`. Create the target *at* that URL instead
  (`Target.createTarget({ url })`). **Do NOT "fix" this by adding `web_accessible_resources`** — that
  weakens the real extension to suit the test.
- **The MV3 service worker is lazy.** Right after install it may not appear in `/json/list` at all,
  so don't discover the extension id by scanning targets — use the id `loadUnpacked` returned. When
  you *do* scan, match on `…/background.js`; Chrome ships component extensions of its own whose
  targets appear first.
- **CDP's `Runtime.evaluate({ userGesture: true })` does NOT satisfy `chrome.sidePanel.open()`.** That
  flag is for page-level gestures like autoplay. The extension API wants a genuine one — which is why
  `verify:panel` pins the extension (`extensions.pinned_extensions` in Preferences), finds the real
  toolbar button through Windows UI Automation, and clicks it with a real `mouse_event`.
- **Chrome's toolbar buttons expose no Invoke pattern.** UI Automation can *find* the button but
  `GetCurrentPattern(InvokePattern)` throws `Unsupported Pattern`. Read `BoundingRectangle`, focus the
  window, and click the centre point.
- **Windows refuses `SetForegroundWindow` from a background process — and fails SILENTLY.** The click
  or keystroke then lands on whatever window is actually on top, so the extension never sees it. Take
  focus via `AttachThreadInput` + `BringWindowToTop`, then **verify** with `GetForegroundWindow()`
  before sending any input. Both `verify:panel` and `verify:shortcut` do this; skipping the
  verification is what made them flaky.
- **A manifest `commands` entry proves nothing on its own.** It is a declaration; only a real
  keystroke shows the binding works. `verify:shortcut` sends `Ctrl+Shift+Y` through `keybd_event` and
  confirms the panel opens — then that a second press closes it.

## Never assert a palette without pinning the colour scheme

Headless Chrome defaults to **dark**. An assertion that hardcodes the light palette will fail and
look like a styling bug. Set `Emulation.setEmulatedMedia` with `prefers-color-scheme` explicitly,
then assert — `verify:browser` checks both.

## The verifier duplicates the storage key on purpose

`'margin.tasks'` is defined in both [storage.js](../../src/storage.js) and
[verify-in-browser.mjs](../../scripts/verify-in-browser.mjs). Do **not** "fix" this by importing the
constant: a checker that imports the value it is checking can no longer notice that value silently
changing. The duplication is the test.
