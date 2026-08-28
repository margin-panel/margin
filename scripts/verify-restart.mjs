/**
 * Proves a task survives QUITTING AND REOPENING the browser — not just a
 * panel reload. Uses one fixed profile across two separate Chrome launches.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const EXT = process.argv[2] ?? process.cwd();
const CHROME =
  process.env.MARGIN_BROWSER ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9355;
const PROFILE = join(tmpdir(), 'margin-restart-profile');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(join(PROFILE, 'Default'), { recursive: true });
writeFileSync(
  join(PROFILE, 'Default', 'Preferences'),
  JSON.stringify({ extensions: { ui: { developer_mode: true } } }),
);

function connect(url) {
  const ws = new WebSocket(url);
  const pending = new Map();
  let nextId = 1;
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    }
  });
  const ready = new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  return {
    ready,
    send: (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      }),
    close: () => ws.close(),
  };
}

async function session() {
  const proc = spawn(CHROME, [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--enable-unsafe-extension-debugging',
    '--no-first-run',
    '--no-default-browser-check',
    '--headless=new',
    'about:blank',
  ], { stdio: 'ignore' });

  let version = null;
  for (let i = 0; i < 40 && !version; i += 1) {
    await sleep(300);
    try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {}
  }

  const browser = connect(version.webSocketDebuggerUrl);
  await browser.ready;
  const { id } = await browser.send('Extensions.loadUnpacked', { path: EXT });

  const { targetId } = await browser.send('Target.createTarget', {
    url: `chrome-extension://${id}/src/sidepanel.html`,
  });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  await browser.send('Runtime.enable', {}, sessionId);

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await browser.send('Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (exceptionDetails) throw new Error(String(exceptionDetails.exception?.description));
    return result.value;
  };

  const waitFor = async (expression, timeout = 10000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try { const v = await evaluate(expression); if (v) return v; } catch {}
      await sleep(150);
    }
    return null;
  };

  return { proc, browser, evaluate, waitFor, close: () => { browser.close(); proc.kill(); } };
}

// --- First launch: add a task through the real UI -------------------------
const first = await session();
await first.waitFor(`Boolean(document.querySelector('.panel__brand'))`);
await first.evaluate(`
  (async () => {
    const root = document.querySelector('#app');
    root.querySelector('[data-composer-input]').value = 'survives a browser restart';
    root.querySelector('[data-composer]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 600));
  })()
`);
const beforeQuit = await first.evaluate(
  `[...document.querySelectorAll('[data-task-text]')].map((n) => n.textContent)`);
console.log('before quit:', JSON.stringify(beforeQuit));
first.close();
await sleep(2500);

// --- Second launch: same profile, brand new browser process ---------------
const second = await session();
const afterRestart = await second.waitFor(`
  (() => {
    const texts = [...document.querySelectorAll('[data-task-text]')].map((n) => n.textContent);
    return texts.length ? texts : null;
  })()
`);
console.log('after restart:', JSON.stringify(afterRestart));
second.close();
await sleep(800);
rmSync(PROFILE, { recursive: true, force: true });

const ok = afterRestart?.includes('survives a browser restart');
console.log(ok ? '\nPASS  task survived a full browser restart' : '\nFAIL  task did not survive');
process.exit(ok ? 0 : 1);
