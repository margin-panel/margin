import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createStorage, STORAGE_KEY } from '../src/storage.js';
import { createView } from '../src/view.js';
import { createFakeChromeStorage } from './fake-chrome-storage.js';

/**
 * Integration tests for the panel itself: real DOM, real store rules, real
 * storage adapter, with only `chrome.storage` and the active-tab lookup faked.
 */

let root;
let fake;
let storage;
let view;

const setup = async ({ initial, getActiveTab } = {}) => {
  fake = createFakeChromeStorage(initial ? { [STORAGE_KEY]: initial } : undefined);
  storage = createStorage(fake);
  view = createView({
    root,
    storage,
    getActiveTab: getActiveTab ?? (async () => null),
  });
  await view.start();
};

const rows = () => [...root.querySelectorAll('[data-task-id]')];
const rowTexts = () => rows().map((row) => row.querySelector('[data-task-text]').textContent);
const input = () => root.querySelector('[data-composer-input]');
const form = () => root.querySelector('[data-composer]');
const errorBox = () => root.querySelector('[data-error]');

const type = (text) => {
  input().value = text;
  form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
};

const addTasks = async (...texts) => {
  for (const text of texts) {
    type(text);
    await vi.waitFor(() => expect(rowTexts()).toContain(text));
  }
};

beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.append(root);
});

describe('first run', () => {
  it('shows the empty state and no tasks', async () => {
    await setup();

    expect(rows()).toHaveLength(0);
    expect(root.querySelector('[data-empty]').hidden).toBe(false);
  });

  it('renders tasks that were already stored', async () => {
    await setup({ initial: [{ id: '1', text: 'left over from yesterday', done: false, link: null }] });

    expect(rowTexts()).toEqual(['left over from yesterday']);
    expect(root.querySelector('[data-empty]').hidden).toBe(true);
  });

  it('tells the user when the stored list could not be read at all', async () => {
    fake = createFakeChromeStorage();
    fake.failNextGet(new Error('storage unavailable'));
    view = createView({ root, storage: createStorage(fake), getActiveTab: async () => null });

    await view.start();

    expect(errorBox().hidden).toBe(false);
    expect(errorBox().textContent).toMatch(/could not|couldn't/i);
  });
});

describe('adding a task', () => {
  it('adds what was typed and clears the box ready for the next one', async () => {
    await setup();

    await addTasks('buy stamps');

    expect(rowTexts()).toEqual(['buy stamps']);
    expect(input().value).toBe('');
  });

  it('persists it, so it is still there next time the panel opens', async () => {
    await setup();

    await addTasks('feed the cat');

    await vi.waitFor(() => {
      expect(fake.read(STORAGE_KEY).map((task) => task.text)).toEqual(['feed the cat']);
    });
  });

  it('ignores an empty submit rather than adding a blank row', async () => {
    await setup();

    type('   ');

    expect(rows()).toHaveLength(0);
  });

  it('keeps new tasks in the order they were added', async () => {
    await setup();

    await addTasks('first', 'second', 'third');

    expect(rowTexts()).toEqual(['first', 'second', 'third']);
  });
});

describe('security — task text is never treated as markup', () => {
  it('shows a script-shaped task as literal text and creates no element from it', async () => {
    await setup();
    const hostile = '<img src=x onerror="window.__pwned = true">';

    await addTasks(hostile);

    expect(rowTexts()).toEqual([hostile]);
    expect(root.querySelector('img')).toBeNull();
    expect(window.__pwned).toBeUndefined();
  });

  it('shows a hostile page title captured from a website as literal text', async () => {
    await setup({
      getActiveTab: async () => ({
        title: '<script>window.__pwnedByTitle = true</script>',
        url: 'https://evil.example.com/',
      }),
    });

    root.querySelector('[data-capture]').click();
    await vi.waitFor(() => expect(rows()).toHaveLength(1));

    expect(rowTexts()[0]).toBe('<script>window.__pwnedByTitle = true</script>');
    expect(root.querySelector('script')).toBeNull();
    expect(window.__pwnedByTitle).toBeUndefined();
  });

  it('renders a real web address as a link that cannot leak the referrer', async () => {
    await setup({ initial: [{ id: '1', text: 'read later', done: false, link: 'https://example.com/a' }] });

    const link = root.querySelector('[data-task-text]');

    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('https://example.com/a');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
  });

  it('refuses to render a dangerous scheme as a clickable link', async () => {
    await setup({
      initial: [{ id: '1', text: 'do not click me', done: false, link: 'javascript:alert(1)' }],
    });

    expect(root.querySelector('a')).toBeNull();
    expect(rowTexts()).toEqual(['do not click me']);
  });
});

describe('completing, deleting and counting', () => {
  it('marks a task done and says so on the row', async () => {
    await setup();
    await addTasks('sweep up');

    rows()[0].querySelector('[data-task-check]').click();

    await vi.waitFor(() => {
      expect(rows()[0].querySelector('[data-task-check]').checked).toBe(true);
    });
  });

  it('persists a completion', async () => {
    await setup();
    await addTasks('sweep up');

    rows()[0].querySelector('[data-task-check]').click();

    await vi.waitFor(() => expect(fake.read(STORAGE_KEY)[0].done).toBe(true));
  });

  it('deletes a task and persists the deletion', async () => {
    await setup();
    await addTasks('keep', 'remove');

    rows()[1].querySelector('[data-task-delete]').click();

    await vi.waitFor(() => expect(rowTexts()).toEqual(['keep']));
    await vi.waitFor(() => expect(fake.read(STORAGE_KEY).map((t) => t.text)).toEqual(['keep']));
  });

  it('returns to the empty state when the last task goes', async () => {
    await setup();
    await addTasks('the only one');

    rows()[0].querySelector('[data-task-delete]').click();

    await vi.waitFor(() => expect(root.querySelector('[data-empty]').hidden).toBe(false));
  });

  it('counts only what is still outstanding', async () => {
    await setup();
    await addTasks('a', 'b', 'c');

    expect(root.querySelector('[data-count]').textContent).toMatch(/3/);

    rows()[0].querySelector('[data-task-check]').click();

    await vi.waitFor(() => expect(root.querySelector('[data-count]').textContent).toMatch(/2/));
  });

  it('clears the completed tasks on request', async () => {
    await setup();
    await addTasks('done one', 'still open');
    rows()[0].querySelector('[data-task-check]').click();
    await vi.waitFor(() => expect(fake.read(STORAGE_KEY)[0].done).toBe(true));

    root.querySelector('[data-clear]').click();

    await vi.waitFor(() => expect(rowTexts()).toEqual(['still open']));
  });
});

describe('reordering by keyboard', () => {
  const press = (row, key) =>
    row.dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, bubbles: true }));

  it('moves a task down with Alt+ArrowDown', async () => {
    await setup();
    await addTasks('a', 'b', 'c');

    press(rows()[0], 'ArrowDown');

    await vi.waitFor(() => expect(rowTexts()).toEqual(['b', 'a', 'c']));
  });

  it('moves a task up with Alt+ArrowUp', async () => {
    await setup();
    await addTasks('a', 'b', 'c');

    press(rows()[2], 'ArrowUp');

    await vi.waitFor(() => expect(rowTexts()).toEqual(['a', 'c', 'b']));
  });

  it('does nothing at the ends of the list', async () => {
    await setup();
    await addTasks('a', 'b');

    press(rows()[0], 'ArrowUp');
    press(rows()[1], 'ArrowDown');

    expect(rowTexts()).toEqual(['a', 'b']);
  });

  it('persists the new order', async () => {
    await setup();
    await addTasks('a', 'b');

    press(rows()[0], 'ArrowDown');

    await vi.waitFor(() => expect(fake.read(STORAGE_KEY).map((t) => t.text)).toEqual(['b', 'a']));
  });

  it('keeps focus on the task that moved, so it can be moved again', async () => {
    await setup();
    await addTasks('a', 'b', 'c');

    press(rows()[0], 'ArrowDown');

    await vi.waitFor(() => expect(rowTexts()).toEqual(['b', 'a', 'c']));
    expect(document.activeElement.getAttribute('data-task-id')).toBe(rows()[1].getAttribute('data-task-id'));
  });

  it('leaves an unmodified arrow key alone, so normal scrolling still works', async () => {
    await setup();
    await addTasks('a', 'b');

    rows()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expect(rowTexts()).toEqual(['a', 'b']);
  });
});

describe('reordering by drag', () => {
  const drag = (from, to) => {
    from.dispatchEvent(new Event('dragstart', { bubbles: true }));
    to.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    to.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    from.dispatchEvent(new Event('dragend', { bubbles: true }));
  };

  it('drops a task onto a later position', async () => {
    await setup();
    await addTasks('a', 'b', 'c');

    drag(rows()[0], rows()[2]);

    await vi.waitFor(() => expect(rowTexts()).toEqual(['b', 'c', 'a']));
  });

  it('drops a task onto an earlier position', async () => {
    await setup();
    await addTasks('a', 'b', 'c');

    drag(rows()[2], rows()[0]);

    await vi.waitFor(() => expect(rowTexts()).toEqual(['c', 'a', 'b']));
  });

  it('does nothing when a task is dropped on itself', async () => {
    await setup();
    await addTasks('a', 'b');

    drag(rows()[0], rows()[0]);

    expect(rowTexts()).toEqual(['a', 'b']);
  });

  it('persists the dragged order', async () => {
    await setup();
    await addTasks('a', 'b');

    drag(rows()[1], rows()[0]);

    await vi.waitFor(() => expect(fake.read(STORAGE_KEY).map((t) => t.text)).toEqual(['b', 'a']));
  });
});

describe('capturing the page you are on', () => {
  it('adds the page title as a task that links back to the page', async () => {
    await setup({
      getActiveTab: async () => ({ title: 'A Very Good Article', url: 'https://example.com/good' }),
    });

    root.querySelector('[data-capture]').click();

    await vi.waitFor(() => expect(rowTexts()).toEqual(['A Very Good Article']));
    const link = root.querySelector('[data-task-text]');
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('https://example.com/good');
  });

  it('falls back to the address when the page has no title', async () => {
    await setup({ getActiveTab: async () => ({ title: '', url: 'https://example.com/untitled' }) });

    root.querySelector('[data-capture]').click();

    await vi.waitFor(() => expect(rowTexts()).toEqual(['https://example.com/untitled']));
  });

  it('still records a browser page that cannot be linked, as plain text', async () => {
    await setup({ getActiveTab: async () => ({ title: 'Settings', url: 'chrome://settings' }) });

    root.querySelector('[data-capture]').click();

    await vi.waitFor(() => expect(rowTexts()).toEqual(['Settings']));
    expect(root.querySelector('a')).toBeNull();
  });

  it('says so when there is no page it can read', async () => {
    await setup({ getActiveTab: async () => null });

    root.querySelector('[data-capture]').click();

    await vi.waitFor(() => expect(errorBox().hidden).toBe(false));
    expect(rows()).toHaveLength(0);
  });
});

describe('two panels open at once', () => {
  it('picks up a task added in another window', async () => {
    await setup();

    fake.writeFromAnotherWindow(STORAGE_KEY, [
      { id: 'x', text: 'added in the other window', done: false, link: null },
    ]);

    await vi.waitFor(() => expect(rowTexts()).toEqual(['added in the other window']));
  });

  it('picks up a deletion made in another window', async () => {
    await setup({ initial: [{ id: 'x', text: 'doomed', done: false, link: null }] });

    fake.writeFromAnotherWindow(STORAGE_KEY, []);

    await vi.waitFor(() => expect(rows()).toHaveLength(0));
  });

  it('does not redraw the list in response to its own save', async () => {
    await setup();
    await addTasks('mine');
    const rowBefore = rows()[0];

    fake.writeFromAnotherWindow(STORAGE_KEY, [{ ...fake.read(STORAGE_KEY)[0] }]);

    expect(rows()[0]).toBe(rowBefore);
  });

  it('stops listening once the panel is torn down', async () => {
    await setup();

    view.destroy();

    expect(fake.listenerCount()).toBe(0);
  });
});

describe('when saving fails', () => {
  it('tells the user instead of pretending the change stuck', async () => {
    await setup();
    fake.failNextSet(new Error('quota exceeded'));

    type('this will not save');

    await vi.waitFor(() => expect(errorBox().hidden).toBe(false));
    expect(errorBox().textContent).toMatch(/save/i);
  });

  it('clears the warning once a later save works', async () => {
    await setup();
    fake.failNextSet(new Error('quota exceeded'));
    type('fails');
    await vi.waitFor(() => expect(errorBox().hidden).toBe(false));

    fake.failNextSet(null);
    type('works');

    await vi.waitFor(() => expect(errorBox().hidden).toBe(true));
  });
});
