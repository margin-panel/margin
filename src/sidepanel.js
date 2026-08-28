import { createStorage } from './storage.js';
import { createView } from './view.js';

/**
 * Composition root — the only file that knows this is a Chrome extension.
 * Everything it wires together is plain JavaScript, which is what keeps the
 * rest of the panel testable and portable.
 */

/**
 * The tab the user is actually looking at.
 *
 * A side panel is not a tab and it survives tab switches, so `currentWindow`
 * is not dependable from here. `lastFocusedWindow` is the documented way to
 * reach the user's current tab from a context detached from one.
 */
async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab ? { title: tab.title ?? '', url: tab.url ?? '' } : null;
}

const storage = createStorage({
  area: chrome.storage.local,
  onChanged: chrome.storage.onChanged,
});

createView({ root: document.getElementById('app'), storage, getActiveTab }).start();
