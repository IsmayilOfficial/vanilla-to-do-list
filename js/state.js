import {
  clearAppStorage,
  createDefaultState,
  loadStateFromIndexedDB,
  loadStateFromStorage,
  normalizeGoal,
  normalizeProject,
  normalizeSmartView,
  normalizeTask,
  saveStateToIndexedDB,
  saveStateToStorage,
  validateAndNormalizeState,
} from './storage.js';
import {
  addDaysISO,
  computeNextOccurrenceDate,
  formatDisplayDate,
  generateId,
  isTaskOverdue,
  showToast,
  toISODate,
} from './utils.js';

let appState = createDefaultState();
const listeners = new Set();

const MAX_UNDO_STEPS = 25;
const undoStack = [];
const redoStack = [];

function cloneState(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function pushUndoSnapshot(label) {
  undoStack.push({ label, snapshot: cloneState(appState) });
  if (undoStack.length > MAX_UNDO_STEPS) {
    undoStack.shift();
  }
  redoStack.length = 0;
}

export function canUndo() {
  return undoStack.length > 0;
}

export function canRedo() {
  return redoStack.length > 0;
}

export function undoLastAction() {
  if (undoStack.length === 0) return false;
  const entry = undoStack.pop();
  redoStack.push({ label: entry.label, snapshot: cloneState(appState) });
  appState = validateAndNormalizeState(entry.snapshot);
  saveStateToStorage(appState);
  notifyListeners();
  showToast(`Undid: ${entry.label}`, 'info', 3000, {
    label: 'Redo',
    onClick: () => redoLastAction(),
  });
  return true;
}

export function redoLastAction() {
  if (redoStack.length === 0) return false;
  const entry = redoStack.pop();
  undoStack.push({ label: entry.label, snapshot: cloneState(appState) });
  appState = validateAndNormalizeState(entry.snapshot);
  saveStateToStorage(appState);
  notifyListeners();
  showToast(`Redid: ${entry.label}`, 'info', 2500);
  return true;
}

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn(appState);
    } catch (err) {
      console.error('State subscriber error:', err);
    }
  }
}

export function initState() {
  const { state, migratedCount, error, hadLocalData } = loadStateFromStorage();
  appState = state;
  if (error) {
    showToast('Local storage is unavailable. Using IndexedDB / memory.', 'warning');
  } else if (migratedCount > 0) {
    showToast(
      `Imported ${migratedCount} task${migratedCount === 1 ? '' : 's'} from your previous Todo List.`,
      'success',
      5000
    );
  }

  // Reconcile asynchronously with IndexedDB
  hydrateFromIndexedDB(hadLocalData);
  return appState;
}

async function hydrateFromIndexedDB(hadLocalData) {
  const idbState = await loadStateFromIndexedDB();
  if (!idbState) {
    await saveStateToIndexedDB(appState);
    return;
  }

  const idbUpdated = Date.parse(idbState.meta?.updatedAt || '') || 0;
  const localUpdated = Date.parse(appState.meta?.updatedAt || '') || 0;
  const idbHasMoreData =
    !hadLocalData &&
    (idbState.tasks.length > 0 || idbState.projects.length > 0 || idbState.goals.length > 0);

  if (idbHasMoreData || idbUpdated > localUpdated + 500) {
    appState = idbState;
    try {
      localStorage.setItem('taskflow_nexus_v1', JSON.stringify(appState));
    } catch {
      // ignore
    }
    notifyListeners();
  }
}

export function getState() {
  return appState;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function commit(activityText = null) {
  if (activityText) {
    appState.activities.unshift({
      id: generateId('act'),
      text: activityText,
      createdAt: new Date().toISOString(),
    });
    if (appState.activities.length > 80) {
      appState.activities = appState.activities.slice(0, 80);
    }
  }
  saveStateToStorage(appState);
  notifyListeners();
}

/* Recurrence Engine */
function maybeSpawnNextRecurrence(completedTask) {
  if (!completedTask || !completedTask.recurrence || completedTask.recurrence === 'none') {
    return null;
  }
  if (completedTask.spawnedNextId) {
    const alreadyExists = appState.tasks.some((t) => t.id === completedTask.spawnedNextId);
    if (alreadyExists) return null;
  }

  const baseDate = completedTask.dueDate || toISODate();
  const nextDate = computeNextOccurrenceDate(
    baseDate,
    completedTask.recurrence,
    completedTask.recurrenceInterval
  );
  if (!nextDate) return null;
  if (completedTask.recurrenceEndDate && nextDate > completedTask.recurrenceEndDate) {
    return null;
  }

  const nextTask = normalizeTask({
    title: completedTask.title,
    description: completedTask.description,
    priority: completedTask.priority,
    status: 'todo',
    category: completedTask.category,
    projectId: completedTask.projectId,
    goalId: completedTask.goalId,
    dueDate: nextDate,
    dueTime: completedTask.dueTime,
    tags: [...(completedTask.tags || [])],
    estimatedMinutes: completedTask.estimatedMinutes,
    actualMinutes: 0,
    subtasks: (completedTask.subtasks || []).map((s) => ({
      id: generateId('sub'),
      title: s.title,
      completed: false,
    })),
    recurrence: completedTask.recurrence,
    recurrenceInterval: completedTask.recurrenceInterval,
    recurrenceEndDate: completedTask.recurrenceEndDate,
    recurrenceSeriesId: completedTask.recurrenceSeriesId || completedTask.id,
    isSample: completedTask.isSample,
  });

  completedTask.spawnedNextId = nextTask.id;
  appState.tasks.unshift(nextTask);
  return nextTask;
}

/* Task Mutations */
export function addTask(input) {
  const normalized = normalizeTask(input);
  if (!normalized.title) return null;
  pushUndoSnapshot(`Create "${normalized.title}"`);
  appState.tasks.unshift(normalized);
  commit(`Created task "${normalized.title}"`);
  return normalized;
}

export function updateTask(id, patch, options = {}) {
  const idx = appState.tasks.findIndex((t) => t.id === id);
  if (idx === -1) return null;
  const prev = appState.tasks[idx];
  if (!options.skipUndo) {
    pushUndoSnapshot(`Update "${prev.title}"`);
  }

  const merged = normalizeTask({ ...prev, ...patch, id: prev.id, createdAt: prev.createdAt });
  const transitionedToDone = patch.status === 'completed' && prev.status !== 'completed';
  if (transitionedToDone) {
    merged.completedAt = new Date().toISOString();
  } else if (patch.status && patch.status !== 'completed') {
    merged.completedAt = null;
  }

  appState.tasks[idx] = merged;

  let nextOccurrence = null;
  if (transitionedToDone) {
    nextOccurrence = maybeSpawnNextRecurrence(merged);
  }

  if (nextOccurrence) {
    commit(
      `Completed "${merged.title}" & scheduled next occurrence for ${formatDisplayDate(nextOccurrence.dueDate)}`
    );
    if (!options.silentToast) {
      showToast(
        `Completed! Next occurrence scheduled for ${formatDisplayDate(nextOccurrence.dueDate)}.`,
        'success',
        4200,
        { label: 'Undo', onClick: () => undoLastAction() }
      );
    }
  } else {
    commit(`Updated task "${merged.title}"`);
  }
  return merged;
}

export function toggleTaskComplete(id) {
  const task = appState.tasks.find((t) => t.id === id);
  if (!task) return null;
  const isDone = task.status === 'completed';
  const nextStatus = isDone ? 'todo' : 'completed';
  return updateTask(id, {
    status: nextStatus,
    completedAt: nextStatus === 'completed' ? new Date().toISOString() : null,
  });
}

export function duplicateTask(id) {
  const orig = appState.tasks.find((t) => t.id === id);
  if (!orig) return null;
  pushUndoSnapshot(`Duplicate "${orig.title}"`);
  const copy = normalizeTask({
    ...orig,
    id: generateId('tsk'),
    title: `${orig.title} (Copy)`,
    status: orig.status === 'archived' || orig.status === 'completed' ? 'todo' : orig.status,
    completedAt: null,
    spawnedNextId: '',
    createdAt: new Date().toISOString(),
    subtasks: orig.subtasks.map((s) => ({ ...s, id: generateId('sub'), completed: false })),
  });
  appState.tasks.unshift(copy);
  commit(`Duplicated task "${orig.title}"`);
  return copy;
}

export function archiveTask(id) {
  const task = appState.tasks.find((t) => t.id === id);
  if (!task) return null;
  const updated = updateTask(id, { status: 'archived' }, { silentToast: true });
  showToast(`Archived "${task.title}".`, 'info', 4000, {
    label: 'Undo',
    onClick: () => undoLastAction(),
  });
  return updated;
}

export function restoreTask(id) {
  return updateTask(id, { status: 'todo', completedAt: null });
}

export function deleteTask(id) {
  const idx = appState.tasks.findIndex((t) => t.id === id);
  if (idx === -1) return false;
  const removed = appState.tasks[idx];
  pushUndoSnapshot(`Delete "${removed.title}"`);
  appState.tasks.splice(idx, 1);
  commit(`Deleted task "${removed.title}"`);
  showToast(`Deleted "${removed.title}".`, 'info', 4500, {
    label: 'Undo',
    onClick: () => undoLastAction(),
  });
  return true;
}

export function bulkUpdateTasks(ids, action) {
  const idSet = new Set(ids);
  if (idSet.size === 0) return 0;
  pushUndoSnapshot(`Bulk ${action} (${idSet.size} tasks)`);
  let count = 0;
  const now = new Date().toISOString();

  if (action === 'delete') {
    const before = appState.tasks.length;
    appState.tasks = appState.tasks.filter((t) => !idSet.has(t.id));
    count = before - appState.tasks.length;
    if (count > 0) commit(`Deleted ${count} selected task${count === 1 ? '' : 's'}`);
    return count;
  }

  const newlyCompletedRecurring = [];
  appState.tasks = appState.tasks.map((t) => {
    if (!idSet.has(t.id)) return t;
    count += 1;
    if (action === 'complete') {
      const updated = { ...t, status: 'completed', completedAt: t.completedAt || now };
      if (t.status !== 'completed' && updated.recurrence && updated.recurrence !== 'none') {
        newlyCompletedRecurring.push(updated);
      }
      return updated;
    }
    if (action === 'archive') {
      return { ...t, status: 'archived' };
    }
    return t;
  });

  newlyCompletedRecurring.forEach((t) => maybeSpawnNextRecurrence(t));

  if (count > 0) {
    const verb = action === 'complete' ? 'Completed' : 'Archived';
    commit(`${verb} ${count} selected task${count === 1 ? '' : 's'}`);
  }
  return count;
}

export function toggleSubtask(taskId, subtaskId) {
  const task = appState.tasks.find((t) => t.id === taskId);
  if (!task) return null;
  const subtasks = task.subtasks.map((s) =>
    s.id === subtaskId ? { ...s, completed: !s.completed } : s
  );
  return updateTask(taskId, { subtasks });
}

/* Project Mutations */
export function addProject(input) {
  const project = normalizeProject(input);
  if (!project.name) return null;
  pushUndoSnapshot(`Create project "${project.name}"`);
  appState.projects.unshift(project);
  commit(`Created project "${project.name}"`);
  return project;
}

export function updateProject(id, patch) {
  const idx = appState.projects.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  const prev = appState.projects[idx];
  pushUndoSnapshot(`Update project "${prev.name}"`);
  const next = normalizeProject({ ...prev, ...patch, id: prev.id, createdAt: prev.createdAt });
  appState.projects[idx] = next;
  commit(`Updated project "${next.name}"`);
  return next;
}

export function deleteProject(id) {
  const idx = appState.projects.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  const removed = appState.projects[idx];
  pushUndoSnapshot(`Delete project "${removed.name}"`);
  appState.projects.splice(idx, 1);
  appState.tasks = appState.tasks.map((t) => (t.projectId === id ? { ...t, projectId: '' } : t));
  commit(`Deleted project "${removed.name}"`);
  showToast(`Deleted project "${removed.name}".`, 'info', 4200, {
    label: 'Undo',
    onClick: () => undoLastAction(),
  });
  return true;
}

/* Goal Mutations */
export function addGoal(input) {
  const goal = normalizeGoal(input);
  if (!goal.title) return null;
  pushUndoSnapshot(`Create goal "${goal.title}"`);
  appState.goals.unshift(goal);
  commit(`Created goal "${goal.title}"`);
  return goal;
}

export function updateGoal(id, patch) {
  const idx = appState.goals.findIndex((g) => g.id === id);
  if (idx === -1) return null;
  const prev = appState.goals[idx];
  pushUndoSnapshot(`Update goal "${prev.title}"`);
  const next = normalizeGoal({ ...prev, ...patch, id: prev.id, createdAt: prev.createdAt });
  if (patch.status === 'completed' && prev.status !== 'completed') {
    next.completedAt = new Date().toISOString();
    pushNotification({
      type: 'achievement',
      title: 'Goal Completed',
      message: `You achieved "${next.title}".`,
      route: 'goals',
      dedupeKey: `goal_done_${next.id}`,
    });
  }
  appState.goals[idx] = next;
  commit(`Updated goal "${next.title}"`);
  return next;
}

export function toggleGoalMilestone(goalId, milestoneId) {
  const goal = appState.goals.find((g) => g.id === goalId);
  if (!goal) return null;
  const milestones = goal.milestones.map((m) =>
    m.id === milestoneId ? { ...m, completed: !m.completed } : m
  );
  const hit = milestones.find((m) => m.id === milestoneId);
  if (hit && hit.completed) {
    pushNotification({
      type: 'milestone',
      title: 'Milestone Reached',
      message: `${hit.title} (${goal.title})`,
      route: 'goals',
      dedupeKey: `mil_${goalId}_${milestoneId}_${toISODate()}`,
    });
  }
  return updateGoal(goalId, { milestones });
}

export function deleteGoal(id) {
  const idx = appState.goals.findIndex((g) => g.id === id);
  if (idx === -1) return false;
  const removed = appState.goals[idx];
  pushUndoSnapshot(`Delete goal "${removed.title}"`);
  appState.goals.splice(idx, 1);
  appState.tasks = appState.tasks.map((t) => (t.goalId === id ? { ...t, goalId: '' } : t));
  commit(`Deleted goal "${removed.title}"`);
  showToast(`Deleted goal "${removed.title}".`, 'info', 4200, {
    label: 'Undo',
    onClick: () => undoLastAction(),
  });
  return true;
}

/* Focus Sessions */
export function recordFocusSession({ mode = 'focus', durationMinutes, taskId = '' }) {
  const mins = Math.max(1, Math.round(Number(durationMinutes) || 0));
  const session = {
    id: generateId('foc'),
    mode,
    durationMinutes: mins,
    taskId,
    completedAt: new Date().toISOString(),
  };
  appState.focusSessions.unshift(session);

  if (mode === 'focus' && taskId) {
    const task = appState.tasks.find((t) => t.id === taskId);
    if (task) {
      task.actualMinutes = (task.actualMinutes || 0) + mins;
    }
  }

  commit(`Completed ${mins}m ${mode === 'focus' ? 'focus' : 'break'} session`);
  return session;
}

/* Notifications */
export function pushNotification({ type = 'info', title, message, route = 'overview', dedupeKey = '' }) {
  if (dedupeKey && appState.notifications.some((n) => n.dedupeKey === dedupeKey)) {
    return null;
  }
  const item = {
    id: generateId('ntf'),
    type,
    title,
    message,
    route,
    read: false,
    dedupeKey,
    createdAt: new Date().toISOString(),
  };
  appState.notifications.unshift(item);
  if (appState.notifications.length > 80) {
    appState.notifications = appState.notifications.slice(0, 80);
  }
  saveStateToStorage(appState);
  notifyListeners();
  return item;
}

export function markNotificationRead(id) {
  const item = appState.notifications.find((n) => n.id === id);
  if (!item || item.read) return;
  item.read = true;
  commit();
}

export function markAllNotificationsRead() {
  appState.notifications.forEach((n) => {
    n.read = true;
  });
  commit();
}

export function clearNotifications() {
  appState.notifications = [];
  commit();
}

/* Smart Views */
export function matchesSmartView(task, view, todayISO = toISODate()) {
  if (!task || !view || !view.filters) return false;
  if (task.status === 'archived') return false;
  const f = view.filters;

  if (f.status === 'active' && task.status === 'completed') return false;
  if (f.status !== 'all' && f.status !== 'active' && task.status !== f.status) return false;

  if (f.priority === 'urgent_or_high') {
    if (task.priority !== 'urgent' && task.priority !== 'high') return false;
  } else if (f.priority !== 'all' && task.priority !== f.priority) {
    return false;
  }

  if (f.projectId !== 'all' && task.projectId !== f.projectId) return false;
  if (f.tag && f.tag !== 'all' && !(task.tags || []).includes(f.tag)) return false;

  if (f.dueScope === 'today' && task.dueDate !== todayISO) return false;
  if (f.dueScope === 'week') {
    const weekEnd = addDaysISO(todayISO, 7);
    if (!task.dueDate || task.dueDate < todayISO || task.dueDate > weekEnd) return false;
  }
  if (f.dueScope === 'overdue' && !isTaskOverdue(task)) return false;
  if (f.dueScope === 'recurring' && (!task.recurrence || task.recurrence === 'none')) return false;

  if (f.search) {
    const q = f.search.toLowerCase();
    const hay = `${task.title} ${task.description} ${task.category} ${(task.tags || []).join(' ')}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

export function addSmartView(input) {
  const view = normalizeSmartView(input);
  if (!view.name) return null;
  pushUndoSnapshot(`Pin smart view "${view.name}"`);
  appState.smartViews.push(view);
  commit(`Pinned smart view "${view.name}"`);
  return view;
}

export function updateSmartView(id, patch) {
  const idx = appState.smartViews.findIndex((v) => v.id === id);
  if (idx === -1) return null;
  const prev = appState.smartViews[idx];
  pushUndoSnapshot(`Update smart view "${prev.name}"`);
  const next = normalizeSmartView({ ...prev, ...patch, id: prev.id });
  appState.smartViews[idx] = next;
  commit(`Updated smart view "${next.name}"`);
  return next;
}

export function deleteSmartView(id) {
  const idx = appState.smartViews.findIndex((v) => v.id === id);
  if (idx === -1) return false;
  const removed = appState.smartViews[idx];
  pushUndoSnapshot(`Unpin smart view "${removed.name}"`);
  appState.smartViews.splice(idx, 1);
  commit(`Unpinned smart view "${removed.name}"`);
  showToast(`Unpinned "${removed.name}".`, 'info', 4000, {
    label: 'Undo',
    onClick: () => undoLastAction(),
  });
  return true;
}

/* Settings & Import/Export */
export function updateSettings(patch) {
  appState.settings = { ...appState.settings, ...patch };
  commit();
}

export function setKanbanWipLimit(colKey, limit) {
  const current = appState.settings.kanbanWipLimits || { todo: 0, in_progress: 3, completed: 0 };
  const clamped = Math.min(99, Math.max(0, Number(limit) || 0));
  updateSettings({
    kanbanWipLimits: { ...current, [colKey]: clamped },
  });
}

export function exportWorkspaceJSON() {
  return JSON.stringify(appState, null, 2);
}

export function importWorkspaceJSON(jsonString) {
  let parsed = null;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    return { ok: false, error: 'Invalid JSON file.' };
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks)) {
    return { ok: false, error: 'Backup does not match Taskflow Nexus schema.' };
  }
  pushUndoSnapshot('Import JSON backup');
  const normalized = validateAndNormalizeState(parsed);
  normalized.meta.migratedLegacyTodos = appState.meta.migratedLegacyTodos;
  normalized.meta.migratedLegacyCount = appState.meta.migratedLegacyCount;
  appState = normalized;
  commit('Imported workspace backup');
  return { ok: true, tasksCount: appState.tasks.length };
}

export function clearAllWorkspaceData() {
  const preservedSettings = { ...appState.settings };
  pushUndoSnapshot('Clear workspace data');
  clearAppStorage();
  appState = createDefaultState();
  appState.settings = preservedSettings;
  appState.meta.migratedLegacyTodos = true;
  commit('Cleared all workspace data');
}

/* Sample Workspace Toggle */
export function hasSampleData() {
  return (
    appState.tasks.some((t) => t.isSample) ||
    appState.projects.some((p) => p.isSample) ||
    appState.goals.some((g) => g.isSample)
  );
}

export function clearSampleWorkspace() {
  if (!hasSampleData()) return 0;
  pushUndoSnapshot('Clear sample workspace');
  const before = appState.tasks.length + appState.projects.length + appState.goals.length;
  appState.tasks = appState.tasks.filter((t) => !t.isSample);
  appState.projects = appState.projects.filter((p) => !p.isSample);
  appState.goals = appState.goals.filter((g) => !g.isSample);
  const removed = before - (appState.tasks.length + appState.projects.length + appState.goals.length);
  commit('Removed sample workspace items');
  return removed;
}

export function loadSampleWorkspace() {
  if (hasSampleData()) return false;
  pushUndoSnapshot('Load sample workspace');
  const today = toISODate();
  const prj1 = normalizeProject({
    name: 'Product Launch Q4',
    description: 'Core engineering, QA, and launch readiness checklist.',
    color: '#8B5CF6',
    startDate: addDaysISO(today, -10),
    deadline: addDaysISO(today, 14),
    status: 'active',
    isSample: true,
  });
  const prj2 = normalizeProject({
    name: 'Personal Learning',
    description: 'System design study and weekly reading targets.',
    color: '#22D3EE',
    startDate: addDaysISO(today, -5),
    deadline: addDaysISO(today, 25),
    status: 'active',
    isSample: true,
  });

  const gol1 = normalizeGoal({
    title: 'Ship Taskflow Release',
    description: 'Complete all release milestones ahead of schedule.',
    targetDate: addDaysISO(today, 14),
    milestones: [
      { title: 'Finalize architecture spec', completed: true },
      { title: 'Complete QA verification', completed: false },
      { title: 'Publish release notes', completed: false },
    ],
    isSample: true,
  });

  const sampleTasks = [
    normalizeTask({
      title: 'Deep work: API validation & security review',
      description: 'Audit input sanitization and edge cases across endpoints.',
      priority: 'urgent',
      status: 'in_progress',
      category: 'Engineering',
      projectId: prj1.id,
      goalId: gol1.id,
      dueDate: today,
      dueTime: '09:00',
      tags: ['security', 'release'],
      estimatedMinutes: 90,
      isSample: true,
      subtasks: [
        { title: 'Verify schema bounds', completed: true },
        { title: 'Test empty state fallbacks', completed: false },
      ],
    }),
    normalizeTask({
      title: 'Daily standup & priority triage',
      description: 'Review blockers and align schedule for today.',
      priority: 'medium',
      status: 'todo',
      category: 'Team',
      projectId: prj1.id,
      dueDate: today,
      dueTime: '11:00',
      tags: ['ritual'],
      estimatedMinutes: 30,
      recurrence: 'weekdays',
      recurrenceInterval: 1,
      isSample: true,
    }),
    normalizeTask({
      title: 'Finalize onboarding UX copy',
      description: 'Refine empty state prompts and quick-start checklist.',
      priority: 'high',
      status: 'todo',
      category: 'Design',
      projectId: prj1.id,
      goalId: gol1.id,
      dueDate: addDaysISO(today, 1),
      dueTime: '14:00',
      tags: ['ux', 'copy'],
      estimatedMinutes: 60,
      isSample: true,
    }),
    normalizeTask({
      title: 'Weekly distributed systems study session',
      description: 'Take notes on write-through vs write-behind strategies.',
      priority: 'medium',
      status: 'todo',
      category: 'Study',
      projectId: prj2.id,
      dueDate: addDaysISO(today, 2),
      dueTime: '16:00',
      tags: ['reading'],
      estimatedMinutes: 60,
      recurrence: 'weekly',
      recurrenceInterval: 1,
      isSample: true,
    }),
    normalizeTask({
      title: 'Set up automated backup verification',
      priority: 'low',
      status: 'completed',
      category: 'Operations',
      projectId: prj1.id,
      dueDate: addDaysISO(today, -1),
      dueTime: '15:00',
      completedAt: new Date(Date.now() - 86400000).toISOString(),
      estimatedMinutes: 30,
      actualMinutes: 25,
      isSample: true,
    }),
  ];

  appState.projects = [prj1, prj2, ...appState.projects];
  appState.goals = [gol1, ...appState.goals];
  appState.tasks = [...sampleTasks, ...appState.tasks];
  commit('Loaded sample workspace data');
  return true;
}
