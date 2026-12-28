import { getState, toggleTaskComplete, undoLastAction, updateTask } from './state.js';
import { createTaskRow, openTaskModal } from './tasks.js';
import { downloadTextFile, exportTodayICSFilename, generateCalendarICS } from './exports.js';
import {
  addDaysISO,
  el,
  formatDisplayDate,
  formatHourLabel,
  icon,
  priorityLabel,
  recurrenceLabel,
  refreshIcons,
  showToast,
  toISODate,
} from './utils.js';

let calendarMode = 'week'; // month | week | day
let anchorDateISO = toISODate();

const HOUR_HEIGHT = 52;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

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

function parseTimeToMinutes(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function formatHourParam(hour) {
  return `${String(hour).padStart(2, '0')}:00`;
}

function renderTimeBlockingGrid(container, dayList, tasksByDate, today) {
  let draggedTaskId = null;

  const isDayMode = dayList.length === 1;
  const wrapper = el('div', {
    className: `timegrid-shell ${isDayMode ? 'is-day-mode' : ''}`,
    style: { marginBottom: '20px' },
  });

  // Sticky Header Row (Time Gutter + Day Columns)
  const headerRow = el('div', {
    className: 'timegrid-header',
    style: { gridTemplateColumns: `68px repeat(${dayList.length}, minmax(0, 1fr))` },
  });
  headerRow.appendChild(
    el('div', { className: 'timegrid-corner', textContent: 'Time' })
  );

  dayList.forEach((iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const dayName = dt.toLocaleDateString(undefined, { weekday: 'short' });
    const dayNum = dt.getDate();
    const dayTasks = tasksByDate.get(iso) || [];
    const totalEst = dayTasks.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);

    headerRow.appendChild(
      el('div', { className: `timegrid-day-head ${iso === today ? 'is-today' : ''}` }, [
        el('button', {
          type: 'button',
          className: 'timegrid-day-btn',
          onClick: () => {
            anchorDateISO = iso;
            calendarMode = 'day';
            renderCalendarView(container);
          },
        }, [
          el('span', { className: 'text-muted', style: { fontSize: '0.75rem' }, textContent: dayName }),
          el('span', { className: 'mono', style: { fontSize: '0.9375rem', fontWeight: '700' }, textContent: String(dayNum) }),
        ]),
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, [
          totalEst > 0
            ? el('span', {
                className: 'mono text-muted',
                style: { fontSize: '0.6875rem' },
                textContent: `${Math.round((totalEst / 60) * 10) / 10}h`,
              })
            : null,
          el(
            'button',
            {
              type: 'button',
              className: 'calendar-add-btn',
              style: { opacity: '1' },
              title: `Schedule task on ${iso}`,
              ariaLabel: `Schedule task on ${iso}`,
              onClick: () => openTaskModal(null, { dueDate: iso, dueTime: '09:00', estimatedMinutes: 60 }),
            },
            [icon('plus', 13)]
          ),
        ]),
      ])
    );
  });

  // All-day / Unscheduled (no dueTime) strip
  const alldayRow = el('div', {
    className: 'timegrid-allday-row',
    style: { gridTemplateColumns: `68px repeat(${dayList.length}, minmax(0, 1fr))` },
  });
  alldayRow.appendChild(
    el('div', { className: 'timegrid-allday-label', textContent: 'Anytime' })
  );

  dayList.forEach((iso) => {
    const dayTasks = (tasksByDate.get(iso) || []).filter((t) => !t.dueTime);
    const cell = el('div', {
      className: `timegrid-allday-cell ${iso === today ? 'is-today' : ''}`,
      onDragover: (e) => {
        e.preventDefault();
        cell.classList.add('drag-over');
      },
      onDragleave: () => cell.classList.remove('drag-over'),
      onDrop: (e) => {
        e.preventDefault();
        cell.classList.remove('drag-over');
        const id = draggedTaskId || e.dataTransfer?.getData('text/plain');
        if (!id) return;
        updateTask(id, { dueDate: iso, dueTime: '' });
        showToast(`Moved to ${formatDisplayDate(iso)} (Anytime).`, 'success', 3600, {
          label: 'Undo',
          onClick: () => undoLastAction(),
        });
      },
    });

    dayTasks.forEach((task) => {
      cell.appendChild(
        el(
          'button',
          {
            type: 'button',
            className: 'calendar-event',
            draggable: 'true',
            title: `${task.title} — Drag to an hour slot to time-block`,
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
        )
      );
    });

    alldayRow.appendChild(cell);
  });

  // Scrollable 24-hour body
  const scrollBody = el('div', { className: 'timegrid-scroll' });
  const bodyGrid = el('div', {
    className: 'timegrid-body',
    style: { gridTemplateColumns: `68px repeat(${dayList.length}, minmax(0, 1fr))` },
  });

  // Time labels column
  const gutterCol = el('div', { className: 'timegrid-gutter' });
  HOURS.forEach((h) => {
    gutterCol.appendChild(
      el('div', {
        className: 'timegrid-hour-label',
        style: { height: `${HOUR_HEIGHT}px` },
        textContent: formatHourLabel(h),
      })
    );
  });
  bodyGrid.appendChild(gutterCol);

  // Day Columns with 24 hour drop slots + positioned time-block cards
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();

  dayList.forEach((iso) => {
    const col = el('div', {
      className: `timegrid-col ${iso === today ? 'is-today' : ''}`,
      style: { height: `${24 * HOUR_HEIGHT}px` },
    });

    HOURS.forEach((h) => {
      const timeStr = formatHourParam(h);
      const slot = el('div', {
        className: 'timegrid-slot',
        style: { height: `${HOUR_HEIGHT}px` },
        title: `Click to time-block at ${formatHourLabel(h)}`,
        onClick: (e) => {
          if (e.target !== slot) return;
          openTaskModal(null, { dueDate: iso, dueTime: timeStr, estimatedMinutes: 60 });
        },
        onDragover: (e) => {
          e.preventDefault();
          slot.classList.add('drag-over');
        },
        onDragleave: () => slot.classList.remove('drag-over'),
        onDrop: (e) => {
          e.preventDefault();
          slot.classList.remove('drag-over');
          const id = draggedTaskId || e.dataTransfer?.getData('text/plain');
          if (!id) return;
          const existing = getState().tasks.find((t) => t.id === id);
          updateTask(id, {
            dueDate: iso,
            dueTime: timeStr,
            estimatedMinutes: existing && existing.estimatedMinutes > 0 ? existing.estimatedMinutes : 60,
          });
          showToast(`Scheduled at ${formatDisplayDate(iso)} ${timeStr}.`, 'success', 3800, {
            label: 'Undo',
            onClick: () => undoLastAction(),
          });
        },
      });
      col.appendChild(slot);
    });

    // Compute side-by-side column assignments for overlapping time blocks
    const timedTasks = (tasksByDate.get(iso) || [])
      .filter((t) => parseTimeToMinutes(t.dueTime) !== null)
      .map((task) => {
        const start = parseTimeToMinutes(task.dueTime);
        const dur = Math.max(30, task.estimatedMinutes || 60);
        return { task, start, end: start + dur, dur, colIdx: 0, colCount: 1 };
      })
      .sort((a, b) => a.start - b.start || b.end - a.end);

    // Group into connected overlap clusters
    const clusters = [];
    let currentCluster = [];
    let clusterMaxEnd = -1;
    timedTasks.forEach((item) => {
      if (currentCluster.length === 0 || item.start < clusterMaxEnd) {
        currentCluster.push(item);
        clusterMaxEnd = Math.max(clusterMaxEnd, item.end);
      } else {
        clusters.push(currentCluster);
        currentCluster = [item];
        clusterMaxEnd = item.end;
      }
    });
    if (currentCluster.length > 0) clusters.push(currentCluster);

    clusters.forEach((cluster) => {
      const colEnds = [];
      cluster.forEach((item) => {
        let placed = -1;
        for (let i = 0; i < colEnds.length; i++) {
          if (colEnds[i] <= item.start) {
            placed = i;
            break;
          }
        }
        if (placed === -1) {
          placed = colEnds.length;
          colEnds.push(item.end);
        } else {
          colEnds[placed] = item.end;
        }
        item.colIdx = placed;
      });
      const totalCols = Math.max(1, colEnds.length);
      cluster.forEach((item) => {
        item.colCount = totalCols;
      });
    });

    timedTasks.forEach(({ task, start: startMins, dur: durMins, colIdx, colCount }) => {
      const topPx = (startMins / 60) * HOUR_HEIGHT;
      const heightPx = Math.max(28, (durMins / 60) * HOUR_HEIGHT - 2);
      const isDone = task.status === 'completed';
      const leftPct = (colIdx / colCount) * 100;
      const widthPct = (1 / colCount) * 100;
      let justResized = false;

      const metaEl =
        heightPx >= 42
          ? el('div', {
              className: 'timeblock-meta mono',
              textContent: `${task.dueTime} · ${durMins}m${
                task.recurrence && task.recurrence !== 'none'
                  ? ` · ${recurrenceLabel(task.recurrence, task.recurrenceInterval)}`
                  : ''
              }`,
            })
          : null;

      const resizeHandle = el('div', {
        className: 'timeblock-resize-handle',
        title: 'Drag to resize duration',
        ariaHidden: 'true',
      });

      const block = el(
        'div',
        {
          className: `timeblock-card ${isDone ? 'is-completed' : ''}`,
          draggable: 'true',
          style: {
            top: `${topPx}px`,
            height: `${heightPx}px`,
            left: `calc(${leftPct}% + 3px)`,
            right: 'auto',
            width: `calc(${widthPct}% - 6px)`,
            borderColor: priorityColor(task.priority),
          },
          title: `${task.dueTime} · ${task.title} (${durMins}m) — Drag bottom edge to resize`,
          onDragstart: (e) => {
            if (justResized) {
              e.preventDefault();
              return;
            }
            draggedTaskId = task.id;
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', task.id);
            }
          },
          onClick: (e) => {
            if (justResized) {
              justResized = false;
              return;
            }
            if (e.target.closest('button.timeblock-check') || e.target.closest('.timeblock-resize-handle')) {
              return;
            }
            openTaskModal(task);
          },
        },
        [
          el('div', { className: 'timeblock-top' }, [
            el('button', {
              type: 'button',
              className: `timeblock-check ${isDone ? 'checked' : ''}`,
              ariaLabel: isDone ? `Reopen ${task.title}` : `Complete ${task.title}`,
              onClick: (e) => {
                e.stopPropagation();
                toggleTaskComplete(task.id);
              },
            }, [icon('check', 10)]),
            el('span', {
              className: 'timeblock-title',
              textContent: task.title,
            }),
          ]),
          metaEl,
          resizeHandle,
        ]
      );

      resizeHandle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const startY = e.clientY;
        const origDur = durMins;
        const maxDur = Math.max(30, 24 * 60 - startMins);
        let latestDur = origDur;

        block.setAttribute('draggable', 'false');
        block.classList.add('is-resizing');

        const onMove = (moveEvent) => {
          const deltaPx = moveEvent.clientY - startY;
          const deltaMins = Math.round((deltaPx / HOUR_HEIGHT) * 60 / 15) * 15;
          latestDur = Math.min(maxDur, Math.max(30, origDur + deltaMins));
          const nextH = Math.max(28, (latestDur / 60) * HOUR_HEIGHT - 2);
          block.style.height = `${nextH}px`;
          if (metaEl) {
            metaEl.textContent = `${task.dueTime} · ${latestDur}m${
              task.recurrence && task.recurrence !== 'none'
                ? ` · ${recurrenceLabel(task.recurrence, task.recurrenceInterval)}`
                : ''
            }`;
          }
        };

        const onUp = () => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          block.setAttribute('draggable', 'true');
          block.classList.remove('is-resizing');
          if (latestDur !== origDur) {
            justResized = true;
            updateTask(task.id, { estimatedMinutes: latestDur });
            showToast(`Updated duration to ${latestDur}m.`, 'success', 3600, {
              label: 'Undo',
              onClick: () => undoLastAction(),
            });
          }
        };

        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      });

      col.appendChild(block);
    });

    if (iso === today) {
      const nowTop = (nowMins / 60) * HOUR_HEIGHT;
      col.appendChild(
        el('div', {
          className: 'timegrid-now-line',
          style: { top: `${nowTop}px` },
          ariaHidden: 'true',
        })
      );
    }

    bodyGrid.appendChild(col);
  });

  scrollBody.appendChild(bodyGrid);
  wrapper.append(headerRow, alldayRow, scrollBody);

  // Auto-scroll to 07:00 AM on initial layout
  requestAnimationFrame(() => {
    if (scrollBody.isConnected) {
      scrollBody.scrollTop = 7 * HOUR_HEIGHT;
    }
  });

  return wrapper;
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
    periodTitle = `${formatDisplayDate(startOfWeek)} — ${formatDisplayDate(endOfWeek)} · Click any hour slot to time-block`;
  } else {
    periodTitle = `${anchorObj.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    })} · Click or drag onto hourly slots`;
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
          className: 'btn btn-secondary btn-sm',
          title: 'Download iCalendar (.ics) file for Google, Apple, or Outlook Calendar',
          onClick: () => {
            const ics = generateCalendarICS(getState());
            downloadTextFile(exportTodayICSFilename(), ics, 'text/calendar;charset=utf-8');
            showToast('Calendar schedule exported (.ics).', 'success');
          },
        },
        [icon('calendar-arrow-down', 15), el('span', { textContent: 'Export .ics' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          onClick: () => openTaskModal(null, { dueDate: anchorDateISO, dueTime: '09:00', estimatedMinutes: 60 }),
        },
        [icon('plus', 15), el('span', { textContent: 'Time-Block Task' })]
      ),
    ]),
  ]);

  container.innerHTML = '';
  container.appendChild(header);

  if (calendarMode === 'month') {
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const grid = el('div', { className: 'calendar-grid' });

    weekdays.forEach((day) => {
      grid.appendChild(el('div', { className: 'calendar-weekday', textContent: day }));
    });

    const year = anchorObj.getFullYear();
    const month = anchorObj.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = toISODate(new Date(year, month, 1 - startOffset));
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const iso = addDaysISO(gridStart, i);
      const cellMonth = Number(iso.split('-')[1]) - 1;
      cells.push({ iso, inMonth: cellMonth === month });
    }

    let draggedTaskId = null;

    cells.forEach(({ iso, inMonth }) => {
      const dayNum = Number(iso.split('-')[2]);
      const dayTasks = tasksByDate.get(iso) || [];

      const cell = el(
        'div',
        {
          className: `calendar-cell ${inMonth ? '' : 'other-month'} ${iso === today ? 'is-today' : ''}`,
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
            showToast(`Rescheduled task to ${formatDisplayDate(iso)}.`, 'success', 3600, {
              label: 'Undo',
              onClick: () => undoLastAction(),
            });
          },
        },
        [
          el('div', { className: 'calendar-cell-top' }, [
            el('button', {
              type: 'button',
              className: 'calendar-day-num',
              title: `Open ${iso} day schedule`,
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

      dayTasks.slice(0, 3).forEach((task) => {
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
              textContent: `${task.dueTime ? `${task.dueTime} ` : ''}${task.title}`,
            }),
          ]
        );
        cell.appendChild(chip);
      });

      if (dayTasks.length > 3) {
        cell.appendChild(
          el('button', {
            type: 'button',
            className: 'text-muted',
            style: { fontSize: '0.6875rem', textAlign: 'left', paddingLeft: '4px' },
            textContent: `+${dayTasks.length - 3} more`,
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
  } else if (calendarMode === 'week') {
    const startOfWeek = addDaysISO(anchorDateISO, -anchorObj.getDay());
    const weekDays = Array.from({ length: 7 }, (_, i) => addDaysISO(startOfWeek, i));
    container.appendChild(renderTimeBlockingGrid(container, weekDays, tasksByDate, today));
  } else {
    // Day Hourly Time-Blocking + Day Task Summary
    const dayTasks = tasksByDate.get(anchorDateISO) || [];
    const totalEst = dayTasks.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);

    const daySplit = el('div', { className: 'dashboard-grid', style: { marginBottom: '20px' } }, [
      el('div', { className: 'col-span-8' }, [
        renderTimeBlockingGrid(container, [anchorDateISO], tasksByDate, today),
      ]),
      el('div', { className: 'surface-card col-span-4' }, [
        el('div', { className: 'section-header' }, [
          el('h2', { className: 'section-title', textContent: `Day Agenda (${dayTasks.length})` }),
          el('span', { className: 'mono text-muted', textContent: `${Math.round((totalEst / 60) * 10) / 10}h est` }),
        ]),
        dayTasks.length === 0
          ? el('div', { className: 'empty-state', style: { padding: '24px 10px' } }, [
              el('div', { className: 'empty-icon' }, [icon('clock', 18)]),
              el('p', {
                className: 'empty-desc',
                textContent: 'Click any hour slot on the timeline to block time for a task.',
              }),
            ])
          : el(
              'div',
              { className: 'task-list' },
              dayTasks.map((t) => createTaskRow(t, { showReschedule: true }))
            ),
      ]),
    ]);

    container.appendChild(daySplit);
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
