/**
 * Proves the keyboard shortcut actually opens the panel.
 *
 * A manifest `commands` entry is only a declaration — it says nothing about
 * whether pressing the keys does anything. Browser shortcuts are handled by the
 * browser, not the page, so this focuses the real Chrome window and sends a
 * real Ctrl+Shift+Y through the OS input queue, exactly as a person would, then
 * watches for the side panel to appear. Pressing it again should toggle it shut.
 *
 *   npm run verify:shortcut
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const EXT = process.argv[2] ?? process.cwd();
const CHROME =
  process.env.MARGIN_BROWSER ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9377;
const PROFILE = join(tmpdir(), `margin-shortcut-${Date.now()}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

mkdirSync(join(PROFILE, 'Default'), { recursive: true });
writeFileSync(
  join(PROFILE, 'Default', 'Preferences'),
  JSON.stringify({ extensions: { ui: { developer_mode: true } } }),
);

function connect(url) {
  const ws = new WebSocket(url);
  const pending = new Map();
  let nextId = 1;
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  });
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  return {
    ready,
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      }),
    close: () => ws.close(),
  };
}

const targets = async () => await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();

/* --------------------------- send the real keys -------------------------- */

// Windows refuses SetForegroundWindow from a process that does not already own
// the foreground, and fails silently — so focus is taken via AttachThreadInput
// and verified before any key is sent.
const PRESS = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Keys {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, int extra);

  public static bool Focus(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero) return false;
    ShowWindow(hwnd, 9);
    uint target = GetWindowThreadProcessId(hwnd, IntPtr.Zero);
    uint self = GetCurrentThreadId();
    AttachThreadInput(self, target, true);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
    AttachThreadInput(self, target, false);
    for (int i = 0; i < 25; i++) {
      if (GetForegroundWindow() == hwnd) return true;
      System.Threading.Thread.Sleep(100);
    }
    return false;
  }

  public static void CtrlShiftY() {
    const byte CTRL = 0x11, SHIFT = 0x10, Y = 0x59;
    const uint KEYUP = 0x0002;
    keybd_event(CTRL, 0, 0, 0);
    keybd_event(SHIFT, 0, 0, 0);
    System.Threading.Thread.Sleep(60);
    keybd_event(Y, 0, 0, 0);
    System.Threading.Thread.Sleep(60);
    keybd_event(Y, 0, KEYUP, 0);
    keybd_event(SHIFT, 0, KEYUP, 0);
    keybd_event(CTRL, 0, KEYUP, 0);
  }
}
"@
$deadline = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $deadline) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children,
    (New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
      [System.Windows.Automation.ControlType]::Window)))
  foreach ($w in $windows) {
    if ($w.Current.Name -like '*Chrome*' -and $w.Current.NativeWindowHandle -ne 0) {
      $hwnd = [IntPtr]$w.Current.NativeWindowHandle
      if (-not [Keys]::Focus($hwnd)) { continue }
      [Keys]::CtrlShiftY()
      Write-Output ("PRESSED in: " + $w.Current.Name)
      exit 0
    }
  }
  Start-Sleep -Milliseconds 600
}
Write-Output "NO_WINDOW"
exit 1
`;

const pressShortcut = () => {
  try {
    return execFileSync('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', PRESS],
      { encoding: 'utf8', timeout: 90000 }).trim();
  } catch (error) {
    return `FAILED: ${String(error.stdout ?? error.message).trim().slice(0, 160)}`;
  }
};

/* -------------------------------- run it -------------------------------- */

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--enable-unsafe-extension-debugging',
  '--no-first-run',
  '--no-default-browser-check',
  '--window-size=1200,860',
  'https://example.com/',
], { stdio: 'ignore' });

let version = null;
for (let i = 0; i < 50 && !version; i += 1) {
  await sleep(300);
  try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {}
}
record('Browser launched', Boolean(version), version?.Browser);

const browser = connect(version.webSocketDebuggerUrl);
await browser.ready;
const { id } = await browser.send('Extensions.loadUnpacked', { path: EXT });
record('Margin installed', Boolean(id), id);

const panelUrl = `chrome-extension://${id}/src/sidepanel.html`;

let worker = null;
for (let i = 0; i < 30 && !worker; i += 1) {
  await sleep(300);
  worker = (await targets()).find((t) => t.url === `chrome-extension://${id}/background.js`);
}
record('Service worker running', Boolean(worker));

const panelOpen = async () => Boolean((await targets()).find((t) => t.url === panelUrl));
record('Panel starts closed', !(await panelOpen()));

await sleep(2000); // let the window settle

let pressResult = 'NOT_RUN';
let opened = false;
for (let attempt = 1; attempt <= 3 && !opened; attempt += 1) {
  pressResult = pressShortcut();
  if (!pressResult.startsWith('PRESSED')) { await sleep(1200); continue; }
  for (let i = 0; i < 20 && !opened; i += 1) {
    await sleep(400);
    opened = await panelOpen();
  }
  if (!opened) console.log(`      attempt ${attempt}: keys sent, no panel yet — retrying`);
}

record('Ctrl+Shift+Y reached the browser', pressResult.startsWith('PRESSED'), pressResult);
record('Ctrl+Shift+Y OPENED the side panel', opened);

if (opened) {
  const again = pressShortcut();
  let closed = false;
  for (let i = 0; i < 20 && !closed; i += 1) {
    await sleep(400);
    closed = !(await panelOpen());
  }
  record('Pressing it again CLOSED the side panel', closed, again.startsWith('PRESSED') ? '' : again);
}

browser.close();
chrome.kill();
await sleep(900);
try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
