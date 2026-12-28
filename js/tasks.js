import {
  addSmartView,
  addTask,
  archiveTask,
  bulkUpdateTasks,
  deleteSmartView,
  deleteTask,
  duplicateTask,
  getState,
  loadSampleWorkspace,
  matchesSmartView,
  restoreTask,
  setKanbanWipLimit,
  toggleSubtask,
  toggleTaskComplete,
  undoLastAction,
  updateSmartView,
  updateTask,
} from './state.js';
import { navigateTo } from './router.js';
import { createQuickCaptureBar } from './nlp.js';
import { requestTaskBreakdown } from './ai.js';
import { downloadTextFile, exportTodayCSVFilename, generateTasksCSV } from './exports.js';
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

const kanbanFilterState = {
  search: '',
  priority: 'all',
  projectId: 'all',
  tag: 'all',
};

const selectedTaskIds = new Set();
const expandedKanbanSubtasks = new Set();
const aiBusyTaskIds = new Set();
let inlineEditingTaskId = null;
let focusedTaskId = null;

function requestRerender() {
  window.dispatchEvent(new CustomEvent('taskflow:rerender'));
}

async function runAITaskBreakdown(task, { expandKanban = false } = {}) {
  if (!task || aiBusyTaskIds.has(task.id)) return;
  aiBusyTaskIds.add(task.id);
  requestRerender();

  try {
    const existing = Array.isArray(task.subtasks) ? task.subtasks : [];
    const result = await requestTaskBreakdown({
      title: task.title,
      description: task.description,
      category: task.category,
      existingSubtasks: existing.map((s) => s.title),
    });

    const newSteps = result.subtasks.map((stepTitle) => ({
      id: generateId('sub'),
      title: stepTitle,
      completed: false,
    }));

    const patch = {
      subtasks: [...existing, ...newSteps],
    };
    if ((!task.estimatedMinutes || task.estimatedMinutes <= 0) && result.suggestedEstimatedMinutes > 0) {
      patch.estimatedMinutes = result.suggestedEstimatedMinutes;
    }

    aiBusyTaskIds.delete(task.id);
    if (expandKanban) {
      expandedKanbanSubtasks.add(task.id);
    }
    updateTask(task.id, patch);
    showToast(
      `Added ${newSteps.length} actionable subtask${newSteps.length === 1 ? '' : 's'} with AI.`,
      'success',
      4500,
      {
        label: 'Undo',
        onClick: () => undoLastAction(),
      }
    );
  } catch (err) {
    aiBusyTaskIds.delete(task.id);
    requestRerender();
    showToast(err?.message || 'AI task breakdown failed.', 'error', 4800);
  }
}

function syncFocusHighlights() {
  const rows = document.querySelectorAll('#view-container .task-row[data-task-id]');
  rows.forEach((row) => {
    row.classList.toggle('is-key-focused', row.dataset.taskId === focusedTaskId);
  });
}

export function handleTaskListKeyShortcut(rawKey) {
  const key = String(rawKey || '').toLowerCase();
  const rows = [...document.querySelectorAll('#view-container .task-row[data-task-id]')];
  if (rows.length === 0) return false;

  const ids = rows.map((r) => r.dataset.taskId).filter(Boolean);
  if (key === 'j' || key === 'arrowdown') {
    const idx = focusedTaskId ? ids.indexOf(focusedTaskId) : -1;
    const nextIdx = idx < ids.length - 1 ? idx + 1 : 0;
    focusedTaskId = ids[nextIdx];
    syncFocusHighlights();
    rows[nextIdx]?.scrollIntoView({ block: 'nearest' });
    return true;
  }

  if (key === 'k' || key === 'arrowup') {
    const idx = focusedTaskId ? ids.indexOf(focusedTaskId) : -1;
    const prevIdx = idx > 0 ? idx - 1 : ids.length - 1;
    focusedTaskId = ids[prevIdx];
    syncFocusHighlights();
    rows[prevIdx]?.scrollIntoView({ block: 'nearest' });
    return true;
  }

  if (key === 'x' && focusedTaskId && ids.includes(focusedTaskId)) {
    toggleTaskComplete(focusedTaskId);
    return true;
  }

  if (key === 'e' && focusedTaskId && ids.includes(focusedTaskId)) {
    inlineEditingTaskId = focusedTaskId;
    requestRerender();
    return true;
  }

  return false;
}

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

  const aiStatusEl = el('p', {
    className: 'ai-breakdown-status',
    hidden: true,
    role: 'status',
  });

  const aiBtnLabel = el('span', { textContent: 'Break down with AI' });
  const aiBreakdownBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn-secondary btn-sm ai-breakdown-btn',
      title: 'Generate granular actionable subtasks from task title & description using AI',
      onClick: async () => {
        const draftTitle = titleInput.value.trim();
        const draftDesc = descInput.value.trim();
        if (!draftTitle && !draftDesc) {
          aiStatusEl.textContent = 'Enter a task title or description first so AI can break it down.';
          aiStatusEl.className = 'ai-breakdown-status is-error';
          aiStatusEl.hidden = false;
          titleInput.focus();
          return;
        }

        aiBreakdownBtn.disabled = true;
        aiBtnLabel.textContent = 'Breaking down...';
        aiBreakdownBtn.classList.add('is-loading');
        aiStatusEl.textContent = 'Analyzing task description and drafting actionable steps...';
        aiStatusEl.className = 'ai-breakdown-status';
        aiStatusEl.hidden = false;

        try {
          const result = await requestTaskBreakdown({
            title: draftTitle,
            description: draftDesc,
            category: categoryInput.value.trim() || 'General',
            existingSubtasks: subtasksDraft.map((s) => s.title).filter(Boolean),
          });

          const appended = result.subtasks.map((stepTitle) => ({
            id: generateId('sub'),
            title: stepTitle,
            completed: false,
          }));
          subtasksDraft.push(...appended);
          renderSubtaskDrafts();

          let note = `Added ${appended.length} subtask${appended.length === 1 ? '' : 's'} below.`;
          if ((!estInput.value || Number(estInput.value) === 0) && result.suggestedEstimatedMinutes > 0) {
            estInput.value = String(result.suggestedEstimatedMinutes);
            note += ` Estimated total: ${result.suggestedEstimatedMinutes} min.`;
          }

          aiStatusEl.textContent = note;
          aiStatusEl.className = 'ai-breakdown-status is-success';
          aiStatusEl.hidden = false;
          showToast(`Generated ${appended.length} actionable subtasks.`, 'success');
        } catch (err) {
          const msg = err?.message || 'Unable to generate subtasks right now.';
          aiStatusEl.textContent = msg;
          aiStatusEl.className = 'ai-breakdown-status is-error';
          aiStatusEl.hidden = false;
          showToast(msg, 'error', 4800);
        } finally {
          if (aiBreakdownBtn.isConnected) {
            aiBreakdownBtn.disabled = false;
            aiBtnLabel.textContent = 'Break down with AI';
            aiBreakdownBtn.classList.remove('is-loading');
          }
        }
      },
    },
    [icon('sparkles', 14), aiBtnLabel]
  );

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
      el('div', { className: 'subtasks-header-row' }, [
        el('label', { className: 'form-label', textContent: 'Subtasks' }),
        aiBreakdownBtn,
      ]),
      aiStatusEl,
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

  if (inlineEditingTaskId === task.id && !isArchive) {
    const titleInput = el('input', {
      type: 'text',
      className: 'form-input',
      value: task.title,
      ariaLabel: 'Edit task title',
      required: true,
      maxLength: 240,
      style: { flex: '1', minWidth: '180px' },
    });
    const prioritySelect = el(
      'select',
      { className: 'form-select', ariaLabel: 'Edit priority', style: { width: 'auto' } },
      ['low', 'medium', 'high', 'urgent'].map((p) =>
        el('option', { value: p, textContent: priorityLabel(p), selected: task.priority === p })
      )
    );
    const dateInput = el('input', {
      type: 'date',
      className: 'form-input',
      value: task.dueDate || '',
      ariaLabel: 'Edit due date',
      style: { width: '146px' },
    });
    const projectSelect = el(
      'select',
      { className: 'form-select', ariaLabel: 'Edit project', style: { width: 'auto', maxWidth: '170px' } },
      [
        el('option', { value: '', textContent: 'No Project', selected: !task.projectId }),
        ...state.projects.map((p) =>
          el('option', { value: p.id, textContent: p.name, selected: task.projectId === p.id })
        ),
      ]
    );

    const cancelInline = () => {
      inlineEditingTaskId = null;
      requestRerender();
    };

    const form = el(
      'form',
      {
        className: 'inline-edit-form',
        onSubmit: (e) => {
          e.preventDefault();
          const nextTitle = titleInput.value.trim();
          if (!nextTitle) {
            titleInput.focus();
            return;
          }
          inlineEditingTaskId = null;
          updateTask(task.id, {
            title: nextTitle,
            priority: prioritySelect.value,
            dueDate: dateInput.value,
            projectId: projectSelect.value,
          });
          showToast('Task updated.', 'success');
        },
        onKeydown: (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancelInline();
          }
        },
      },
      [
        titleInput,
        prioritySelect,
        dateInput,
        projectSelect,
        el('div', { style: { display: 'flex', gap: '6px', marginLeft: 'auto' } }, [
          el(
            'button',
            { type: 'submit', className: 'btn btn-primary btn-sm' },
            [icon('check', 14), el('span', { textContent: 'Save' })]
          ),
          el(
            'button',
            { type: 'button', className: 'btn btn-secondary btn-sm', onClick: cancelInline },
            [icon('x', 14), el('span', { textContent: 'Cancel' })]
          ),
        ]),
      ]
    );

    requestAnimationFrame(() => {
      if (titleInput.isConnected) {
        titleInput.focus();
        titleInput.select();
      }
    });

    return el(
      'div',
      {
        className: `task-row is-inline-editing ${focusedTaskId === task.id ? 'is-key-focused' : ''}`,
        dataset: { taskId: task.id },
      },
      [form]
    );
  }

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
    const isAiBusy = aiBusyTaskIds.has(task.id);
    actions.push(
      !isCompleted
        ? el(
            'button',
            {
              type: 'button',
              className: `row-action-btn ai-sparkle-btn ${isAiBusy ? 'is-loading' : ''}`,
              disabled: isAiBusy,
              title: isAiBusy ? 'Breaking down with AI...' : 'Break down into subtasks with AI',
              ariaLabel: `Break down ${task.title} into subtasks with AI`,
              onClick: () => runAITaskBreakdown(task),
            },
            [icon(isAiBusy ? 'loader-2' : 'sparkles', 14, isAiBusy ? 'spin-icon' : '')]
          )
        : null,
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
          title: 'Inline edit (E)',
          ariaLabel: `Inline edit ${task.title}`,
          onClick: () => {
            focusedTaskId = task.id;
            inlineEditingTaskId = task.id;
            requestRerender();
          },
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

  return el(
    'div',
    {
      className: `task-row ${isCompleted ? 'is-completed' : ''} ${focusedTaskId === task.id ? 'is-key-focused' : ''}`,
      dataset: { taskId: task.id },
      onClick: (e) => {
        if (e.target.closest('button, input, select, a')) return;
        focusedTaskId = task.id;
        syncFocusHighlights();
      },
    },
    [
      el('div', { className: 'task-row-left' }, leftChildren),
      el('div', { className: 'task-actions' }, actions),
    ]
  );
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
        textContent: `${nonArchived.length} total active & completed tasks · Use J/K to move, X to complete, E to inline edit`,
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          title: 'Save current filters as a pinned Smart View in the sidebar',
          onClick: () =>
            openSmartViewModal(null, {
              search: filterState.search,
              status: filterState.status,
              priority: filterState.priority,
              projectId: filterState.projectId,
              tag: 'all',
              dueScope: 'all',
            }),
        },
        [icon('bookmark-plus', 15), el('span', { textContent: 'Pin Smart View' })]
      ),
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
  const wipLimits = state.settings.kanbanWipLimits || { todo: 0, in_progress: 3, completed: 0 };
  const allTags = [...new Set(state.tasks.flatMap((t) => t.tags || []))].sort();

  const columns = [
    { key: 'todo', title: 'To Do', dotColor: 'var(--text-muted)' },
    { key: 'in_progress', title: 'In Progress', dotColor: 'var(--secondary)' },
    { key: 'completed', title: 'Completed', dotColor: 'var(--success)' },
  ];

  const kQuery = kanbanFilterState.search.trim().toLowerCase();
  const hasKanbanFilter =
    Boolean(kQuery) ||
    kanbanFilterState.priority !== 'all' ||
    kanbanFilterState.projectId !== 'all' ||
    kanbanFilterState.tag !== 'all';

  const matchesKanbanFilter = (task) => {
    if (kanbanFilterState.priority !== 'all' && task.priority !== kanbanFilterState.priority) return false;
    if (kanbanFilterState.projectId !== 'all' && task.projectId !== kanbanFilterState.projectId) return false;
    if (kanbanFilterState.tag !== 'all' && !(task.tags || []).includes(kanbanFilterState.tag)) return false;
    if (kQuery) {
      const hay = `${task.title} ${task.description} ${(task.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(kQuery)) return false;
    }
    return true;
  };

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Kanban Board' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Filter cards, check off inline subtasks, and enforce column WIP limits',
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

  const kSearch = el('input', {
    type: 'search',
    className: 'form-input',
    value: kanbanFilterState.search,
    placeholder: 'Filter board cards...',
    ariaLabel: 'Filter Kanban board',
    style: { width: '210px' },
    onInput: (e) => {
      kanbanFilterState.search = e.target.value;
      renderKanbanView(container);
      const next = container.querySelector('input[type="search"]');
      if (next) {
        next.focus();
        next.setSelectionRange(next.value.length, next.value.length);
      }
    },
  });

  const kPriority = el(
    'select',
    {
      className: 'form-select',
      ariaLabel: 'Filter board by priority',
      style: { width: 'auto' },
      onChange: (e) => {
        kanbanFilterState.priority = e.target.value;
        renderKanbanView(container);
      },
    },
    [
      el('option', { value: 'all', textContent: 'All Priorities', selected: kanbanFilterState.priority === 'all' }),
      el('option', { value: 'urgent', textContent: 'Urgent', selected: kanbanFilterState.priority === 'urgent' }),
      el('option', { value: 'high', textContent: 'High', selected: kanbanFilterState.priority === 'high' }),
      el('option', { value: 'medium', textContent: 'Medium', selected: kanbanFilterState.priority === 'medium' }),
      el('option', { value: 'low', textContent: 'Low', selected: kanbanFilterState.priority === 'low' }),
    ]
  );

  const kProject = el(
    'select',
    {
      className: 'form-select',
      ariaLabel: 'Filter board by project',
      style: { width: 'auto' },
      onChange: (e) => {
        kanbanFilterState.projectId = e.target.value;
        renderKanbanView(container);
      },
    },
    [
      el('option', { value: 'all', textContent: 'All Projects', selected: kanbanFilterState.projectId === 'all' }),
      ...state.projects.map((p) =>
        el('option', { value: p.id, textContent: p.name, selected: kanbanFilterState.projectId === p.id })
      ),
    ]
  );

  const kTag = el(
    'select',
    {
      className: 'form-select',
      ariaLabel: 'Filter board by tag',
      style: { width: 'auto' },
      onChange: (e) => {
        kanbanFilterState.tag = e.target.value;
        renderKanbanView(container);
      },
    },
    [
      el('option', { value: 'all', textContent: 'All Tags', selected: kanbanFilterState.tag === 'all' }),
      ...allTags.map((tg) =>
        el('option', { value: tg, textContent: `#${tg}`, selected: kanbanFilterState.tag === tg })
      ),
    ]
  );

  const toolbar = el('div', { className: 'toolbar' }, [
    el('div', { className: 'toolbar-group' }, [
      el('div', { className: 'input-with-icon' }, [icon('search', 15, 'input-icon'), kSearch]),
      kPriority,
      kProject,
      kTag,
    ]),
    hasKanbanFilter
      ? el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost btn-sm',
            onClick: () => {
              kanbanFilterState.search = '';
              kanbanFilterState.priority = 'all';
              kanbanFilterState.projectId = 'all';
              kanbanFilterState.tag = 'all';
              renderKanbanView(container);
            },
          },
          [icon('rotate-ccw', 14), el('span', { textContent: 'Clear Filters' })]
        )
      : null,
  ]);

  let draggedTaskId = null;

  const moveWithWipNotice = (taskId, targetColKey, targetColTitle) => {
    const curState = getState();
    const targetTask = curState.tasks.find((t) => t.id === taskId);
    if (!targetTask || targetTask.status === targetColKey) return;
    const colTotalAfter = curState.tasks.filter((t) => t.status === targetColKey).length + 1;
    const limit = Number((curState.settings.kanbanWipLimits || {})[targetColKey]) || 0;
    updateTask(taskId, { status: targetColKey });
    if (limit > 0 && colTotalAfter > limit) {
      showToast(
        `Moved "${targetTask.title}" to ${targetColTitle} — WIP limit exceeded (${colTotalAfter}/${limit}).`,
        'warning',
        4200
      );
    } else {
      showToast(`Moved "${targetTask.title}" to ${targetColTitle}.`, 'success');
    }
  };

  const board = el(
    'div',
    { className: 'kanban-board' },
    columns.map((col) => {
      const totalInCol = state.tasks.filter((t) => t.status === col.key).length;
      const colTasks = state.tasks.filter((t) => t.status === col.key && matchesKanbanFilter(t));
      const wipLimit = Number(wipLimits[col.key]) || 0;
      const isOverWip = wipLimit > 0 && totalInCol > wipLimit;

      const wipSelect = el(
        'select',
        {
          className: 'kanban-wip-select mono',
          title: `Set WIP limit for ${col.title}`,
          ariaLabel: `WIP limit for ${col.title}`,
          onChange: (e) => {
            setKanbanWipLimit(col.key, Number(e.target.value));
          },
        },
        [0, 1, 2, 3, 4, 5, 6, 8, 10, 15].map((n) =>
          el('option', {
            value: String(n),
            textContent: n === 0 ? 'WIP: ∞' : `WIP: ${n}`,
            selected: wipLimit === n,
          })
        )
      );

      const colBody = el('div', { className: 'kanban-col-body' });

      if (colTasks.length === 0) {
        colBody.appendChild(
          el('div', { className: 'empty-state', style: { padding: '28px 12px' } }, [
            el('p', {
              className: 'empty-desc',
              textContent: hasKanbanFilter ? `No matching cards in ${col.title}` : `No tasks in ${col.title}`,
            }),
          ])
        );
      } else {
        colTasks.forEach((task) => {
          const project = state.projects.find((p) => p.id === task.projectId);
          const overdue = isTaskOverdue(task);
          const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
          const doneSubs = subtasks.filter((s) => s.completed).length;
          const isSubsExpanded = expandedKanbanSubtasks.has(task.id);

          const moveSelect = el('select', {
            className: 'form-select',
            ariaLabel: `Move ${task.title} to stage`,
            style: { minHeight: '28px', padding: '2px 8px', fontSize: '0.75rem', width: 'auto' },
            onChange: (e) => {
              const nextCol = columns.find((c) => c.key === e.target.value);
              moveWithWipNotice(task.id, e.target.value, nextCol ? nextCol.title : statusLabel(e.target.value));
            },
          }, [
            el('option', { value: 'todo', textContent: 'To Do', selected: task.status === 'todo' }),
            el('option', { value: 'in_progress', textContent: 'In Progress', selected: task.status === 'in_progress' }),
            el('option', { value: 'completed', textContent: 'Completed', selected: task.status === 'completed' }),
          ]);

          const subtaskWidget =
            subtasks.length > 0
              ? el('div', { className: 'kanban-subtasks-wrap' }, [
                  el(
                    'button',
                    {
                      type: 'button',
                      className: 'kanban-subtask-toggle',
                      ariaExpanded: String(isSubsExpanded),
                      onClick: () => {
                        if (isSubsExpanded) expandedKanbanSubtasks.delete(task.id);
                        else expandedKanbanSubtasks.add(task.id);
                        renderKanbanView(container);
                      },
                    },
                    [
                      icon(isSubsExpanded ? 'chevron-down' : 'chevron-right', 13),
                      el('span', {
                        className: 'mono',
                        textContent: `${doneSubs}/${subtasks.length} subtasks`,
                      }),
                      el('div', { className: 'progress-track', style: { flex: '1', height: '4px' } }, [
                        el('div', {
                          className: 'progress-fill',
                          style: {
                            width: `${Math.round((doneSubs / subtasks.length) * 100)}%`,
                            backgroundColor: doneSubs === subtasks.length ? 'var(--success)' : 'var(--primary)',
                          },
                        }),
                      ]),
                    ]
                  ),
                  isSubsExpanded
                    ? el(
                        'div',
                        { className: 'kanban-subtask-list' },
                        subtasks.map((sub) =>
                          el('label', { className: `kanban-subtask-item ${sub.completed ? 'done' : ''}` }, [
                            el('input', {
                              type: 'checkbox',
                              checked: sub.completed,
                              onChange: () => toggleSubtask(task.id, sub.id),
                            }),
                            el('span', { textContent: sub.title }),
                          ])
                        )
                      )
                    : null,
                ])
              : null;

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
              subtaskWidget,
              el('div', { className: 'kanban-card-actions' }, [
                moveSelect,
                el('div', { style: { display: 'flex', gap: '4px' } }, [
                  task.status !== 'completed'
                    ? el(
                        'button',
                        {
                          type: 'button',
                          className: `row-action-btn ai-sparkle-btn ${aiBusyTaskIds.has(task.id) ? 'is-loading' : ''}`,
                          disabled: aiBusyTaskIds.has(task.id),
                          title: aiBusyTaskIds.has(task.id)
                            ? 'Breaking down with AI...'
                            : 'Break down into subtasks with AI',
                          ariaLabel: `Break down ${task.title} into subtasks with AI`,
                          onClick: () => runAITaskBreakdown(task, { expandKanban: true }),
                        },
                        [
                          icon(
                            aiBusyTaskIds.has(task.id) ? 'loader-2' : 'sparkles',
                            13,
                            aiBusyTaskIds.has(task.id) ? 'spin-icon' : ''
                          ),
                        ]
                      )
                    : null,
                  task.status !== 'completed'
                    ? el(
                        'button',
                        {
                          type: 'button',
                          className: 'row-action-btn',
                          title: 'Start Focus Session',
                          ariaLabel: `Start focus timer for ${task.title}`,
                          onClick: () => {
                            sessionStorage.setItem('taskflow_focus_task', task.id);
                            navigateTo('focus');
                          },
                        },
                        [icon('play', 13)]
                      )
                    : null,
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
              ]),
            ]
          );
          colBody.appendChild(card);
        });
      }

      const colEl = el(
        'section',
        {
          className: `kanban-col ${isOverWip ? 'is-wip-exceeded' : ''}`,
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
            moveWithWipNotice(id, col.key, col.title);
          },
        },
        [
          el('div', { className: `kanban-col-header ${isOverWip ? 'is-wip-exceeded' : ''}` }, [
            el('div', { className: 'kanban-col-title' }, [
              el('span', {
                className: 'priority-dot',
                style: { backgroundColor: col.dotColor, width: '9px', height: '9px' },
                ariaHidden: 'true',
              }),
              el('span', { textContent: col.title }),
              el('span', {
                className: `mono ${isOverWip ? 'text-warning' : 'text-muted'}`,
                textContent: wipLimit > 0 ? `${totalInCol}/${wipLimit}` : String(totalInCol),
              }),
            ]),
            el('div', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, [
              wipSelect,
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
          ]),
          colBody,
        ]
      );

      return colEl;
    })
  );

  container.innerHTML = '';
  container.append(header, toolbar, board);
  refreshIcons(container);
}

export function openSmartViewModal(existingView = null, presetFilters = null) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;
  modalRoot.innerHTML = '';

  const state = getState();
  const isEdit = Boolean(existingView);
  const f = existingView?.filters || presetFilters || {
    search: '',
    status: 'active',
    priority: 'all',
    projectId: 'all',
    tag: 'all',
    dueScope: 'all',
  };

  const allTags = [...new Set(state.tasks.flatMap((t) => t.tags || []))].sort();

  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  };

  const nameInput = el('input', {
    type: 'text',
    id: 'sv-name-input',
    className: 'form-input',
    value: existingView ? existingView.name : '',
    placeholder: 'e.g., Urgent Engineering This Week',
    required: true,
    maxLength: 50,
  });
  const nameErr = el('span', { className: 'form-error', hidden: true });

  const iconSelect = el(
    'select',
    { id: 'sv-icon-input', className: 'form-select' },
    [
      ['bookmark', 'Bookmark'],
      ['flame', 'Flame / Urgent'],
      ['repeat', 'Repeat / Ritual'],
      ['star', 'Star / Highlight'],
      ['zap', 'Zap / Quick Wins'],
      ['clock', 'Clock / Due'],
    ].map(([val, lbl]) =>
      el('option', { value: val, textContent: lbl, selected: (existingView?.icon || 'bookmark') === val })
    )
  );

  const statusSelect = el('select', { id: 'sv-status-input', className: 'form-select' }, [
    el('option', { value: 'active', textContent: 'Active (To Do & In Progress)', selected: f.status === 'active' }),
    el('option', { value: 'all', textContent: 'All Non-Archived', selected: f.status === 'all' }),
    el('option', { value: 'todo', textContent: 'To Do', selected: f.status === 'todo' }),
    el('option', { value: 'in_progress', textContent: 'In Progress', selected: f.status === 'in_progress' }),
    el('option', { value: 'completed', textContent: 'Completed', selected: f.status === 'completed' }),
  ]);

  const prioritySelect = el('select', { id: 'sv-priority-input', className: 'form-select' }, [
    el('option', { value: 'all', textContent: 'Any Priority', selected: f.priority === 'all' }),
    el('option', { value: 'urgent_or_high', textContent: 'High or Urgent', selected: f.priority === 'urgent_or_high' }),
    el('option', { value: 'urgent', textContent: 'Urgent Only', selected: f.priority === 'urgent' }),
    el('option', { value: 'high', textContent: 'High Only', selected: f.priority === 'high' }),
    el('option', { value: 'medium', textContent: 'Medium Only', selected: f.priority === 'medium' }),
    el('option', { value: 'low', textContent: 'Low Only', selected: f.priority === 'low' }),
  ]);

  const dueScopeSelect = el('select', { id: 'sv-due-input', className: 'form-select' }, [
    el('option', { value: 'all', textContent: 'Any Schedule', selected: f.dueScope === 'all' }),
    el('option', { value: 'today', textContent: 'Due Today', selected: f.dueScope === 'today' }),
    el('option', { value: 'week', textContent: 'Due Next 7 Days', selected: f.dueScope === 'week' }),
    el('option', { value: 'overdue', textContent: 'Overdue Only', selected: f.dueScope === 'overdue' }),
    el('option', { value: 'recurring', textContent: 'Recurring Tasks Only', selected: f.dueScope === 'recurring' }),
  ]);

  const projectSelect = el('select', { id: 'sv-project-input', className: 'form-select' }, [
    el('option', { value: 'all', textContent: 'All Projects', selected: f.projectId === 'all' }),
    ...state.projects.map((p) =>
      el('option', { value: p.id, textContent: p.name, selected: f.projectId === p.id })
    ),
  ]);

  const tagSelect = el('select', { id: 'sv-tag-input', className: 'form-select' }, [
    el('option', { value: 'all', textContent: 'All Tags', selected: (f.tag || 'all') === 'all' }),
    ...allTags.map((tg) =>
      el('option', { value: tg, textContent: `#${tg}`, selected: f.tag === tg })
    ),
  ]);

  const searchInput = el('input', {
    type: 'text',
    id: 'sv-search-input',
    className: 'form-input',
    value: f.search || '',
    placeholder: 'Optional keyword filter...',
  });

  const form = el(
    'form',
    {
      className: 'form-grid',
      onSubmit: (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) {
          nameErr.textContent = 'Smart view name is required.';
          nameErr.hidden = false;
          nameInput.focus();
          return;
        }
        nameErr.hidden = true;
        const payload = {
          name,
          icon: iconSelect.value,
          filters: {
            search: searchInput.value.trim(),
            status: statusSelect.value,
            priority: prioritySelect.value,
            dueScope: dueScopeSelect.value,
            projectId: projectSelect.value,
            tag: tagSelect.value,
          },
        };
        if (isEdit) {
          updateSmartView(existingView.id, payload);
          showToast(`Updated smart view "${name}".`, 'success');
        } else {
          const created = addSmartView(payload);
          showToast(`Pinned "${name}" to sidebar.`, 'success');
          if (created) navigateTo('smart', created.id);
        }
        close();
      },
    },
    [
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', htmlFor: 'sv-name-input', textContent: 'View Name *' }),
        nameInput,
        nameErr,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', htmlFor: 'sv-icon-input', textContent: 'Sidebar Icon' }),
        iconSelect,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', htmlFor: 'sv-status-input', textContent: 'Status' }),
        statusSelect,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', htmlFor: 'sv-priority-input', textContent: 'Priority' }),
        prioritySelect,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', htmlFor: 'sv-due-input', textContent: 'Schedule Scope' }),
        dueScopeSelect,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', htmlFor: 'sv-project-input', textContent: 'Project' }),
        projectSelect,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', htmlFor: 'sv-tag-input', textContent: 'Tag' }),
        tagSelect,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', htmlFor: 'sv-search-input', textContent: 'Keyword' }),
        searchInput,
      ]),
    ]
  );

  const backdrop = el(
    'div',
    {
      className: 'modal-backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'sv-modal-title',
      onClick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    [
      el('div', { className: 'modal-dialog' }, [
        el('div', { className: 'modal-header' }, [
          el('h2', {
            id: 'sv-modal-title',
            className: 'modal-title',
            textContent: isEdit ? 'Edit Smart View' : 'Pin Custom Smart View',
          }),
          el(
            'button',
            { type: 'button', className: 'row-action-btn', ariaLabel: 'Close', onClick: close },
            [icon('x', 16)]
          ),
        ]),
        el('div', { className: 'modal-body' }, [form]),
        el('div', { className: 'modal-footer' }, [
          el('button', { type: 'button', className: 'btn btn-secondary', textContent: 'Cancel', onClick: close }),
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            textContent: isEdit ? 'Save Smart View' : 'Pin to Sidebar',
            onClick: () => form.requestSubmit(),
          }),
        ]),
      ]),
    ]
  );

  modalRoot.appendChild(backdrop);
  refreshIcons(backdrop);
  document.addEventListener('keydown', onKey);
  nameInput.focus();
}

export function renderSmartView(container, viewId) {
  const state = getState();
  const view = state.smartViews.find((v) => v.id === viewId);

  if (!view) {
    container.innerHTML = '';
    container.appendChild(
      el('div', { className: 'surface-card' }, [
        el('div', { className: 'empty-state' }, [
          el('div', { className: 'empty-icon' }, [icon('bookmark', 20)]),
          el('h3', { className: 'empty-title', textContent: 'Smart view not found' }),
          el('p', {
            className: 'empty-desc',
            textContent: 'This smart view may have been unpinned or deleted.',
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            textContent: 'Return to My Tasks',
            onClick: () => navigateTo('tasks'),
          }),
        ]),
      ])
    );
    refreshIcons(container);
    return;
  }

  const today = toISODate();
  const matching = sortTasks(
    state.tasks.filter((t) => matchesSmartView(t, view, today)),
    'priority'
  );

  const f = view.filters;
  const criteria = [];
  if (f.status !== 'active') criteria.push(`Status: ${f.status}`);
  if (f.priority !== 'all') criteria.push(`Priority: ${f.priority.replace(/_/g, ' ')}`);
  if (f.dueScope !== 'all') criteria.push(`Schedule: ${f.dueScope}`);
  if (f.projectId !== 'all') {
    const p = state.projects.find((pr) => pr.id === f.projectId);
    if (p) criteria.push(`Project: ${p.name}`);
  }
  if (f.tag && f.tag !== 'all') criteria.push(`Tag: #${f.tag}`);
  if (f.search) criteria.push(`Keyword: "${f.search}"`);

  const defaults = {};
  if (f.priority === 'urgent' || f.priority === 'high' || f.priority === 'medium' || f.priority === 'low') {
    defaults.priority = f.priority;
  } else if (f.priority === 'urgent_or_high') {
    defaults.priority = 'high';
  }
  if (f.projectId !== 'all') defaults.projectId = f.projectId;
  if (f.dueScope === 'today') defaults.dueDate = today;
  if (f.dueScope === 'recurring') defaults.recurrence = 'weekly';
  if (f.tag && f.tag !== 'all') defaults.tags = [f.tag];

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: view.name }),
      el('p', {
        className: 'page-subtitle',
        textContent:
          criteria.length > 0
            ? `${matching.length} matching task${matching.length === 1 ? '' : 's'} · ${criteria.join(' · ')}`
            : `${matching.length} matching task${matching.length === 1 ? '' : 's'}`,
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onClick: () => openSmartViewModal(view),
        },
        [icon('sliders-horizontal', 14), el('span', { textContent: 'Edit Filters' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onClick: () => {
            const csv = generateTasksCSV({ ...state, tasks: matching });
            downloadTextFile(exportTodayCSVFilename(), csv, 'text/csv;charset=utf-8');
            showToast(`Exported ${matching.length} task${matching.length === 1 ? '' : 's'} to CSV.`, 'success');
          },
        },
        [icon('file-spreadsheet', 14), el('span', { textContent: 'Export CSV' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-ghost btn-sm',
          onClick: () => {
            deleteSmartView(view.id);
            navigateTo('tasks');
          },
        },
        [icon('bookmark-minus', 14), el('span', { textContent: 'Unpin' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          onClick: () => openTaskModal(null, defaults),
        },
        [icon('plus', 15), el('span', { textContent: 'Add Matching Task' })]
      ),
    ]),
  ]);

  const card = el('div', { className: 'surface-card', style: { padding: '0' } });
  if (matching.length === 0) {
    card.appendChild(
      el('div', { className: 'empty-state' }, [
        el('div', { className: 'empty-icon' }, [icon(view.icon || 'bookmark', 20)]),
        el('h3', { className: 'empty-title', textContent: `No tasks in "${view.name}"` }),
        el('p', {
          className: 'empty-desc',
          textContent: 'Tasks matching this smart view filter will appear here automatically.',
        }),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            onClick: () => openTaskModal(null, defaults),
          },
          [icon('plus', 14), el('span', { textContent: 'Add Matching Task' })]
        ),
      ])
    );
  } else {
    card.appendChild(
      el(
        'div',
        { className: 'task-list' },
        matching.map((t) => createTaskRow(t, { showReschedule: true }))
      )
    );
  }

  container.innerHTML = '';
  container.append(header, card);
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
