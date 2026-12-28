import {
  canUndo,
  clearAllWorkspaceData,
  clearSampleWorkspace,
  exportWorkspaceJSON,
  getState,
  hasSampleData,
  importWorkspaceJSON,
  initState,
  loadSampleWorkspace,
  matchesSmartView,
  redoLastAction,
  subscribe,
  undoLastAction,
  updateSettings,
} from './state.js';
import {
  getCurrentRoute,
  getCurrentSmartViewId,
  initRouter,
  navigateTo,
  ROUTE_TITLES,
} from './router.js';
import {
  createTaskRow,
  handleTaskListKeyShortcut,
  openSmartViewModal,
  openTaskModal,
  renderArchiveView,
  renderKanbanView,
  renderMyTasksView,
  renderSmartView,
  renderTodayView,
  renderUpcomingView,
} from './tasks.js';
import { openProjectModal, renderProjectsView } from './projects.js';
import { openGoalModal, renderGoalsView } from './goals.js';
import { renderCalendarView } from './calendar.js';
import { initFocusVisibilitySync, renderFocusMiniBar, renderFocusView } from './focus.js';
import { createQuickCaptureBar } from './nlp.js';
import {
  downloadTextFile,
  exportTodayCSVFilename,
  exportTodayICSFilename,
  generateCalendarICS,
  generateTasksCSV,
} from './exports.js';
import {
  getPWAStatus,
  initPWA,
  renderInstallBannerButton,
  showIOSInstallInstructions,
  subscribePWAStatus,
  triggerPWAInstall,
} from './pwa.js';
import {
  computeProductivityStreak,
  createStatusDoughnutChart,
  createWeeklyChart,
  destroyActiveCharts,
  renderAnalyticsView,
} from './analytics.js';
import {
  bindNotificationActions,
  evaluateSystemNotifications,
  renderNotificationsCenter,
} from './notifications.js';
import { openCommandPalette } from './search.js';
import {
  el,
  formatLongDate,
  formatRelativeTime,
  getGreeting,
  getInitials,
  icon,
  isTaskOverdue,
  priorityWeight,
  refreshIcons,
  showConfirmDialog,
  showToast,
  toISODate,
} from './utils.js';

const systemThemeMedia = window.matchMedia('(prefers-color-scheme: dark)');

function resolveEffectiveTheme(themePref) {
  if (themePref === 'system') {
    return systemThemeMedia.matches ? 'dark' : 'light';
  }
  return themePref === 'light' ? 'light' : 'dark';
}

function applyTheme(themePref) {
  const effective = resolveEffectiveTheme(themePref);
  document.documentElement.setAttribute('data-theme', effective);

  const iconEl = document.getElementById('theme-icon');
  if (iconEl) {
    const iconName = themePref === 'light' ? 'sun' : themePref === 'system' ? 'monitor' : 'moon';
    iconEl.setAttribute('data-lucide', iconName);
    refreshIcons(iconEl.parentElement);
  }
}

function syncShellChrome() {
  const state = getState();
  const shell = document.getElementById('app-shell');
  if (shell) {
    shell.classList.toggle('sidebar-collapsed', Boolean(state.settings.sidebarCollapsed));
  }

  // Profile labels & initials
  const initials = getInitials(state.settings.userName);
  const avatarEls = [
    document.getElementById('sidebar-avatar'),
    document.getElementById('topbar-avatar'),
  ];
  avatarEls.forEach((node) => {
    if (node) node.textContent = initials;
  });
  const sideName = document.getElementById('sidebar-profile-name');
  const sideRole = document.getElementById('sidebar-profile-role');
  const dropName = document.getElementById('dropdown-user-name');
  if (sideName) sideName.textContent = state.settings.userName;
  if (sideRole) sideRole.textContent = state.settings.userRole;
  if (dropName) dropName.textContent = state.settings.userName;

  // Nav counts
  const today = toISODate();
  const activeTasks = state.tasks.filter((t) => t.status !== 'archived' && t.status !== 'completed');
  const todayCount = activeTasks.filter((t) => t.dueDate === today || isTaskOverdue(t)).length;
  const upcomingCount = activeTasks.filter((t) => t.dueDate && t.dueDate >= today).length;
  const archiveCount = state.tasks.filter((t) => t.status === 'archived').length;

  const setTxt = (id, val) => {
    const node = document.getElementById(id);
    if (node) node.textContent = String(val);
  };
  setTxt('nav-count-tasks', activeTasks.length);
  setTxt('nav-count-today', todayCount);
  setTxt('nav-count-upcoming', upcomingCount);
  setTxt('nav-count-projects', state.projects.length);
  setTxt('nav-count-goals', state.goals.filter((g) => g.status !== 'completed').length);
  setTxt('nav-count-archive', archiveCount);

  const undoBtn = document.getElementById('undo-btn');
  if (undoBtn) {
    undoBtn.disabled = !canUndo();
  }

  renderSidebarSmartViews(state, today);
}

function renderSidebarSmartViews(state, today) {
  const listEl = document.getElementById('sidebar-smart-views');
  if (!listEl) return;
  const route = getCurrentRoute();
  const activeSmartId = getCurrentSmartViewId();
  const views = state.smartViews || [];

  listEl.innerHTML = '';
  if (views.length === 0) {
    listEl.appendChild(
      el('div', {
        className: 'nav-section-label',
        style: { opacity: '0.65', fontWeight: '400', textTransform: 'none', letterSpacing: '0' },
        textContent: 'No pinned views yet',
      })
    );
    return;
  }

  views.forEach((view) => {
    const count = state.tasks.filter((t) => matchesSmartView(t, view, today)).length;
    const isActive = route === 'smart' && activeSmartId === view.id;
    const btn = el(
      'button',
      {
        type: 'button',
        className: `nav-item ${isActive ? 'active' : ''}`,
        dataset: { tooltip: view.name, smartViewId: view.id },
        onClick: () => {
          navigateTo('smart', view.id);
          document.getElementById('sidebar')?.classList.remove('mobile-open');
          document.getElementById('sidebar-backdrop')?.classList.remove('open');
        },
      },
      [
        icon(view.icon || 'bookmark', 18, 'nav-icon'),
        el('span', { className: 'nav-label', textContent: view.name }),
        el('span', { className: 'nav-count', textContent: String(count) }),
      ]
    );
    listEl.appendChild(btn);
  });

  refreshIcons(listEl);
}

function renderOverviewView(container) {
  destroyActiveCharts();
  const state = getState();
  const today = toISODate();
  const nonArchived = state.tasks.filter((t) => t.status !== 'archived');
  const completedTasks = nonArchived.filter((t) => t.status === 'completed');
  const pendingTasks = nonArchived.filter((t) => t.status !== 'completed');
  const overdueTasks = pendingTasks.filter((t) => isTaskOverdue(t));
  const streak = computeProductivityStreak(state);

  const todaysPriorities = [...pendingTasks]
    .filter((t) => t.dueDate === today || isTaskOverdue(t) || t.priority === 'urgent' || t.priority === 'high')
    .sort((a, b) => priorityWeight(b.priority) - priorityWeight(a.priority))
    .slice(0, 5);

  const upcomingDeadlines = [...pendingTasks]
    .filter((t) => t.dueDate && t.dueDate >= today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 5);

  const motivation =
    nonArchived.length === 0
      ? 'Start by adding your first task or creating a project to organize your day.'
      : overdueTasks.length > 0
      ? `You have ${overdueTasks.length} overdue item${overdueTasks.length === 1 ? '' : 's'} needing attention today.`
      : pendingTasks.length === 0
      ? 'Every active task is complete. Great momentum.'
      : `${pendingTasks.length} pending task${pendingTasks.length === 1 ? '' : 's'} remaining. Stay focused on your highest priorities.`;

  const isBrandNewWorkspace =
    nonArchived.length === 0 && state.projects.length === 0 && state.goals.length === 0;
  const sampleLoaded = hasSampleData();

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: getGreeting() }),
      el('p', {
        className: 'page-subtitle',
        textContent: `${formatLongDate()} · ${motivation}`,
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      sampleLoaded
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-secondary',
              title: 'Remove sample items while keeping your own tasks',
              onClick: () => {
                const count = clearSampleWorkspace();
                showToast(`Cleared ${count} sample workspace item${count === 1 ? '' : 's'}.`, 'info');
              },
            },
            [icon('sparkles', 15), el('span', { textContent: 'Clear Sample Data' })]
          )
        : null,
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => navigateTo('focus'),
        },
        [icon('timer', 15), el('span', { textContent: 'Start Focus' })]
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

  const guidedCard = isBrandNewWorkspace
    ? el('section', { className: 'guided-card', ariaLabel: 'Getting started guide' }, [
        el('div', { className: 'guided-head' }, [
          el('div', {}, [
            el('h2', { className: 'section-title', textContent: 'Get Started with TASKFLOW NEXUS' }),
            el('p', {
              className: 'text-muted',
              style: { fontSize: '0.875rem', marginTop: '4px' },
              textContent:
                'Start with a clean slate or toggle the sample workspace to explore recurring schedules and hourly time-blocking.',
            }),
          ]),
          el('div', { className: 'page-actions' }, [
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary',
                onClick: () => {
                  loadSampleWorkspace();
                  showToast('Sample workspace loaded. Clear it anytime from the top bar or Settings.', 'success');
                },
              },
              [icon('sparkles', 15), el('span', { textContent: 'Load Sample Workspace' })]
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-primary',
                onClick: () => openTaskModal(),
              },
              [icon('plus', 15), el('span', { textContent: 'Create First Task' })]
            ),
          ]),
        ]),
        el('div', { className: 'guided-steps' }, [
          el('div', { className: 'guided-step' }, [
            el('span', { className: 'guided-step-num', textContent: '01 · CAPTURE & REPEAT' }),
            el('span', { className: 'guided-step-title', textContent: 'Set Priorities & Schedules' }),
            el('p', {
              className: 'guided-step-desc',
              textContent: 'Add daily, weekday, weekly, or monthly repeat rules so completing a task schedules the next one automatically.',
            }),
          ]),
          el('div', { className: 'guided-step' }, [
            el('span', { className: 'guided-step-num', textContent: '02 · TIME-BLOCK' }),
            el('span', { className: 'guided-step-title', textContent: 'Plan Your Calendar Grid' }),
            el('p', {
              className: 'guided-step-desc',
              textContent: 'Click any hour slot in Week or Day view, or drag Anytime tasks onto exact hours to block focus windows.',
            }),
          ]),
          el('div', { className: 'guided-step' }, [
            el('span', { className: 'guided-step-num', textContent: '03 · DURABLE & REVERSIBLE' }),
            el('span', { className: 'guided-step-title', textContent: 'Undo & IndexedDB Backup' }),
            el('p', {
              className: 'guided-step-desc',
              textContent: 'Changes persist across IndexedDB and localStorage, with instant Cmd/Ctrl+Z undo for tasks, projects, and goals.',
            }),
          ]),
        ]),
      ])
    : null;

  const kpis = el('div', { className: 'kpi-grid' }, [
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Total Tasks' }), icon('layers', 16)]),
      el('div', { className: 'kpi-value', textContent: String(nonArchived.length) }),
      el('div', { className: 'kpi-meta', textContent: `${state.projects.length} active projects` }),
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Completed Tasks' }), icon('check-circle-2', 16)]),
      el('div', { className: 'kpi-value', textContent: String(completedTasks.length) }),
      el('div', {
        className: 'kpi-meta',
        textContent:
          nonArchived.length > 0
            ? `${Math.round((completedTasks.length / nonArchived.length) * 100)}% completion rate`
            : '0% completion rate',
      }),
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Pending Tasks' }), icon('clock', 16)]),
      el('div', { className: 'kpi-value', textContent: String(pendingTasks.length) }),
      el('div', { className: 'kpi-meta', textContent: `Streak: ${streak} day${streak === 1 ? '' : 's'}` }),
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Overdue Tasks' }), icon('alert-triangle', 16)]),
      el('div', {
        className: `kpi-value ${overdueTasks.length > 0 ? 'text-danger' : ''}`,
        textContent: String(overdueTasks.length),
      }),
      el('div', {
        className: 'kpi-meta',
        textContent: overdueTasks.length > 0 ? 'Review Today view to reschedule' : 'All deadlines on track',
      }),
    ]),
  ]);

  const weeklyCanvas = el('canvas');
  const statusCanvas = el('canvas');

  const prioritiesCard = el('div', { className: 'surface-card col-span-6' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: "Today's Priorities" }),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        textContent: 'Open Today',
        onClick: () => navigateTo('today'),
      }),
    ]),
    todaysPriorities.length === 0
      ? el('div', { className: 'empty-state', style: { padding: '24px 12px' } }, [
          el('p', { className: 'empty-desc', textContent: 'No urgent or due-today priorities yet.' }),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              onClick: () => openTaskModal(null, { dueDate: today, priority: 'high' }),
            },
            [icon('plus', 14), el('span', { textContent: 'Add Priority Task' })]
          ),
        ])
      : el(
          'div',
          { className: 'task-list' },
          todaysPriorities.map((t) => createTaskRow(t))
        ),
  ]);

  const upcomingCard = el('div', { className: 'surface-card col-span-6' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: 'Upcoming Deadlines' }),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        textContent: 'View All',
        onClick: () => navigateTo('upcoming'),
      }),
    ]),
    upcomingDeadlines.length === 0
      ? el('div', { className: 'empty-state', style: { padding: '24px 12px' } }, [
          el('p', { className: 'empty-desc', textContent: 'Tasks with upcoming due dates will appear here.' }),
        ])
      : el(
          'div',
          { className: 'task-list' },
          upcomingDeadlines.map((t) => createTaskRow(t))
        ),
  ]);

  const weeklyChartCard = el('div', { className: 'surface-card col-span-8' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: 'Weekly Productivity' }),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        textContent: 'Full Analytics',
        onClick: () => navigateTo('analytics'),
      }),
    ]),
    nonArchived.length === 0
      ? el('div', { className: 'empty-state', style: { padding: '36px 12px' } }, [
          el('p', { className: 'empty-desc', textContent: 'Create and complete tasks to visualize your 7-day productivity trend.' }),
        ])
      : el('div', { className: 'chart-box' }, [weeklyCanvas]),
  ]);

  const statusChartCard = el('div', { className: 'surface-card col-span-4' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: 'Task Completion Breakdown' }),
    ]),
    nonArchived.length === 0
      ? el('div', { className: 'empty-state', style: { padding: '36px 12px' } }, [
          el('p', { className: 'empty-desc', textContent: 'Status breakdown appears once tasks are added.' }),
        ])
      : el('div', { className: 'chart-box' }, [statusCanvas]),
  ]);

  const projectProgressCard = el('div', { className: 'surface-card col-span-6' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: 'Project Progress' }),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        textContent: 'Manage Projects',
        onClick: () => navigateTo('projects'),
      }),
    ]),
    state.projects.length === 0
      ? el('div', { className: 'empty-state', style: { padding: '24px 12px' } }, [
          el('p', { className: 'empty-desc', textContent: 'No projects created yet.' }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            textContent: 'Create Project',
            onClick: () => openProjectModal(),
          }),
        ])
      : el(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
          state.projects.slice(0, 4).map((p) => {
            const assoc = nonArchived.filter((t) => t.projectId === p.id);
            const done = assoc.filter((t) => t.status === 'completed').length;
            const pct = assoc.length > 0 ? Math.round((done / assoc.length) * 100) : 0;
            return el('div', {}, [
              el('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', marginBottom: '6px' } }, [
                el('span', { style: { fontWeight: '500' }, textContent: p.name }),
                el('span', { className: 'mono text-muted', textContent: `${done}/${assoc.length} · ${pct}%` }),
              ]),
              el('div', { className: 'progress-track' }, [
                el('div', { className: 'progress-fill', style: { width: `${pct}%`, backgroundColor: p.color } }),
              ]),
            ]);
          })
        ),
  ]);

  const recentActivityCard = el('div', { className: 'surface-card col-span-6' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: 'Recent Activity' }),
      el('span', {
        className: 'mono text-muted',
        style: { fontSize: '0.75rem' },
        textContent: `${streak}d streak`,
      }),
    ]),
    state.activities.length === 0
      ? el('div', { className: 'empty-state', style: { padding: '24px 12px' } }, [
          el('p', { className: 'empty-desc', textContent: 'Workspace events will appear here as you work.' }),
        ])
      : el(
          'div',
          {},
          state.activities.slice(0, 6).map((act) =>
            el('div', { className: 'activity-row' }, [
              el('span', { textContent: act.text }),
              el('span', { className: 'mono text-muted', textContent: formatRelativeTime(act.createdAt) }),
            ])
          )
        ),
  ]);

  container.innerHTML = '';
  container.append(header, createQuickCaptureBar());
  if (guidedCard) container.append(guidedCard);
  container.append(
    kpis,
    el('div', { className: 'dashboard-grid' }, [
      prioritiesCard,
      upcomingCard,
      weeklyChartCard,
      statusChartCard,
      projectProgressCard,
      recentActivityCard,
    ])
  );

  refreshIcons(container);

  if (nonArchived.length > 0) {
    createWeeklyChart(weeklyCanvas, 7);
    createStatusDoughnutChart(statusCanvas);
  }
}

function renderSettingsView(container) {
  const state = getState();
  const s = state.settings;

  const nameInput = el('input', { type: 'text', className: 'form-input', value: s.userName });
  const roleInput = el('input', { type: 'text', className: 'form-input', value: s.userRole });
  const focusInput = el('input', {
    type: 'number',
    className: 'form-input',
    min: '1',
    max: '90',
    value: String(s.pomodoroFocusMin),
  });
  const shortInput = el('input', {
    type: 'number',
    className: 'form-input',
    min: '1',
    max: '30',
    value: String(s.pomodoroShortMin),
  });
  const longInput = el('input', {
    type: 'number',
    className: 'form-input',
    min: '1',
    max: '60',
    value: String(s.pomodoroLongMin),
  });
  const roundsInput = el('input', {
    type: 'number',
    className: 'form-input',
    min: '2',
    max: '10',
    value: String(s.roundsBeforeLongBreak || 4),
  });
  const soundCheck = el('input', {
    type: 'checkbox',
    checked: s.soundEnabled !== false,
    style: { accentColor: 'var(--primary)' },
  });
  const autoStartCheck = el('input', {
    type: 'checkbox',
    checked: Boolean(s.autoStartNext),
    style: { accentColor: 'var(--primary)' },
  });

  const fileInput = el('input', {
    type: 'file',
    accept: 'application/json,.json',
    hidden: true,
    onChange: async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const res = importWorkspaceJSON(text);
      if (res.ok) {
        applyTheme(getState().settings.theme);
        showToast(`Imported backup (${res.tasksCount} tasks).`, 'success');
      } else {
        showToast(res.error || 'Import failed.', 'error');
      }
      fileInput.value = '';
    },
  });

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Settings' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Configure workspace profile, appearance, Pomodoro defaults, and JSON data backups',
      }),
    ]),
  ]);

  const profileCard = el('div', { className: 'surface-card col-span-6' }, [
    el('h2', { className: 'section-title', style: { marginBottom: '16px' }, textContent: 'Profile & Timer Preferences' }),
    el('form', {
      className: 'form-grid',
      onSubmit: (e) => {
        e.preventDefault();
        updateSettings({
          userName: nameInput.value.trim() || 'Workspace User',
          userRole: roleInput.value.trim() || 'Personal Workspace',
          pomodoroFocusMin: Math.min(90, Math.max(1, Number(focusInput.value) || 25)),
          pomodoroShortMin: Math.min(30, Math.max(1, Number(shortInput.value) || 5)),
          pomodoroLongMin: Math.min(60, Math.max(1, Number(longInput.value) || 15)),
          roundsBeforeLongBreak: Math.min(10, Math.max(2, Number(roundsInput.value) || 4)),
          soundEnabled: soundCheck.checked,
          autoStartNext: autoStartCheck.checked,
        });
        showToast('Settings saved.', 'success');
      },
    }, [
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', textContent: 'Display Name' }),
        nameInput,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', textContent: 'Workspace Role' }),
        roleInput,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', textContent: 'Focus Duration (min)' }),
        focusInput,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', textContent: 'Short Break (min)' }),
        shortInput,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', textContent: 'Long Break (min)' }),
        longInput,
      ]),
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', textContent: 'Rounds Before Long Break' }),
        roundsInput,
      ]),
      el('div', { className: 'form-field full', style: { flexDirection: 'row', flexWrap: 'wrap', gap: '16px', marginTop: '4px' } }, [
        el('label', { className: 'focus-toggle-label' }, [soundCheck, el('span', { textContent: 'Play completion chimes' })]),
        el('label', { className: 'focus-toggle-label' }, [autoStartCheck, el('span', { textContent: 'Auto-start next timer round' })]),
      ]),
      el('div', { className: 'form-field full', style: { marginTop: '6px' } }, [
        el('button', { type: 'submit', className: 'btn btn-primary', style: { width: 'fit-content' }, textContent: 'Save Preferences' }),
      ]),
    ]),
  ]);

  const themeCard = el('div', { className: 'surface-card col-span-6' }, [
    el('h2', { className: 'section-title', style: { marginBottom: '12px' }, textContent: 'Appearance & Notifications' }),
    el('p', { className: 'text-muted', style: { fontSize: '0.875rem', marginBottom: '12px' }, textContent: 'Choose your preferred color theme.' }),
    el('div', { className: 'segmented', style: { marginBottom: '20px' } }, [
      ['dark', 'Dark'],
      ['light', 'Light'],
      ['system', 'System'],
    ].map(([val, label]) =>
      el('button', {
        type: 'button',
        className: `segmented-btn ${s.theme === val ? 'active' : ''}`,
        textContent: label,
        onClick: () => {
          updateSettings({ theme: val });
          applyTheme(val);
          renderSettingsView(container);
        },
      })
    )),
    el('div', { className: 'hairline-divider' }),
    el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' } }, [
      el('div', {}, [
        el('div', { style: { fontWeight: '500', fontSize: '0.875rem' }, textContent: 'Browser Desktop Notifications' }),
        el('div', {
          className: 'text-muted',
          style: { fontSize: '0.8125rem' },
          textContent:
            typeof Notification !== 'undefined'
              ? `Current permission: ${Notification.permission}`
              : 'Browser Notification API unavailable in this environment.',
        }),
      ]),
      typeof Notification !== 'undefined'
        ? el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            textContent: Notification.permission === 'granted' ? 'Permission Granted' : 'Request Permission',
            onClick: async () => {
              const perm = await Notification.requestPermission();
              showToast(`Notification permission: ${perm}`, perm === 'granted' ? 'success' : 'info');
              renderSettingsView(container);
            },
          })
        : null,
    ]),
  ]);

  const sampleLoaded = hasSampleData();
  const pwaStatus = getPWAStatus();
  const installStateLabel = pwaStatus.isStandalone
    ? 'Installed standalone app'
    : pwaStatus.isInstallable
    ? 'Ready to install to desktop/home screen'
    : pwaStatus.isIOS
    ? 'Safari iOS Home Screen install supported'
    : 'Offline caching active via Service Worker';

  const dataCard = el('div', { className: 'surface-card col-span-12' }, [
    el('h2', { className: 'section-title', style: { marginBottom: '8px' }, textContent: 'Data Export, Offline PWA & Migration' }),
    el('p', {
      className: 'text-muted',
      style: { fontSize: '0.875rem', marginBottom: '16px' },
      textContent: `Schema v${state.schemaVersion} · Storage: ${state.meta.storageEngine || 'IndexedDB + localStorage'} · ${state.tasks.length} tasks · ${(state.smartViews || []).length} smart views · PWA: ${installStateLabel} (${pwaStatus.isOnline ? 'Online' : 'Offline'}).`,
    }),
    fileInput,
    el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px' } }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => {
            const json = exportWorkspaceJSON();
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `taskflow-nexus-backup-${toISODate()}.json`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('Workspace exported as JSON.', 'success');
          },
        },
        [icon('download', 15), el('span', { textContent: 'Export JSON Backup' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => {
            const csv = generateTasksCSV(getState());
            downloadTextFile(exportTodayCSVFilename(), csv, 'text/csv;charset=utf-8');
            showToast('Tasks exported to CSV.', 'success');
          },
        },
        [icon('file-spreadsheet', 15), el('span', { textContent: 'Export CSV' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => {
            const ics = generateCalendarICS(getState());
            downloadTextFile(exportTodayICSFilename(), ics, 'text/calendar;charset=utf-8');
            showToast('Calendar schedule exported (.ics).', 'success');
          },
        },
        [icon('calendar-arrow-down', 15), el('span', { textContent: 'Export Calendar (.ics)' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => fileInput.click(),
        },
        [icon('upload', 15), el('span', { textContent: 'Import JSON Backup' })]
      ),
      !pwaStatus.isStandalone && (pwaStatus.isInstallable || pwaStatus.isIOS)
        ? el(
            'button',
            {
              type: 'button',
              className: 'btn btn-secondary',
              onClick: () => (pwaStatus.isInstallable ? triggerPWAInstall() : showIOSInstallInstructions()),
            },
            [icon('download-cloud', 15), el('span', { textContent: pwaStatus.isIOS ? 'iOS Install Guide' : 'Install App' })]
          )
        : null,
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => {
            if (sampleLoaded) {
              const removed = clearSampleWorkspace();
              showToast(`Removed ${removed} sample item${removed === 1 ? '' : 's'} (kept your own tasks).`, 'info');
            } else {
              loadSampleWorkspace();
              showToast('Sample tasks, projects, and goals added.', 'success');
            }
          },
        },
        [icon('sparkles', 15), el('span', { textContent: sampleLoaded ? 'Clear Sample Data' : 'Load Sample Workspace' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-danger',
          onClick: async () => {
            const ok = await showConfirmDialog({
              title: 'Clear All Workspace Data',
              message:
                'This permanently deletes all tasks, projects, goals, focus sessions, and activity logs from local storage.',
              confirmLabel: 'Clear Everything',
            });
            if (ok) {
              clearAllWorkspaceData();
              showToast('All workspace data cleared.', 'info');
            }
          },
        },
        [icon('trash-2', 15), el('span', { textContent: 'Clear All Data' })]
      ),
    ]),
  ]);

  container.innerHTML = '';
  container.append(header, el('div', { className: 'dashboard-grid' }, [profileCard, themeCard, dataCard]));
  refreshIcons(container);
}

function renderHelpView(container) {
  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Help & Support' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Keyboard shortcuts, workflow tips, and local persistence details',
      }),
    ]),
  ]);

  const shortcuts = [
    ['Cmd / Ctrl + K', 'Open Global Search & Command Palette'],
    ['J / K', 'Move focus down / up across visible task rows'],
    ['X', 'Toggle completion of focused task row'],
    ['E', 'Open inline editor on focused task row'],
    ['N', 'Create a new task (when not typing in a field)'],
    ['Cmd / Ctrl + Z', 'Undo last workspace mutation'],
    ['Cmd / Ctrl + Shift + Z', 'Redo undone workspace mutation'],
    ['Cmd / Ctrl + Enter', 'Save active Task, Project, or Goal modal'],
    ['Escape', 'Close active modal, inline edit, palette, or dropdown'],
  ];

  const shortcutsCard = el('div', { className: 'surface-card col-span-6' }, [
    el('h2', { className: 'section-title', style: { marginBottom: '12px' }, textContent: 'Keyboard Shortcuts' }),
    el(
      'div',
      {},
      shortcuts.map(([keys, desc]) =>
        el('div', { className: 'activity-row' }, [
          el('span', { textContent: desc }),
          el('span', { className: 'kbd-hint', textContent: keys }),
        ])
      )
    ),
  ]);

  const guideCard = el('div', { className: 'surface-card col-span-6' }, [
    el('h2', { className: 'section-title', style: { marginBottom: '12px' }, textContent: 'Offline PWA, Exports & Persistence' }),
    el('p', {
      className: 'text-muted',
      style: { fontSize: '0.875rem', lineHeight: '1.6', marginBottom: '12px' },
      textContent:
        'TASKFLOW NEXUS stores all tasks, recurring schedules, smart views, WIP limits, projects, goals, focus history, and settings locally across IndexedDB and localStorage under schema v3, with offline PWA support and CSV / iCalendar (.ics) / JSON exports.',
    }),
    el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      textContent: 'Go to Export & PWA Settings',
      onClick: () => navigateTo('settings'),
    }),
  ]);

  container.innerHTML = '';
  container.append(header, el('div', { className: 'dashboard-grid' }, [shortcutsCard, guideCard]));
  refreshIcons(container);
}

function renderActiveRoute() {
  const route = getCurrentRoute();
  const smartViewId = getCurrentSmartViewId();
  const container = document.getElementById('view-container');
  const breadcrumb = document.getElementById('breadcrumb-current');
  if (!container) return;

  if (breadcrumb) {
    if (route === 'smart') {
      const sv = (getState().smartViews || []).find((v) => v.id === smartViewId);
      breadcrumb.textContent = sv ? sv.name : ROUTE_TITLES.smart;
    } else {
      breadcrumb.textContent = ROUTE_TITLES[route] || 'Overview';
    }
  }

  document.querySelectorAll('.nav-item[data-route]').forEach((btn) => {
    btn.classList.toggle('active', route !== 'smart' && btn.dataset.route === route);
  });

  if (route !== 'overview' && route !== 'analytics') {
    destroyActiveCharts();
  }

  switch (route) {
    case 'overview':
      renderOverviewView(container);
      break;
    case 'tasks':
      renderMyTasksView(container);
      break;
    case 'today':
      renderTodayView(container);
      break;
    case 'upcoming':
      renderUpcomingView(container);
      break;
    case 'calendar':
      renderCalendarView(container);
      break;
    case 'kanban':
      renderKanbanView(container);
      break;
    case 'projects':
      renderProjectsView(container);
      break;
    case 'goals':
      renderGoalsView(container);
      break;
    case 'focus':
      renderFocusView(container);
      break;
    case 'analytics':
      renderAnalyticsView(container);
      break;
    case 'archive':
      renderArchiveView(container);
      break;
    case 'settings':
      renderSettingsView(container);
      break;
    case 'help':
      renderHelpView(container);
      break;
    case 'smart':
      renderSmartView(container, smartViewId);
      break;
    default:
      renderOverviewView(container);
  }

  syncShellChrome();
  renderNotificationsCenter();
  renderFocusMiniBar(route);
}

function wireGlobalControls() {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const mobileBtn = document.getElementById('mobile-menu-btn');
  const collapseBtn = document.getElementById('sidebar-collapse-btn');

  const closeMobileDrawer = () => {
    sidebar?.classList.remove('mobile-open');
    backdrop?.classList.remove('open');
    mobileBtn?.setAttribute('aria-expanded', 'false');
  };

  mobileBtn?.addEventListener('click', () => {
    const isOpen = sidebar?.classList.toggle('mobile-open');
    backdrop?.classList.toggle('open', Boolean(isOpen));
    mobileBtn.setAttribute('aria-expanded', String(Boolean(isOpen)));
  });

  backdrop?.addEventListener('click', closeMobileDrawer);

  collapseBtn?.addEventListener('click', () => {
    const current = Boolean(getState().settings.sidebarCollapsed);
    updateSettings({ sidebarCollapsed: !current });
  });

  document.querySelectorAll('[data-route]').forEach((node) => {
    node.addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo(node.dataset.route);
      closeMobileDrawer();
    });
  });

  document.getElementById('quick-add-btn')?.addEventListener('click', () => openTaskModal());
  document.getElementById('undo-btn')?.addEventListener('click', () => undoLastAction());
  document.getElementById('add-smart-view-btn')?.addEventListener('click', () => openSmartViewModal());
  window.addEventListener('taskflow:rerender', () => renderActiveRoute());

  // Dropdown management
  const dropdowns = [
    { btn: document.getElementById('theme-cycle-btn'), panel: document.getElementById('theme-dropdown') },
    { btn: document.getElementById('notif-btn'), panel: document.getElementById('notif-dropdown') },
    { btn: document.getElementById('profile-menu-btn'), panel: document.getElementById('profile-dropdown') },
  ];

  const closeAllDropdowns = () => {
    dropdowns.forEach(({ btn, panel }) => {
      if (panel) panel.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    });
  };

  dropdowns.forEach(({ btn, panel }) => {
    btn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = panel ? panel.hidden : false;
      closeAllDropdowns();
      if (panel && willOpen) {
        panel.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.topbar-dropdown-wrap')) {
      closeAllDropdowns();
    }
  });

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const choice = btn.dataset.themeChoice;
      updateSettings({ theme: choice });
      applyTheme(choice);
      closeAllDropdowns();
      renderActiveRoute();
    });
  });

  document.querySelectorAll('[data-profile-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.profileAction;
      closeAllDropdowns();
      if (action === 'focus') navigateTo('focus');
      else if (action === 'settings') navigateTo('settings');
      else if (action === 'help') navigateTo('help');
      else if (action === 'export') {
        const json = exportWorkspaceJSON();
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `taskflow-nexus-backup-${toISODate()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Backup exported.', 'success');
      }
    });
  });

  bindNotificationActions(closeAllDropdowns);

  const openPalette = () =>
    openCommandPalette({
      onThemeChange: (choice) => {
        updateSettings({ theme: choice });
        applyTheme(choice);
        renderActiveRoute();
      },
    });

  document.getElementById('global-search-btn')?.addEventListener('click', openPalette);

  systemThemeMedia.addEventListener('change', () => {
    if (getState().settings.theme === 'system') {
      applyTheme('system');
      renderActiveRoute();
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      closeAllDropdowns();
      openPalette();
      return;
    }

    const activeTag = document.activeElement?.tagName?.toLowerCase();
    const isTyping =
      activeTag === 'input' ||
      activeTag === 'textarea' ||
      activeTag === 'select' ||
      document.activeElement?.isContentEditable;

    const modalOpen =
      Boolean(document.getElementById('modal-root')?.children.length) ||
      Boolean(document.getElementById('palette-root')?.children.length);

    if (!isTyping && !modalOpen && (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        redoLastAction();
      } else {
        undoLastAction();
      }
      return;
    }

    if (!isTyping && !modalOpen && (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redoLastAction();
      return;
    }

    if (!isTyping && !modalOpen && e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      openTaskModal();
      return;
    }

    if (
      !isTyping &&
      !modalOpen &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      ['j', 'k', 'x', 'e'].includes(e.key.toLowerCase())
    ) {
      if (handleTaskListKeyShortcut(e.key)) {
        e.preventDefault();
        return;
      }
    }

    if (e.key === 'Escape') {
      closeAllDropdowns();
      closeMobileDrawer();
    }
  });
}

function bootstrap() {
  initState();
  applyTheme(getState().settings.theme);
  evaluateSystemNotifications();
  initFocusVisibilitySync();
  wireGlobalControls();

  initPWA();
  const installSlot = document.getElementById('pwa-install-slot');
  renderInstallBannerButton(installSlot);
  subscribePWAStatus(() => {
    renderInstallBannerButton(installSlot);
    if (getCurrentRoute() === 'settings') renderActiveRoute();
  });

  subscribe(() => {
    evaluateSystemNotifications();
    renderActiveRoute();
  });

  initRouter(() => {
    renderActiveRoute();
  });

  renderActiveRoute();
  refreshIcons(document);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
