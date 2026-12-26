export function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') {
      node.className = value;
    } else if (key === 'textContent') {
      node.textContent = value;
    } else if (key === 'dataset' && typeof value === 'object') {
      for (const [dKey, dVal] of Object.entries(value)) {
        if (dVal !== undefined && dVal !== null) {
          node.dataset[dKey] = String(dVal);
        }
      }
    } else if (key === 'style' && typeof value === 'object') {
      Object.assign(node.style, value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function icon(name, size = 16, extraClass = '') {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  i.setAttribute('width', String(size));
  i.setAttribute('height', String(size));
  if (extraClass) i.className = extraClass;
  return i;
}

export function refreshIcons(root = document) {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons({ root });
  }
}

export function toISODate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return toISODate(dt);
}

export function addMonthsISO(isoDate, deltaMonths) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const targetMonthIdx = m - 1 + deltaMonths;
  const targetYear = y + Math.floor(targetMonthIdx / 12);
  const normMonth = ((targetMonthIdx % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(targetYear, normMonth + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  return toISODate(new Date(targetYear, normMonth, clampedDay));
}

export function computeNextOccurrenceDate(baseIsoDate, recurrence, interval = 1) {
  const anchor = baseIsoDate || toISODate();
  const step = Math.max(1, Number(interval) || 1);

  if (recurrence === 'daily' || recurrence === 'custom_days') {
    return addDaysISO(anchor, step);
  }
  if (recurrence === 'weekdays') {
    let next = addDaysISO(anchor, 1);
    let safety = 0;
    while (safety < 7) {
      const [y, m, d] = next.split('-').map(Number);
      const dayOfWeek = new Date(y, m - 1, d).getDay();
      if (dayOfWeek !== 0 && dayOfWeek !== 6) return next;
      next = addDaysISO(next, 1);
      safety += 1;
    }
    return next;
  }
  if (recurrence === 'weekly') {
    return addDaysISO(anchor, step * 7);
  }
  if (recurrence === 'monthly') {
    return addMonthsISO(anchor, step);
  }
  return '';
}

export function recurrenceLabel(recurrence, interval = 1) {
  const step = Math.max(1, Number(interval) || 1);
  if (!recurrence || recurrence === 'none') return '';
  if (recurrence === 'daily') return step === 1 ? 'Daily' : `Every ${step} days`;
  if (recurrence === 'weekdays') return 'Weekdays';
  if (recurrence === 'weekly') return step === 1 ? 'Weekly' : `Every ${step} weeks`;
  if (recurrence === 'monthly') return step === 1 ? 'Monthly' : `Every ${step} months`;
  if (recurrence === 'custom_days') return `Every ${step} day${step === 1 ? '' : 's'}`;
  return '';
}

export function formatHourLabel(hour24) {
  const h = Number(hour24) % 24;
  if (h === 0) return '12 AM';
  if (h < 12) return `${h} AM`;
  if (h === 12) return '12 PM';
  return `${h - 12} PM`;
}

export function formatDisplayDate(isoDate) {
  if (!isoDate) return 'No date';
  const today = toISODate();
  const tomorrow = addDaysISO(today, 1);
  const yesterday = addDaysISO(today, -1);
  if (isoDate === today) return 'Today';
  if (isoDate === tomorrow) return 'Tomorrow';
  if (isoDate === yesterday) return 'Yesterday';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatLongDate(date = new Date()) {
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatRelativeTime(isoString) {
  if (!isoString) return '';
  const diffSec = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (Number.isNaN(diffSec) || diffSec < 0) return 'Just now';
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function isTaskOverdue(task) {
  if (!task || !task.dueDate) return false;
  if (task.status === 'completed' || task.status === 'archived') return false;
  const today = toISODate();
  if (task.dueDate < today) return true;
  if (task.dueDate === today && task.dueTime) {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return task.dueTime < hhmm;
  }
  return false;
}

export function priorityWeight(priority) {
  const map = { urgent: 4, high: 3, medium: 2, low: 1 };
  return map[priority] || 0;
}

export function priorityLabel(priority) {
  const map = { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' };
  return map[priority] || 'Medium';
}

export function statusLabel(status) {
  const map = {
    todo: 'To Do',
    in_progress: 'In Progress',
    completed: 'Completed',
    archived: 'Archived',
  };
  return map[status] || 'To Do';
}

export function getGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning, welcome back!';
  if (hour < 18) return 'Good afternoon, welcome back!';
  return 'Good evening, welcome back!';
}

export function showToast(message, type = 'info', duration = 3400, action = null) {
  const region = document.getElementById('toast-region');
  if (!region) return;

  const controls = [];
  if (action && typeof action.onClick === 'function' && action.label) {
    controls.push(
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        style: { minHeight: '26px', padding: '2px 10px', fontSize: '0.75rem' },
        textContent: action.label,
        onClick: () => {
          action.onClick();
          toast.remove();
        },
      })
    );
  }
  controls.push(
    el(
      'button',
      {
        type: 'button',
        className: 'row-action-btn',
        ariaLabel: 'Dismiss notification',
        onClick: () => toast.remove(),
      },
      [icon('x', 14)]
    )
  );

  const toast = el('div', { className: `toast toast-${type}`, role: 'status' }, [
    el('span', { textContent: message }),
    el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: '0' } }, controls),
  ]);
  region.appendChild(toast);
  refreshIcons(toast);
  if (duration > 0) {
    setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, duration);
  }
}

export function showConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  danger = true,
}) {
  return new Promise((resolve) => {
    const modalRoot = document.getElementById('modal-root');
    if (!modalRoot) {
      resolve(false);
      return;
    }

    const close = (result) => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(false);
      }
    };

    const backdrop = el(
      'div',
      {
        className: 'modal-backdrop',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'confirm-modal-title',
        onClick: (e) => {
          if (e.target === backdrop) close(false);
        },
      },
      [
        el('div', { className: 'modal-dialog modal-sm' }, [
          el('div', { className: 'modal-header' }, [
            el('h2', { id: 'confirm-modal-title', className: 'modal-title', textContent: title }),
            el(
              'button',
              {
                type: 'button',
                className: 'row-action-btn',
                ariaLabel: 'Close dialog',
                onClick: () => close(false),
              },
              [icon('x', 16)]
            ),
          ]),
          el('div', { className: 'modal-body' }, [
            el('p', { className: 'text-muted', textContent: message }),
          ]),
          el('div', { className: 'modal-footer' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-secondary',
              textContent: 'Cancel',
              onClick: () => close(false),
            }),
            el('button', {
              type: 'button',
              className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
              textContent: confirmLabel,
              onClick: () => close(true),
            }),
          ]),
        ]),
      ]
    );

    modalRoot.appendChild(backdrop);
    refreshIcons(backdrop);
    document.addEventListener('keydown', onKey);
  });
}

export function getInitials(name = 'Workspace User') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
