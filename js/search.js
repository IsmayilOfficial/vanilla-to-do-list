import {
  addTask,
  canRedo,
  canUndo,
  clearSampleWorkspace,
  getState,
  hasSampleData,
  loadSampleWorkspace,
  redoLastAction,
  undoLastAction,
} from './state.js';
import { navigateTo } from './router.js';
import { openSmartViewModal, openTaskModal } from './tasks.js';
import { openProjectModal } from './projects.js';
import { openGoalModal } from './goals.js';
import { buildParsedSummaryItems, parseNaturalTaskInput } from './nlp.js';
import {
  downloadTextFile,
  exportTodayCSVFilename,
  exportTodayICSFilename,
  generateCalendarICS,
  generateTasksCSV,
} from './exports.js';
import { el, icon, refreshIcons, showToast } from './utils.js';

export function openCommandPalette({ onThemeChange } = {}) {
  const root = document.getElementById('palette-root');
  if (!root) return;
  root.innerHTML = '';

  let query = '';
  let selectedIdx = 0;
  let currentItems = [];

  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
  };

  const buildItems = () => {
    const state = getState();
    const q = query.trim().toLowerCase();
    const items = [];

    // Quick Actions
    const actions = [
      {
        kind: 'Action',
        title: 'Create New Task',
        meta: 'Shortcut: N',
        iconName: 'plus-circle',
        run: () => openTaskModal(),
      },
      {
        kind: 'Action',
        title: 'Create New Project',
        meta: 'Projects',
        iconName: 'folder-plus',
        run: () => openProjectModal(),
      },
      {
        kind: 'Action',
        title: 'Create New Goal',
        meta: 'Goals',
        iconName: 'target',
        run: () => openGoalModal(),
      },
      {
        kind: 'Action',
        title: 'Pin Custom Smart View',
        meta: 'Sidebar',
        iconName: 'bookmark-plus',
        run: () => openSmartViewModal(),
      },
      {
        kind: 'Export',
        title: 'Export Tasks as CSV',
        meta: 'Spreadsheet',
        iconName: 'file-spreadsheet',
        run: () => {
          const csv = generateTasksCSV(getState());
          downloadTextFile(exportTodayCSVFilename(), csv, 'text/csv;charset=utf-8');
          showToast('Exported tasks as CSV.', 'success');
        },
      },
      {
        kind: 'Export',
        title: 'Export Calendar (.ics)',
        meta: 'iCalendar',
        iconName: 'calendar-arrow-down',
        run: () => {
          const ics = generateCalendarICS(getState());
          downloadTextFile(exportTodayICSFilename(), ics, 'text/calendar;charset=utf-8');
          showToast('Exported schedule as .ics.', 'success');
        },
      },
      ...(canUndo()
        ? [
            {
              kind: 'Action',
              title: 'Undo Last Action',
              meta: 'Shortcut: Cmd/Ctrl + Z',
              iconName: 'undo-2',
              run: () => undoLastAction(),
            },
          ]
        : []),
      ...(canRedo()
        ? [
            {
              kind: 'Action',
              title: 'Redo Undone Action',
              meta: 'Shortcut: Cmd/Ctrl + Shift + Z',
              iconName: 'redo-2',
              run: () => redoLastAction(),
            },
          ]
        : []),
      {
        kind: 'Action',
        title: hasSampleData() ? 'Clear Sample Workspace Data' : 'Load Sample Workspace Data',
        meta: 'Sample toggle',
        iconName: 'sparkles',
        run: () => {
          if (hasSampleData()) {
            const count = clearSampleWorkspace();
            showToast(`Removed ${count} sample item${count === 1 ? '' : 's'}.`, 'info');
          } else {
            loadSampleWorkspace();
            showToast('Sample workspace loaded.', 'success');
          }
        },
      },
      {
        kind: 'Navigate',
        title: 'Go to Overview',
        meta: 'Dashboard',
        iconName: 'layout-dashboard',
        run: () => navigateTo('overview'),
      },
      {
        kind: 'Navigate',
        title: 'Go to My Tasks',
        meta: 'Tasks',
        iconName: 'check-square',
        run: () => navigateTo('tasks'),
      },
      {
        kind: 'Navigate',
        title: 'Go to Today',
        meta: 'Daily view',
        iconName: 'sun',
        run: () => navigateTo('today'),
      },
      {
        kind: 'Navigate',
        title: 'Go to Upcoming',
        meta: 'Deadlines',
        iconName: 'calendar-clock',
        run: () => navigateTo('upcoming'),
      },
      {
        kind: 'Navigate',
        title: 'Open Calendar Time-Blocking',
        meta: 'Week / Day / Month',
        iconName: 'calendar-days',
        run: () => navigateTo('calendar'),
      },
      {
        kind: 'Navigate',
        title: 'Go to Kanban Board',
        meta: 'Board',
        iconName: 'columns-3',
        run: () => navigateTo('kanban'),
      },
      {
        kind: 'Navigate',
        title: 'Open Focus Mode',
        meta: 'Pomodoro timer',
        iconName: 'timer',
        run: () => navigateTo('focus'),
      },
      {
        kind: 'Navigate',
        title: 'Open Analytics',
        meta: 'Charts & metrics',
        iconName: 'bar-chart-3',
        run: () => navigateTo('analytics'),
      },
      {
        kind: 'Theme',
        title: 'Switch Theme: Dark',
        meta: 'Appearance',
        iconName: 'moon',
        run: () => onThemeChange && onThemeChange('dark'),
      },
      {
        kind: 'Theme',
        title: 'Switch Theme: Light',
        meta: 'Appearance',
        iconName: 'sun',
        run: () => onThemeChange && onThemeChange('light'),
      },
    ];

    if (!q) {
      items.push(...actions.slice(0, 7));
    } else {
      const parsed = parseNaturalTaskInput(query, { projects: state.projects });
      const metaParts = buildParsedSummaryItems(parsed);
      items.push({
        kind: 'Quick Add',
        title: `Add task: "${parsed.title || query.trim()}"`,
        meta: metaParts.length > 0 ? metaParts.join(' · ') : 'Natural-language capture',
        iconName: 'sparkles',
        run: () => {
          const created = addTask({
            title: parsed.title || query.trim(),
            priority: parsed.priority,
            dueDate: parsed.dueDate,
            dueTime: parsed.dueTime,
            estimatedMinutes: parsed.estimatedMinutes,
            tags: parsed.tags,
            projectId: parsed.projectId,
            recurrence: parsed.recurrence,
            recurrenceInterval: parsed.recurrenceInterval,
          });
          showToast(
            metaParts.length > 0
              ? `Added "${created.title}" · ${metaParts.join(' · ')}`
              : `Added "${created.title}".`,
            'success'
          );
        },
      });
      actions.forEach((a) => {
        if (`${a.title} ${a.meta}`.toLowerCase().includes(q)) items.push(a);
      });
    }

    // Tasks
    state.tasks.forEach((t) => {
      const tagStr = (t.tags || []).join(' ');
      const hay = `${t.title} ${t.description} ${t.category} ${tagStr}`.toLowerCase();
      if (!q || hay.includes(q)) {
        if (q || items.length < 14) {
          items.push({
            kind: 'Task',
            title: t.title,
            meta: `${t.priority}${t.dueDate ? ` · ${t.dueDate}` : ''}`,
            iconName: t.status === 'completed' ? 'check-circle-2' : 'circle',
            run: () => openTaskModal(t),
          });
        }
      }
    });

    // Projects
    state.projects.forEach((p) => {
      const hay = `${p.name} ${p.description}`.toLowerCase();
      if (q && hay.includes(q)) {
        items.push({
          kind: 'Project',
          title: p.name,
          meta: p.status,
          iconName: 'folder-kanban',
          run: () => navigateTo('projects'),
        });
      }
    });

    // Goals
    state.goals.forEach((g) => {
      const hay = `${g.title} ${g.description}`.toLowerCase();
      if (q && hay.includes(q)) {
        items.push({
          kind: 'Goal',
          title: g.title,
          meta: g.targetDate || g.status,
          iconName: 'target',
          run: () => navigateTo('goals'),
        });
      }
    });

    // Pinned Smart Views
    (state.smartViews || []).forEach((view) => {
      const hay = `${view.name} smart view`.toLowerCase();
      if (!q || hay.includes(q)) {
        items.push({
          kind: 'Smart View',
          title: view.name,
          meta: 'Pinned filter',
          iconName: view.icon || 'bookmark',
          run: () => navigateTo('smart', view.id),
        });
      }
    });

    // Tags
    if (q) {
      const allTags = new Set();
      state.tasks.forEach((t) => (t.tags || []).forEach((tg) => allTags.add(tg)));
      for (const tag of allTags) {
        if (tag.toLowerCase().includes(q)) {
          items.push({
            kind: 'Tag',
            title: `#${tag}`,
            meta: 'Open My Tasks',
            iconName: 'hash',
            run: () => navigateTo('tasks'),
          });
        }
      }
    }

    return items.slice(0, 18);
  };

  const resultsEl = el('div', { className: 'palette-results', role: 'listbox' });

  const renderResults = () => {
    currentItems = buildItems();
    if (selectedIdx >= currentItems.length) selectedIdx = Math.max(0, currentItems.length - 1);
    resultsEl.innerHTML = '';

    if (currentItems.length === 0) {
      resultsEl.appendChild(
        el('div', { className: 'empty-state', style: { padding: '28px 12px' } }, [
          el('p', { className: 'empty-desc', textContent: 'No matching tasks, projects, goals, or commands.' }),
        ])
      );
      return;
    }

    currentItems.forEach((item, idx) => {
      const btn = el(
        'button',
        {
          type: 'button',
          className: `palette-item ${idx === selectedIdx ? 'selected' : ''}`,
          role: 'option',
          ariaSelected: idx === selectedIdx ? 'true' : 'false',
          onClick: () => {
            close();
            item.run();
          },
        },
        [
          el('span', { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: '0' } }, [
            icon(item.iconName, 15),
            el('span', {
              style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              textContent: item.title,
            }),
          ]),
          el('span', { className: 'text-muted', style: { fontSize: '0.75rem', flexShrink: '0' }, textContent: `${item.kind} · ${item.meta}` }),
        ]
      );
      resultsEl.appendChild(btn);
    });

    refreshIcons(resultsEl);
  };

  const inputEl = el('input', {
    type: 'text',
    className: 'palette-input',
    placeholder: 'Search tasks, projects, goals, tags, or type a command...',
    ariaLabel: 'Command palette search',
    onInput: (e) => {
      query = e.target.value;
      selectedIdx = 0;
      renderResults();
    },
  });

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentItems.length > 0) {
        selectedIdx = (selectedIdx + 1) % currentItems.length;
        renderResults();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentItems.length > 0) {
        selectedIdx = (selectedIdx - 1 + currentItems.length) % currentItems.length;
        renderResults();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = currentItems[selectedIdx];
      if (target) {
        close();
        target.run();
      }
    }
  };

  const backdrop = el(
    'div',
    {
      className: 'modal-backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Global command palette',
      onClick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    [
      el('div', { className: 'palette-dialog' }, [
        el('div', { className: 'palette-input-row' }, [
          icon('search', 17),
          inputEl,
          el('span', { className: 'kbd-hint', textContent: 'ESC' }),
        ]),
        resultsEl,
      ]),
    ]
  );

  root.appendChild(backdrop);
  refreshIcons(backdrop);
  renderResults();
  document.addEventListener('keydown', onKey);
  inputEl.focus();
}
