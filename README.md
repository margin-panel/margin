# Margin

Your to-do list, kept in the margin of the web.

A Chrome/Edge extension that puts a task column in the browser's **native side panel** — so it
stays put while you switch tabs and browse, instead of vanishing the moment you navigate.

<p align="center">
  <img src="docs/panel-light.png" width="330" alt="Margin in light mode">
  <img src="docs/panel-dark.png" width="330" alt="Margin in dark mode">
</p>

## Why it exists

Someone on r/productivity asked for *"a to do list column I can keep in browser"*. The one reply
suggested Momentum — but Momentum is a **new-tab page**, so it disappears as soon as you go
anywhere. A new-tab widget is a to-do list you have to go and find; a side panel is one that's
already there.

## What it does

- **Add a task** — type and press Enter.
- **Add this page** — one click saves the page you're on as a task that links back to it.
- **Complete, un-complete, delete** — with a running count of what's left.
- **Reorder** — drag a task, or focus it and press `Alt + ↑ / ↓`.
- **Clear completed** — when the done pile gets long.
- Everything persists locally and survives closing the panel, switching tabs, and quitting the
  browser.
- Follows your system light/dark setting.

## Install

Not on the Web Store — load it unpacked:

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this `margin/` folder.
4. Pin Margin to the toolbar so it's one click away.

Click the toolbar button — or press **`Ctrl+Shift+Y`** (`⌘+Shift+Y` on macOS) — to open and close
the column.

### If you ever package it

Loading unpacked reads only what the manifest references, so the development files are inert. If you
zip it for the Chrome Web Store, include **only** `manifest.json`, `background.js`, `src/` and
`icons/` — leave out `node_modules/`, `test/`, `scripts/`, `docs/` and `.claude/`, none of which the
extension needs at runtime.

## Your data

Everything stays on your machine, in the browser's own extension storage. Nothing is sent
anywhere; there is no account, no sync, and no server.

Chrome will warn that Margin can **"read your browsing history"**. That is the wording for the
`tabs` permission, and it is used for exactly one thing: reading the current tab's title and
address when you press **Add this page**. If you'd rather not grant it, remove `"tabs"` from
[manifest.json](manifest.json) — everything except that one button still works.

Captured links are restricted to ordinary `http` and `https` addresses, and task text is only ever
rendered as text — a page title is written by whatever site you were on, so it is treated as
untrusted input.

## Safari

The original request mentioned Safari. Safari 16.4+ runs web extensions, but it has **no
`sidePanel` API**, so the panel shell would need a separate Safari-specific implementation and
cannot be built or tested from Windows.

The portable parts are deliberately free of `chrome.*` calls, so a Safari shell could reuse them
as-is: [store.js](src/store.js) (all the task rules), [view.js](src/view.js) (rendering and
interaction), and [storage.js](src/storage.js) (which takes its storage injected). Only
[sidepanel.js](src/sidepanel.js) and [background.js](background.js) would need rewriting.

## Development

```bash
npm install
npm test              # 92 unit + integration tests (jsdom)
npm run smoke         # fast "is it on fire?" subset
npm run icons         # regenerate the icons
```

Unit and DOM tests can't tell you whether Chrome will actually load a manifest, so there are three
scripts that drive a real browser:

```bash
npm run verify:browser    # loads it, checks rendering, storage, capture, both colour schemes
npm run verify:panel      # clicks the real toolbar button, confirms the panel opens and stays open
npm run verify:shortcut   # sends a real Ctrl+Shift+Y, confirms it opens and closes the panel
npm run verify:restart    # confirms tasks survive quitting and reopening the browser
```

Point them at another browser with `MARGIN_BROWSER`, and watch them run with `MARGIN_HEADED=1`:

```bash
MARGIN_BROWSER="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" npm run verify:browser
```

## Layout

| Path | What it is |
|---|---|
| [manifest.json](manifest.json) | MV3 manifest — side panel, permissions, keyboard shortcut |
| [background.js](background.js) | Service worker; makes the toolbar button toggle the panel |
| [src/store.js](src/store.js) | Every task rule, pure — no DOM, no browser APIs |
| [src/storage.js](src/storage.js) | Persistence over `chrome.storage.local` |
| [src/view.js](src/view.js) | Renders the column and wires the interactions |
| [src/sidepanel.js](src/sidepanel.js) | The only file that knows this is a Chrome extension |
| [scripts/](scripts/) | Icon generation and the real-browser verification harness |

Deeper notes for anyone (or anything) working on the code live in [CLAUDE.md](CLAUDE.md).

## Credits

Margin was built with [Omniscio](https://omniscio.com).

The idea came from someone on r/productivity asking for a to-do column that stays in the browser.

## Licence

[MIT](LICENSE) — do what you like with it.
