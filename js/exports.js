import { addDaysISO, priorityLabel, statusLabel, toISODate } from './utils.js';

function escapeCSVCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateTasksCSV(state) {
  const projectMap = new Map((state.projects || []).map((p) => [p.id, p.name]));
  const headers = [
    'ID',
    'Title',
    'Status',
    'Priority',
    'Category',
    'Project',
    'Due Date',
    'Due Time',
    'Estimated Minutes',
    'Actual Minutes',
    'Recurrence',
    'Recurrence Interval',
    'Tags',
    'Subtasks Done',
    'Subtasks Total',
    'Created At',
    'Completed At',
  ];

  const rows = [headers.map(escapeCSVCell).join(',')];

  (state.tasks || []).forEach((t) => {
    const subtasks = Array.isArray(t.subtasks) ? t.subtasks : [];
    const doneSubs = subtasks.filter((s) => s.completed).length;
    const cols = [
      t.id,
      t.title,
      statusLabel(t.status),
      priorityLabel(t.priority),
      t.category || 'General',
      t.projectId ? projectMap.get(t.projectId) || '' : '',
      t.dueDate || '',
      t.dueTime || '',
      t.estimatedMinutes || 0,
      t.actualMinutes || 0,
      t.recurrence || 'none',
      t.recurrence && t.recurrence !== 'none' ? t.recurrenceInterval || 1 : '',
      (t.tags || []).join('; '),
      doneSubs,
      subtasks.length,
      t.createdAt || '',
      t.completedAt || '',
    ];
    rows.push(cols.map(escapeCSVCell).join(','));
  });

  return rows.join('\r\n');
}

function escapeICSText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatICSDateCompact(isoDate) {
  return String(isoDate || '').replace(/-/g, '');
}

function formatICSDateTimeLocal(isoDate, hhmm, addMinutes = 0) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = (hhmm || '09:00').split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh || 0, (mm || 0) + addMinutes, 0);
  const yr = dt.getFullYear();
  const mo = String(dt.getMonth() + 1).padStart(2, '0');
  const dy = String(dt.getDate()).padStart(2, '0');
  const hr = String(dt.getHours()).padStart(2, '0');
  const mn = String(dt.getMinutes()).padStart(2, '0');
  return `${yr}${mo}${dy}T${hr}${mn}00`;
}

function toICSRRule(task) {
  const rec = task.recurrence;
  const interval = Math.max(1, Number(task.recurrenceInterval) || 1);
  if (!rec || rec === 'none') return '';

  let rule = '';
  if (rec === 'daily') rule = `FREQ=DAILY;INTERVAL=${interval}`;
  else if (rec === 'weekdays') rule = 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
  else if (rec === 'weekly') rule = `FREQ=WEEKLY;INTERVAL=${interval}`;
  else if (rec === 'monthly') rule = `FREQ=MONTHLY;INTERVAL=${interval}`;
  else if (rec === 'custom_days') rule = `FREQ=DAILY;INTERVAL=${interval}`;

  if (rule && task.recurrenceEndDate) {
    rule += `;UNTIL=${formatICSDateCompact(task.recurrenceEndDate)}T235959Z`;
  }
  return rule;
}

function mapICSPriority(priority) {
  if (priority === 'urgent') return 1;
  if (priority === 'high') return 3;
  if (priority === 'medium') return 5;
  return 9;
}

export function generateCalendarICS(state) {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TASKFLOW NEXUS//Productivity Workspace//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:TASKFLOW NEXUS Schedule',
  ];

  const scheduled = (state.tasks || []).filter((t) => t.status !== 'archived' && t.dueDate);

  scheduled.forEach((t) => {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeICSText(t.id)}@taskflow.nexus`);
    lines.push(`DTSTAMP:${nowStamp}`);

    if (t.dueTime && /^\d{2}:\d{2}$/.test(t.dueTime)) {
      const durationMin = Math.max(15, Number(t.estimatedMinutes) || 60);
      lines.push(`DTSTART:${formatICSDateTimeLocal(t.dueDate, t.dueTime, 0)}`);
      lines.push(`DTEND:${formatICSDateTimeLocal(t.dueDate, t.dueTime, durationMin)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${formatICSDateCompact(t.dueDate)}`);
      lines.push(`DTEND;VALUE=DATE:${formatICSDateCompact(addDaysISO(t.dueDate, 1))}`);
    }

    lines.push(`SUMMARY:${escapeICSText(t.title)}`);

    const descParts = [];
    if (t.description) descParts.push(t.description);
    descParts.push(`Priority: ${priorityLabel(t.priority)} | Status: ${statusLabel(t.status)}`);
    if (t.tags && t.tags.length > 0) descParts.push(`Tags: ${t.tags.map((tg) => `#${tg}`).join(' ')}`);
    lines.push(`DESCRIPTION:${escapeICSText(descParts.join('\n'))}`);
    lines.push(`PRIORITY:${mapICSPriority(t.priority)}`);
    lines.push(`STATUS:${t.status === 'completed' ? 'COMPLETED' : 'CONFIRMED'}`);

    const rrule = toICSRRule(t);
    if (rrule) lines.push(`RRULE:${rrule}`);

    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportTodayCSVFilename() {
  return `taskflow-nexus-tasks-${toISODate()}.csv`;
}

export function exportTodayICSFilename() {
  return `taskflow-nexus-calendar-${toISODate()}.ics`;
}
