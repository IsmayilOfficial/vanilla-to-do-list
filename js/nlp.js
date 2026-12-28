import { addTask, getState } from './state.js';
import {
  addDaysISO,
  el,
  formatDisplayDate,
  icon,
  priorityLabel,
  recurrenceLabel,
  refreshIcons,
  showToast,
  toISODate,
} from './utils.js';

const WEEKDAY_MAP = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const MONTH_MAP = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function dateFromISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function parseTimeToken(hourRaw, minRaw, meridiemRaw) {
  let hour = Number(hourRaw);
  const minute = minRaw ? Number(minRaw) : 0;
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute < 0 || minute > 59) return null;

  if (meridiemRaw) {
    const mer = meridiemRaw.toLowerCase();
    if (hour < 1 || hour > 12) return null;
    if (mer === 'pm' && hour < 12) hour += 12;
    if (mer === 'am' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  return `${pad2(hour)}:${pad2(minute)}`;
}

export function parseNaturalTaskInput(rawText, options = {}) {
  const projects = Array.isArray(options.projects) ? options.projects : [];
  const todayISO = options.todayISO || toISODate();
  const baseDate = dateFromISO(todayISO);

  let text = String(rawText || '').trim();
  const result = {
    title: '',
    dueDate: options.defaultDueDate || '',
    dueTime: '',
    estimatedMinutes: 0,
    priority: 'medium',
    tags: [],
    projectId: '',
    projectName: '',
    recurrence: 'none',
    recurrenceInterval: 1,
    hasSmartTokens: false,
  };

  if (!text) return result;

  const consume = (regex, handler) => {
    text = text.replace(regex, (...args) => {
      const consumed = handler(...args);
      if (consumed) {
        result.hasSmartTokens = true;
        return ' ';
      }
      return args[0];
    });
  };

  // 1. Priority tokens: !urgent, !high, !medium, !low, p1-p4
  consume(/(?:^|\s)(!urgent|!high|!medium|!med|!low|\bp[1-4]\b)(?=\s|$)/gi, (match, token) => {
    const t = token.toLowerCase();
    if (t === '!urgent' || t === 'p1') result.priority = 'urgent';
    else if (t === '!high' || t === 'p2') result.priority = 'high';
    else if (t === '!medium' || t === '!med' || t === 'p3') result.priority = 'medium';
    else if (t === '!low' || t === 'p4') result.priority = 'low';
    return true;
  });

  // 2. Tags: #tag
  consume(/(?:^|\s)#([a-zA-Z0-9_-]{1,32})(?=\s|$)/g, (match, tag) => {
    const normalized = tag.toLowerCase();
    if (!result.tags.includes(normalized)) result.tags.push(normalized);
    return true;
  });

  // 3. Project: +ProjectName or @ProjectName (matched against existing projects)
  if (projects.length > 0) {
    consume(/(?:^|\s)[+@]([a-zA-Z0-9_-]{1,40})(?=\s|$)/g, (match, rawProj) => {
      const needle = rawProj.toLowerCase().replace(/[-_]+/g, ' ');
      const found =
        projects.find((p) => p.name.toLowerCase() === needle) ||
        projects.find((p) => p.name.toLowerCase().replace(/\s+/g, '') === rawProj.toLowerCase().replace(/[-_]+/g, '')) ||
        projects.find((p) => p.name.toLowerCase().includes(needle));
      if (found) {
        result.projectId = found.id;
        result.projectName = found.name;
        return true;
      }
      return false;
    });
  }

  // 4. Recurrence phrases
  consume(/(?:^|\s)\bevery\s+(\d{1,3})\s+days?\b(?=\s|$)/gi, (match, count) => {
    const n = Math.min(365, Math.max(1, Number(count) || 1));
    result.recurrence = n === 1 ? 'daily' : 'custom_days';
    result.recurrenceInterval = n;
    return true;
  });
  consume(/(?:^|\s)\bevery\s+weekdays?\b|\bweekdays\b(?=\s|$)/gi, () => {
    if (result.recurrence !== 'none') return false;
    result.recurrence = 'weekdays';
    result.recurrenceInterval = 1;
    return true;
  });
  consume(/(?:^|\s)\b(?:every\s+day|daily)\b(?=\s|$)/gi, () => {
    if (result.recurrence !== 'none') return false;
    result.recurrence = 'daily';
    result.recurrenceInterval = 1;
    return true;
  });
  consume(/(?:^|\s)\b(?:every\s+week|weekly)\b(?=\s|$)/gi, () => {
    if (result.recurrence !== 'none') return false;
    result.recurrence = 'weekly';
    result.recurrenceInterval = 1;
    return true;
  });
  consume(/(?:^|\s)\b(?:every\s+month|monthly)\b(?=\s|$)/gi, () => {
    if (result.recurrence !== 'none') return false;
    result.recurrence = 'monthly';
    result.recurrenceInterval = 1;
    return true;
  });

  // 5. Duration tokens: "for 90m", "1.5h", "45min", "2 hours"
  consume(
    /(?:^|\s)(?:for\s+)?(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b(?=\s|$)/gi,
    (match, amountStr, unitStr) => {
      const amount = Number(amountStr);
      if (Number.isNaN(amount) || amount <= 0) return false;
      const unit = unitStr.toLowerCase();
      const mins = unit.startsWith('h') ? Math.round(amount * 60) : Math.round(amount);
      if (mins >= 5 && mins <= 720) {
        result.estimatedMinutes = mins;
        return true;
      }
      return false;
    }
  );

  // 6. Explicit dates: YYYY-MM-DD
  consume(/(?:^|\s)(?:on\s+)?(\d{4}-\d{2}-\d{2})(?=\s|$)/gi, (match, iso) => {
    const dt = dateFromISO(iso);
    if (!Number.isNaN(dt.getTime())) {
      result.dueDate = iso;
      return true;
    }
    return false;
  });

  // 7. Month + Day dates: "Dec 30", "on Jan 5"
  consume(
    /(?:^|\s)(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b(?=\s|$)/gi,
    (match, monthName, dayStr) => {
      const monthIdx = MONTH_MAP[monthName.toLowerCase()];
      const day = Number(dayStr);
      if (monthIdx === undefined || day < 1 || day > 31) return false;
      let year = baseDate.getFullYear();
      const candidate = new Date(year, monthIdx, day);
      if (toISODate(candidate) < todayISO) {
        year += 1;
      }
      const finalDate = new Date(year, monthIdx, day);
      if (finalDate.getMonth() === monthIdx) {
        result.dueDate = toISODate(finalDate);
        return true;
      }
      return false;
    }
  );

  // 8. Relative offsets: "in 3 days", "in 2 weeks"
  consume(/(?:^|\s)in\s+(\d{1,3})\s+(days?|weeks?)(?=\s|$)/gi, (match, numStr, unitStr) => {
    const n = Number(numStr);
    if (Number.isNaN(n) || n <= 0) return false;
    const mult = unitStr.toLowerCase().startsWith('w') ? 7 : 1;
    result.dueDate = addDaysISO(todayISO, n * mult);
    return true;
  });

  // 9. Named relative dates
  consume(/(?:^|\s)\b(today|tonight|tomorrow|tmr|next\s+week)\b(?=\s|$)/gi, (match, token) => {
    const t = token.toLowerCase().replace(/\s+/g, ' ');
    if (t === 'today' || t === 'tonight') {
      result.dueDate = todayISO;
      if (t === 'tonight' && !result.dueTime) result.dueTime = '19:00';
      return true;
    }
    if (t === 'tomorrow' || t === 'tmr') {
      result.dueDate = addDaysISO(todayISO, 1);
      return true;
    }
    if (t === 'next week') {
      result.dueDate = addDaysISO(todayISO, 7);
      return true;
    }
    return false;
  });

  // 10. Weekday names: "on monday", "next fri", "wed"
  consume(
    /(?:^|\s)(?:(next|on)\s+)?(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)\b(?=\s|$)/gi,
    (match, prefix, dayName) => {
      const targetDow = WEEKDAY_MAP[dayName.toLowerCase()];
      if (targetDow === undefined) return false;
      const currentDow = baseDate.getDay();
      let delta = (targetDow - currentDow + 7) % 7;
      if (delta === 0) delta = 7;
      if (prefix && prefix.toLowerCase() === 'next' && delta < 7) {
        // Keep upcoming occurrence within next 7-13 days if prefix is "next" and already later this week
        delta = delta <= 2 ? delta + 7 : delta;
      }
      result.dueDate = addDaysISO(todayISO, delta);
      return true;
    }
  );

  // 11. Time tokens: "at 3pm", "at 14:30", "3:30pm", "9am", "noon", "midnight"
  consume(/(?:^|\s)(?:at\s+)?\b(noon|midnight)\b(?=\s|$)/gi, (match, token) => {
    result.dueTime = token.toLowerCase() === 'noon' ? '12:00' : '00:00';
    return true;
  });
  consume(
    /(?:^|\s)(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b(?=\s|$)/gi,
    (match, h, m, mer) => {
      const parsed = parseTimeToken(h, m, mer);
      if (!parsed) return false;
      result.dueTime = parsed;
      return true;
    }
  );
  consume(/(?:^|\s)(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/gi, (match, h, m) => {
    const parsed = parseTimeToken(h, m, null);
    if (!parsed) return false;
    result.dueTime = parsed;
    return true;
  });

  // If recurrence is set without a dueDate, anchor it to today
  if (result.recurrence !== 'none' && !result.dueDate) {
    result.dueDate = todayISO;
  }

  result.title = text.replace(/\s{2,}/g, ' ').trim();
  return result;
}

export function buildParsedSummaryItems(parsed) {
  const parts = [];
  if (parsed.dueDate) {
    parts.push(
      `${formatDisplayDate(parsed.dueDate)}${parsed.dueTime ? ` at ${parsed.dueTime}` : ''}`
    );
  } else if (parsed.dueTime) {
    parts.push(`At ${parsed.dueTime}`);
  }
  if (parsed.estimatedMinutes > 0) {
    parts.push(`${parsed.estimatedMinutes}m`);
  }
  if (parsed.priority && parsed.priority !== 'medium') {
    parts.push(`${priorityLabel(parsed.priority)} priority`);
  }
  if (parsed.projectName) {
    parts.push(`+${parsed.projectName}`);
  }
  if (parsed.recurrence && parsed.recurrence !== 'none') {
    parts.push(recurrenceLabel(parsed.recurrence, parsed.recurrenceInterval));
  }
  if (parsed.tags.length > 0) {
    parts.push(parsed.tags.map((t) => `#${t}`).join(' '));
  }
  return parts;
}

export function createQuickCaptureBar({
  placeholder = 'Quick add: e.g. "Sprint review tomorrow 3pm 45m !high #team" — press Enter',
  defaultDueDate = '',
  onTaskCreated = null,
} = {}) {
  const wrapper = el('div', { className: 'quick-capture-box' });

  const input = el('input', {
    type: 'text',
    className: 'quick-capture-input',
    placeholder,
    ariaLabel: 'Natural-language quick task capture',
  });

  const previewRow = el('div', { className: 'quick-capture-preview', hidden: true });

  const submitBtn = el(
    'button',
    {
      type: 'submit',
      className: 'btn btn-primary btn-sm',
      disabled: true,
    },
    [icon('corner-down-left', 14), el('span', { textContent: 'Add' })]
  );

  const updatePreview = () => {
    const val = input.value;
    submitBtn.disabled = !val.trim();
    if (!val.trim()) {
      previewRow.hidden = true;
      previewRow.innerHTML = '';
      return;
    }

    const parsed = parseNaturalTaskInput(val, {
      projects: getState().projects,
      defaultDueDate,
    });
    const summary = buildParsedSummaryItems(parsed);
    if (summary.length === 0) {
      previewRow.hidden = true;
      previewRow.innerHTML = '';
      return;
    }

    previewRow.innerHTML = '';
    previewRow.hidden = false;
    previewRow.appendChild(
      el('span', {
        className: 'quick-capture-title-preview',
        textContent: parsed.title || 'Untitled task',
      })
    );
    summary.forEach((label) => {
      previewRow.appendChild(el('span', { className: 'meta-sep', textContent: '·', ariaHidden: 'true' }));
      previewRow.appendChild(el('span', { className: 'mono', textContent: label }));
    });
  };

  input.addEventListener('input', updatePreview);

  const form = el(
    'form',
    {
      className: 'quick-capture-form',
      onSubmit: (e) => {
        e.preventDefault();
        const raw = input.value.trim();
        if (!raw) return;

        const parsed = parseNaturalTaskInput(raw, {
          projects: getState().projects,
          defaultDueDate,
        });
        const finalTitle = parsed.title || raw;
        const created = addTask({
          title: finalTitle,
          priority: parsed.priority,
          dueDate: parsed.dueDate,
          dueTime: parsed.dueTime,
          estimatedMinutes: parsed.estimatedMinutes,
          tags: parsed.tags,
          projectId: parsed.projectId,
          recurrence: parsed.recurrence,
          recurrenceInterval: parsed.recurrenceInterval,
        });
        input.value = '';
        updatePreview();

        const metaSummary = buildParsedSummaryItems(parsed);
        showToast(
          metaSummary.length > 0
            ? `Added "${created.title}" · ${metaSummary.join(' · ')}`
            : `Added "${created.title}".`,
          'success',
          3600
        );
        if (typeof onTaskCreated === 'function') onTaskCreated(created);
      },
    },
    [
      el('span', { className: 'quick-capture-icon', ariaHidden: 'true' }, [icon('sparkles', 16)]),
      input,
      submitBtn,
    ]
  );

  wrapper.append(form, previewRow);
  refreshIcons(wrapper);
  return wrapper;
}
