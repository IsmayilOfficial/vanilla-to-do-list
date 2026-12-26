import {
  addGoal,
  deleteGoal,
  getState,
  loadSampleWorkspace,
  toggleGoalMilestone,
  updateGoal,
} from './state.js';
import { openTaskModal } from './tasks.js';
import {
  el,
  formatDisplayDate,
  generateId,
  icon,
  refreshIcons,
  showConfirmDialog,
  showToast,
} from './utils.js';

export function openGoalModal(existingGoal = null) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;
  modalRoot.innerHTML = '';

  const isEdit = Boolean(existingGoal);
  const goal = existingGoal || {
    title: '',
    description: '',
    targetDate: '',
    status: 'active',
    milestones: [],
  };

  let milestonesDraft = Array.isArray(goal.milestones)
    ? goal.milestones.map((m) => ({ ...m }))
    : [];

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

  const titleInput = el('input', {
    type: 'text',
    id: 'goal-title-input',
    className: 'form-input',
    value: goal.title,
    placeholder: 'e.g., Complete Full-Stack Certification',
    required: true,
    maxLength: 160,
  });
  const titleErr = el('span', { className: 'form-error', hidden: true });

  const descInput = el('textarea', {
    id: 'goal-desc-input',
    className: 'form-textarea',
    placeholder: 'Why this goal matters and measurable outcome...',
  });
  descInput.value = goal.description || '';

  const targetDateInput = el('input', {
    type: 'date',
    id: 'goal-date-input',
    className: 'form-input',
    value: goal.targetDate || '',
  });

  const statusSelect = el('select', { id: 'goal-status-input', className: 'form-select' }, [
    el('option', { value: 'active', textContent: 'Active', selected: goal.status === 'active' }),
    el('option', { value: 'completed', textContent: 'Completed', selected: goal.status === 'completed' }),
  ]);

  const milestonesListEl = el('div');
  const newMilestoneInput = el('input', {
    type: 'text',
    className: 'form-input',
    placeholder: 'Add a milestone...',
  });

  const renderMilestoneDrafts = () => {
    milestonesListEl.innerHTML = '';
    milestonesDraft.forEach((m, idx) => {
      milestonesListEl.appendChild(
        el('div', { className: 'subtask-editor-row' }, [
          el('input', {
            type: 'checkbox',
            checked: m.completed,
            onChange: (e) => {
              milestonesDraft[idx].completed = e.target.checked;
            },
          }),
          el('input', {
            type: 'text',
            className: 'form-input',
            value: m.title,
            onInput: (e) => {
              milestonesDraft[idx].title = e.target.value;
            },
          }),
          el(
            'button',
            {
              type: 'button',
              className: 'row-action-btn danger',
              ariaLabel: 'Remove milestone',
              onClick: () => {
                milestonesDraft.splice(idx, 1);
                renderMilestoneDrafts();
              },
            },
            [icon('trash-2', 14)]
          ),
        ])
      );
    });
    refreshIcons(milestonesListEl);
  };
  renderMilestoneDrafts();

  const addMilestoneStep = () => {
    const val = newMilestoneInput.value.trim();
    if (!val) return;
    milestonesDraft.push({ id: generateId('mil'), title: val, completed: false });
    newMilestoneInput.value = '';
    renderMilestoneDrafts();
    newMilestoneInput.focus();
  };

  newMilestoneInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addMilestoneStep();
    }
  });

  const form = el('form', {
    className: 'form-grid',
    onSubmit: (e) => {
      e.preventDefault();
      const title = titleInput.value.trim();
      if (!title) {
        titleErr.textContent = 'Goal title is required.';
        titleErr.hidden = false;
        titleInput.focus();
        return;
      }
      titleErr.hidden = true;

      const payload = {
        title,
        description: descInput.value.trim(),
        targetDate: targetDateInput.value,
        status: statusSelect.value,
        milestones: milestonesDraft.filter((m) => m.title.trim()),
      };

      if (isEdit) {
        updateGoal(goal.id, payload);
        showToast('Goal updated.', 'success');
      } else {
        addGoal(payload);
        showToast('Goal created.', 'success');
      }
      close();
    },
  }, [
    el('div', { className: 'form-field full' }, [
      el('label', { className: 'form-label', htmlFor: 'goal-title-input', textContent: 'Goal Title *' }),
      titleInput,
      titleErr,
    ]),
    el('div', { className: 'form-field full' }, [
      el('label', { className: 'form-label', htmlFor: 'goal-desc-input', textContent: 'Description' }),
      descInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'goal-date-input', textContent: 'Target Date' }),
      targetDateInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'goal-status-input', textContent: 'Status' }),
      statusSelect,
    ]),
    el('div', { className: 'form-field full' }, [
      el('label', { className: 'form-label', textContent: 'Milestones' }),
      milestonesListEl,
      el('div', { style: { display: 'flex', gap: '8px' } }, [
        newMilestoneInput,
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          textContent: 'Add Milestone',
          onClick: addMilestoneStep,
        }),
      ]),
    ]),
  ]);

  const backdrop = el(
    'div',
    {
      className: 'modal-backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'goal-modal-title',
      onClick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    [
      el('div', { className: 'modal-dialog' }, [
        el('div', { className: 'modal-header' }, [
          el('h2', {
            id: 'goal-modal-title',
            className: 'modal-title',
            textContent: isEdit ? 'Edit Goal' : 'Create New Goal',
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
            textContent: isEdit ? 'Save Goal' : 'Create Goal',
            onClick: () => form.requestSubmit(),
          }),
        ]),
      ]),
    ]
  );

  modalRoot.appendChild(backdrop);
  refreshIcons(backdrop);
  document.addEventListener('keydown', onKey);
  titleInput.focus();
}

export function renderGoalsView(container) {
  const state = getState();

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Goals' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Define personal objectives, track milestones, and link actionable tasks',
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openGoalModal(),
        },
        [icon('target', 16), el('span', { textContent: 'New Goal' })]
      ),
    ]),
  ]);

  container.innerHTML = '';
  container.appendChild(header);

  if (state.goals.length === 0) {
    container.appendChild(
      el('div', { className: 'surface-card' }, [
        el('div', { className: 'empty-state' }, [
          el('div', { className: 'empty-icon' }, [icon('target', 20)]),
          el('h3', { className: 'empty-title', textContent: 'No goals set yet' }),
          el('p', {
            className: 'empty-desc',
            textContent: 'Set measurable targets with milestones and connect tasks to track real progress.',
          }),
          el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' } }, [
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-primary',
                onClick: () => openGoalModal(),
              },
              [icon('plus', 15), el('span', { textContent: 'Create First Goal' })]
            ),
            el(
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
            ),
          ]),
        ]),
      ])
    );
    refreshIcons(container);
    return;
  }

  const grid = el(
    'div',
    { className: 'cards-grid' },
    state.goals.map((goal) => {
      const linkedTasks = state.tasks.filter((t) => t.goalId === goal.id && t.status !== 'archived');
      const doneTasks = linkedTasks.filter((t) => t.status === 'completed').length;
      const totalMilestones = goal.milestones.length;
      const doneMilestones = goal.milestones.filter((m) => m.completed).length;

      let pct = 0;
      if (goal.status === 'completed') {
        pct = 100;
      } else if (totalMilestones + linkedTasks.length > 0) {
        pct = Math.round(
          ((doneMilestones + doneTasks) / (totalMilestones + linkedTasks.length)) * 100
        );
      }

      return el('article', { className: 'entity-card' }, [
        el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' } }, [
          el('div', { style: { minWidth: '0' } }, [
            el('h2', {
              className: 'section-title',
              style: goal.status === 'completed' ? { textDecoration: 'line-through', color: 'var(--text-muted)' } : {},
              textContent: goal.title,
            }),
            el('div', { className: 'meta-line' }, [
              el('span', {
                className: goal.status === 'completed' ? 'text-success' : '',
                textContent: goal.status === 'completed' ? 'Completed' : 'Active',
              }),
              goal.targetDate
                ? el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' })
                : null,
              goal.targetDate ? el('span', { textContent: `Target ${formatDisplayDate(goal.targetDate)}` }) : null,
              el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }),
              el('span', { textContent: `${doneTasks}/${linkedTasks.length} linked tasks` }),
            ]),
          ]),
          el('div', { style: { display: 'flex', gap: '4px' } }, [
            el(
              'button',
              {
                type: 'button',
                className: 'row-action-btn',
                ariaLabel: `Edit ${goal.title}`,
                onClick: () => openGoalModal(goal),
              },
              [icon('pencil', 14)]
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'row-action-btn danger',
                ariaLabel: `Delete ${goal.title}`,
                onClick: async () => {
                  const ok = await showConfirmDialog({
                    title: 'Delete Goal',
                    message: `Delete goal "${goal.title}"?`,
                    confirmLabel: 'Delete Goal',
                  });
                  if (ok) {
                    deleteGoal(goal.id);
                    showToast('Goal deleted.', 'info');
                  }
                },
              },
              [icon('trash-2', 14)]
            ),
          ]),
        ]),
        goal.description ? el('p', { className: 'task-desc', textContent: goal.description }) : null,
        el('div', {}, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '6px' } }, [
            el('span', { className: 'text-muted', textContent: 'Overall Progress' }),
            el('span', { className: 'mono', textContent: `${pct}%` }),
          ]),
          el('div', { className: 'progress-track' }, [
            el('div', {
              className: 'progress-fill',
              style: { width: `${pct}%`, backgroundColor: goal.status === 'completed' ? 'var(--success)' : 'var(--primary)' },
            }),
          ]),
        ]),
        goal.milestones.length > 0
          ? el(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '4px' } },
              goal.milestones.map((m) =>
                el('label', {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '0.8125rem',
                    cursor: 'pointer',
                    color: m.completed ? 'var(--text-muted)' : 'var(--text-secondary)',
                    textDecoration: m.completed ? 'line-through' : 'none',
                  },
                }, [
                  el('input', {
                    type: 'checkbox',
                    checked: m.completed,
                    style: { accentColor: 'var(--primary)' },
                    onChange: () => toggleGoalMilestone(goal.id, m.id),
                  }),
                  el('span', { textContent: m.title }),
                ])
              )
            )
          : null,
        el('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', marginTop: 'auto', paddingTop: '6px' } }, [
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            textContent: goal.status === 'completed' ? 'Reopen Goal' : 'Mark Completed',
            onClick: () => {
              const next = goal.status === 'completed' ? 'active' : 'completed';
              updateGoal(goal.id, { status: next });
              showToast(next === 'completed' ? 'Goal marked completed!' : 'Goal reopened.', 'success');
            },
          }),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              onClick: () => openTaskModal(null, { goalId: goal.id }),
            },
            [icon('plus', 14), el('span', { textContent: 'Link Task' })]
          ),
        ]),
      ]);
    })
  );

  container.appendChild(grid);
  refreshIcons(container);
}
