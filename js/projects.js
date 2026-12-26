import { addProject, deleteProject, getState, loadSampleWorkspace, updateProject } from './state.js';
import { createTaskRow, openTaskModal } from './tasks.js';
import {
  el,
  formatDisplayDate,
  icon,
  refreshIcons,
  showConfirmDialog,
  showToast,
} from './utils.js';

const PROJECT_COLORS = [
  '#8B5CF6',
  '#22D3EE',
  '#22C55E',
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#3B82F6',
];

let activeProjectId = null;

export function openProjectModal(existingProject = null) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;
  modalRoot.innerHTML = '';

  const isEdit = Boolean(existingProject);
  const proj = existingProject || {
    name: '',
    description: '',
    color: '#8B5CF6',
    startDate: '',
    deadline: '',
    status: 'active',
  };

  let selectedColor = proj.color || '#8B5CF6';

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
    id: 'proj-name-input',
    className: 'form-input',
    value: proj.name,
    placeholder: 'e.g., Mobile App Redesign',
    required: true,
    maxLength: 120,
  });
  const nameErr = el('span', { className: 'form-error', hidden: true });

  const descInput = el('textarea', {
    id: 'proj-desc-input',
    className: 'form-textarea',
    placeholder: 'Project scope and objectives...',
  });
  descInput.value = proj.description || '';

  const startInput = el('input', {
    type: 'date',
    id: 'proj-start-input',
    className: 'form-input',
    value: proj.startDate || '',
  });

  const deadlineInput = el('input', {
    type: 'date',
    id: 'proj-deadline-input',
    className: 'form-input',
    value: proj.deadline || '',
  });

  const statusSelect = el('select', { id: 'proj-status-input', className: 'form-select' }, [
    el('option', { value: 'active', textContent: 'Active', selected: proj.status === 'active' }),
    el('option', { value: 'on_hold', textContent: 'On Hold', selected: proj.status === 'on_hold' }),
    el('option', { value: 'completed', textContent: 'Completed', selected: proj.status === 'completed' }),
  ]);

  const colorRow = el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } });
  const renderColors = () => {
    colorRow.innerHTML = '';
    PROJECT_COLORS.forEach((c) => {
      colorRow.appendChild(
        el('button', {
          type: 'button',
          ariaLabel: `Select color ${c}`,
          style: {
            width: '28px',
            height: '28px',
            borderRadius: '6px',
            backgroundColor: c,
            border: selectedColor === c ? '2px solid var(--text-main)' : '2px solid transparent',
          },
          onClick: () => {
            selectedColor = c;
            renderColors();
          },
        })
      );
    });
  };
  renderColors();

  const form = el('form', {
    className: 'form-grid',
    onSubmit: (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      if (!name) {
        nameErr.textContent = 'Project name is required.';
        nameErr.hidden = false;
        nameInput.focus();
        return;
      }
      nameErr.hidden = true;

      const payload = {
        name,
        description: descInput.value.trim(),
        color: selectedColor,
        startDate: startInput.value,
        deadline: deadlineInput.value,
        status: statusSelect.value,
      };

      if (isEdit) {
        updateProject(proj.id, payload);
        showToast('Project updated.', 'success');
      } else {
        const created = addProject(payload);
        if (created) activeProjectId = created.id;
        showToast('Project created.', 'success');
      }
      close();
    },
  }, [
    el('div', { className: 'form-field full' }, [
      el('label', { className: 'form-label', htmlFor: 'proj-name-input', textContent: 'Project Name *' }),
      nameInput,
      nameErr,
    ]),
    el('div', { className: 'form-field full' }, [
      el('label', { className: 'form-label', htmlFor: 'proj-desc-input', textContent: 'Description' }),
      descInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'proj-start-input', textContent: 'Start Date' }),
      startInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'proj-deadline-input', textContent: 'Deadline' }),
      deadlineInput,
    ]),
    el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', htmlFor: 'proj-status-input', textContent: 'Status' }),
      statusSelect,
    ]),
    el('div', { className: 'form-field' }, [
      el('span', { className: 'form-label', textContent: 'Accent Color' }),
      colorRow,
    ]),
  ]);

  const backdrop = el(
    'div',
    {
      className: 'modal-backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'project-modal-title',
      onClick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    [
      el('div', { className: 'modal-dialog' }, [
        el('div', { className: 'modal-header' }, [
          el('h2', {
            id: 'project-modal-title',
            className: 'modal-title',
            textContent: isEdit ? 'Edit Project' : 'Create New Project',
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
            textContent: isEdit ? 'Save Project' : 'Create Project',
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

export function renderProjectsView(container) {
  const state = getState();

  if (activeProjectId && !state.projects.some((p) => p.id === activeProjectId)) {
    activeProjectId = null;
  }

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Projects' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Organize multi-step initiatives, track completion rates, and manage timelines',
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openProjectModal(),
        },
        [icon('folder-plus', 16), el('span', { textContent: 'New Project' })]
      ),
    ]),
  ]);

  container.innerHTML = '';
  container.appendChild(header);

  if (state.projects.length === 0) {
    container.appendChild(
      el('div', { className: 'surface-card' }, [
        el('div', { className: 'empty-state' }, [
          el('div', { className: 'empty-icon' }, [icon('folder-kanban', 20)]),
          el('h3', { className: 'empty-title', textContent: 'No projects yet' }),
          el('p', {
            className: 'empty-desc',
            textContent: 'Group related tasks into projects to monitor progress and deadlines.',
          }),
          el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' } }, [
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-primary',
                onClick: () => openProjectModal(),
              },
              [icon('plus', 15), el('span', { textContent: 'Create First Project' })]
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
    { className: 'cards-grid', style: { marginBottom: '24px' } },
    state.projects.map((proj) => {
      const assoc = state.tasks.filter((t) => t.projectId === proj.id && t.status !== 'archived');
      const done = assoc.filter((t) => t.status === 'completed').length;
      const pending = assoc.length - done;
      const pct = assoc.length > 0 ? Math.round((done / assoc.length) * 100) : 0;
      const statusText =
        proj.status === 'completed' ? 'Completed' : proj.status === 'on_hold' ? 'On Hold' : 'Active';

      return el(
        'article',
        {
          className: 'entity-card',
          style: {
            borderColor: activeProjectId === proj.id ? 'var(--primary)' : '',
          },
        },
        [
          el('div', { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' } }, [
            el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: '0' } }, [
              el('span', { className: 'project-swatch', style: { backgroundColor: proj.color } }),
              el('button', {
                type: 'button',
                className: 'section-title',
                style: { textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                textContent: proj.name,
                onClick: () => {
                  activeProjectId = activeProjectId === proj.id ? null : proj.id;
                  renderProjectsView(container);
                },
              }),
            ]),
            el('div', { style: { display: 'flex', gap: '4px' } }, [
              el(
                'button',
                {
                  type: 'button',
                  className: 'row-action-btn',
                  ariaLabel: `Edit ${proj.name}`,
                  onClick: () => openProjectModal(proj),
                },
                [icon('pencil', 14)]
              ),
              el(
                'button',
                {
                  type: 'button',
                  className: 'row-action-btn danger',
                  ariaLabel: `Delete ${proj.name}`,
                  onClick: async () => {
                    const ok = await showConfirmDialog({
                      title: 'Delete Project',
                      message: `Delete "${proj.name}"? Associated tasks will remain in My Tasks without a project.`,
                      confirmLabel: 'Delete Project',
                    });
                    if (ok) {
                      deleteProject(proj.id);
                      showToast('Project deleted.', 'info');
                    }
                  },
                },
                [icon('trash-2', 14)]
              ),
            ]),
          ]),
          proj.description
            ? el('p', { className: 'task-desc', textContent: proj.description })
            : null,
          el('div', { className: 'meta-line' }, [
            el('span', { textContent: statusText }),
            el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }),
            el('span', { textContent: `${done}/${assoc.length} tasks` }),
            proj.deadline
              ? el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' })
              : null,
            proj.deadline ? el('span', { textContent: `Due ${formatDisplayDate(proj.deadline)}` }) : null,
          ]),
          el('div', {}, [
            el('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '6px' } }, [
              el('span', { className: 'text-muted', textContent: `${pending} pending` }),
              el('span', { className: 'mono', textContent: `${pct}%` }),
            ]),
            el('div', { className: 'progress-track' }, [
              el('div', { className: 'progress-fill', style: { width: `${pct}%`, backgroundColor: proj.color } }),
            ]),
          ]),
          el('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', marginTop: '4px' } }, [
            el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-sm',
              textContent: activeProjectId === proj.id ? 'Hide Tasks' : 'View Tasks',
              onClick: () => {
                activeProjectId = activeProjectId === proj.id ? null : proj.id;
                renderProjectsView(container);
              },
            }),
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-ghost btn-sm',
                onClick: () => openTaskModal(null, { projectId: proj.id }),
              },
              [icon('plus', 14), el('span', { textContent: 'Add Task' })]
            ),
          ]),
        ]
      );
    })
  );

  container.appendChild(grid);

  const selectedProj = state.projects.find((p) => p.id === activeProjectId) || state.projects[0];
  if (selectedProj) {
    const projTasks = state.tasks.filter(
      (t) => t.projectId === selectedProj.id && t.status !== 'archived'
    );
    const done = projTasks.filter((t) => t.status === 'completed').length;
    const pct = projTasks.length > 0 ? Math.round((done / projTasks.length) * 100) : 0;

    const detailCard = el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('div', {}, [
          el('h2', { className: 'section-title', textContent: `${selectedProj.name} — Dashboard` }),
          el('div', { className: 'meta-line' }, [
            el('span', { textContent: `Total: ${projTasks.length}` }),
            el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }),
            el('span', { textContent: `Completed: ${done}` }),
            el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }),
            el('span', { textContent: `Completion: ${pct}%` }),
            selectedProj.startDate || selectedProj.deadline
              ? el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' })
              : null,
            selectedProj.startDate || selectedProj.deadline
              ? el('span', {
                  textContent: `Timeline: ${selectedProj.startDate || 'Start'} → ${selectedProj.deadline || 'Ongoing'}`,
                })
              : null,
          ]),
        ]),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            onClick: () => openTaskModal(null, { projectId: selectedProj.id }),
          },
          [icon('plus', 14), el('span', { textContent: 'Add Task' })]
        ),
      ]),
      projTasks.length === 0
        ? el('div', { className: 'empty-state', style: { padding: '24px' } }, [
            el('p', { className: 'empty-desc', textContent: 'No tasks assigned to this project yet.' }),
          ])
        : el(
            'div',
            { className: 'task-list' },
            projTasks.map((t) => createTaskRow(t))
          ),
    ]);
    container.appendChild(detailCard);
  }

  refreshIcons(container);
}
