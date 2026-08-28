/**
 * Every rule about what a task list is and how it may change.
 *
 * Deliberately pure — no DOM, no chrome APIs, no I/O — so the rules can be
 * tested directly and reused by a future Safari shell that has no `chrome.*`.
 * Each function returns a NEW list, or the SAME list when the change is a no-op.
 */

/** Long enough for a real note, short enough that one paste can't wreck the column. */
export const MAX_TEXT_LENGTH = 500;

/** The only URL schemes we will ever turn into a clickable link. */
const SAFE_PROTOCOLS = new Set(['http:', 'https:']);

/**
 * Is this something we are willing to render as a clickable link?
 *
 * Captured links come from whatever page the user was on, so this is a trust
 * boundary: `javascript:`, `data:`, `blob:`, `file:` and friends are all
 * click-to-run-something and are refused.
 */
export function isSafeLink(url) {
  if (typeof url !== 'string' || url === '') return false;
  try {
    return SAFE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

function cleanText(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed.slice(0, MAX_TEXT_LENGTH);
}

function newId() {
  return crypto.randomUUID();
}

/** Append a task. Blank or non-string text is refused and the list comes back untouched. */
export function addTask(tasks, text, link = null) {
  const cleaned = cleanText(text);
  if (cleaned === null) return tasks;

  return [
    ...tasks,
    { id: newId(), text: cleaned, done: false, link: isSafeLink(link) ? link : null },
  ];
}

/** Flip one task between done and not done. Unknown id is a no-op. */
export function toggleTask(tasks, id) {
  if (!tasks.some((task) => task.id === id)) return tasks;

  return tasks.map((task) => (task.id === id ? { ...task, done: !task.done } : task));
}

/** Drop one task. Unknown id is a no-op. */
export function removeTask(tasks, id) {
  if (!tasks.some((task) => task.id === id)) return tasks;

  return tasks.filter((task) => task.id !== id);
}

/** Move the task at `from` so it sits at `to`. Out-of-range or same-place is a no-op. */
export function moveTask(tasks, from, to) {
  const inRange = (index) => Number.isInteger(index) && index >= 0 && index < tasks.length;
  if (!inRange(from) || !inRange(to) || from === to) return tasks;

  const reordered = [...tasks];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);
  return reordered;
}

/** Drop every completed task. A list with nothing done comes back untouched. */
export function clearCompleted(tasks) {
  if (!tasks.some((task) => task.done)) return tasks;

  return tasks.filter((task) => !task.done);
}

/** How many tasks are still outstanding. */
export function remainingCount(tasks) {
  return tasks.reduce((count, task) => (task.done ? count : count + 1), 0);
}

/**
 * Turn whatever was actually in storage into a task list we can trust.
 *
 * Storage is not guaranteed to hold what we last wrote — an older build, a
 * partial write, or a hand-edited value all end up here. Anything unsalvageable
 * is dropped and anything repairable is repaired, so a bad value can never
 * leave the panel broken with no way back.
 */
export function normalizeTasks(value) {
  if (!Array.isArray(value)) return [];

  return value.reduce((tasks, entry) => {
    if (entry === null || typeof entry !== 'object') return tasks;

    const text = cleanText(entry.text);
    if (text === null) return tasks;

    tasks.push({
      id: typeof entry.id === 'string' && entry.id !== '' ? entry.id : newId(),
      text,
      done: Boolean(entry.done),
      link: isSafeLink(entry.link) ? entry.link : null,
    });
    return tasks;
  }, []);
}
