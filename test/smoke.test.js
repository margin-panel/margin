import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addTask, removeTask, toggleTask } from '../src/store.js';
import { createStorage } from '../src/storage.js';
import { createView } from '../src/view.js';
import { createFakeChromeStorage } from './fake-chrome-storage.js';

/**
 * Is it on fire? Fast, shallow checks that the extension is loadable and the
 * core round-trip works. Run with `npm run smoke`.
 */

// Anchored on the project root. `import.meta.url` is not a file: URL under the
// jsdom environment, so it cannot be used to locate files on disk here.
const at = (relative) => join(process.cwd(), relative);
const manifest = JSON.parse(readFileSync(at('manifest.json'), 'utf8'));

describe('smoke', () => {
  it('the manifest is a valid MV3 extension that declares a side panel', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.side_panel.default_path).toBe('src/sidepanel.html');
    expect(manifest.permissions).toEqual(expect.arrayContaining(['sidePanel', 'storage', 'tabs']));
  });

  it('every file the manifest points at actually exists', () => {
    const referenced = [
      manifest.side_panel.default_path,
      manifest.background.service_worker,
      ...Object.values(manifest.icons),
      ...Object.values(manifest.action.default_icon),
    ];

    expect(referenced.length).toBeGreaterThan(0);
    for (const file of referenced) {
      expect(existsSync(at(file)), `${file} is missing`).toBe(true);
    }
  });

  it('the panel page loads the stylesheet and the module entry point', () => {
    const html = readFileSync(at('src/sidepanel.html'), 'utf8');

    expect(html).toContain('sidepanel.css');
    expect(html).toContain('type="module"');
    expect(existsSync(at('src/sidepanel.css'))).toBe(true);
    expect(existsSync(at('src/sidepanel.js'))).toBe(true);
  });

  it('a task can be added, completed and removed', () => {
    const added = addTask([], 'smoke task');
    expect(added).toHaveLength(1);

    const done = toggleTask(added, added[0].id);
    expect(done[0].done).toBe(true);

    expect(removeTask(done, added[0].id)).toEqual([]);
  });

  it('what is saved comes back on the next load', async () => {
    const storage = createStorage(createFakeChromeStorage());

    await storage.save(addTask([], 'persisted'));

    expect((await storage.load()).map((task) => task.text)).toEqual(['persisted']);
  });

  it('the panel renders and takes a typed task', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const host = document.getElementById('app');
    const view = createView({
      root: host,
      storage: createStorage(createFakeChromeStorage()),
      getActiveTab: async () => null,
    });

    await view.start();
    host.querySelector('[data-composer-input]').value = 'typed in the panel';
    host.querySelector('[data-composer]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );

    expect(host.querySelector('[data-task-text]').textContent).toBe('typed in the panel');
    view.destroy();
  });
});
