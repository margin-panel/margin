/**
 * Proves the headline claim: clicking the toolbar button really opens the
 * docked side panel, and that panel STAYS OPEN as you switch tabs and
 * navigate — which is the entire point of the extension.
 *
 * The toolbar button is browser chrome, so no page automation can reach it and
 * CDP's `userGesture` flag does not satisfy `sidePanel.open()`. So this pins
 * the extension to the toolbar and clicks the real button through Windows UI
 * Automation, exactly as a person would, then watches the side panel appear as
 * a live target and confirms it is still there after a tab switch and a
 * navigation.
 *
 *   npm run verify:panel        (headed — it has to be, a side panel is UI)
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const EXT = process.argv[2] ?? process.cwd();
const CHROME =
  process.env.MARGIN_BROWSER ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9366;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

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
    send: (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      }),
    close: () => ws.close(),
  };
}

const targets = async () => await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();

function writeProfile(dir, pinnedId) {
  mkdirSync(join(dir, 'Default'), { recursive: true });
  writeFileSync(
    join(dir, 'Default', 'Preferences'),
    JSON.stringify({
      extensions: {
        ui: { developer_mode: true },
        ...(pinnedId ? { pinned_extensions: [pinnedId] } : {}),
        toolbar: pinnedId ? [pinnedId] : [],
      },
    }),
  );
}

async function launch(profile, headed) {
  const proc = spawn(CHROME, [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--enable-unsafe-extension-debugging',
    '--no-first-run',
    '--no-default-browser-check',
    ...(headed ? ['--window-size=1200,860'] : ['--headless=new']),
    'https://example.com/',
  ], { stdio: 'ignore' });

  let version = null;
  for (let i = 0; i < 50 && !version; i += 1) {
    await sleep(300);
    try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {}
  }
  return { proc, version };
}

/* -- pass 1: learn the extension id so we can pin it before the real run -- */

const scratch = join(tmpdir(), `margin-id-${Date.now()}`);
writeProfile(scratch);
const probe = await launch(scratch, false);
const probeBrowser = connect(probe.version.webSocketDebuggerUrl);
await probeBrowser.ready;
const { id } = await probeBrowser.send('Extensions.loadUnpacked', { path: EXT });
probeBrowser.close();
probe.proc.kill();
await sleep(1500);
try { rmSync(scratch, { recursive: true, force: true }); } catch {}
record('Margin has a stable extension id', Boolean(id), id);

/* ---- pass 2: real headed browser, extension pinned to the toolbar ------- */

const profile = join(tmpdir(), `margin-panel-${Date.now()}`);
writeProfile(profile, id);
const run = await launch(profile, true);
record('Browser launched with the toolbar button pinned', Boolean(run.version), run.version?.Browser);

const browser = connect(run.version.webSocketDebuggerUrl);
await browser.ready;
await browser.send('Extensions.loadUnpacked', { path: EXT });

let worker = null;
for (let i = 0; i < 30 && !worker; i += 1) {
  await sleep(300);
  worker = (await targets()).find((t) => t.url === `chrome-extension://${id}/background.js`);
}
record('background.js service worker is running', Boolean(worker));

const { sessionId } = await browser.send('Target.attachToTarget', {
  targetId: worker.id, flatten: true,
});
await browser.send('Runtime.enable', {}, sessionId);
const { result: behaviour } = await browser.send('Runtime.evaluate', {
  expression: 'chrome.sidePanel.getPanelBehavior()', awaitPromise: true, returnByValue: true,
}, sessionId);
record(
  'Toolbar click is wired to open the panel',
  behaviour.value?.openPanelOnActionClick === true,
  JSON.stringify(behaviour.value),
);

/* ------------------- click the actual toolbar button -------------------- */

// Chrome's toolbar buttons do not expose an Invoke pattern, so locate the
// button through UI Automation and then click it with a real mouse event —
// which is exactly the user gesture sidePanel.open() insists on.
const CLICK = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32Click {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();

  // Windows refuses SetForegroundWindow from a process that does not already
  // own the foreground. Without attaching to the target's input queue first,
  // the call fails silently and the click lands on whatever window IS on top.
  public static bool Focus(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero) return false;
    ShowWindow(hwnd, 9); // SW_RESTORE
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

  public static void Click(int x, int y) {
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(220);
    mouse_event(0x0002, 0, 0, 0, 0);
    System.Threading.Thread.Sleep(90);
    mouse_event(0x0004, 0, 0, 0, 0);
  }
}
"@
$deadline = (Get-Date).AddSeconds(25)
while ((Get-Date) -lt $deadline) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $buttons = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants,
    (New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
      [System.Windows.Automation.ControlType]::Button)))
  foreach ($b in $buttons) {
    if ($b.Current.Name -like '*Margin*') {
      $r = $b.Current.BoundingRectangle
      if ($r.Width -gt 0 -and $r.Height -gt 0) {
        $x = [int]($r.X + $r.Width / 2)
        $y = [int]($r.Y + $r.Height / 2)
        $top = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($b)
        while ($top -ne $null -and $top.Current.NativeWindowHandle -eq 0) {
          $top = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($top)
        }
        $hwnd = if ($top -ne $null) { [IntPtr]$top.Current.NativeWindowHandle } else { [IntPtr]::Zero }
        if (-not [Win32Click]::Focus($hwnd)) {
          Write-Output "NO_FOCUS: could not bring the browser window to the front"
          exit 2
        }
        [Win32Click]::Click($x, $y)
        Write-Output ("CLICKED: " + $b.Current.Name + " at " + $x + "," + $y)
        exit 0
      }
    }
  }
  Start-Sleep -Milliseconds 700
}
Write-Output "NOT_FOUND"
exit 1
`;

const clickToolbarButton = () => {
  try {
    return execFileSync('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', CLICK],
      { encoding: 'utf8', timeout: 90000 }).trim();
  } catch (error) {
    return `FAILED: ${String(error.stdout ?? error.message).trim().slice(0, 160)}`;
  }
};

/* ---------------- did the docked side panel actually open? -------------- */

const panelUrl = `chrome-extension://${id}/src/sidepanel.html`;
await sleep(2500); // let the toolbar paint

// Driving the real desktop is inherently racy — another window can steal focus
// between locating the button and pressing it. Focus is now verified before
// each click, and the attempt is repeated a bounded number of times so a single
// stolen focus does not read as "the panel never opens".
let clickResult = 'NOT_RUN';
let opened = null;
for (let attempt = 1; attempt <= 3 && !opened; attempt += 1) {
  clickResult = clickToolbarButton();
  if (!clickResult.startsWith('CLICKED')) {
    await sleep(1200);
    continue;
  }
  for (let i = 0; i < 20 && !opened; i += 1) {
    await sleep(400);
    opened = (await targets()).find((t) => t.url === panelUrl);
  }
  if (!opened) console.log(`      attempt ${attempt}: clicked but no panel yet, retrying`);
}

record('Found and clicked the real toolbar button', clickResult.startsWith('CLICKED'), clickResult);
record(
  'The docked side panel opened',
  Boolean(opened),
  opened ? `live target: ${opened.type}` : 'no side panel target appeared',
);

/* ------------- the whole point: it stays put while you browse ------------ */

if (opened) {
  const { targetId: secondTab } = await browser.send('Target.createTarget', {
    url: 'https://example.org/',
  });
  await sleep(1500);
  await browser.send('Target.activateTarget', { targetId: secondTab });
  await sleep(1500);
  record(
    'Panel stays open after switching to another tab',
    Boolean((await targets()).find((t) => t.url === panelUrl)),
  );

  const { sessionId: tabSession } = await browser.send('Target.attachToTarget', {
    targetId: secondTab, flatten: true,
  });
  await browser.send('Page.enable', {}, tabSession);
  await browser.send('Page.navigate', { url: 'https://example.com/?navigated=1' }, tabSession);
  await sleep(2000);
  record(
    'Panel stays open after navigating that tab elsewhere',
    Boolean((await targets()).find((t) => t.url === panelUrl)),
  );
}

browser.close();
run.proc.kill();
await sleep(900);
try { rmSync(profile, { recursive: true, force: true }); } catch {}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
