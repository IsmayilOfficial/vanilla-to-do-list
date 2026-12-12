import {
  clearNotifications,
  getState,
  markAllNotificationsRead,
  markNotificationRead,
  pushNotification,
} from './state.js';
import { navigateTo } from './router.js';
import { computeProductivityStreak } from './analytics.js';
import {
  addDaysISO,
  el,
  formatDisplayDate,
  formatRelativeTime,
  icon,
  isTaskOverdue,
  refreshIcons,
  toISODate,
} from './utils.js';

export function evaluateSystemNotifications() {
  const state = getState();
  const today = toISODate();
  const tomorrow = addDaysISO(today, 1);

  state.tasks.forEach((task) => {
    if (task.status === 'completed' || task.status === 'archived') return;

    if (isTaskOverdue(task)) {
      pushNotification({
        type: 'overdue',
        title: 'Overdue Task',
        message: `"${task.title}" was due ${formatDisplayDate(task.dueDate)}.`,
        route: 'today',
        dedupeKey: `overdue_${task.id}_${today}`,
      });
    } else if (task.dueDate === today || task.dueDate === tomorrow) {
      pushNotification({
        type: 'deadline',
        title: task.dueDate === today ? 'Due Today' : 'Due Tomorrow',
        message: `"${task.title}" is scheduled for ${formatDisplayDate(task.dueDate)}.`,
        route: 'upcoming',
        dedupeKey: `due_${task.id}_${task.dueDate}`,
      });
    }
  });

  const streak = computeProductivityStreak(state);
  if (streak >= 3) {
    pushNotification({
      type: 'achievement',
      title: 'Productivity Streak',
      message: `You have maintained a ${streak}-day productivity streak.`,
      route: 'analytics',
      dedupeKey: `streak_${streak}_${today}`,
    });
  }
}

export function renderNotificationsCenter(onAfterAction = null) {
  const state = getState();
  const badge = document.getElementById('notif-badge');
  const listEl = document.getElementById('notif-list');
  if (!badge || !listEl) return;

  const unreadCount = state.notifications.filter((n) => !n.read).length;
  if (unreadCount > 0) {
    badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }

  listEl.innerHTML = '';
  if (state.notifications.length === 0) {
    listEl.appendChild(
      el('div', { className: 'empty-state', style: { padding: '24px 12px' } }, [
        el('div', { className: 'empty-icon' }, [icon('bell-off', 16)]),
        el('p', { className: 'empty-desc', textContent: 'No notifications right now.' }),
      ])
    );
    refreshIcons(listEl);
    return;
  }

  state.notifications.slice(0, 25).forEach((n) => {
    const iconName =
      n.type === 'overdue'
        ? 'alert-circle'
        : n.type === 'deadline'
        ? 'calendar-clock'
        : n.type === 'achievement' || n.type === 'milestone'
        ? 'award'
        : 'bell';

    const row = el(
      'button',
      {
        type: 'button',
        className: `notif-item ${n.read ? '' : 'unread'}`,
        style: { width: '100%', textAlign: 'left' },
        onClick: () => {
          markNotificationRead(n.id);
          navigateTo(n.route || 'overview');
          if (onAfterAction) onAfterAction();
        },
      },
      [
        el('div', { style: { display: 'flex', gap: '10px', alignItems: 'flex-start', minWidth: '0' } }, [
          icon(iconName, 16),
          el('div', { style: { minWidth: '0' } }, [
            el('div', { style: { fontSize: '0.8125rem', fontWeight: '600' }, textContent: n.title }),
            el('div', {
              className: 'text-muted',
              style: { fontSize: '0.75rem', marginTop: '2px' },
              textContent: n.message,
            }),
          ]),
        ]),
        el('span', {
          className: 'mono text-muted',
          style: { fontSize: '0.6875rem', flexShrink: '0' },
          textContent: formatRelativeTime(n.createdAt),
        }),
      ]
    );
    listEl.appendChild(row);
  });

  refreshIcons(listEl);
}

export function bindNotificationActions(closeDropdown) {
  const markAllBtn = document.getElementById('notif-mark-all');
  const clearBtn = document.getElementById('notif-clear-all');

  if (markAllBtn) {
    markAllBtn.addEventListener('click', () => {
      markAllNotificationsRead();
      renderNotificationsCenter(closeDropdown);
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      clearNotifications();
      renderNotificationsCenter(closeDropdown);
    });
  }
}
