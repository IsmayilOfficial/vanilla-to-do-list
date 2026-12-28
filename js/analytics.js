import { getState } from './state.js';
import { addDaysISO, el, icon, refreshIcons, toISODate } from './utils.js';

const activeCharts = new Set();
let analyticsRange = '30'; // 7 | 30 | 90 | all

export function destroyActiveCharts() {
  for (const ch of activeCharts) {
    try {
      ch.destroy();
    } catch {
      // ignore chart cleanup error
    }
  }
  activeCharts.clear();
}

function getThemeChartColors() {
  const styles = getComputedStyle(document.documentElement);
  return {
    textMuted: styles.getPropertyValue('--text-muted').trim() || '#94A3B8',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || 'rgba(148,163,184,0.13)',
    primary: styles.getPropertyValue('--primary').trim() || '#8B5CF6',
    secondary: styles.getPropertyValue('--secondary').trim() || '#22D3EE',
    success: styles.getPropertyValue('--success').trim() || '#22C55E',
    warning: styles.getPropertyValue('--warning').trim() || '#F59E0B',
    danger: styles.getPropertyValue('--danger').trim() || '#EF4444',
  };
}

export function computeProductivityStreak(state) {
  const activeDates = new Set();
  state.tasks.forEach((t) => {
    if (t.status === 'completed' && t.completedAt) {
      activeDates.add(t.completedAt.slice(0, 10));
    }
  });
  state.focusSessions.forEach((s) => {
    if (s.completedAt) activeDates.add(s.completedAt.slice(0, 10));
  });

  const today = toISODate();
  let streak = 0;
  let cursor = activeDates.has(today) ? today : addDaysISO(today, -1);

  while (activeDates.has(cursor)) {
    streak += 1;
    cursor = addDaysISO(cursor, -1);
  }
  return streak;
}

export function createWeeklyChart(canvas, daysCount = 7) {
  if (!window.Chart || !canvas) return null;
  const state = getState();
  const c = getThemeChartColors();
  const today = toISODate();

  const labels = [];
  const completedCounts = [];
  const createdCounts = [];

  for (let i = daysCount - 1; i >= 0; i--) {
    const iso = addDaysISO(today, -i);
    const dt = new Date(iso + 'T12:00:00');
    labels.push(
      daysCount <= 7
        ? dt.toLocaleDateString(undefined, { weekday: 'short' })
        : dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    );
    completedCounts.push(
      state.tasks.filter((t) => t.completedAt && t.completedAt.slice(0, 10) === iso).length
    );
    createdCounts.push(
      state.tasks.filter((t) => t.createdAt && t.createdAt.slice(0, 10) === iso).length
    );
  }

  const chart = new window.Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Completed',
          data: completedCounts,
          backgroundColor: c.primary,
          borderRadius: 4,
        },
        {
          label: 'Created',
          data: createdCounts,
          backgroundColor: c.secondary,
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: c.textMuted, boxWidth: 12 } },
      },
      scales: {
        x: {
          ticks: { color: c.textMuted, maxRotation: 0 },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          ticks: { color: c.textMuted, stepSize: 1, precision: 0 },
          grid: { color: c.borderSubtle },
        },
      },
    },
  });
  activeCharts.add(chart);
  return chart;
}

export function createStatusDoughnutChart(canvas) {
  if (!window.Chart || !canvas) return null;
  const state = getState();
  const c = getThemeChartColors();
  const nonArchived = state.tasks.filter((t) => t.status !== 'archived');
  const todo = nonArchived.filter((t) => t.status === 'todo').length;
  const inProgress = nonArchived.filter((t) => t.status === 'in_progress').length;
  const completed = nonArchived.filter((t) => t.status === 'completed').length;

  const chart = new window.Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: ['To Do', 'In Progress', 'Completed'],
      datasets: [
        {
          data: [todo, inProgress, completed],
          backgroundColor: [c.textMuted, c.secondary, c.success],
          borderWidth: 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '66%',
      plugins: {
        legend: { position: 'bottom', labels: { color: c.textMuted, boxWidth: 12 } },
      },
    },
  });
  activeCharts.add(chart);
  return chart;
}

export function renderAnalyticsView(container) {
  destroyActiveCharts();
  const state = getState();
  const today = toISODate();

  const daysBack = analyticsRange === 'all' ? null : Number(analyticsRange);
  const minIso = daysBack ? addDaysISO(today, -(daysBack - 1)) : '0000-01-01';

  const nonArchived = state.tasks.filter((t) => t.status !== 'archived');
  const scopedTasks = nonArchived.filter((t) => (t.createdAt || '').slice(0, 10) >= minIso);
  const completedInRange = nonArchived.filter(
    (t) => t.status === 'completed' && t.completedAt && t.completedAt.slice(0, 10) >= minIso
  );
  const focusInRange = state.focusSessions.filter(
    (s) => s.mode === 'focus' && (s.completedAt || '').slice(0, 10) >= minIso
  );

  const totalFocusHours = (
    focusInRange.reduce((acc, s) => acc + s.durationMinutes, 0) / 60
  ).toFixed(1);

  const completionRate =
    nonArchived.length > 0
      ? Math.round((nonArchived.filter((t) => t.status === 'completed').length / nonArchived.length) * 100)
      : 0;

  const avgDaily =
    daysBack && daysBack > 0
      ? (completedInRange.length / daysBack).toFixed(1)
      : completedInRange.length.toString();

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Analytics' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Live completion metrics, focus time, and project velocity from your stored workspace data',
      }),
    ]),
    el('div', { className: 'page-actions' }, [
      el('div', { className: 'segmented', role: 'tablist', ariaLabel: 'Analytics timeframe' }, [
        ['7', '7 Days'],
        ['30', '30 Days'],
        ['90', '90 Days'],
        ['all', 'All Time'],
      ].map(([val, label]) =>
        el('button', {
          type: 'button',
          className: `segmented-btn ${analyticsRange === val ? 'active' : ''}`,
          textContent: label,
          onClick: () => {
            analyticsRange = val;
            renderAnalyticsView(container);
          },
        })
      )),
    ]),
  ]);

  const kpis = el('div', { className: 'kpi-grid' }, [
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Completion Rate' }), icon('check-circle-2', 16)]),
      el('div', { className: 'kpi-value', textContent: `${completionRate}%` }),
      el('div', { className: 'kpi-meta', textContent: `${nonArchived.length} active + completed tasks` }),
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Completed in Range' }), icon('trending-up', 16)]),
      el('div', { className: 'kpi-value', textContent: String(completedInRange.length) }),
      el('div', { className: 'kpi-meta', textContent: `${scopedTasks.length} tasks created in range` }),
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Focus Hours' }), icon('timer', 16)]),
      el('div', { className: 'kpi-value', textContent: `${totalFocusHours}h` }),
      el('div', { className: 'kpi-meta', textContent: `${focusInRange.length} focus sessions logged` }),
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [el('span', { textContent: 'Daily Average' }), icon('flame', 16)]),
      el('div', { className: 'kpi-value', textContent: avgDaily }),
      el('div', { className: 'kpi-meta', textContent: `Streak: ${computeProductivityStreak(state)} day(s)` }),
    ]),
  ]);

  container.innerHTML = '';
  container.append(header, kpis);

  if (nonArchived.length === 0 && state.focusSessions.length === 0) {
    container.appendChild(
      el('div', { className: 'surface-card' }, [
        el('div', { className: 'empty-state' }, [
          el('div', { className: 'empty-icon' }, [icon('bar-chart-3', 20)]),
          el('h3', { className: 'empty-title', textContent: 'No analytics data recorded yet' }),
          el('p', {
            className: 'empty-desc',
            textContent:
              'Complete tasks or run Focus Mode sessions to unlock productivity charts, priority distributions, and project performance insights.',
          }),
        ]),
      ])
    );
    refreshIcons(container);
    return;
  }

  const trendCanvas = el('canvas');
  const priorityCanvas = el('canvas');
  const projectCanvas = el('canvas');
  const estimateCanvas = el('canvas');

  // Build 12-week (84-day) Activity Heatmap
  const heatmapWeeks = 12;
  const totalHeatmapDays = heatmapWeeks * 7;
  const heatmapStart = addDaysISO(today, -(totalHeatmapDays - 1));
  const dailyActivity = new Map();
  let totalHeatmapEvents = 0;

  for (let i = 0; i < totalHeatmapDays; i++) {
    dailyActivity.set(addDaysISO(heatmapStart, i), { tasks: 0, focusMin: 0 });
  }
  state.tasks.forEach((t) => {
    if (t.status === 'completed' && t.completedAt) {
      const d = t.completedAt.slice(0, 10);
      if (dailyActivity.has(d)) {
        dailyActivity.get(d).tasks += 1;
        totalHeatmapEvents += 1;
      }
    }
  });
  state.focusSessions.forEach((s) => {
    if (s.mode === 'focus' && s.completedAt) {
      const d = s.completedAt.slice(0, 10);
      if (dailyActivity.has(d)) {
        dailyActivity.get(d).focusMin += s.durationMinutes || 0;
        totalHeatmapEvents += 1;
      }
    }
  });

  const heatmapGridEl = el('div', { className: 'heatmap-grid', role: 'grid', ariaLabel: '12-week activity heatmap' });
  const dayLabels = ['Sun', '', 'Tue', '', 'Thu', '', 'Sat'];
  const startDow = new Date(heatmapStart + 'T12:00:00').getDay();

  // Pad leading empty slots so rows align to Sun..Sat
  for (let p = 0; p < startDow; p++) {
    heatmapGridEl.appendChild(el('div', { style: { width: '14px', height: '14px' }, ariaHidden: 'true' }));
  }

  for (let i = 0; i < totalHeatmapDays; i++) {
    const iso = addDaysISO(heatmapStart, i);
    const entry = dailyActivity.get(iso) || { tasks: 0, focusMin: 0 };
    const score = entry.tasks + Math.floor(entry.focusMin / 25);
    const level = score === 0 ? 0 : score === 1 ? 1 : score <= 3 ? 2 : score <= 5 ? 3 : 4;
    heatmapGridEl.appendChild(
      el('div', {
        className: `heatmap-cell ${level > 0 ? `level-${level}` : ''}`,
        title: `${iso}: ${entry.tasks} task${entry.tasks === 1 ? '' : 's'} completed · ${entry.focusMin}m focus`,
        ariaLabel: `${iso}: ${entry.tasks} completed, ${entry.focusMin} minutes focus`,
      })
    );
  }

  const heatmapCard = el('div', { className: 'surface-card col-span-12' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: '12-Week Activity Heatmap' }),
      el('span', {
        className: 'mono text-muted',
        style: { fontSize: '0.75rem' },
        textContent: `${totalHeatmapEvents} activity events`,
      }),
    ]),
    el('div', { className: 'heatmap-shell' }, [
      el('div', { className: 'heatmap-inner' }, [
        el(
          'div',
          { className: 'heatmap-day-labels', ariaHidden: 'true' },
          dayLabels.map((lbl) => el('span', { textContent: lbl }))
        ),
        heatmapGridEl,
      ]),
    ]),
    el('div', { className: 'heatmap-footer' }, [
      el('span', { textContent: `${heatmapStart} → ${today} · Completed tasks + focus blocks` }),
      el('div', { className: 'heatmap-legend', ariaHidden: 'true' }, [
        el('span', { textContent: 'Less', style: { marginRight: '4px' } }),
        el('span', { className: 'heatmap-cell' }),
        el('span', { className: 'heatmap-cell level-1' }),
        el('span', { className: 'heatmap-cell level-2' }),
        el('span', { className: 'heatmap-cell level-3' }),
        el('span', { className: 'heatmap-cell level-4' }),
        el('span', { textContent: 'More', style: { marginLeft: '4px' } }),
      ]),
    ]),
  ]);

  // Estimated vs. Actual Time Analysis
  const trackedTasks = nonArchived.filter(
    (t) => (t.estimatedMinutes || 0) > 0 || (t.actualMinutes || 0) > 0
  );
  const totalEstMin = trackedTasks.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);
  const totalActMin = trackedTasks.reduce((sum, t) => sum + (t.actualMinutes || 0), 0);
  const bothTracked = trackedTasks.filter((t) => t.estimatedMinutes > 0 && t.actualMinutes > 0);
  const accuracyPct =
    bothTracked.length > 0
      ? Math.round(
          (bothTracked.reduce((sum, t) => {
            const ratio = Math.min(t.estimatedMinutes, t.actualMinutes) / Math.max(t.estimatedMinutes, t.actualMinutes);
            return sum + ratio;
          }, 0) /
            bothTracked.length) *
            100
        )
      : null;

  const varianceMin = totalActMin - totalEstMin;
  const estVsActualCard = el('div', { className: 'surface-card col-span-12' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { className: 'section-title', textContent: 'Estimated vs Actual Time' }),
      el('span', {
        className: 'mono text-muted',
        style: { fontSize: '0.75rem' },
        textContent:
          accuracyPct !== null
            ? `${accuracyPct}% accuracy across ${bothTracked.length} dual-tracked task${bothTracked.length === 1 ? '' : 's'}`
            : `${trackedTasks.length} tracked task${trackedTasks.length === 1 ? '' : 's'}`,
      }),
    ]),
    el('div', { className: 'time-accuracy-stats' }, [
      el('div', { className: 'time-accuracy-stat' }, [
        el('div', { className: 'text-muted', style: { fontSize: '0.75rem' }, textContent: 'Total Estimated' }),
        el('div', { className: 'mono', style: { fontSize: '1.25rem', fontWeight: '700' }, textContent: `${(totalEstMin / 60).toFixed(1)}h` }),
      ]),
      el('div', { className: 'time-accuracy-stat' }, [
        el('div', { className: 'text-muted', style: { fontSize: '0.75rem' }, textContent: 'Total Actual Logged' }),
        el('div', { className: 'mono', style: { fontSize: '1.25rem', fontWeight: '700' }, textContent: `${(totalActMin / 60).toFixed(1)}h` }),
      ]),
      el('div', { className: 'time-accuracy-stat' }, [
        el('div', { className: 'text-muted', style: { fontSize: '0.75rem' }, textContent: 'Net Variance' }),
        el('div', {
          className: `mono ${varianceMin > 0 ? 'text-warning' : varianceMin < 0 ? 'text-success' : ''}`,
          style: { fontSize: '1.25rem', fontWeight: '700' },
          textContent: `${varianceMin > 0 ? '+' : ''}${varianceMin}m`,
        }),
      ]),
    ]),
    trackedTasks.length === 0
      ? el('p', {
          className: 'text-muted',
          textContent: 'Add estimated minutes on tasks or complete Focus sessions linked to tasks to compare planned vs actual time.',
        })
      : el('div', { className: 'chart-box' }, [estimateCanvas]),
  ]);

  const grid = el('div', { className: 'dashboard-grid' }, [
    heatmapCard,
    el('div', { className: 'surface-card col-span-8' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', textContent: 'Tasks Created vs Completed Over Time' }),
      ]),
      el('div', { className: 'chart-box' }, [trendCanvas]),
    ]),
    el('div', { className: 'surface-card col-span-4' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', textContent: 'Priority Distribution' }),
      ]),
      el('div', { className: 'chart-box' }, [priorityCanvas]),
    ]),
    estVsActualCard,
    el('div', { className: 'surface-card col-span-12' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', textContent: 'Project Performance' }),
      ]),
      state.projects.length === 0
        ? el('p', { className: 'text-muted', textContent: 'Create projects to compare completion rates across initiatives.' })
        : el('div', { className: 'chart-box' }, [projectCanvas]),
    ]),
  ]);

  container.appendChild(grid);
  refreshIcons(container);

  createWeeklyChart(trendCanvas, daysBack && daysBack <= 30 ? daysBack : 14);

  if (window.Chart) {
    const c = getThemeChartColors();
    const pCounts = ['low', 'medium', 'high', 'urgent'].map(
      (p) => nonArchived.filter((t) => t.priority === p).length
    );

    const pChart = new window.Chart(priorityCanvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: ['Low', 'Medium', 'High', 'Urgent'],
        datasets: [
          {
            data: pCounts,
            backgroundColor: [c.textMuted, c.secondary, c.warning, c.danger],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: { position: 'bottom', labels: { color: c.textMuted, boxWidth: 12 } },
        },
      },
    });
    activeCharts.add(pChart);

    if (trackedTasks.length > 0) {
      const sampleTracked = [...trackedTasks]
        .sort((a, b) => (b.estimatedMinutes + b.actualMinutes) - (a.estimatedMinutes + a.actualMinutes))
        .slice(0, 7);

      const estChart = new window.Chart(estimateCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: sampleTracked.map((t) => (t.title.length > 22 ? `${t.title.slice(0, 20)}…` : t.title)),
          datasets: [
            {
              label: 'Estimated (min)',
              data: sampleTracked.map((t) => t.estimatedMinutes || 0),
              backgroundColor: c.secondary,
              borderRadius: 4,
            },
            {
              label: 'Actual (min)',
              data: sampleTracked.map((t) => t.actualMinutes || 0),
              backgroundColor: c.primary,
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: c.textMuted, boxWidth: 12 } },
          },
          scales: {
            x: {
              ticks: { color: c.textMuted, maxRotation: 0 },
              grid: { display: false },
            },
            y: {
              beginAtZero: true,
              ticks: { color: c.textMuted, callback: (v) => `${v}m` },
              grid: { color: c.borderSubtle },
            },
          },
        },
      });
      activeCharts.add(estChart);
    }

    if (state.projects.length > 0) {
      const pLabels = state.projects.map((p) => p.name);
      const pRates = state.projects.map((p) => {
        const assoc = nonArchived.filter((t) => t.projectId === p.id);
        if (assoc.length === 0) return 0;
        const done = assoc.filter((t) => t.status === 'completed').length;
        return Math.round((done / assoc.length) * 100);
      });

      const prjChart = new window.Chart(projectCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: pLabels,
          datasets: [
            {
              label: 'Completion %',
              data: pRates,
              backgroundColor: state.projects.map((p) => p.color),
              borderRadius: 4,
            },
          ],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
          },
          scales: {
            x: {
              min: 0,
              max: 100,
              ticks: { color: c.textMuted, callback: (v) => `${v}%` },
              grid: { color: c.borderSubtle },
            },
            y: {
              ticks: { color: c.textMuted },
              grid: { display: false },
            },
          },
        },
      });
      activeCharts.add(prjChart);
    }
  }
}
