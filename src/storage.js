import { normalizeTasks } from './store.js';

/** Namespaced so we never collide with anything else in the extension's storage. */
export const STORAGE_KEY = 'margin.tasks';

/**
 * The panel's persistence seam.
 *
 * Takes the pieces of `chrome.storage` it needs rather than reaching for the
 * global, so the panel can be tested against an in-memory twin and a future
 * Safari shell can hand it a different implementation.
 *
 * Two deliberate splits:
 *   - a genuine I/O failure REJECTS, so the panel can tell the user;
 *   - a corrupt stored VALUE is repaired to a usable list, so bad data can
 *     never leave the panel dead with no way back.
 */
export function createStorage({ area, onChanged, areaName = 'local' }) {
  return {
    async load() {
      const result = await area.get(STORAGE_KEY);
      return normalizeTasks(result?.[STORAGE_KEY]);
    },

    async save(tasks) {
      await area.set({ [STORAGE_KEY]: tasks });
    },

    /**
     * Watch for the list changing anywhere else — a second window, another
     * profile session — and report the new list. Returns an unsubscribe.
     */
    subscribe(listener) {
      const handler = (changes, changedArea) => {
        if (changedArea !== areaName) return;
        if (!Object.hasOwn(changes, STORAGE_KEY)) return;
        listener(normalizeTasks(changes[STORAGE_KEY].newValue));
      };

      onChanged.addListener(handler);
      return () => onChanged.removeListener(handler);
    },
  };
}
