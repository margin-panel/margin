import { describe, it, expect } from 'vitest';
import {
  MAX_TEXT_LENGTH,
  addTask,
  clearCompleted,
  isSafeLink,
  moveTask,
  normalizeTasks,
  remainingCount,
  removeTask,
  toggleTask,
} from '../src/store.js';

/**
 * store.js holds every rule about what a task list is and how it may change.
 * It is deliberately pure: no DOM, no chrome APIs, no I/O. Everything below
 * asserts real behaviour a user would notice, not implementation shape.
 */

describe('addTask', () => {
  it('appends a task with the given text, not done, at the end of the list', () => {
    const first = addTask([], 'buy milk');
    const both = addTask(first, 'call the dentist');

    expect(both.map((task) => task.text)).toEqual(['buy milk', 'call the dentist']);
    expect(both.every((task) => task.done === false)).toBe(true);
  });

  it('gives every task a distinct id so two identically-worded tasks stay separate', () => {
    const tasks = addTask(addTask([], 'water the plants'), 'water the plants');

    expect(tasks).toHaveLength(2);
    expect(tasks[0].id).not.toBe(tasks[1].id);
  });

  it('trims surrounding whitespace off the text', () => {
    expect(addTask([], '   ship the thing \n ')[0].text).toBe('ship the thing');
  });

  it('refuses blank and whitespace-only input, returning the list untouched', () => {
    const existing = addTask([], 'real task');

    expect(addTask(existing, '')).toBe(existing);
    expect(addTask(existing, '     ')).toBe(existing);
    expect(addTask(existing, '\n\t')).toBe(existing);
    expect(addTask(existing, null)).toBe(existing);
    expect(addTask(existing, undefined)).toBe(existing);
  });

  it('caps absurdly long text so one pasted wall of text cannot wreck the column', () => {
    const wall = 'x'.repeat(MAX_TEXT_LENGTH + 250);

    expect(addTask([], wall)[0].text).toHaveLength(MAX_TEXT_LENGTH);
  });

  it('does not mutate the list it was given', () => {
    const before = addTask([], 'original');
    const snapshot = [...before];

    addTask(before, 'second');

    expect(before).toEqual(snapshot);
  });

  it('keeps an http(s) link on the task', () => {
    const [task] = addTask([], 'read this later', 'https://example.com/article');

    expect(task.link).toBe('https://example.com/article');
  });

  it('drops a link whose scheme is not http(s), rather than storing something click-dangerous', () => {
    expect(addTask([], 'sketchy', 'javascript:alert(1)')[0].link).toBeNull();
    expect(addTask([], 'sketchy', 'data:text/html,<script>alert(1)</script>')[0].link).toBeNull();
    expect(addTask([], 'sketchy', 'file:///C:/Windows/System32')[0].link).toBeNull();
  });

  it('stores no link at all when none is supplied', () => {
    expect(addTask([], 'plain task')[0].link).toBeNull();
  });
});

describe('isSafeLink', () => {
  it('accepts ordinary web addresses', () => {
    expect(isSafeLink('https://example.com')).toBe(true);
    expect(isSafeLink('http://example.com/path?q=1#frag')).toBe(true);
  });

  it('rejects every scheme that could run code or read the disk on click', () => {
    for (const hostile of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'blob:https://example.com/uuid',
      'chrome://settings',
      'vbscript:msgbox(1)',
    ]) {
      expect(isSafeLink(hostile), `${hostile} must be rejected`).toBe(false);
    }
  });

  it('rejects junk that is not a URL at all', () => {
    expect(isSafeLink('')).toBe(false);
    expect(isSafeLink('not a url')).toBe(false);
    expect(isSafeLink(null)).toBe(false);
    expect(isSafeLink(undefined)).toBe(false);
    expect(isSafeLink(42)).toBe(false);
  });
});

describe('toggleTask', () => {
  it('flips a task between done and not done', () => {
    const tasks = addTask([], 'sweep the floor');
    const id = tasks[0].id;

    const done = toggleTask(tasks, id);
    expect(done[0].done).toBe(true);

    expect(toggleTask(done, id)[0].done).toBe(false);
  });

  it('leaves the other tasks alone', () => {
    const tasks = addTask(addTask([], 'first'), 'second');

    const after = toggleTask(tasks, tasks[1].id);

    expect(after[0].done).toBe(false);
    expect(after[1].done).toBe(true);
  });

  it('returns the list untouched for an id that is not in it', () => {
    const tasks = addTask([], 'only task');

    expect(toggleTask(tasks, 'no-such-id')).toBe(tasks);
  });
});

describe('removeTask', () => {
  it('removes exactly the named task and keeps the rest in order', () => {
    const tasks = addTask(addTask(addTask([], 'a'), 'b'), 'c');

    const after = removeTask(tasks, tasks[1].id);

    expect(after.map((task) => task.text)).toEqual(['a', 'c']);
  });

  it('empties the list when the last remaining task is removed', () => {
    const tasks = addTask([], 'the only one');

    expect(removeTask(tasks, tasks[0].id)).toEqual([]);
  });

  it('returns the list untouched for an unknown id', () => {
    const tasks = addTask([], 'still here');

    expect(removeTask(tasks, 'ghost')).toBe(tasks);
  });
});

describe('moveTask', () => {
  const build = () => ['a', 'b', 'c', 'd'].reduce((list, text) => addTask(list, text), []);
  const texts = (tasks) => tasks.map((task) => task.text);

  it('moves a task down the list', () => {
    expect(texts(moveTask(build(), 0, 2))).toEqual(['b', 'c', 'a', 'd']);
  });

  it('moves a task up the list', () => {
    expect(texts(moveTask(build(), 3, 1))).toEqual(['a', 'd', 'b', 'c']);
  });

  it('moves a task to the very end', () => {
    expect(texts(moveTask(build(), 0, 3))).toEqual(['b', 'c', 'd', 'a']);
  });

  it('does nothing when the task is dropped where it already is', () => {
    const tasks = build();

    expect(moveTask(tasks, 2, 2)).toBe(tasks);
  });

  it('does nothing when either position is outside the list', () => {
    const tasks = build();

    expect(moveTask(tasks, -1, 2)).toBe(tasks);
    expect(moveTask(tasks, 0, 9)).toBe(tasks);
    expect(moveTask(tasks, 9, 0)).toBe(tasks);
  });

  it('never loses or duplicates a task', () => {
    const tasks = build();

    const after = moveTask(tasks, 1, 3);

    expect(after).toHaveLength(tasks.length);
    expect(new Set(after.map((task) => task.id)).size).toBe(tasks.length);
  });
});

describe('clearCompleted', () => {
  it('drops the done tasks and keeps the rest in order', () => {
    let tasks = ['a', 'b', 'c'].reduce((list, text) => addTask(list, text), []);
    tasks = toggleTask(tasks, tasks[1].id);

    expect(clearCompleted(tasks).map((task) => task.text)).toEqual(['a', 'c']);
  });

  it('returns the list untouched when nothing is done', () => {
    const tasks = addTask([], 'not done yet');

    expect(clearCompleted(tasks)).toBe(tasks);
  });
});

describe('remainingCount', () => {
  it('counts only the tasks that are still outstanding', () => {
    let tasks = ['a', 'b', 'c'].reduce((list, text) => addTask(list, text), []);
    tasks = toggleTask(tasks, tasks[0].id);

    expect(remainingCount(tasks)).toBe(2);
  });

  it('is zero for an empty list', () => {
    expect(remainingCount([])).toBe(0);
  });
});

describe('normalizeTasks — recovering from whatever is actually in storage', () => {
  it('passes a well-formed list through unchanged in content', () => {
    const tasks = addTask([], 'genuine task');

    expect(normalizeTasks(tasks)).toEqual(tasks);
  });

  it('returns an empty list for anything that is not an array', () => {
    for (const junk of [undefined, null, 'a string', 42, {}, true]) {
      expect(normalizeTasks(junk)).toEqual([]);
    }
  });

  it('discards entries that could never be a task', () => {
    expect(normalizeTasks([null, 'string', 7, {}, { text: 42 }])).toEqual([]);
  });

  it('repairs a task that is missing its id or done flag rather than dropping it', () => {
    const [repaired] = normalizeTasks([{ text: 'salvageable' }]);

    expect(repaired.text).toBe('salvageable');
    expect(repaired.done).toBe(false);
    expect(typeof repaired.id).toBe('string');
    expect(repaired.id.length).toBeGreaterThan(0);
  });

  it('coerces a non-boolean done flag to a real boolean', () => {
    expect(normalizeTasks([{ id: '1', text: 'x', done: 'yes' }])[0].done).toBe(true);
    expect(normalizeTasks([{ id: '2', text: 'x', done: 0 }])[0].done).toBe(false);
  });

  it('strips a dangerous link that somehow reached storage', () => {
    const stored = [{ id: '1', text: 'old data', done: false, link: 'javascript:alert(1)' }];

    expect(normalizeTasks(stored)[0].link).toBeNull();
  });

  it('keeps a legitimate link that reached storage', () => {
    const stored = [{ id: '1', text: 'old data', done: false, link: 'https://example.com' }];

    expect(normalizeTasks(stored)[0].link).toBe('https://example.com');
  });

  it('caps over-long stored text', () => {
    const stored = [{ id: '1', text: 'y'.repeat(MAX_TEXT_LENGTH + 100), done: false }];

    expect(normalizeTasks(stored)[0].text).toHaveLength(MAX_TEXT_LENGTH);
  });
});
