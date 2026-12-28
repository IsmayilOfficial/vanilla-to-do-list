import { generateId } from './utils.js';

export const STORAGE_KEY = 'taskflow_nexus_v1';
export const LEGACY_TODOS_KEY = 'todos';
export const SCHEMA_VERSION = 3;

const IDB_NAME = 'taskflow_nexus_db';
const IDB_VERSION = 1;
const IDB_STORE = 'workspace';
const IDB_RECORD_KEY = 'primary';

const VALID_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);
const VALID_STATUSES = new Set(['todo', 'in_progress', 'completed', 'archived']);
const VALID_THEMES = new Set(['dark', 'light', 'system']);
const VALID_RECURRENCES = new Set(['none', 'daily', 'weekdays', 'weekly', 'monthly', 'custom_days']);
const VALID_DUE_SCOPES = new Set(['all', 'today', 'week', 'overdue', 'recurring']);

export function createDefaultState() {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    tasks: [],
    projects: [],
    goals: [],
    focusSessions: [],
    smartViews: [
      {
        id: 'sv_priority_focus',
        name: 'High Priority Focus',
        icon: 'flame',
        filters: {
          search: '',
          status: 'active',
          priority: 'urgent_or_high',
          projectId: 'all',
          tag: 'all',
          dueScope: 'all',
        },
      },
      {
        id: 'sv_recurring_rituals',
        name: 'Recurring Rituals',
        icon: 'repeat',
        filters: {
          search: '',
          status: 'active',
          priority: 'all',
          projectId: 'all',
          tag: 'all',
          dueScope: 'recurring',
        },
      },
    ],
    notifications: [],
    activities: [],
    settings: {
      userName: 'Workspace User',
      userRole: 'Personal Workspace',
      theme: 'dark',
      sidebarCollapsed: false,
      pomodoroFocusMin: 25,
      pomodoroShortMin: 5,
      pomodoroLongMin: 15,
      roundsBeforeLongBreak: 4,
      autoStartNext: false,
      soundEnabled: true,
      kanbanWipLimits: { todo: 0, in_progress: 3, completed: 0 },
    },
    meta: {
      migratedLegacyTodos: false,
      migratedLegacyCount: 0,
      storageEngine: typeof indexedDB !== 'undefined' ? 'IndexedDB + localStorage' : 'localStorage',
      createdAt: now,
      updatedAt: now,
    },
  };
}

export function safeJsonParse(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function normalizeTask(raw = {}) {
  const now = new Date().toISOString();
  const title = String(raw.title || '').trim();
  const status = VALID_STATUSES.has(raw.status) ? raw.status : 'todo';
  const priority = VALID_PRIORITIES.has(raw.priority) ? raw.priority : 'medium';
  const recurrence = VALID_RECURRENCES.has(raw.recurrence) ? raw.recurrence : 'none';
  const recurrenceInterval = Math.min(365, Math.max(1, Number(raw.recurrenceInterval) || 1));

  const subtasks = Array.isArray(raw.subtasks)
    ? raw.subtasks
        .filter((s) => s && typeof s.title === 'string' && s.title.trim())
        .map((s) => ({
          id: typeof s.id === 'string' && s.id ? s.id : generateId('sub'),
          title: s.title.trim().slice(0, 200),
          completed: Boolean(s.completed),
        }))
    : [];

  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.map((t) => String(t).trim()).filter(Boolean))].slice(0, 12)
    : [];

  const id = typeof raw.id === 'string' && raw.id ? raw.id : generateId('tsk');

  return {
    id,
    title: title.slice(0, 240),
    description: typeof raw.description === 'string' ? raw.description.slice(0, 2000) : '',
    priority,
    status,
    category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim().slice(0, 60) : 'General',
    projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
    goalId: typeof raw.goalId === 'string' ? raw.goalId : '',
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
    dueDate: typeof raw.dueDate === 'string' ? raw.dueDate : '',
    dueTime: typeof raw.dueTime === 'string' ? raw.dueTime : '',
    tags,
    estimatedMinutes: Math.max(0, Number(raw.estimatedMinutes) || 0),
    actualMinutes: Math.max(0, Number(raw.actualMinutes) || 0),
    subtasks,
    recurrence,
    recurrenceInterval,
    recurrenceEndDate: typeof raw.recurrenceEndDate === 'string' ? raw.recurrenceEndDate : '',
    recurrenceSeriesId:
      recurrence !== 'none'
        ? typeof raw.recurrenceSeriesId === 'string' && raw.recurrenceSeriesId
          ? raw.recurrenceSeriesId
          : id
        : '',
    spawnedNextId: typeof raw.spawnedNextId === 'string' ? raw.spawnedNextId : '',
    isSample: Boolean(raw.isSample),
    completedAt:
      status === 'completed'
        ? typeof raw.completedAt === 'string' && raw.completedAt
          ? raw.completedAt
          : now
        : null,
  };
}

export function normalizeProject(raw = {}) {
  const now = new Date().toISOString();
  const validStatuses = new Set(['active', 'on_hold', 'completed']);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : generateId('prj'),
    name: String(raw.name || 'Untitled Project').trim().slice(0, 120),
    description: typeof raw.description === 'string' ? raw.description.slice(0, 1000) : '',
    color: typeof raw.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(raw.color) ? raw.color : '#8B5CF6',
    icon: typeof raw.icon === 'string' && raw.icon ? raw.icon : 'folder-kanban',
    startDate: typeof raw.startDate === 'string' ? raw.startDate : '',
    deadline: typeof raw.deadline === 'string' ? raw.deadline : '',
    status: validStatuses.has(raw.status) ? raw.status : 'active',
    isSample: Boolean(raw.isSample),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
  };
}

export function normalizeGoal(raw = {}) {
  const now = new Date().toISOString();
  const validStatuses = new Set(['active', 'completed']);
  const milestones = Array.isArray(raw.milestones)
    ? raw.milestones
        .filter((m) => m && typeof m.title === 'string' && m.title.trim())
        .map((m) => ({
          id: typeof m.id === 'string' && m.id ? m.id : generateId('mil'),
          title: m.title.trim().slice(0, 200),
          completed: Boolean(m.completed),
        }))
    : [];

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : generateId('gol'),
    title: String(raw.title || 'Untitled Goal').trim().slice(0, 160),
    description: typeof raw.description === 'string' ? raw.description.slice(0, 1000) : '',
    targetDate: typeof raw.targetDate === 'string' ? raw.targetDate : '',
    status: validStatuses.has(raw.status) ? raw.status : 'active',
    milestones,
    isSample: Boolean(raw.isSample),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
    completedAt: typeof raw.completedAt === 'string' ? raw.completedAt : null,
  };
}

export function normalizeSmartView(raw = {}) {
  const f = raw.filters && typeof raw.filters === 'object' ? raw.filters : {};
  const validPriorityFilter = new Set(['all', 'urgent_or_high', 'urgent', 'high', 'medium', 'low']);
  const validStatusFilter = new Set(['active', 'all', 'todo', 'in_progress', 'completed']);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : generateId('sv'),
    name: String(raw.name || 'Smart View').trim().slice(0, 50),
    icon: typeof raw.icon === 'string' && raw.icon ? raw.icon : 'bookmark',
    filters: {
      search: typeof f.search === 'string' ? f.search.slice(0, 100) : '',
      status: validStatusFilter.has(f.status) ? f.status : 'active',
      priority: validPriorityFilter.has(f.priority) ? f.priority : 'all',
      projectId: typeof f.projectId === 'string' && f.projectId ? f.projectId : 'all',
      tag: typeof f.tag === 'string' && f.tag ? f.tag : 'all',
      dueScope: VALID_DUE_SCOPES.has(f.dueScope) ? f.dueScope : 'all',
    },
  };
}

export function validateAndNormalizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;

  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks.map(normalizeTask).filter((t) => t.title.length > 0)
    : [];

  const projects = Array.isArray(raw.projects)
    ? raw.projects.map(normalizeProject).filter((p) => p.name.length > 0)
    : [];

  const goals = Array.isArray(raw.goals)
    ? raw.goals.map(normalizeGoal).filter((g) => g.title.length > 0)
    : [];

  const focusSessions = Array.isArray(raw.focusSessions)
    ? raw.focusSessions
        .filter((s) => s && typeof s.durationMinutes === 'number' && s.durationMinutes > 0)
        .map((s) => ({
          id: typeof s.id === 'string' && s.id ? s.id : generateId('foc'),
          mode: s.mode || 'focus',
          durationMinutes: Math.round(s.durationMinutes),
          taskId: typeof s.taskId === 'string' ? s.taskId : '',
          completedAt: typeof s.completedAt === 'string' ? s.completedAt : new Date().toISOString(),
        }))
    : [];

  const notifications = Array.isArray(raw.notifications)
    ? raw.notifications
        .filter((n) => n && typeof n.title === 'string')
        .slice(0, 100)
        .map((n) => ({
          id: typeof n.id === 'string' && n.id ? n.id : generateId('ntf'),
          type: n.type || 'info',
          title: String(n.title).slice(0, 180),
          message: String(n.message || '').slice(0, 300),
          route: typeof n.route === 'string' ? n.route : 'overview',
          read: Boolean(n.read),
          dedupeKey: typeof n.dedupeKey === 'string' ? n.dedupeKey : '',
          createdAt: typeof n.createdAt === 'string' ? n.createdAt : new Date().toISOString(),
        }))
    : [];

  const activities = Array.isArray(raw.activities)
    ? raw.activities
        .filter((a) => a && typeof a.text === 'string')
        .slice(0, 80)
        .map((a) => ({
          id: typeof a.id === 'string' && a.id ? a.id : generateId('act'),
          text: String(a.text).slice(0, 220),
          createdAt: typeof a.createdAt === 'string' ? a.createdAt : new Date().toISOString(),
        }))
    : [];

  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const rawWip = s.kanbanWipLimits && typeof s.kanbanWipLimits === 'object' ? s.kanbanWipLimits : {};
  const settings = {
    userName: typeof s.userName === 'string' && s.userName.trim() ? s.userName.trim().slice(0, 80) : 'Workspace User',
    userRole: typeof s.userRole === 'string' && s.userRole.trim() ? s.userRole.trim().slice(0, 80) : 'Personal Workspace',
    theme: VALID_THEMES.has(s.theme) ? s.theme : 'dark',
    sidebarCollapsed: Boolean(s.sidebarCollapsed),
    pomodoroFocusMin: Math.min(90, Math.max(1, Number(s.pomodoroFocusMin) || 25)),
    pomodoroShortMin: Math.min(30, Math.max(1, Number(s.pomodoroShortMin) || 5)),
    pomodoroLongMin: Math.min(60, Math.max(1, Number(s.pomodoroLongMin) || 15)),
    roundsBeforeLongBreak: Math.min(10, Math.max(2, Number(s.roundsBeforeLongBreak) || 4)),
    autoStartNext: Boolean(s.autoStartNext),
    soundEnabled: s.soundEnabled === undefined ? true : Boolean(s.soundEnabled),
    kanbanWipLimits: {
      todo: Math.min(99, Math.max(0, Number(rawWip.todo) || 0)),
      in_progress: Math.min(99, Math.max(0, rawWip.in_progress === undefined ? 3 : Number(rawWip.in_progress) || 0)),
      completed: Math.min(99, Math.max(0, Number(rawWip.completed) || 0)),
    },
  };

  const smartViews = Array.isArray(raw.smartViews)
    ? raw.smartViews.map(normalizeSmartView).filter((v) => v.name.length > 0)
    : base.smartViews;

  const m = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
  const meta = {
    migratedLegacyTodos: Boolean(m.migratedLegacyTodos),
    migratedLegacyCount: Number(m.migratedLegacyCount) || 0,
    storageEngine: typeof indexedDB !== 'undefined' ? 'IndexedDB + localStorage' : 'localStorage',
    createdAt: typeof m.createdAt === 'string' ? m.createdAt : base.meta.createdAt,
    updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : base.meta.updatedAt,
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    tasks,
    projects,
    goals,
    focusSessions,
    smartViews,
    notifications,
    activities,
    settings,
    meta,
  };
}

export function migrateLegacyTodos(state) {
  if (state.meta.migratedLegacyTodos) {
    return { state, migratedCount: 0 };
  }

  let rawLegacy = null;
  try {
    rawLegacy = localStorage.getItem(LEGACY_TODOS_KEY);
  } catch {
    return { state, migratedCount: 0 };
  }

  if (!rawLegacy) {
    return { state, migratedCount: 0 };
  }

  const parsed = safeJsonParse(rawLegacy);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    state.meta.migratedLegacyTodos = true;
    return { state, migratedCount: 0 };
  }

  const importedTasks = [];
  for (const entry of parsed) {
    if (typeof entry === 'string' && entry.trim()) {
      importedTasks.push(
        normalizeTask({
          title: entry.trim(),
          category: 'Migrated',
          priority: 'medium',
          status: 'todo',
          tags: ['legacy-import'],
        })
      );
    } else if (entry && typeof entry === 'object' && typeof entry.title === 'string' && entry.title.trim()) {
      importedTasks.push(
        normalizeTask({
          ...entry,
          category: entry.category || 'Migrated',
        })
      );
    }
  }

  state.tasks = [...importedTasks, ...state.tasks];
  state.meta.migratedLegacyTodos = true;
  state.meta.migratedLegacyCount = importedTasks.length;

  if (importedTasks.length > 0) {
    state.activities.unshift({
      id: generateId('act'),
      text: `Migrated ${importedTasks.length} legacy task${importedTasks.length === 1 ? '' : 's'} from original storage`,
      createdAt: new Date().toISOString(),
    });
  }

  return { state, migratedCount: importedTasks.length };
}

/* IndexedDB Durability Layer */
function openWorkspaceDB() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadStateFromIndexedDB() {
  const db = await openWorkspaceDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_RECORD_KEY);
      req.onsuccess = () => {
        db.close();
        resolve(req.result ? validateAndNormalizeState(req.result) : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveStateToIndexedDB(state) {
  const db = await openWorkspaceDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(JSON.parse(JSON.stringify(state)), IDB_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function clearIndexedDB() {
  const db = await openWorkspaceDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export function loadStateFromStorage() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return { state: createDefaultState(), migratedCount: 0, error: 'Storage read unavailable' };
  }

  const parsed = safeJsonParse(raw);
  const state = validateAndNormalizeState(parsed);
  const { state: migratedState, migratedCount } = migrateLegacyTodos(state);

  if (migratedCount > 0 || !raw) {
    saveStateToStorage(migratedState);
  }

  return { state: migratedState, migratedCount, error: null, hadLocalData: Boolean(raw) };
}

export function saveStateToStorage(state) {
  try {
    state.meta.updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    saveStateToIndexedDB(state);
    return { ok: true, error: null };
  } catch (err) {
    // Still attempt IndexedDB if localStorage quota exceeded
    saveStateToIndexedDB(state);
    return { ok: false, error: err?.message || 'Failed to save to localStorage' };
  }
}

export function clearAppStorage() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  clearIndexedDB();
  return { ok: true };
}
