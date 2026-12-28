import {
  addTask,
  archiveTask,
  bulkUpdateTasks,
  deleteTask,
  duplicateTask,
  getState,
  loadSampleWorkspace,
  restoreTask,
  toggleTaskComplete,
  updateTask,
} from './state.js';
import { navigateTo } from './router.js';
import { createQuickCaptureBar } from './nlp.js';
import {
  addDaysISO,
  el,
  formatDisplayDate,
  generateId,
  icon,
  isTaskOverdue,
  priorityLabel,
  priorityWeight,
  recurrenceLabel,
  refreshIcons,
  showConfirmDialog,
  showToast,
  statusLabel,
  toISODate,
} from './utils.js';

const filterState = {
  search: '',
  status: 'active', // all | active | todo | in_progress | completed
  priority: 'all',
  projectId: 'all',
  sortBy: 'dueDate', // dueDate | priority | createdAt | title
  upcomingRange: '7', // 7 | 30 | all
};

const selectedTaskIds = new Set();

export function openTaskModal(existingTask = null, defaults = {}) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;
  modalRoot.innerHTML = '';

  const state = getState();
  const isEdit = Boolean(existingTask);
  const task = existingTask || {
    title: defaults.title || '',
    description: defaults.description || '',
    priority: defaults.priority || 'medium',
    status: defaults.status || 'todo',
    category: defaults.category || 'General',
    projectId: defaults.projectId || '',
    goalId: defaults.goalId || '',
    dueDate: defaults.dueDate || '',
    dueTime: defaults.dueTime || '',
    tags: defaults.tags || [],
    estimatedMinutes: defaults.estimatedMinutes || 0,
    actualMinutes: defaults.actualMinutes || 0,
    recurrence: defaults.recurrence || 'none',
    recurrenceInterval: defaults.recurrenceInterval || 1,
    recurrenceEndDate: defaults.recurrenceEndDate || '',
    subtasks: defaults.subtasks ? [...defaults.subtasks] : [],
  };

  let subtasksDraft = Array.isArray(task.subtasks)
    ? task.subtasks.map((s) => ({ ...s }))
    : [];

  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKeyDown);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  };

  const titleInput = el('input', {
    type: 'text',
    id: 'task-title-input',
    className: 'form-input',
    value: task.title,
    placeholder: 'e.g., Finalize quarterly roadmap presentation',
    required: true,
    maxLength: 240,
  });
  const titleErr = el('span', { className: 'form-error', hidden: true });

  const descInput = el('textarea', {
    id: 'task-desc-input',
    className: 'form-textarea',
    placeholder: 'Add context, acceptance criteria, or links...',
  });
  descInput.value = task.description || '';

  const prioritySelect = el('select', { id: 'task-priority-input', className: 'form-select' }, [
    el('option', { value: 'low', textContent: 'Low', selected: task.priority === 'low' }),
    el('option', { value: 'medium', textContent: 'Medium', selected: task.priority === 'medium' }),
    el('option', { value: 'high', textContent: 'High', selected: task.priority === 'high' }),
    el('option', { value: 'urgent', textContent: 'Urgent', selected: task.priority === 'urgent' }),
  ]);

  const statusSelect = el('select', { id: 'task-status-input', className: 'form-select' }, [
    el('option', { value: 'todo', textContent: 'To Do', selected: task.status === 'todo' }),
    el('option', { value: 'in_progress', textContent: 'In Progress', selected: task.status === 'in_progress' }),
    el('option', { value: 'completed', textContent: 'Completed', selected: task.status === 'completed' }),
    ...(isEdit
      ? [el('option', { value: 'archived', textContent: 'Archived', selected: task.status === 'archived' })]
      : []),
  ]);

  const categoryInput = el('input', {
    type: 'text',
    id: 'task-category-input',
    className: 'form-input',
    value: task.category || 'General',
    placeholder: 'e.g., Engineering, Study, Personal',
  });

  const projectSelect = el('select', { id: 'task-project-input', className: 'form-select' }, [
    el('option', { value: '', textContent: 'No Project' }),
    ...state.projects.map((p) =>
      el('option', { value: p.id, textContent: p.name, selected: task.projectId === p.id })
    ),
  ]);

  const goalSelect = el('select', { id: 'task-goal-input', className: 'form-select' }, [
    el('option', { value: '', textContent: 'No Linked Goal' }),
    ...state.goals.map((g) =>
      el('option', { value: g.id, textContent: g.title, selected: task.goalId === g.id })
    ),
  ]);

  const dueDateInput = el('input', {
    type: 'date',
    id: 'task-due-date-input',
    className: 'form-input',
    value: task.dueDate || '',
  });

  const dueTimeInput = el('input', {
    type: 'time',
    id: 'task-due-time-input',
    className: 'form-input',
    value: task.dueTime || '',
  });

  const tagsInput = el('input', {
    type: 'text',
    id: 'task-tags-input',
    className: 'form-input',
    value: (task.tags || []).join(', '),
    placeholder: 'Comma-separated tags (e.g., release, design)',
  });

  const estInput = el('input', {
    type: 'number',
    id: 'task-est-input',
    className: 'form-input',
    min: '0',
    max: '2400',
    value: String(task.estimatedMinutes || ''),
    placeholder: 'Minutes (e.g., 45)',
  });

  const actualInput = el('input', {
    type: 'number',
    id: 'task-actual-input',
    className: 'form-input',
    min: '0',
    max: '2400',
    value: String(task.actualMinutes || ''),
    placeholder: 'Minutes logged',
  });

  const recurrenceSelect = el('select', { id: 'task-recurrence-input', className: 'form-select' }, [
    el('option', { value: 'none', textContent: 'Does not repeat', selected: !task.recurrence || task.recurrence === 'none' }),
    el('option', { value: 'daily', textContent: 'Daily', selected: task.recurrence === 'daily' }),
    el('option', { value: 'weekdays', textContent: 'Every Weekday (Mon–Fri)', selected: task.recurrence === 'weekdays' }),
    el('option', { value: 'weekly', textContent: 'Weekly', selected: task.recurrence === 'weekly' }),
    el('option', { value: 'monthly', textContent: 'Monthly', selected: task.recurrence === 'monthly' }),
    el('option', { value: 'custom_days', textContent: 'Custom Interval (Days)', selected: task.recurrence === 'custom_days' }),
  ]);

  const recurrenceIntervalInput = el('input', {
    type: 'number',
    id: 'task-recurrence-interval',
    className: 'form-input',
    min: '1',
    max: '365',
    value: String(task.recurrenceInterval || 1),
  });

  const recurrenceEndInput = el('input', {
    type: 'date',
    id: 'task-recurrence-end',
    className: 'form-input',
    value: task.recurrenceEndDate || '',
  });

  const recurrenceIntervalField = el('div', { className: 'form-field' }, [
    el('label', { className: 'form-label', htmlFor: 'task-recurrence-interval', textContent: 'Repeat Every (interval)' }),
    recurrenceIntervalInput,
  ]);
  const recurrenceEndField = el('div', { className: 'form-field' }, [
    el('label', { className: 'form-label', htmlFor: 'task-recurrence-end', textContent: 'Repeat Until (optional)' }),
    recurrenceEndInput,
  ]);

  const syncRecurrenceVisibility = () => {
    const val = recurrenceSelect.value;
    const isRepeat = val !== 'none';
    recurrenceIntervalField.hidden = !isRepeat || val === 'weekdays';
    recurrenceEndField.hidden = !isRepeat;
    if (isRepeat && !dueDateInput.value) {
      dueDateInput.value = toISODate();
    }
  };
  recurrenceSelect.addEventListener('change', syncRecurrenceVisibility);
  syncRecurrenceVisibility();

  const subtasksListEl = el('div');
  const newSubtaskInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'Add a subtask step...',
  });

  const renderSubtaskDrafts = () => {
    subtasksListEl.innerHTML = '';
    subtasksDraft.forEach((sub, idx) => {
      const row = el('div', { className: 'subtask-editor-row' }, [
        el('input', {
          type: 'checkbox',
          checked: sub.completed,
          ariaLabel: `Toggle subtask ${sub.title}`,
          onChange: (e) => {
            subtasksDraft[idx].completed = e.target.checked;
          },
        }),
        el('input', {
          type: 'text',
          className: 'form-input',
          value: sub.title,
          onInput: (e) => {
            subtasksDraft[idx].title = e.target.value;
          },
        }),
        el(
          'button',
          {
            type: 'button',
            className: 'row-action-btn danger',
            ariaLabel: 'Remove subtask',
            onClick: () => {
              subtasksDraft.splice(idx, 1);
              renderSubtaskDrafts();
            },
          },
          [icon('trash-2', 14)]
        ),
      ]);
      subtasksListEl.appendChild(row);
    });
    refreshIcons(subtasksListEl);
  };

  renderSubtaskDrafts();

  const addSubtaskAction = () => {
    const val = newSubtaskInput.value.trim();
    if (!val) return;
    subtasksDraft.push({ id: generateId('sub'), title: val, completed: false });
    newSubtaskInput.value = '';
    renderSubtaskDrafts();
    newSubtaskInput.focus();
  };

  const form = el('form', {
    className: 'form-grid',
    onSubmit: (e) => {
      e.preventDefault();
      const title = titleInput.value.trim();
      if (!title) {
        titleErr.textContent = 'Task title is required.';
        titleErr.hidden = false;
        titleInput.focus();
        return;
      }
      titleErr.hidden = true;

      const tags = tagsInput.value
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const payload = {
        title,
        description: descInput.value.trim(),
        priority: prioritySelect.value,
        status: statusSelect.value,
        category: categoryInput.value.trim() || 'General',
        projectId: projectSelect.value,
        goalId: goalSelect.value,
        dueDate: dueDateInput.value,
        dueTime: dueTimeInput.value,
        tags,
        estimatedMinutes: Math.max(0, Number(estInput.value) || 0),
        actualMinutes: Math.max(0, Number(actualInput.value) || 0),
        recurrence: recurrenceSelect.value,
        recurrenceInterval: Math.max(1, Number(recurrenceIntervalInput.value) || 1),
        recurrenceEndDate: recurrenceSelect.value === 'none' ? '' : recurrenceEndInput.value,
        subtasks: subtasksDraft.filter((s) => s.title.trim()),
      };

      if (isEdit) {
        updateTask(task.id, payload);
        showToast('Task updated.', 'success');
      } else {
        addTask(payload);
        showToast('Task created.', 'success');
      }
      close();
    },
  }, [
    el('div', { className: 'form-field full' }, [
      el('label', { className: 'form-label', htmlFor: 'task-title-input', textContent: 'Title *' }),
      titleInput,
      titleErr,
    ]),
    el('div', { className: 'form-field full' }, [
      el('label', { className: 'form-label', htmlFor: 'task-desc-input', textContent: 'Description' }),
      descInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-priority-input', textContent: 'Priority' }),
      prioritySelect,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-status-input', textContent: 'Status' }),
      statusSelect,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-due-date-input', textContent: 'Due Date' }),
      dueDateInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-due-time-input', textContent: 'Due Time' }),
      dueTimeInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-project-input', textContent: 'Project' }),
      projectSelect,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-goal-input', textContent: 'Goal' }),
      goalSelect,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-category-input', textContent: 'Category' }),
      categoryInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-tags-input', textContent: 'Tags' }),
      tagsInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-est-input', textContent: 'Estimated Duration (min)' }),
      estInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-actual-input', textContent: 'Actual Duration (min)' }),
      actualInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'task-recurrence-input', textContent: 'Repeat Schedule' }),
      recurrenceSelect,
    ]),
    recurrenceIntervalField,
    recurrenceEndField,
    el('div', { className: 'form-field full' }, [
      el('label', { className: 'form-label', textContent: 'Subtasks' }),
      subtasksListEl,
      el('div', { style: { display: 'flex', gap: '8px' } }, [
        newSubtaskInput,
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          textContent: 'Add Step',
          onClick: addSubtaskAction,
        }),
      ]),
    ]),
  ]);

  newSubtaskInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSubtaskAction();
    }
  });

  const backdrop = el(
    'div',
    {
      className: 'modal-backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'task-modal-title',
      onClick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    [
      el('div', { className: 'modal-dialog' }, [
        el('div', { className: 'modal-header' }, [
          el('h2', {
            id: 'task-modal-title',
            className: 'modal-title',
            textContent: isEdit ? 'Edit Task' : 'Create New Task',
          }),
          el(
            'button',
            {
              type: 'button',
              className: 'row-action-btn',
              ariaLabel: 'Close task modal',
              onClick: close,
            },
            [icon('x', 16)]
          ),
        ]),
        el('div', { className: 'modal-body' }, [form]),
        el('div', { className: 'modal-footer' }, [
          el('span', {
            className: 'text-muted',
            style: { marginRight: 'auto', fontSize: '0.75rem' },
            textContent: 'Tip: Press Cmd/Ctrl + Enter to save',
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            textContent: 'Cancel',
            onClick: close,
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            textContent: isEdit ? 'Save Changes' : 'Create Task',
            onClick: () => form.requestSubmit(),
          }),
        ]),
      ]),
    ]
  );

  modalRoot.appendChild(backdrop);
  refreshIcons(backdrop);
  document.addEventListener('keydown', onKeyDown);
  titleInput.focus();
}

export function createTaskRow(task, options = {}) {
  const {
    selectable = false,
    showReschedule = false,
    isArchive = false,
    onSelectionChange = null,
  } = options;

  const state = getState();
  const project = state.projects.find((p) => p.id === task.projectId);
  const overdue = isTaskOverdue(task);
  const isCompleted = task.status === 'completed';

  const metaParts = [];

  metaParts.push(
    el('span', { className: `priority-text priority-${task.priority}` }, [
      el('span', { className: 'priority-dot', ariaHidden: 'true' }),
      el('span', { textContent: priorityLabel(task.priority) }),
    ])
  );

  if (task.status !== 'todo' && task.status !== 'archived') {
    metaParts.push(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
    metaParts.push(el('span', { textContent: statusLabel(task.status) }));
  }

  if (project) {
    metaParts.push(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
    metaParts.push(
      el('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } }, [
        el('span', {
          className: 'project-swatch',
          style: { backgroundColor: project.color, width: '8px', height: '8px' },
          ariaHidden: 'true',
        }),
        el('span', { textContent: project.name }),
      ])
    );
  }

  if (task.dueDate) {
    metaParts.push(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
    metaParts.push(
      el('span', {
        className: overdue ? 'text-danger' : '',
        textContent: `${overdue ? 'Overdue: ' : ''}${formatDisplayDate(task.dueDate)}${task.dueTime ? ` ${task.dueTime}` : ''}`,
      })
    );
  }

  if (task.category && task.category !== 'General') {
    metaParts.push(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
    metaParts.push(el('span', { textContent: task.category }));
  }

  if (task.subtasks && task.subtasks.length > 0) {
    const doneCount = task.subtasks.filter((s) => s.completed).length;
    metaParts.push(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
    metaParts.push(el('span', { textContent: `${doneCount}/${task.subtasks.length} subtasks` }));
  }

  if (task.estimatedMinutes > 0 || task.actualMinutes > 0) {
    metaParts.push(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
    const durText =
      task.actualMinutes > 0
        ? `${task.actualMinutes}m logged${task.estimatedMinutes > 0 ? ` / ${task.estimatedMinutes}m est` : ''}`
        : `${task.estimatedMinutes}m est`;
    metaParts.push(el('span', { textContent: durText }));
  }

  if (task.recurrence && task.recurrence !== 'none') {
    metaParts.push(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
    metaParts.push(
      el('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } }, [
        icon('repeat', 12),
        el('span', { textContent: recurrenceLabel(task.recurrence, task.recurrenceInterval) }),
      ])
    );
  }

  if (task.tags && task.tags.length > 0) {
    metaParts.push(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
    metaParts.push(el('span', { textContent: task.tags.map((t) => `#${t}`).join(' ') }));
  }

  const actions = [];

  if (showReschedule && !isCompleted && !isArchive) {
    const dateBtn = el('input', {
      type: 'date',
      className: 'form-input',
      value: task.dueDate || '',
      title: 'Reschedule due date',
      ariaLabel: `Reschedule ${task.title}`,
      style: { width: '132px', minHeight: '30px', padding: '2px 8px', fontSize: '0.75rem' },
      onChange: (e) => {
        updateTask(task.id, { dueDate: e.target.value });
        showToast('Task rescheduled.', 'success');
      },
    });
    actions.push(dateBtn);
  }

  if (isArchive) {
    actions.push(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onClick: () => {
            restoreTask(task.id);
            showToast('Task restored to active list.', 'success');
          },
        },
        [icon('rotate-ccw', 14), el('span', { textContent: 'Restore' })]
      )
    );
  } else {
    actions.push(
      el(
        'button',
        {
          type: 'button',
          className: 'row-action-btn',
          title: 'Start Focus Session on this task',
          ariaLabel: `Start focus timer for ${task.title}`,
          onClick: () => {
            sessionStorage.setItem('taskflow_focus_task', task.id);
            navigateTo('focus');
          },
        },
        [icon('play', 14)]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'row-action-btn',
          title: 'Edit task',
          ariaLabel: `Edit ${task.title}`,
          onClick: () => openTaskModal(task),
        },
        [icon('pencil', 14)]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'row-action-btn',
          title: 'Duplicate task',
          ariaLabel: `Duplicate ${task.title}`,
          onClick: () => {
            duplicateTask(task.id);
            showToast('Task duplicated.', 'success');
          },
        },
        [icon('copy', 14)]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'row-action-btn',
          title: 'Archive task',
          ariaLabel: `Archive ${task.title}`,
          onClick: () => {
            archiveTask(task.id);
          },
        },
        [icon('archive', 14)]
      )
    );
  }

  actions.push(
    el(
      'button',
      {
        type: 'button',
        className: 'row-action-btn danger',
        title: 'Delete task',
        ariaLabel: `Delete ${task.title}`,
        onClick: async () => {
          const ok = await showConfirmDialog({
            title: 'Delete Task',
            message: `Permanently delete "${task.title}"? You can also undo right after deleting.`,
            confirmLabel: 'Delete Task',
          });
          if (ok) {
            selectedTaskIds.delete(task.id);
            deleteTask(task.id);
          }
        },
      },
      [icon('trash-2', 14)]
    )
  );

  const leftChildren = [];
  if (selectable) {
    leftChildren.push(
      el('input', {
        type: 'checkbox',
        className: 'task-select-box',
        checked: selectedTaskIds.has(task.id),
        ariaLabel: `Select ${task.title}`,
        onChange: (e) => {
          if (e.target.checked) selectedTaskIds.add(task.id);
          else selectedTaskIds.delete(task.id);
          if (onSelectionChange) onSelectionChange();
        },
      })
    );
  }

  if (!isArchive) {
    leftChildren.push(
      el(
        'button',
        {
          type: 'button',
          className: `task-check-btn ${isCompleted ? 'checked' : ''}`,
          ariaLabel: isCompleted ? `Reopen ${task.title}` : `Complete ${task.title}`,
          onClick: () => {
            toggleTaskComplete(task.id);
          },
        },
        [icon('check', 13)]
      )
    );
  }

  leftChildren.push(
    el('div', { className: 'task-body' }, [
      el('button', {
        type: 'button',
        className: 'task-title-btn task-title',
        textContent: task.title,
        onClick: () => openTaskModal(task),
      }),
      task.description ? el('p', { className: 'task-desc', textContent: task.description }) : null,
      el('div', { className: 'meta-line' }, metaParts),
    ])
  );

  return el('div', { className: `task-row ${isCompleted ? 'is-completed' : ''}` }, [
    el('div', { className: 'task-row-left' }, leftChildren),
    el('div', { className: 'task-actions' }, actions),
  ]);
}

function sortTasks(list, sortBy) {
  const arr = [...list];
  arr.sort((a, b) => {
    if (sortBy === 'priority') {
      return priorityWeight(b.priority) - priorityWeight(a.priority);
    }
    if (sortBy === 'title') {
      return a.title.localeCompare(b.title);
    }
    if (sortBy === 'createdAt') {
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    }
    // Default dueDate: overdue / earliest first, undated last
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  return arr;
}

export function renderMyTasksView(container) {
  const state = getState();
  const nonArchived = state.tasks.filter((t) => t.status !== 'archived');

  const query = filterState.search.trim().toLowerCase();
  let filtered = nonArchived.filter((t) => {
    if (filterState.status === 'active' && t.status === 'completed') return false;
    if (
      filterState.status !== 'all' &&
      filterState.status !== 'active' &&
      t.status !== filterState.status
    ) {
      return false;
    }
    if (filterState.priority !== 'all' && t.priority !== filterState.priority) return false;
    if (filterState.projectId !== 'all' && t.projectId !== filterState.projectId) return false;
    if (query) {
      const hay = `${t.title} ${t.description} ${t.category} ${(t.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  filtered = sortTasks(filtered, filterState.sortBy);

  // Clean out stale selection IDs
  const visibleIds = new Set(filtered.map((t) => t.id));
  for (const id of [...selectedTaskIds]) {
    if (!visibleIds.has(id)) selectedTaskIds.delete(id);
  }

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'My Tasks' }),
      el('p', {
        className: 'page-subtitle',
        textContent: `${nonArchived.length} total active & completed tasks in workspace`,
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openTaskModal(),
        },
        [icon('plus', 16), el('span', { textContent: 'New Task' })]
      ),
    ]),
  ]);

  const searchInput = el('input', {
    type: 'search',
    className: 'form-input',
    value: filterState.search,
    placeholder: 'Search title, description, tags...',
    ariaLabel: 'Search tasks',
    style: { width: '240px' },
    onInput: (e) => {
      filterState.search = e.target.value;
      renderMyTasksView(container);
      const nextInput = container.querySelector('input[type="search"]');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
      }
    },
  });

  const statusSelect = el('select', {
    className: 'form-select',
    ariaLabel: 'Filter by status',
    style: { width: 'auto' },
    onChange: (e) => {
      filterState.status = e.target.value;
      renderMyTasksView(container);
    },
  }, [
    el('option', { value: 'active', textContent: 'Active (To Do & In Progress)', selected: filterState.status === 'active' }),
    el('option', { value: 'all', textContent: 'All Statuses', selected: filterState.status === 'all' }),
    el('option', { value: 'todo', textContent: 'To Do', selected: filterState.status === 'todo' }),
    el('option', { value: 'in_progress', textContent: 'In Progress', selected: filterState.status === 'in_progress' }),
    el('option', { value: 'completed', textContent: 'Completed', selected: filterState.status === 'completed' }),
  ]);

  const prioritySelect = el('select', {
    className: 'form-select',
    ariaLabel: 'Filter by priority',
    style: { width: 'auto' },
    onChange: (e) => {
      filterState.priority = e.target.value;
      renderMyTasksView(container);
    },
  }, [
    el('option', { value: 'all', textContent: 'All Priorities', selected: filterState.priority === 'all' }),
    el('option', { value: 'urgent', textContent: 'Urgent', selected: filterState.priority === 'urgent' }),
    el('option', { value: 'high', textContent: 'High', selected: filterState.priority === 'high' }),
    el('option', { value: 'medium', textContent: 'Medium', selected: filterState.priority === 'medium' }),
    el('option', { value: 'low', textContent: 'Low', selected: filterState.priority === 'low' }),
  ]);

  const projectSelect = el('select', {
    className: 'form-select',
    ariaLabel: 'Filter by project',
    style: { width: 'auto' },
    onChange: (e) => {
      filterState.projectId = e.target.value;
      renderMyTasksView(container);
    },
  }, [
    el('option', { value: 'all', textContent: 'All Projects', selected: filterState.projectId === 'all' }),
    ...state.projects.map((p) =>
      el('option', { value: p.id, textContent: p.name, selected: filterState.projectId === p.id })
    ),
  ]);

  const sortSelect = el('select', {
    className: 'form-select',
    ariaLabel: 'Sort tasks',
    style: { width: 'auto' },
    onChange: (e) => {
      filterState.sortBy = e.target.value;
      renderMyTasksView(container);
    },
  }, [
    el('option', { value: 'dueDate', textContent: 'Sort: Due Date', selected: filterState.sortBy === 'dueDate' }),
    el('option', { value: 'priority', textContent: 'Sort: Priority', selected: filterState.sortBy === 'priority' }),
    el('option', { value: 'createdAt', textContent: 'Sort: Newest', selected: filterState.sortBy === 'createdAt' }),
    el('option', { value: 'title', textContent: 'Sort: Title (A-Z)', selected: filterState.sortBy === 'title' }),
  ]);

  const allSelected = filtered.length > 0 && filtered.every((t) => selectedTaskIds.has(t.id));
  const selectAllCheckbox = el('label', {
    style: { display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem', cursor: 'pointer' },
  }, [
    el('input', {
      type: 'checkbox',
      className: 'task-select-box',
      checked: allSelected,
      onChange: (e) => {
        if (e.target.checked) filtered.forEach((t) => selectedTaskIds.add(t.id));
        else selectedTaskIds.clear();
        renderMyTasksView(container);
      },
    }),
    el('span', { textContent: 'Select All' }),
  ]);

  const toolbar = el('div', { className: 'toolbar' }, [
    el('div', { className: 'toolbar-group' }, [
      selectAllCheckbox,
      el('div', { className: 'input-with-icon' }, [icon('search', 15, 'input-icon'), searchInput]),
    ]),
    el('div', { className: 'toolbar-group' }, [statusSelect, prioritySelect, projectSelect, sortSelect]),
  ]);

  const bulkBar =
    selectedTaskIds.size > 0
      ? el('div', { className: 'bulk-bar' }, [
          el('span', {
            className: 'tabular',
            style: { fontSize: '0.875rem', fontWeight: '600' },
            textContent: `${selectedTaskIds.size} task${selectedTaskIds.size === 1 ? '' : 's'} selected`,
          }),
          el('div', { className: 'toolbar-group' }, [
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                onClick: () => {
                  const count = bulkUpdateTasks([...selectedTaskIds], 'complete');
                  selectedTaskIds.clear();
                  showToast(`Completed ${count} tasks.`, 'success');
                },
              },
              [icon('check-circle-2', 14), el('span', { textContent: 'Complete' })]
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                onClick: () => {
                  const count = bulkUpdateTasks([...selectedTaskIds], 'archive');
                  selectedTaskIds.clear();
                  showToast(`Archived ${count} tasks.`, 'info');
                },
              },
              [icon('archive', 14), el('span', { textContent: 'Archive' })]
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-danger btn-sm',
                onClick: async () => {
                  const n = selectedTaskIds.size;
                  const ok = await showConfirmDialog({
                    title: 'Delete Selected Tasks',
                    message: `Permanently delete ${n} selected task${n === 1 ? '' : 's'}?`,
                    confirmLabel: 'Delete All',
                  });
                  if (ok) {
                    bulkUpdateTasks([...selectedTaskIds], 'delete');
                    selectedTaskIds.clear();
                    showToast(`Deleted ${n} tasks.`, 'info');
                  }
                },
              },
              [icon('trash-2', 14), el('span', { textContent: 'Delete' })]
            ),
          ]),
        ])
      : null;

  const listCard = el('div', { className: 'surface-card', style: { padding: '0' } });
  if (filtered.length === 0) {
    listCard.appendChild(
      el('div', { className: 'empty-state' }, [
        el('div', { className: 'empty-icon' }, [icon('check-square', 20)]),
        el('h3', {
          className: 'empty-title',
          textContent: nonArchived.length === 0 ? 'No tasks yet' : 'No matching tasks',
        }),
        el('p', {
          className: 'empty-desc',
          textContent:
            nonArchived.length === 0
              ? 'Create your first task with priorities, due dates, subtasks, and project tags.'
              : 'Try clearing or adjusting your active search and filter criteria.',
        }),
        el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' } }, [
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary',
              onClick: () => {
                if (nonArchived.length === 0) {
                  openTaskModal();
                } else {
                  filterState.search = '';
                  filterState.status = 'all';
                  filterState.priority = 'all';
                  filterState.projectId = 'all';
                  renderMyTasksView(container);
                }
              },
            },
            [
              icon(nonArchived.length === 0 ? 'plus' : 'rotate-ccw', 15),
              el('span', { textContent: nonArchived.length === 0 ? 'Create First Task' : 'Reset Filters' }),
            ]
          ),
          nonArchived.length === 0
            ? el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-secondary',
                  onClick: () => {
                    loadSampleWorkspace();
                    showToast('Sample workspace loaded.', 'success');
                  },
                },
                [icon('sparkles', 15), el('span', { textContent: 'Load Sample Workspace' })]
              )
            : null,
        ]),
      ])
    );
  } else {
    const listEl = el('div', { className: 'task-list' });
    filtered.forEach((task) => {
      listEl.appendChild(
        createTaskRow(task, {
          selectable: true,
          onSelectionChange: () => renderMyTasksView(container),
        })
      );
    });
    listCard.appendChild(listEl);
  }

  container.innerHTML = '';
  container.append(header, createQuickCaptureBar(), toolbar);
  if (bulkBar) container.appendChild(bulkBar);
  container.appendChild(listCard);
  refreshIcons(container);
}

export function renderTodayView(container) {
  const state = getState();
  const today = toISODate();
  const active = state.tasks.filter((t) => t.status !== 'archived');

  const overdueTasks = sortTasks(active.filter((t) => isTaskOverdue(t)), 'priority');
  const todayTasks = sortTasks(
    active.filter((t) => t.dueDate === today && t.status !== 'completed'),
    'priority'
  );
  const completedToday = active.filter(
    (t) =>
      t.status === 'completed' &&
      (t.dueDate === today || (t.completedAt && t.completedAt.slice(0, 10) === today))
  );
  const totalTodayScope = todayTasks.length + completedToday.length;
  const pct = totalTodayScope > 0 ? Math.round((completedToday.length / totalTodayScope) * 100) : 0;

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Today' }),
      el('p', {
        className: 'page-subtitle',
        textContent: new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        }),
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openTaskModal(null, { dueDate: today }),
        },
        [icon('plus', 16), el('span', { textContent: 'Add Task for Today' })]
      ),
    ]),
  ]);

  const progressCard = el('div', { className: 'surface-card', style: { marginBottom: '20px' } }, [
    el('div', { className: 'section-header', style: { marginBottom: '10px' } }, [
      el('span', { className: 'section-title', textContent: 'Daily Progress' }),
      el('span', {
        className: 'mono',
        style: { fontSize: '0.875rem', fontWeight: '600' },
        textContent: `${completedToday.length} / ${totalTodayScope} completed (${pct}%)`,
      }),
    ]),
    el('div', { className: 'progress-track' }, [
      el('div', { className: 'progress-fill', style: { width: `${pct}%` } }),
    ]),
  ]);

  container.innerHTML = '';
  container.append(
    header,
    createQuickCaptureBar({
      defaultDueDate: today,
      placeholder: 'Quick add for today: e.g. "Write launch notes 2pm 45m !high #release"',
    }),
    progressCard
  );

  if (overdueTasks.length > 0) {
    const overdueCard = el('div', { className: 'surface-card', style: { marginBottom: '20px' } }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title text-danger', textContent: `Overdue (${overdueTasks.length})` }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          textContent: 'Reschedule All to Today',
          onClick: () => {
            overdueTasks.forEach((t) => updateTask(t.id, { dueDate: today }));
            showToast(`Moved ${overdueTasks.length} overdue tasks to today.`, 'success');
          },
        }),
      ]),
      el(
        'div',
        { className: 'task-list' },
        overdueTasks.map((t) => createTaskRow(t, { showReschedule: true }))
      ),
    ]);
    container.appendChild(overdueCard);
  }

  const todayCard = el('div', { className: 'surface-card', style: { marginBottom: '20px' } }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: `Due Today (${todayTasks.length})` }),
    ]),
  ]);

  if (todayTasks.length === 0) {
    todayCard.appendChild(
      el('div', { className: 'empty-state' }, [
        el('div', { className: 'empty-icon' }, [icon('sun', 20)]),
        el('h3', { className: 'empty-title', textContent: 'Clear schedule for today' }),
        el('p', {
          className: 'empty-desc',
          textContent: 'Add a task scheduled for today or review your upcoming deadlines.',
        }),
        el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' } }, [
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: () => openTaskModal(null, { dueDate: today }),
            },
            [icon('plus', 14), el('span', { textContent: 'Schedule Task Today' })]
          ),
          active.length === 0
            ? el(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-secondary btn-sm',
                  onClick: () => {
                    loadSampleWorkspace();
                    showToast('Sample workspace loaded.', 'success');
                  },
                },
                [icon('sparkles', 14), el('span', { textContent: 'Load Sample Workspace' })]
              )
            : null,
        ]),
      ])
    );
  } else {
    todayCard.appendChild(
      el(
        'div',
        { className: 'task-list' },
        todayTasks.map((t) => createTaskRow(t, { showReschedule: true }))
      )
    );
  }
  container.appendChild(todayCard);

  if (completedToday.length > 0) {
    container.appendChild(
      el('div', { className: 'surface-card' }, [
        el('div', { className: 'section-header' }, [
          el('h2', { className: 'section-title text-success', textContent: `Completed Today (${completedToday.length})` }),
        ]),
        el(
          'div',
          { className: 'task-list' },
          completedToday.map((t) => createTaskRow(t))
        ),
      ])
    );
  }

  refreshIcons(container);
}

export function renderUpcomingView(container) {
  const state = getState();
  const today = toISODate();
  const active = state.tasks.filter((t) => t.status !== 'archived' && t.status !== 'completed');

  const overdue = sortTasks(active.filter((t) => isTaskOverdue(t)), 'dueDate');
  const maxDate =
    filterState.upcomingRange === '7'
      ? addDaysISO(today, 7)
      : filterState.upcomingRange === '30'
      ? addDaysISO(today, 30)
      : '9999-12-31';

  const upcoming = sortTasks(
    active.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= maxDate),
    'dueDate'
  );

  const grouped = new Map();
  upcoming.forEach((t) => {
    if (!grouped.has(t.dueDate)) grouped.set(t.dueDate, []);
    grouped.get(t.dueDate).push(t);
  });

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Upcoming' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Timeline of upcoming deadlines with inline rescheduling',
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el('div', { className: 'segmented', role: 'tablist', ariaLabel: 'Upcoming range' }, [
        el('button', {
          type: 'button',
          className: `segmented-btn ${filterState.upcomingRange === '7' ? 'active' : ''}`,
          textContent: 'Next 7 Days',
          onClick: () => {
            filterState.upcomingRange = '7';
            renderUpcomingView(container);
          },
        }),
        el('button', {
          type: 'button',
          className: `segmented-btn ${filterState.upcomingRange === '30' ? 'active' : ''}`,
          textContent: 'Next 30 Days',
          onClick: () => {
            filterState.upcomingRange = '30';
            renderUpcomingView(container);
          },
        }),
        el('button', {
          type: 'button',
          className: `segmented-btn ${filterState.upcomingRange === 'all' ? 'active' : ''}`,
          textContent: 'All Scheduled',
          onClick: () => {
            filterState.upcomingRange = 'all';
            renderUpcomingView(container);
          },
        }),
      ]),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openTaskModal(null, { dueDate: addDaysISO(today, 1) }),
        },
        [icon('plus', 16), el('span', { textContent: 'Schedule Task' })]
      ),
    ]),
  ]);

  container.innerHTML = '';
  container.appendChild(header);

  if (overdue.length > 0) {
    container.appendChild(
      el('div', { className: 'surface-card', style: { marginBottom: '20px' } }, [
        el('div', { className: 'section-header' }, [
          el('h2', { className: 'section-title text-danger', textContent: `Overdue (${overdue.length})` }),
        ]),
        el(
          'div',
          { className: 'task-list' },
          overdue.map((t) => createTaskRow(t, { showReschedule: true }))
        ),
      ])
    );
  }

  if (grouped.size === 0) {
    container.appendChild(
      el('div', { className: 'surface-card' }, [
        el('div', { className: 'empty-state' }, [
          el('div', { className: 'empty-icon' }, [icon('calendar-clock', 20)]),
          el('h3', { className: 'empty-title', textContent: 'No upcoming deadlines in this range' }),
          el('p', {
            className: 'empty-desc',
            textContent: 'Tasks with due dates appear grouped chronologically here.',
          }),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: () => openTaskModal(null, { dueDate: addDaysISO(today, 1) }),
            },
            [icon('plus', 14), el('span', { textContent: 'Schedule a Task' })]
          ),
        ]),
      ])
    );
  } else {
    for (const [dateStr, items] of grouped.entries()) {
      container.appendChild(
        el('div', { className: 'surface-card', style: { marginBottom: '16px' } }, [
          el('div', { className: 'section-header' }, [
            el('h2', {
              className: 'section-title',
              textContent: `${formatDisplayDate(dateStr)} · ${dateStr}`,
            }),
            el('span', { className: 'mono text-muted', textContent: `${items.length} task${items.length === 1 ? '' : 's'}` }),
          ]),
          el(
            'div',
            { className: 'task-list' },
            items.map((t) => createTaskRow(t, { showReschedule: true }))
          ),
        ])
      );
    }
  }

  refreshIcons(container);
}

export function renderKanbanView(container) {
  const state = getState();
  const columns = [
    { key: 'todo', title: 'To Do', dotColor: 'var(--text-muted)' },
    { key: 'in_progress', title: 'In Progress', dotColor: 'var(--secondary)' },
    { key: 'completed', title: 'Completed', dotColor: 'var(--success)' },
  ];

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Kanban Board' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Drag and drop cards across stages or use card stage controls',
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openTaskModal(),
        },
        [icon('plus', 16), el('span', { textContent: 'New Task' })]
      ),
    ]),
  ]);

  let draggedTaskId = null;

  const board = el(
    'div',
    { className: 'kanban-board' },
    columns.map((col) => {
      const colTasks = state.tasks.filter((t) => t.status === col.key);

      const colBody = el('div', { className: 'kanban-col-body' });

      if (colTasks.length === 0) {
        colBody.appendChild(
          el('div', { className: 'empty-state', style: { padding: '28px 12px' } }, [
            el('p', { className: 'empty-desc', textContent: `No tasks in ${col.title}` }),
          ])
        );
      } else {
        colTasks.forEach((task) => {
          const project = state.projects.find((p) => p.id === task.projectId);
          const overdue = isTaskOverdue(task);

          const moveSelect = el('select', {
            className: 'form-select',
            ariaLabel: `Move ${task.title} to stage`,
            style: { minHeight: '28px', padding: '2px 8px', fontSize: '0.75rem', width: 'auto' },
            onChange: (e) => {
              updateTask(task.id, { status: e.target.value });
              showToast(`Moved to ${statusLabel(e.target.value)}.`, 'info');
            },
          }, [
            el('option', { value: 'todo', textContent: 'To Do', selected: task.status === 'todo' }),
            el('option', { value: 'in_progress', textContent: 'In Progress', selected: task.status === 'in_progress' }),
            el('option', { value: 'completed', textContent: 'Completed', selected: task.status === 'completed' }),
          ]);

          const card = el(
            'div',
            {
              className: 'kanban-card',
              draggable: 'true',
              dataset: { taskId: task.id },
              onDragstart: (e) => {
                draggedTaskId = task.id;
                card.classList.add('dragging');
                if (e.dataTransfer) {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', task.id);
                }
              },
              onDragend: () => {
                card.classList.remove('dragging');
                draggedTaskId = null;
              },
            },
            [
              el('button', {
                type: 'button',
                className: 'kanban-card-title',
                style: { textAlign: 'left', width: '100%' },
                textContent: task.title,
                onClick: () => openTaskModal(task),
              }),
              el('div', { className: 'meta-line' }, [
                el('span', { className: `priority-text priority-${task.priority}` }, [
                  el('span', { className: 'priority-dot', ariaHidden: 'true' }),
                  el('span', { textContent: priorityLabel(task.priority) }),
                ]),
                project
                  ? el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' })
                  : null,
                project ? el('span', { textContent: project.name }) : null,
                task.dueDate
                  ? el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' })
                  : null,
                task.dueDate
                  ? el('span', {
                      className: overdue ? 'text-danger' : '',
                      textContent: formatDisplayDate(task.dueDate),
                    })
                  : null,
                task.recurrence && task.recurrence !== 'none'
                  ? el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' })
                  : null,
                task.recurrence && task.recurrence !== 'none'
                  ? el('span', { textContent: recurrenceLabel(task.recurrence, task.recurrenceInterval) })
                  : null,
              ]),
              el('div', { className: 'kanban-card-actions' }, [
                moveSelect,
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'row-action-btn',
                    ariaLabel: `Edit ${task.title}`,
                    onClick: () => openTaskModal(task),
                  },
                  [icon('pencil', 13)]
                ),
              ]),
            ]
          );
          colBody.appendChild(card);
        });
      }

      const colEl = el(
        'section',
        {
          className: 'kanban-col',
          ariaLabel: `${col.title} column`,
          onDragover: (e) => {
            e.preventDefault();
            colEl.classList.add('drag-over');
          },
          onDragleave: (e) => {
            if (!colEl.contains(e.relatedTarget)) {
              colEl.classList.remove('drag-over');
            }
          },
          onDrop: (e) => {
            e.preventDefault();
            colEl.classList.remove('drag-over');
            const id = draggedTaskId || (e.dataTransfer ? e.dataTransfer.getData('text/plain') : '');
            if (!id) return;
            const targetTask = getState().tasks.find((t) => t.id === id);
            if (targetTask && targetTask.status !== col.key) {
              updateTask(id, { status: col.key });
              showToast(`Moved "${targetTask.title}" to ${col.title}.`, 'success');
            }
          },
        },
        [
          el('div', { className: 'kanban-col-header' }, [
            el('div', { className: 'kanban-col-title' }, [
              el('span', {
                className: 'priority-dot',
                style: { backgroundColor: col.dotColor, width: '9px', height: '9px' },
                ariaHidden: 'true',
              }),
              el('span', { textContent: col.title }),
              el('span', { className: 'mono text-muted', textContent: String(colTasks.length) }),
            ]),
            el(
              'button',
              {
                type: 'button',
                className: 'row-action-btn',
                title: `Add task to ${col.title}`,
                ariaLabel: `Add task to ${col.title}`,
                onClick: () => openTaskModal(null, { status: col.key }),
              },
              [icon('plus', 15)]
            ),
          ]),
          colBody,
        ]
      );

      return colEl;
    })
  );

  container.innerHTML = '';
  container.append(header, board);
  refreshIcons(container);
}

export function renderArchiveView(container) {
  const state = getState();
  const archived = state.tasks.filter((t) => t.status === 'archived');

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Archive' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Restore archived tasks or remove them permanently',
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      archived.length > 0
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              onClick: async () => {
                const ok = await showConfirmDialog({
                  title: 'Clear Archive',
                  message: `Permanently delete all ${archived.length} archived task${archived.length === 1 ? '' : 's'}?`,
                  confirmLabel: 'Clear Archive',
                });
                if (ok) {
                  bulkUpdateTasks(
                    archived.map((t) => t.id),
                    'delete'
                  );
                  showToast('Archive cleared.', 'info');
                }
              },
            },
            [icon('trash-2', 14), el('span', { textContent: 'Clear Archive' })]
          )
        : null,
    ]),
  ]);

  const card = el('div', { className: 'surface-card', style: { padding: '0' } });
  if (archived.length === 0) {
    card.appendChild(
      el('div', { className: 'empty-state' }, [
        el('div', { className: 'empty-icon' }, [icon('archive', 20)]),
        el('h3', { className: 'empty-title', textContent: 'Archive is empty' }),
        el('p', {
          className: 'empty-desc',
          textContent: 'Tasks you archive from My Tasks will stay safely stored here.',
        }),
      ])
    );
  } else {
    card.appendChild(
      el(
        'div',
        { className: 'task-list' },
        archived.map((t) => createTaskRow(t, { isArchive: true }))
      )
    );
  }

  container.innerHTML = '';
  container.append(header, card);
  refreshIcons(container);
}
