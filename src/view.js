import {
  addTask,
  clearCompleted,
  moveTask,
  remainingCount,
  removeTask,
  toggleTask,
} from './store.js';

/** Every list interaction starts by finding which row the event landed in. */
const TASK_ROW = '[data-task-id]';

const MESSAGES = {
  loadFailed: "Couldn't read your saved tasks. They may still be there — try reopening the panel.",
  saveFailed: "Couldn't save that change. It may not stick.",
  noPage: "There's no page here to add.",
};

/**
 * The panel shell. Static markup with no user data in it, so a template string
 * is both safe and far easier to read than three dozen createElement calls.
 * Anything carrying task text is built element-by-element in `renderTask`,
 * where `textContent` keeps it strictly text.
 */
const SHELL = `
  <header class="panel__head">
    <h1 class="panel__brand">Margin</h1>
    <p class="panel__count" data-count></p>
  </header>

  <form class="composer" data-composer>
    <input class="composer__input" data-composer-input type="text"
           placeholder="What needs doing?" autocomplete="off" aria-label="New task">
    <button class="composer__submit" type="submit" title="Add task (Enter)">Add</button>
  </form>

  <button class="capture" type="button" data-capture
          title="Save the page you're on as a task">Add this page</button>

  <p class="error" data-error role="alert" hidden></p>

  <ul class="tasks" data-list aria-label="Tasks"></ul>

  <p class="empty" data-empty>
    Nothing here yet. Jot down the first thing on your mind — it will still be
    here as you browse.
  </p>

  <footer class="panel__foot">
    <button class="clear" type="button" data-clear hidden>Clear completed</button>
    <p class="hint">Drag to reorder, or Alt + &uarr;&darr;</p>
  </footer>
`;

/**
 * Builds and drives the to-do column.
 *
 * Takes its storage and its active-tab lookup injected, so the panel can be
 * exercised in a plain DOM with no browser extension around it.
 */
export function createView({ root, storage, getActiveTab }) {
  root.classList.add('panel');
  root.innerHTML = SHELL;

  const el = {
    count: root.querySelector('[data-count]'),
    form: root.querySelector('[data-composer]'),
    input: root.querySelector('[data-composer-input]'),
    capture: root.querySelector('[data-capture]'),
    error: root.querySelector('[data-error]'),
    list: root.querySelector('[data-list]'),
    empty: root.querySelector('[data-empty]'),
    clear: root.querySelector('[data-clear]'),
  };

  let tasks = [];
  let unsubscribe = null;
  let draggingId = null;
  let refocusId = null;

  const showError = (message) => {
    el.error.textContent = message;
    el.error.hidden = false;
  };
  const hideError = () => {
    el.error.hidden = true;
  };

  const indexOf = (id) => tasks.findIndex((task) => task.id === id);
  const rowFor = (id) => [...el.list.children].find((row) => row.dataset.taskId === id);

  function renderTask(task) {
    const row = document.createElement('li');
    row.className = task.done ? 'task task--done' : 'task';
    row.dataset.taskId = task.id;
    row.draggable = true;
    row.tabIndex = 0;

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'task__check';
    check.checked = task.done;
    check.dataset.taskCheck = '';
    check.setAttribute('aria-label', task.text);

    // Task text is never markup. A captured page title comes from whatever
    // site the user was on, so it is untrusted input by definition.
    const label = document.createElement(task.link ? 'a' : 'span');
    label.className = 'task__text';
    label.dataset.taskText = '';
    label.textContent = task.text;
    if (task.link) {
      label.href = task.link;
      label.target = '_blank';
      label.rel = 'noopener noreferrer';
      label.title = task.link;
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'task__delete';
    remove.dataset.taskDelete = '';
    remove.title = 'Delete';
    remove.setAttribute('aria-label', `Delete task: ${task.text}`);
    remove.textContent = '×';

    row.append(check, label, remove);
    return row;
  }

  function render() {
    el.list.replaceChildren(...tasks.map(renderTask));
    el.empty.hidden = tasks.length > 0;
    el.count.textContent = `${remainingCount(tasks)} left`;
    el.clear.hidden = !tasks.some((task) => task.done);

    if (refocusId) {
      rowFor(refocusId)?.focus();
      refocusId = null;
    }
  }

  /** Apply a change: show it immediately, then persist — and own up if that fails. */
  async function commit(next) {
    if (next === tasks) return;

    tasks = next;
    render();

    try {
      await storage.save(tasks);
      hideError();
    } catch {
      showError(MESSAGES.saveFailed);
    }
  }

  el.form.addEventListener('submit', (event) => {
    event.preventDefault();
    const next = addTask(tasks, el.input.value);
    if (next === tasks) return;

    el.input.value = '';
    commit(next);
  });

  el.capture.addEventListener('click', async () => {
    const tab = await Promise.resolve()
      .then(getActiveTab)
      .catch(() => null);

    if (!tab || (!tab.title?.trim() && !tab.url)) {
      showError(MESSAGES.noPage);
      return;
    }

    commit(addTask(tasks, tab.title?.trim() ? tab.title : tab.url, tab.url));
  });

  el.clear.addEventListener('click', () => commit(clearCompleted(tasks)));

  el.list.addEventListener('click', (event) => {
    const row = event.target.closest(TASK_ROW);
    if (!row) return;

    if (event.target.closest('[data-task-delete]')) {
      commit(removeTask(tasks, row.dataset.taskId));
    } else if (event.target.closest('[data-task-check]')) {
      commit(toggleTask(tasks, row.dataset.taskId));
    }
  });

  el.list.addEventListener('keydown', (event) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;

    const row = event.target.closest(TASK_ROW);
    if (!row) return;

    const from = indexOf(row.dataset.taskId);
    const next = moveTask(tasks, from, event.key === 'ArrowUp' ? from - 1 : from + 1);
    if (next === tasks) return;

    event.preventDefault();
    refocusId = row.dataset.taskId;
    commit(next);
  });

  el.list.addEventListener('dragstart', (event) => {
    const row = event.target.closest(TASK_ROW);
    if (!row) return;

    draggingId = row.dataset.taskId;
    row.classList.add('task--dragging');
    event.dataTransfer?.setData('text/plain', draggingId);
  });

  el.list.addEventListener('dragover', (event) => {
    if (draggingId) event.preventDefault();
  });

  el.list.addEventListener('drop', (event) => {
    const row = event.target.closest(TASK_ROW);
    if (!row || !draggingId) return;

    event.preventDefault();
    const next = moveTask(tasks, indexOf(draggingId), indexOf(row.dataset.taskId));
    draggingId = null;
    commit(next);
  });

  el.list.addEventListener('dragend', () => {
    draggingId = null;
    el.list.querySelector('.task--dragging')?.classList.remove('task--dragging');
  });

  function onChangedElsewhere(incoming) {
    // Our own save echoes back through the same event. Redrawing then would
    // throw away focus and selection for no reason.
    if (JSON.stringify(incoming) === JSON.stringify(tasks)) return;

    tasks = incoming;
    render();
  }

  return {
    async start() {
      try {
        tasks = await storage.load();
        hideError();
      } catch {
        tasks = [];
        showError(MESSAGES.loadFailed);
      }

      unsubscribe = storage.subscribe(onChangedElsewhere);
      render();
    },

    destroy() {
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}
