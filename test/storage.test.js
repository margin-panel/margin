import { describe, it, expect, vi } from 'vitest';
import { STORAGE_KEY, createStorage } from '../src/storage.js';
import { createFakeChromeStorage } from './fake-chrome-storage.js';

const buildStorage = (initial) => {
  const fake = createFakeChromeStorage(initial);
  return { fake, storage: createStorage(fake) };
};

describe('load', () => {
  it('starts from an empty list on a fresh install', async () => {
    const { storage } = buildStorage();

    await expect(storage.load()).resolves.toEqual([]);
  });

  it('returns what was stored', async () => {
    const stored = [{ id: '1', text: 'buy milk', done: false, link: null }];
    const { storage } = buildStorage({ [STORAGE_KEY]: stored });

    await expect(storage.load()).resolves.toEqual(stored);
  });

  it('recovers to an empty list when the stored value is corrupt, instead of breaking the panel', async () => {
    const { storage } = buildStorage({ [STORAGE_KEY]: 'this is not a task list' });

    await expect(storage.load()).resolves.toEqual([]);
  });

  it('repairs partially-broken stored tasks rather than throwing them all away', async () => {
    const { storage } = buildStorage({
      [STORAGE_KEY]: [{ text: 'no id, no done flag' }, null, { text: 42 }],
    });

    const tasks = await storage.load();

    expect(tasks).toHaveLength(1);
    expect(tasks[0].text).toBe('no id, no done flag');
    expect(tasks[0].done).toBe(false);
  });

  it('strips a dangerous link found in storage', async () => {
    const { storage } = buildStorage({
      [STORAGE_KEY]: [{ id: '1', text: 'old', done: false, link: 'javascript:alert(1)' }],
    });

    expect((await storage.load())[0].link).toBeNull();
  });

  it('surfaces a genuine storage failure instead of pretending the list is empty', async () => {
    const { fake, storage } = buildStorage();
    fake.failNextGet(new Error('storage unavailable'));

    await expect(storage.load()).rejects.toThrow('storage unavailable');
  });
});

describe('save', () => {
  it('writes the task list under the extension key', async () => {
    const { fake, storage } = buildStorage();
    const tasks = [{ id: '1', text: 'ship it', done: false, link: null }];

    await storage.save(tasks);

    expect(fake.read(STORAGE_KEY)).toEqual(tasks);
  });

  it('surfaces a failed write so the caller can tell the user, rather than losing it silently', async () => {
    const { fake, storage } = buildStorage();
    fake.failNextSet(new Error('quota exceeded'));

    await expect(storage.save([])).rejects.toThrow('quota exceeded');
  });
});

describe('subscribe — keeping two open panels in step', () => {
  it('reports tasks written by another window', async () => {
    const { fake, storage } = buildStorage();
    const seen = vi.fn();
    storage.subscribe(seen);

    fake.writeFromAnotherWindow(STORAGE_KEY, [
      { id: '9', text: 'added elsewhere', done: false, link: null },
    ]);

    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0][0]).toEqual([
      { id: '9', text: 'added elsewhere', done: false, link: null },
    ]);
  });

  it('normalizes what the other window wrote, so one bad panel cannot poison this one', async () => {
    const { fake, storage } = buildStorage();
    const seen = vi.fn();
    storage.subscribe(seen);

    fake.writeFromAnotherWindow(STORAGE_KEY, 'garbage');

    expect(seen).toHaveBeenCalledWith([]);
  });

  it('ignores changes to keys that are not ours', async () => {
    const { fake, storage } = buildStorage();
    const seen = vi.fn();
    storage.subscribe(seen);

    fake.writeUnrelatedKey('someone.elses.key', ['whatever']);

    expect(seen).not.toHaveBeenCalled();
  });

  it('ignores changes in a different storage area', async () => {
    const { fake, storage } = buildStorage();
    const seen = vi.fn();
    storage.subscribe(seen);

    fake.writeFromAnotherWindow(STORAGE_KEY, [], 'sync');

    expect(seen).not.toHaveBeenCalled();
  });

  it('stops reporting once unsubscribed', async () => {
    const { fake, storage } = buildStorage();
    const seen = vi.fn();

    const unsubscribe = storage.subscribe(seen);
    unsubscribe();
    fake.writeFromAnotherWindow(STORAGE_KEY, []);

    expect(seen).not.toHaveBeenCalled();
    expect(fake.listenerCount()).toBe(0);
  });
});
