import {
  clearAppStorage,
  createDefaultState,
  loadStateFromStorage,
  normalizeGoal,
  normalizeProject,
  normalizeTask,
  saveStateToStorage,
  validateAndNormalizeState,
} from './storage.js';
import { addDaysISO, generateId, showToast, toISODate } from './utils.js';

let appState = createDefaultState();
const listeners = new Set();

export function initState() {
  const { state, migratedCount, error } = loadStateFromStorage();
  appState = state;
  if (error) {
    showToast('Local storage is unavailable. Changes will stay in memory.', 'warning');
  } else if (migratedCount > 0) {
    showToast(
      `Imported ${migratedCount} task${migratedCount === 1 ? '' : 's'} from your previous Todo List.`,
      'success',
      5000
    );
  }
  return appState;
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
  const res = saveStateToStorage(appState);
  if (!res.ok) {
    showToast('Unable to save changes to localStorage.', 'error');
  }
  for (const fn of listeners) {
    try {
      fn(appState);
    } catch (err) {
      console.error('State subscriber error:', err);
    }
  }
}

/* Task Mutations */
export function addTask(input) {
  const task = normalizeTask(input);
  if (!task.title) return null;
  appState.tasks.unshift(task);
  commit(`Created task "${task.title}"`);
  return task;
}

export function updateTask(id, patch) {
  const idx = appState.tasks.findIndex((t) => t.id === id);
  if (idx === -1) return null;
  const prev = appState.tasks[idx];
  const merged = normalizeTask({ ...prev, ...patch, id: prev.id, createdAt: prev.createdAt });
  if (patch.status === 'completed' && prev.status !== 'completed') {
    merged.completedAt = new Date().toISOString();
  } else if (patch.status && patch.status !== 'completed') {
    merged.completedAt = null;
  }
  appState.tasks[idx] = merged;
  commit(`Updated task "${merged.title}"`);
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
  const copy = normalizeTask({
    ...orig,
    id: generateId('tsk'),
    title: `${orig.title} (Copy)`,
    status: orig.status === 'archived' ? 'todo' : orig.status === 'completed' ? 'todo' : orig.status,
    completedAt: null,
    createdAt: new Date().toISOString(),
    subtasks: orig.subtasks.map((s) => ({ ...s, id: generateId('sub'), completed: false })),
  });
  appState.tasks.unshift(copy);
  commit(`Duplicated task "${orig.title}"`);
  return copy;
}

export function archiveTask(id) {
  return updateTask(id, { status: 'archived' });
}

export function restoreTask(id) {
  return updateTask(id, { status: 'todo', completedAt: null });
}

export function deleteTask(id) {
  const idx = appState.tasks.findIndex((t) => t.id === id);
  if (idx === -1) return false;
  const [removed] = appState.tasks.splice(idx, 1);
  commit(`Deleted task "${removed.title}"`);
  return true;
}

export function bulkUpdateTasks(ids, action) {
  const idSet = new Set(ids);
  if (idSet.size === 0) return 0;
  let count = 0;
  const now = new Date().toISOString();

  if (action === 'delete') {
    const before = appState.tasks.length;
    appState.tasks = appState.tasks.filter((t) => !idSet.has(t.id));
    count = before - appState.tasks.length;
    if (count > 0) commit(`Deleted ${count} selected task${count === 1 ? '' : 's'}`);
    return count;
  }

  appState.tasks = appState.tasks.map((t) => {
    if (!idSet.has(t.id)) return t;
    count += 1;
    if (action === 'complete') {
      return { ...t, status: 'completed', completedAt: t.completedAt || now };
    }
    if (action === 'archive') {
      return { ...t, status: 'archived' };
    }
    return t;
  });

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
  appState.projects.unshift(project);
  commit(`Created project "${project.name}"`);
  return project;
}

export function updateProject(id, patch) {
  const idx = appState.projects.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  const prev = appState.projects[idx];
  const next = normalizeProject({ ...prev, ...patch, id: prev.id, createdAt: prev.createdAt });
  appState.projects[idx] = next;
  commit(`Updated project "${next.name}"`);
  return next;
}

export function deleteProject(id) {
  const idx = appState.projects.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  const [removed] = appState.projects.splice(idx, 1);
  appState.tasks = appState.tasks.map((t) => (t.projectId === id ? { ...t, projectId: '' } : t));
  commit(`Deleted project "${removed.name}"`);
  return true;
}

/* Goal Mutations */
export function addGoal(input) {
  const goal = normalizeGoal(input);
  if (!goal.title) return null;
  appState.goals.unshift(goal);
  commit(`Created goal "${goal.title}"`);
  return goal;
}

export function updateGoal(id, patch) {
  const idx = appState.goals.findIndex((g) => g.id === id);
  if (idx === -1) return null;
  const prev = appState.goals[idx];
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
  const [removed] = appState.goals.splice(idx, 1);
  appState.tasks = appState.tasks.map((t) => (t.goalId === id ? { ...t, goalId: '' } : t));
  commit(`Deleted goal "${removed.title}"`);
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
  for (const fn of listeners) fn(appState);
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

/* Settings & Import/Export */
export function updateSettings(patch) {
  appState.settings = { ...appState.settings, ...patch };
  commit();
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
  const normalized = validateAndNormalizeState(parsed);
  normalized.meta.migratedLegacyTodos = appState.meta.migratedLegacyTodos;
  normalized.meta.migratedLegacyCount = appState.meta.migratedLegacyCount;
  appState = normalized;
  commit('Imported workspace backup');
  return { ok: true, tasksCount: appState.tasks.length };
}

export function clearAllWorkspaceData() {
  const preservedSettings = { ...appState.settings };
  clearAppStorage();
  appState = createDefaultState();
  appState.settings = preservedSettings;
  appState.meta.migratedLegacyTodos = true;
  commit('Cleared all workspace data');
}

export function loadSampleWorkspace() {
  const today = toISODate();
  const prj1 = normalizeProject({
    name: 'Product Launch Q4',
    description: 'Core engineering, QA, and launch readiness checklist.',
    color: '#8B5CF6',
    startDate: addDaysISO(today, -10),
    deadline: addDaysISO(today, 14),
    status: 'active',
  });
  const prj2 = normalizeProject({
    name: 'Personal Learning',
    description: 'System design study and weekly reading targets.',
    color: '#22D3EE',
    startDate: addDaysISO(today, -5),
    deadline: addDaysISO(today, 25),
    status: 'active',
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
  });

  const sampleTasks = [
    normalizeTask({
      title: 'Review API security & validation rules',
      description: 'Audit input sanitization and edge cases across endpoints.',
      priority: 'urgent',
      status: 'in_progress',
      category: 'Engineering',
      projectId: prj1.id,
      goalId: gol1.id,
      dueDate: today,
      dueTime: '16:00',
      tags: ['security', 'release'],
      estimatedMinutes: 60,
      subtasks: [
        { title: 'Verify schema bounds', completed: true },
        { title: 'Test empty state fallbacks', completed: false },
      ],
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
      tags: ['ux', 'copy'],
      estimatedMinutes: 45,
    }),
    normalizeTask({
      title: 'Read distributed caching chapter',
      description: 'Take notes on write-through vs write-behind strategies.',
      priority: 'medium',
      status: 'todo',
      category: 'Study',
      projectId: prj2.id,
      dueDate: addDaysISO(today, 3),
      tags: ['reading'],
      estimatedMinutes: 50,
    }),
    normalizeTask({
      title: 'Set up automated backup script',
      priority: 'low',
      status: 'completed',
      category: 'Operations',
      projectId: prj1.id,
      dueDate: addDaysISO(today, -1),
      completedAt: new Date(Date.now() - 86400000).toISOString(),
      estimatedMinutes: 30,
      actualMinutes: 25,
    }),
  ];

  appState.projects = [prj1, prj2, ...appState.projects];
  appState.goals = [gol1, ...appState.goals];
  appState.tasks = [...sampleTasks, ...appState.tasks];
  commit('Loaded sample workspace data');
}
