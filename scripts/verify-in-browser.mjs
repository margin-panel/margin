/**
 * Loads the extension into a real browser and proves the panel works there:
 * native ES modules load, the stylesheet applies in both colour schemes,
 * chrome.storage round-trips and survives a reload, the active-tab lookup
 * resolves the BROWSING tab (not the panel itself), and the console is clean.
 *
 * There is no substitute for this — jsdom cannot tell you whether Chrome will
 * actually load your manifest. Zero dependencies: raw CDP over Node's own
 * WebSocket.
 *
 *   npm run verify:browser
 *   MARGIN_BROWSER="C:\\...\\msedge.exe" npm run verify:browser   # Edge
 *   MARGIN_HEADED=1 npm run verify:browser                       # watch it
 *
 * Two browser behaviours this works around, both learned the hard way:
 *   - `--load-extension` has been ignored since Chrome 137; the supported
 *     route is the CDP command `Extensions.loadUnpacked`.
 *   - `--disable-extensions-except` BLOCKS the copy loaded over CDP
 *     (ERR_BLOCKED_BY_CLIENT), so it must not be passed at all.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const EXT = process.argv[2] ?? process.cwd();
const SHOTS = process.argv[3] ?? join(process.cwd(), 'screenshots');
const CHROME =
  process.env.MARGIN_BROWSER ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const PROFILE = join(tmpdir(), `margin-profile-${Date.now()}`);
const STORAGE_KEY = 'margin.tasks';
const SAMPLE_TASK = 'verified in real chrome';

mkdirSync(SHOTS, { recursive: true });

// Unpacked extensions need developer mode, which a brand-new profile has off.
mkdirSync(join(PROFILE, 'Default'), { recursive: true });
writeFileSync(
  join(PROFILE, 'Default', 'Preferences'),
  JSON.stringify({ extensions: { ui: { developer_mode: true } } }),
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

/* ------------------------------------------------------------- CDP plumbing */

function connect(url) {
  const ws = new WebSocket(url);
  const pending = new Map();
  const events = [];
  let nextId = 1;

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method) {
      events.push(msg);
    }
  });

  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  return {
    ready,
    events,
    send(method, params = {}, sessionId) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    },
    close: () => ws.close(),
  };
}

/* ------------------------------------------------------------------- launch */

const chrome = spawn(
  CHROME,
  [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    // --load-extension is ignored from Chrome 137 on, and
    // --disable-extensions-except BLOCKS the copy loaded over CDP.
    // Extensions.loadUnpacked is the supported route.
    '--enable-unsafe-extension-debugging',
    '--no-first-run',
    '--no-default-browser-check',
    ...(process.env.MARGIN_HEADED ? [] : ['--headless=new']),
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let version = null;
for (let attempt = 0; attempt < 40 && !version; attempt += 1) {
  await sleep(300);
  try {
    version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  } catch {
    /* not up yet */
  }
}
if (!version) {
  console.error('Chrome never exposed a debugging endpoint');
  chrome.kill();
  process.exit(1);
}
record('Chrome launched', true, version.Browser);

const browser = connect(version.webSocketDebuggerUrl);
await browser.ready;

const { id: extensionId } = await browser.send('Extensions.loadUnpacked', { path: EXT });
record('Margin loaded into the browser', Boolean(extensionId), `id ${extensionId}`);

/* ------------------------------------------------ open the panel and a page */

// A normal tab may not NAVIGATE to an extension page, so open the target at it.
const panelUrl = `chrome-extension://${extensionId}/src/sidepanel.html`;
const { targetId } = await browser.send('Target.createTarget', { url: panelUrl });
const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });

await browser.send('Runtime.enable', {}, sessionId);
await browser.send('Log.enable', {}, sessionId);
await browser.send('Page.enable', {}, sessionId);
await browser.send('Emulation.setDeviceMetricsOverride',
  { width: 360, height: 620, deviceScaleFactor: 2, mobile: false }, sessionId);

// A real side panel is NOT the active tab, so put a web page in front of it.
// Without this the panel would see itself as "the current tab" and the
// active-tab check would prove nothing.
const { targetId: pageTargetId } = await browser.send('Target.createTarget', {
  url: 'https://example.com/',
});
await browser.send('Target.activateTarget', { targetId: pageTargetId });

const evaluate = async (expression) => {
  const { result, exceptionDetails } = await browser.send(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
  );
  if (exceptionDetails) {
    throw new Error(
      String(exceptionDetails.exception?.description ?? exceptionDetails.text),
    );
  }
  return result.value;
};

/** Poll until the expression is truthy — no guessing at load timings. */
const waitFor = async (expression, timeout = 10000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch {
      /* page still swapping documents */
    }
    await sleep(150);
  }
  return null;
};

/* ------------------------------------------------------------------- checks */

const ready = await waitFor(`Boolean(document.querySelector('.panel__brand'))`);

const rendered = await evaluate(`
  (() => {
    const root = document.querySelector('#app');
    return {
      brand: root.querySelector('.panel__brand').textContent,
      hasComposer: Boolean(root.querySelector('[data-composer-input]')),
      hasCapture: Boolean(root.querySelector('[data-capture]')),
      emptyShown: root.querySelector('[data-empty]').hidden === false,
    };
  })()
`);

record(
  'Panel renders from native ES modules (no bundler)',
  ready && rendered.brand === 'Margin' && rendered.hasComposer && rendered.hasCapture && rendered.emptyShown,
  `brand="${rendered.brand}" composer=${rendered.hasComposer} capture=${rendered.hasCapture} empty=${rendered.emptyShown}`,
);

const paletteUnder = async (scheme) => {
  await browser.send('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: scheme }] }, sessionId);
  await sleep(300);
  return evaluate(`
    (() => {
      const root = document.querySelector('#app');
      return {
        paper: getComputedStyle(document.body).backgroundColor,
        ink: getComputedStyle(document.body).color,
        accent: getComputedStyle(root.querySelector('.composer__submit')).backgroundColor,
        brandFont: getComputedStyle(root.querySelector('.panel__brand')).fontFamily.split(',')[0],
      };
    })()
  `);
};

const light = await paletteUnder('light');
record(
  'Clay light palette — warm cream paper, umber accent, serif wordmark',
  light.paper === 'rgb(246, 241, 231)' &&
    light.accent === 'rgb(154, 79, 38)' &&
    /Iowan|Palatino|Georgia|serif/i.test(light.brandFont),
  JSON.stringify(light),
);

const dark = await paletteUnder('dark');
record(
  'Clay dark palette follows the OS colour scheme (warm, not slate)',
  dark.paper === 'rgb(22, 17, 14)' && dark.accent === 'rgb(221, 138, 82)' && dark.ink !== light.ink,
  JSON.stringify(dark),
);

const apis = await evaluate(`
  ({ sidePanel: typeof chrome.sidePanel,
     storage: typeof chrome.storage?.local?.get,
     tabs: typeof chrome.tabs?.query })
`);
record(
  'Extension APIs reachable from the panel',
  apis.sidePanel === 'object' && apis.storage === 'function' && apis.tabs === 'function',
  JSON.stringify(apis),
);

const panelOptions = await evaluate(`chrome.sidePanel.getOptions({})`);
record(
  'Side panel is registered to this page',
  panelOptions?.path === 'src/sidepanel.html',
  JSON.stringify(panelOptions),
);

// Poll rather than sleep. Until that tab has committed a navigation Chrome
// reports it with no url and no title, which is indistinguishable from a
// genuinely failed lookup — waiting on the real condition is what makes this
// check deterministic instead of network-speed dependent.
const activeTab = await waitFor(`
  chrome.tabs.query({ active: true, lastFocusedWindow: true })
    .then(([tab]) =>
      tab && /^https?:/.test(tab.url ?? '') ? { title: tab.title, url: tab.url } : null)
`);
record(
  'Active-tab lookup resolves the BROWSING tab, not the panel (assumption A4)',
  activeTab?.url?.startsWith('https://example.com'),
  JSON.stringify(activeTab),
);

const persisted = await evaluate(`
  (async () => {
    const root = document.querySelector('#app');
    root.querySelector('[data-composer-input]').value = '${SAMPLE_TASK}';
    root.querySelector('[data-composer]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 500));
    const stored = await chrome.storage.local.get('${STORAGE_KEY}');
    return {
      onScreen: [...root.querySelectorAll('[data-task-text]')].map((n) => n.textContent),
      inStorage: (stored['${STORAGE_KEY}'] ?? []).map((t) => t.text),
    };
  })()
`);
record(
  'Typed task renders and reaches chrome.storage.local',
  persisted.onScreen[0] === SAMPLE_TASK && persisted.inStorage[0] === SAMPLE_TASK,
  JSON.stringify(persisted),
);

await browser.send('Page.reload', {}, sessionId);
const afterReload = await waitFor(`
  (() => {
    const texts = [...document.querySelectorAll('[data-task-text]')].map((n) => n.textContent);
    return texts.length ? texts : null;
  })()
`);
record(
  'Task survives a full panel reload',
  afterReload?.[0] === SAMPLE_TASK,
  JSON.stringify(afterReload),
);

const captured = await evaluate(`
  (async () => {
    document.querySelector('[data-capture]').click();
    await new Promise((r) => setTimeout(r, 800));
    const stored = await chrome.storage.local.get('${STORAGE_KEY}');
    return (stored['${STORAGE_KEY}'] ?? []).map((t) => ({ text: t.text, link: t.link }));
  })()
`);
record(
  '"Add this page" captures the real browsing tab with a working link',
  captured.some((t) => t.link === 'https://example.com/'),
  JSON.stringify(captured),
);

/* -------------------------------------------------------------- screenshots */

await evaluate(`
  chrome.storage.local.set({ '${STORAGE_KEY}': [
    { id: '1', text: 'Reply to Dana about the venue', done: false, link: null },
    { id: '2', text: 'Permanent Safari To Do task list column?', done: false, link: 'https://www.reddit.com/r/productivity/' },
    { id: '3', text: 'Book the dentist', done: true, link: null },
    { id: '4', text: 'Read: the case for smaller tools', done: false, link: 'https://example.com/essay' }
  ]})
`);
await waitFor(`document.querySelectorAll('[data-task-text]').length === 4`);

const shoot = async (name, scheme) => {
  await browser.send('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: scheme }] }, sessionId);
  await sleep(500);
  const { data } = await browser.send('Page.captureScreenshot', { format: 'png' }, sessionId);
  writeFileSync(join(SHOTS, name), Buffer.from(data, 'base64'));
};

await shoot('panel-light.png', 'light');
await shoot('panel-dark.png', 'dark');
record('Screenshots captured (light + dark)', true, SHOTS);

const consoleErrors = browser.events
  .filter((e) => e.method === 'Log.entryAdded' && e.params.entry.level === 'error')
  .map((e) => e.params.entry.text)
  .concat(
    browser.events
      .filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => e.params.exceptionDetails.text),
  );
record('No console errors on the panel page', consoleErrors.length === 0, consoleErrors.join(' | ') || 'clean');

/* -------------------------------------------------------------------- done */

browser.close();
chrome.kill();
await sleep(800);
try { rmSync(PROFILE, { recursive: true, force: true }); } catch { /* best effort */ }

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
