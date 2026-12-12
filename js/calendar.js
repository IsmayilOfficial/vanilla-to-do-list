import { getState, updateTask } from './state.js';
import { createTaskRow, openTaskModal } from './tasks.js';
import {
  addDaysISO,
  el,
  formatDisplayDate,
  icon,
  priorityLabel,
  refreshIcons,
  showToast,
  toISODate,
} from './utils.js';

let calendarMode = 'month'; // month | week | day
let anchorDateISO = toISODate();

function priorityColor(priority) {
  const map = {
    urgent: 'var(--danger)',
    high: 'var(--warning)',
    medium: 'var(--secondary)',
    low: 'var(--text-muted)',
  };
  return map[priority] || 'var(--primary)';
}

function getAnchorDateObj() {
  const [y, m, d] = anchorDateISO.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function shiftAnchor(direction) {
  const dt = getAnchorDateObj();
  if (calendarMode === 'month') {
    dt.setMonth(dt.getMonth() + direction);
    anchorDateISO = toISODate(dt);
  } else if (calendarMode === 'week') {
    anchorDateISO = addDaysISO(anchorDateISO, direction * 7);
  } else {
    anchorDateISO = addDaysISO(anchorDateISO, direction);
  }
}

export function renderCalendarView(container) {
  const state = getState();
  const today = toISODate();
  const activeTasks = state.tasks.filter((t) => t.status !== 'archived' && t.dueDate);

  const tasksByDate = new Map();
  activeTasks.forEach((t) => {
    if (!tasksByDate.has(t.dueDate)) tasksByDate.set(t.dueDate, []);
    tasksByDate.get(t.dueDate).push(t);
  });

  const anchorObj = getAnchorDateObj();
  let periodTitle = '';
  if (calendarMode === 'month') {
    periodTitle = anchorObj.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } else if (calendarMode === 'week') {
    const startOfWeek = addDaysISO(anchorDateISO, -anchorObj.getDay());
    const endOfWeek = addDaysISO(startOfWeek, 6);
    periodTitle = `${formatDisplayDate(startOfWeek)} — ${formatDisplayDate(endOfWeek)}`;
  } else {
    periodTitle = anchorObj.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Calendar' }),
      el('p', { className: 'page-subtitle', textContent: periodTitle }),
    ]),
    el('div', { className: 'page-actions' }, [
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            ariaLabel: 'Previous period',
            onClick: () => {
              shiftAnchor(-1);
              renderCalendarView(container);
            },
          },
          [icon('chevron-left', 15)]
        ),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          textContent: 'Today',
          onClick: () => {
            anchorDateISO = today;
            renderCalendarView(container);
          },
        }),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            ariaLabel: 'Next period',
            onClick: () => {
              shiftAnchor(1);
              renderCalendarView(container);
            },
          },
          [icon('chevron-right', 15)]
        ),
      ]),
      el('div', { className: 'segmented', role: 'tablist', ariaLabel: 'Calendar view mode' }, [
        el('button', {
          type: 'button',
          className: `segmented-btn ${calendarMode === 'month' ? 'active' : ''}`,
          textContent: 'Month',
          onClick: () => {
            calendarMode = 'month';
            renderCalendarView(container);
          },
        }),
        el('button', {
          type: 'button',
          className: `segmented-btn ${calendarMode === 'week' ? 'active' : ''}`,
          textContent: 'Week',
          onClick: () => {
            calendarMode = 'week';
            renderCalendarView(container);
          },
        }),
        el('button', {
          type: 'button',
          className: `segmented-btn ${calendarMode === 'day' ? 'active' : ''}`,
          textContent: 'Day',
          onClick: () => {
            calendarMode = 'day';
            renderCalendarView(container);
          },
        }),
      ]),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          onClick: () => openTaskModal(null, { dueDate: anchorDateISO }),
        },
        [icon('plus', 15), el('span', { textContent: 'Add Task' })]
      ),
    ]),
  ]);

  container.innerHTML = '';
  container.appendChild(header);

  if (calendarMode === 'month' || calendarMode === 'week') {
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const grid = el('div', { className: 'calendar-grid', style: { marginBottom: '24px' } });

    weekdays.forEach((day) => {
      grid.appendChild(el('div', { className: 'calendar-weekday', textContent: day }));
    });

    const cells = [];
    if (calendarMode === 'month') {
      const year = anchorObj.getFullYear();
      const month = anchorObj.getMonth();
      const firstOfMonth = new Date(year, month, 1);
      const startOffset = firstOfMonth.getDay();
      const gridStart = toISODate(new Date(year, month, 1 - startOffset));
      for (let i = 0; i < 42; i++) {
        const iso = addDaysISO(gridStart, i);
        const cellMonth = Number(iso.split('-')[1]) - 1;
        cells.push({ iso, inMonth: cellMonth === month });
      }
    } else {
      const startOfWeek = addDaysISO(anchorDateISO, -anchorObj.getDay());
      for (let i = 0; i < 7; i++) {
        cells.push({ iso: addDaysISO(startOfWeek, i), inMonth: true });
      }
    }

    let draggedTaskId = null;

    cells.forEach(({ iso, inMonth }) => {
      const dayNum = Number(iso.split('-')[2]);
      const dayTasks = tasksByDate.get(iso) || [];

      const cell = el(
        'div',
        {
          className: `calendar-cell ${inMonth ? '' : 'other-month'} ${iso === today ? 'is-today' : ''}`,
          style: calendarMode === 'week' ? { minHeight: '220px' } : {},
          onDragover: (e) => {
            e.preventDefault();
            cell.classList.add('drag-over');
          },
          onDragleave: () => {
            cell.classList.remove('drag-over');
          },
          onDrop: (e) => {
            e.preventDefault();
            cell.classList.remove('drag-over');
            const id = draggedTaskId || (e.dataTransfer ? e.dataTransfer.getData('text/plain') : '');
            if (!id) return;
            updateTask(id, { dueDate: iso });
            showToast(`Rescheduled task to ${formatDisplayDate(iso)}.`, 'success');
          },
        },
        [
          el('div', { className: 'calendar-cell-top' }, [
            el('button', {
              type: 'button',
              className: 'calendar-day-num',
              title: `Open ${iso} day view`,
              textContent: String(dayNum),
              onClick: () => {
                anchorDateISO = iso;
                calendarMode = 'day';
                renderCalendarView(container);
              },
            }),
            el(
              'button',
              {
                type: 'button',
                className: 'calendar-add-btn',
                title: `Create task on ${iso}`,
                ariaLabel: `Create task on ${iso}`,
                onClick: () => openTaskModal(null, { dueDate: iso }),
              },
              [icon('plus', 13)]
            ),
          ]),
        ]
      );

      const maxVisible = calendarMode === 'week' ? 8 : 3;
      dayTasks.slice(0, maxVisible).forEach((task) => {
        const chip = el(
          'button',
          {
            type: 'button',
            className: 'calendar-event',
            draggable: 'true',
            title: `${task.title} (${priorityLabel(task.priority)})`,
            style: task.status === 'completed' ? { opacity: '0.55', textDecoration: 'line-through' } : {},
            onDragstart: (e) => {
              draggedTaskId = task.id;
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', task.id);
              }
            },
            onClick: () => openTaskModal(task),
          },
          [
            el('span', {
              className: 'priority-dot',
              style: { backgroundColor: priorityColor(task.priority), flexShrink: '0' },
              ariaHidden: 'true',
            }),
            el('span', {
              style: { overflow: 'hidden', textOverflow: 'ellipsis' },
              textContent: task.title,
            }),
          ]
        );
        cell.appendChild(chip);
      });

      if (dayTasks.length > maxVisible) {
        cell.appendChild(
          el('button', {
            type: 'button',
            className: 'text-muted',
            style: { fontSize: '0.6875rem', textAlign: 'left', paddingLeft: '4px' },
            textContent: `+${dayTasks.length - maxVisible} more`,
            onClick: () => {
              anchorDateISO = iso;
              calendarMode = 'day';
              renderCalendarView(container);
            },
          })
        );
      }

      grid.appendChild(cell);
    });

    container.appendChild(el('div', { className: 'surface-card', style: { padding: '0', marginBottom: '20px' } }, [grid]));
  } else {
    // Day view
    const dayTasks = tasksByDate.get(anchorDateISO) || [];
    const dayCard = el('div', { className: 'surface-card', style: { marginBottom: '20px' } }, [
      el('div', { className: 'section-header' }, [
        el('h2', {
          className: 'section-title',
          textContent: `Tasks for ${formatDisplayDate(anchorDateISO)} (${dayTasks.length})`,
        }),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            onClick: () => openTaskModal(null, { dueDate: anchorDateISO }),
          },
          [icon('plus', 14), el('span', { textContent: 'Add Task on This Date' })]
        ),
      ]),
    ]);

    if (dayTasks.length === 0) {
      dayCard.appendChild(
        el('div', { className: 'empty-state' }, [
          el('div', { className: 'empty-icon' }, [icon('calendar-days', 20)]),
          el('h3', { className: 'empty-title', textContent: 'No deadlines on this date' }),
          el('p', { className: 'empty-desc', textContent: 'Schedule a task for this day to plan your workload.' }),
        ])
      );
    } else {
      dayCard.appendChild(
        el(
          'div',
          { className: 'task-list' },
          dayTasks.map((t) => createTaskRow(t, { showReschedule: true }))
        )
      );
    }

    container.appendChild(dayCard);
  }

  // Upcoming Deadlines list below calendar
  const nextDeadlines = activeTasks
    .filter((t) => t.status !== 'completed' && t.dueDate >= today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 6);

  container.appendChild(
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', textContent: 'Upcoming Deadlines' }),
      ]),
      nextDeadlines.length === 0
        ? el('p', { className: 'text-muted', textContent: 'No upcoming scheduled deadlines.' })
        : el(
            'div',
            { className: 'task-list' },
            nextDeadlines.map((t) => createTaskRow(t, { showReschedule: true }))
          ),
    ])
  );

  refreshIcons(container);
}
