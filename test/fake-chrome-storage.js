/**
 * An in-memory stand-in for the slice of `chrome.storage` this extension uses.
 *
 * TEST ONLY — never shipped. It deliberately copies two real behaviours that
 * the panel has to cope with:
 *   1. `set` fires the change event for YOUR OWN write, not just other windows'.
 *   2. `get` resolves to `{}` when the key has never been written.
 */
export function createFakeChromeStorage(initial = {}) {
  const data = { ...initial };
  const listeners = new Set();
  let getError = null;
  let setError = null;

  const notify = (changes, areaName = 'local') => {
    for (const listener of [...listeners]) listener(changes, areaName);
  };

  const area = {
    async get(key) {
      if (getError) throw getError;
      return Object.hasOwn(data, key) ? { [key]: data[key] } : {};
    },
    async set(entries) {
      if (setError) throw setError;
      const changes = {};
      for (const [key, value] of Object.entries(entries)) {
        changes[key] = { oldValue: data[key], newValue: value };
        data[key] = value;
      }
      notify(changes);
    },
  };

  const onChanged = {
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
  };

  return {
    area,
    onChanged,
    /** Peek at what is actually stored, without going through the adapter. */
    read: (key) => data[key],
    /** Simulate another window writing — the same event shape Chrome sends. */
    writeFromAnotherWindow(key, value, areaName = 'local') {
      const oldValue = data[key];
      data[key] = value;
      notify({ [key]: { oldValue, newValue: value } }, areaName);
    },
    /** Simulate an unrelated key changing. */
    writeUnrelatedKey(key, value) {
      notify({ [key]: { oldValue: undefined, newValue: value } });
    },
    failNextGet: (error) => { getError = error; },
    failNextSet: (error) => { setError = error; },
    listenerCount: () => listeners.size,
  };
}
