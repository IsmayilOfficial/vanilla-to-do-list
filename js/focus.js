import { getState, pushNotification, recordFocusSession, updateSettings } from './state.js';
import { getCurrentRoute, navigateTo } from './router.js';
import { el, formatRelativeTime, icon, refreshIcons, showToast, toISODate } from './utils.js';

const timerRuntime = {
  mode: 'focus', // focus | short | long
  running: false,
  hasStarted: false,
  completedFocusRounds: 0,
  endTimestamp: null,
  remainingMs: 25 * 60 * 1000,
  totalMs: 25 * 60 * 1000,
  selectedTaskId: '',
  intervalId: null,
  onTickRefresh: null,
};

let audioCtx = null;

function playChime(kind = 'focus') {
  if (!getState().settings.soundEnabled) return;
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) audioCtx = new AudioCtor();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const now = audioCtx.currentTime;
    const notes = kind === 'focus' ? [523.25, 659.25, 783.99] : [587.33, 440.0];
    notes.forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.55);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.6);
    });
  } catch {
    // Ignore audio errors when autoplay is restricted
  }
}

function maybeSendDesktopNotification(title, body) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body });
  } catch {
    // Ignore notification restrictions in embedded iframes
  }
}

function getModeDurationMs(mode) {
  const { settings } = getState();
  const mins =
    mode === 'focus'
      ? settings.pomodoroFocusMin || 25
      : mode === 'short'
      ? settings.pomodoroShortMin || 5
      : settings.pomodoroLongMin || 15;
  return mins * 60 * 1000;
}

function getCycleTarget() {
  return Math.max(2, Number(getState().settings.roundsBeforeLongBreak) || 4);
}

function formatClock(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function updateDocumentTitle() {
  if (timerRuntime.running) {
    const label = timerRuntime.mode === 'focus' ? 'Focus' : 'Break';
    document.title = `${formatClock(timerRuntime.remainingMs)} · ${label} — TASKFLOW NEXUS`;
  } else {
    document.title = 'TASKFLOW NEXUS — Productivity & Task Management';
  }
}

function updateMiniBarDOM() {
  const root = document.getElementById('focus-mini-root');
  if (!root) return;
  const route = getCurrentRoute();
  const shouldShow =
    route !== 'focus' &&
    (timerRuntime.running || (timerRuntime.hasStarted && timerRuntime.remainingMs < timerRuntime.totalMs));

  if (!shouldShow) {
    root.innerHTML = '';
    return;
  }

  const existingTime = root.querySelector('.focus-mini-time');
  const existingPlayBtn = root.querySelector('[data-mini-toggle]');
  const existingDot = root.querySelector('.focus-mini-dot');

  if (existingTime && existingPlayBtn && existingDot) {
    existingTime.textContent = formatClock(timerRuntime.remainingMs);
    existingDot.classList.toggle('is-break', timerRuntime.mode !== 'focus');
    existingDot.classList.toggle('is-paused', !timerRuntime.running);
    return;
  }

  renderFocusMiniBar(route);
}

export function renderFocusMiniBar(currentRoute = getCurrentRoute()) {
  const root = document.getElementById('focus-mini-root');
  if (!root) return;

  const shouldShow =
    currentRoute !== 'focus' &&
    (timerRuntime.running || (timerRuntime.hasStarted && timerRuntime.remainingMs < timerRuntime.totalMs));

  if (!shouldShow) {
    root.innerHTML = '';
    return;
  }

  const state = getState();
  const linkedTask = state.tasks.find((t) => t.id === timerRuntime.selectedTaskId);
  const modeText =
    timerRuntime.mode === 'focus'
      ? `Focus · R${(timerRuntime.completedFocusRounds % getCycleTarget()) + 1}/${getCycleTarget()}`
      : timerRuntime.mode === 'long'
      ? 'Long Break'
      : 'Short Break';

  const bar = el('aside', { className: 'focus-mini-bar', role: 'region', ariaLabel: 'Active focus timer' }, [
    el('span', {
      className: `focus-mini-dot ${timerRuntime.mode !== 'focus' ? 'is-break' : ''} ${!timerRuntime.running ? 'is-paused' : ''}`,
      ariaHidden: 'true',
    }),
    el('div', { className: 'focus-mini-meta' }, [
      el('span', { className: 'focus-mini-time', textContent: formatClock(timerRuntime.remainingMs) }),
      el('span', {
        className: 'focus-mini-task',
        textContent: linkedTask ? `${modeText} · ${linkedTask.title}` : modeText,
      }),
    ]),
    el('div', { className: 'focus-mini-actions' }, [
      el(
        'button',
        {
          type: 'button',
          className: 'row-action-btn',
          dataset: { miniToggle: '1' },
          title: timerRuntime.running ? 'Pause timer' : 'Resume timer',
          ariaLabel: timerRuntime.running ? 'Pause timer' : 'Resume timer',
          onClick: () => {
            if (timerRuntime.running) pauseTimer();
            else startTimer();
            renderFocusMiniBar(getCurrentRoute());
          },
        },
        [icon(timerRuntime.running ? 'pause' : 'play', 14)]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'row-action-btn',
          title: 'Open Focus Mode',
          ariaLabel: 'Open Focus Mode',
          onClick: () => navigateTo('focus'),
        },
        [icon('maximize-2', 14)]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'row-action-btn danger',
          title: 'Reset & hide mini-timer',
          ariaLabel: 'Reset timer',
          onClick: () => {
            resetTimer();
            renderFocusMiniBar(getCurrentRoute());
          },
        },
        [icon('x', 14)]
      ),
    ]),
  ]);

  root.innerHTML = '';
  root.appendChild(bar);
  refreshIcons(root);
}

function completeCurrentSession({ isManualEarly = false } = {}) {
  clearInterval(timerRuntime.intervalId);
  timerRuntime.intervalId = null;
  timerRuntime.running = false;
  timerRuntime.endTimestamp = null;

  const elapsedMs = Math.max(0, timerRuntime.totalMs - timerRuntime.remainingMs);
  const loggedMinutes =
    isManualEarly && elapsedMs > 0
      ? Math.max(1, Math.round(elapsedMs / 60000))
      : Math.max(1, Math.round(timerRuntime.totalMs / 60000));

  const finishedMode = timerRuntime.mode;
  recordFocusSession({
    mode: finishedMode,
    durationMinutes: loggedMinutes,
    taskId: timerRuntime.selectedTaskId,
  });

  const cycleTarget = getCycleTarget();
  let nextMode = 'focus';
  let label = '';

  if (finishedMode === 'focus') {
    timerRuntime.completedFocusRounds += 1;
    const isLongBreakTurn = timerRuntime.completedFocusRounds % cycleTarget === 0;
    nextMode = isLongBreakTurn ? 'long' : 'short';
    label = isLongBreakTurn
      ? `Focus round ${timerRuntime.completedFocusRounds} complete (${loggedMinutes}m). Time for a long break!`
      : `Focus session (${loggedMinutes}m) complete. Ready for a short break.`;
    playChime('focus');
  } else {
    nextMode = 'focus';
    label = `Break (${loggedMinutes}m) finished. Back to focus!`;
    playChime('break');
  }

  showToast(label, 'success', 5500);
  pushNotification({
    type: 'achievement',
    title: finishedMode === 'focus' ? 'Focus Session Complete' : 'Break Finished',
    message: label,
    route: 'focus',
  });
  maybeSendDesktopNotification('TASKFLOW NEXUS', label);

  timerRuntime.mode = nextMode;
  timerRuntime.totalMs = getModeDurationMs(nextMode);
  timerRuntime.remainingMs = timerRuntime.totalMs;
  timerRuntime.hasStarted = false;

  if (getState().settings.autoStartNext) {
    startTimer();
  } else {
    updateDocumentTitle();
  }

  renderFocusMiniBar(getCurrentRoute());
  if (timerRuntime.onTickRefresh) timerRuntime.onTickRefresh();
}

function syncRemainingFromClock() {
  if (!timerRuntime.running || !timerRuntime.endTimestamp) return;
  const left = timerRuntime.endTimestamp - Date.now();
  if (left <= 0) {
    timerRuntime.remainingMs = 0;
    completeCurrentSession({ isManualEarly: false });
  } else {
    timerRuntime.remainingMs = left;
    updateDocumentTitle();
    updateMiniBarDOM();
    if (timerRuntime.onTickRefresh) timerRuntime.onTickRefresh();
  }
}

export function initFocusVisibilitySync() {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && timerRuntime.running) {
      syncRemainingFromClock();
    }
  });
}

function startTimer() {
  if (timerRuntime.running) return;
  if (timerRuntime.remainingMs <= 0) {
    timerRuntime.totalMs = getModeDurationMs(timerRuntime.mode);
    timerRuntime.remainingMs = timerRuntime.totalMs;
  }
  timerRuntime.running = true;
  timerRuntime.hasStarted = true;
  timerRuntime.endTimestamp = Date.now() + timerRuntime.remainingMs;
  timerRuntime.intervalId = setInterval(syncRemainingFromClock, 250);
  updateDocumentTitle();
}

function pauseTimer() {
  if (!timerRuntime.running) return;
  syncRemainingFromClock();
  timerRuntime.running = false;
  timerRuntime.endTimestamp = null;
  clearInterval(timerRuntime.intervalId);
  timerRuntime.intervalId = null;
  updateDocumentTitle();
}

function resetTimer() {
  pauseTimer();
  timerRuntime.hasStarted = false;
  timerRuntime.totalMs = getModeDurationMs(timerRuntime.mode);
  timerRuntime.remainingMs = timerRuntime.totalMs;
  updateDocumentTitle();
}

function switchMode(mode) {
  pauseTimer();
  timerRuntime.hasStarted = false;
  timerRuntime.mode = mode;
  timerRuntime.totalMs = getModeDurationMs(mode);
  timerRuntime.remainingMs = timerRuntime.totalMs;
}

export function renderFocusView(container) {
  const preselected = sessionStorage.getItem('taskflow_focus_task');
  if (preselected) {
    timerRuntime.selectedTaskId = preselected;
    sessionStorage.removeItem('taskflow_focus_task');
  }

  // Ensure initial duration matches settings if idle at full duration
  if (!timerRuntime.running && !timerRuntime.hasStarted) {
    timerRuntime.totalMs = getModeDurationMs(timerRuntime.mode);
    timerRuntime.remainingMs = timerRuntime.totalMs;
  }

  const state = getState();
  const cycleTarget = getCycleTarget();
  const roundsInCycle = timerRuntime.completedFocusRounds % cycleTarget;
  const currentRoundDisplay = timerRuntime.mode === 'focus' ? roundsInCycle + 1 : roundsInCycle || cycleTarget;

  const activeTasks = state.tasks.filter(
    (t) => t.status !== 'archived' && t.status !== 'completed'
  );
  const today = toISODate();
  const focusOnly = state.focusSessions.filter((s) => s.mode === 'focus');
  const todayFocus = focusOnly.filter((s) => (s.completedAt || '').slice(0, 10) === today);
  const todayMinutes = todayFocus.reduce((acc, s) => acc + s.durationMinutes, 0);
  const totalMinutes = focusOnly.reduce((acc, s) => acc + s.durationMinutes, 0);

  const circumference = 2 * Math.PI * 106;
  const progress = timerRuntime.totalMs > 0 ? 1 - timerRuntime.remainingMs / timerRuntime.totalMs : 0;
  const dashOffset = circumference * (1 - Math.min(1, Math.max(0, progress)));

  const clockValueEl = el('div', {
    className: 'timer-display',
    textContent: formatClock(timerRuntime.remainingMs),
  });

  const ringProgressEl = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  ringProgressEl.setAttribute('cx', '120');
  ringProgressEl.setAttribute('cy', '120');
  ringProgressEl.setAttribute('r', '106');
  ringProgressEl.setAttribute('fill', 'none');
  ringProgressEl.setAttribute('stroke', timerRuntime.mode === 'focus' ? 'var(--primary)' : 'var(--secondary)');
  ringProgressEl.setAttribute('stroke-width', '8');
  ringProgressEl.setAttribute('stroke-linecap', 'round');
  ringProgressEl.setAttribute('stroke-dasharray', String(circumference));
  ringProgressEl.setAttribute('stroke-dashoffset', String(dashOffset));

  const ringBgEl = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  ringBgEl.setAttribute('cx', '120');
  ringBgEl.setAttribute('cy', '120');
  ringBgEl.setAttribute('r', '106');
  ringBgEl.setAttribute('fill', 'none');
  ringBgEl.setAttribute('stroke', 'var(--border-subtle)');
  ringBgEl.setAttribute('stroke-width', '8');

  const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgEl.setAttribute('viewBox', '0 0 240 240');
  svgEl.setAttribute('class', 'timer-ring-svg');
  svgEl.append(ringBgEl, ringProgressEl);

  timerRuntime.onTickRefresh = () => {
    if (!clockValueEl.isConnected) {
      timerRuntime.onTickRefresh = null;
      return;
    }
    clockValueEl.textContent = formatClock(timerRuntime.remainingMs);
    const p = timerRuntime.totalMs > 0 ? 1 - timerRuntime.remainingMs / timerRuntime.totalMs : 0;
    ringProgressEl.setAttribute('stroke-dashoffset', String(circumference * (1 - Math.min(1, Math.max(0, p)))));
    if (!timerRuntime.running) {
      renderFocusView(container);
    }
  };

  const header = el('div', { className: 'page-header' }, [
    el('div', {}, [
      el('h1', { className: 'page-title', textContent: 'Focus Mode' }),
      el('p', {
        className: 'page-subtitle',
        textContent: 'Pomodoro cycle tracking with chimes, auto-breaks, and persistent mini-timer',
      }),
    ]),
  ]);

  const modeLabelMap = {
    focus: `Focus · Round ${currentRoundDisplay} of ${cycleTarget}`,
    short: 'Short Break',
    long: 'Long Break',
  };

  const roundDots = el(
    'div',
    {
      className: 'round-dots',
      title: `Completed ${roundsInCycle} of ${cycleTarget} rounds before long break`,
    },
    Array.from({ length: cycleTarget }, (_, idx) => {
      let cls = 'round-dot';
      if (idx < roundsInCycle) cls += ' completed';
      else if (idx === roundsInCycle && timerRuntime.mode === 'focus') cls += ' active';
      return el('span', { className: cls, ariaHidden: 'true' });
    })
  );

  const taskSelector = el(
    'select',
    {
      className: 'form-select',
      ariaLabel: 'Associated task for focus session',
      style: { maxWidth: '360px' },
      onChange: (e) => {
        timerRuntime.selectedTaskId = e.target.value;
      },
    },
    [
      el('option', { value: '', textContent: 'No specific task linked' }),
      ...activeTasks.map((t) =>
        el('option', {
          value: t.id,
          textContent: t.title,
          selected: timerRuntime.selectedTaskId === t.id,
        })
      ),
    ]
  );

  const clockCard = el('div', { className: 'surface-card focus-clock-card' }, [
    el('div', { className: 'segmented', role: 'tablist', ariaLabel: 'Timer mode' }, [
      el('button', {
        type: 'button',
        className: `segmented-btn ${timerRuntime.mode === 'focus' ? 'active' : ''}`,
        textContent: `Focus (${state.settings.pomodoroFocusMin}m)`,
        onClick: () => {
          switchMode('focus');
          renderFocusView(container);
        },
      }),
      el('button', {
        type: 'button',
        className: `segmented-btn ${timerRuntime.mode === 'short' ? 'active' : ''}`,
        textContent: `Short Break (${state.settings.pomodoroShortMin}m)`,
        onClick: () => {
          switchMode('short');
          renderFocusView(container);
        },
      }),
      el('button', {
        type: 'button',
        className: `segmented-btn ${timerRuntime.mode === 'long' ? 'active' : ''}`,
        textContent: `Long Break (${state.settings.pomodoroLongMin}m)`,
        onClick: () => {
          switchMode('long');
          renderFocusView(container);
        },
      }),
    ]),
    roundDots,
    el('div', { className: 'timer-ring-wrap' }, [
      svgEl,
      el('div', {}, [
        clockValueEl,
        el('div', { className: 'timer-mode-label', textContent: modeLabelMap[timerRuntime.mode] }),
      ]),
    ]),
    el('div', { className: 'form-field', style: { width: '100%', alignItems: 'center' } }, [
      el('label', { className: 'form-label', textContent: 'Working On' }),
      taskSelector,
    ]),
    el('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '10px' } }, [
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => {
            if (timerRuntime.running) pauseTimer();
            else startTimer();
            renderFocusView(container);
          },
        },
        [
          icon(timerRuntime.running ? 'pause' : 'play', 16),
          el('span', { textContent: timerRuntime.running ? 'Pause' : 'Start' }),
        ]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => {
            resetTimer();
            renderFocusView(container);
          },
        },
        [icon('rotate-ccw', 15), el('span', { textContent: 'Reset' })]
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-ghost',
          title: 'Log elapsed session time and advance cycle',
          onClick: () => {
            completeCurrentSession({ isManualEarly: true });
          },
        },
        [icon('check', 15), el('span', { textContent: 'Complete Session' })]
      ),
    ]),
    el('div', { className: 'focus-options-row' }, [
      el('label', { className: 'focus-toggle-label' }, [
        el('input', {
          type: 'checkbox',
          checked: Boolean(state.settings.soundEnabled),
          onChange: (e) => {
            updateSettings({ soundEnabled: e.target.checked });
            if (e.target.checked) playChime('focus');
          },
        }),
        el('span', { textContent: 'Completion chimes' }),
      ]),
      el('label', { className: 'focus-toggle-label' }, [
        el('input', {
          type: 'checkbox',
          checked: Boolean(state.settings.autoStartNext),
          onChange: (e) => updateSettings({ autoStartNext: e.target.checked }),
        }),
        el('span', { textContent: 'Auto-start next round' }),
      ]),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-ghost btn-sm',
          onClick: () => playChime('focus'),
          title: 'Preview completion chime',
        },
        [icon('volume-2', 14), el('span', { textContent: 'Test Chime' })]
      ),
    ]),
  ]);

  const statsAndHistory = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '20px' } }, [
    el('div', { className: 'surface-card' }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', textContent: 'Daily Focus Statistics' }),
      ]),
      el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' } }, [
        el('div', {}, [
          el('div', { className: 'text-muted', style: { fontSize: '0.75rem' }, textContent: 'Today Sessions' }),
          el('div', { className: 'kpi-value', style: { fontSize: '1.5rem' }, textContent: String(todayFocus.length) }),
        ]),
        el('div', {}, [
          el('div', { className: 'text-muted', style: { fontSize: '0.75rem' }, textContent: 'Today Minutes' }),
          el('div', { className: 'kpi-value', style: { fontSize: '1.5rem' }, textContent: `${todayMinutes}m` }),
        ]),
        el('div', {}, [
          el('div', { className: 'text-muted', style: { fontSize: '0.75rem' }, textContent: 'Cycle Rounds' }),
          el('div', {
            className: 'kpi-value',
            style: { fontSize: '1.5rem' },
            textContent: `${timerRuntime.completedFocusRounds}`,
          }),
        ]),
      ]),
      el('div', { className: 'text-muted mono', style: { fontSize: '0.75rem', marginTop: '10px' }, textContent: `All-time focus logged: ${(totalMinutes / 60).toFixed(1)}h` }),
    ]),
    el('div', { className: 'surface-card', style: { flex: '1' } }, [
      el('div', { className: 'section-header' }, [
        el('h2', { className: 'section-title', textContent: `Focus History (${state.focusSessions.length})` }),
      ]),
      state.focusSessions.length === 0
        ? el('div', { className: 'empty-state', style: { padding: '24px 12px' } }, [
            el('div', { className: 'empty-icon' }, [icon('timer', 18)]),
            el('h3', { className: 'empty-title', textContent: 'No focus sessions logged' }),
            el('p', {
              className: 'empty-desc',
              textContent: 'Start a Pomodoro timer session to track deep work minutes.',
            }),
          ])
        : el(
            'div',
            {},
            state.focusSessions.slice(0, 10).map((s) => {
              const linked = state.tasks.find((t) => t.id === s.taskId);
              return el('div', { className: 'activity-row' }, [
                el('div', {}, [
                  el('div', {
                    style: { fontWeight: '500' },
                    textContent: `${s.durationMinutes}m ${s.mode === 'focus' ? 'Focus' : 'Break'}`,
                  }),
                  linked
                    ? el('div', { className: 'text-muted', style: { fontSize: '0.75rem' }, textContent: linked.title })
                    : null,
                ]),
                el('span', { className: 'mono text-muted', textContent: formatRelativeTime(s.completedAt) }),
              ]);
            })
          ),
    ]),
  ]);

  container.innerHTML = '';
  container.append(header, el('div', { className: 'focus-layout' }, [clockCard, statsAndHistory]));
  refreshIcons(container);
  renderFocusMiniBar('focus');
}
