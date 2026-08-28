import { existsSync } from 'node:fs';

/**
 * Locates a Chromium-based browser to run the verification scripts against.
 *
 * Hardcoding one Windows path meant these checks only ran on the machine they
 * were written on. Set MARGIN_BROWSER to override with any Chromium build.
 */
const CANDIDATES = {
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ],
};

export function findBrowser() {
  const override = process.env.MARGIN_BROWSER;
  if (override) {
    if (!existsSync(override)) {
      throw new Error(`MARGIN_BROWSER points at a file that does not exist: ${override}`);
    }
    return override;
  }

  const found = (CANDIDATES[process.platform] ?? []).find((path) => existsSync(path));
  if (!found) {
    throw new Error(
      `No Chrome or Edge found on ${process.platform}. Set MARGIN_BROWSER to the browser executable.`,
    );
  }
  return found;
}
