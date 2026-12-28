const ROUTES = new Set([
  'overview',
  'tasks',
  'today',
  'upcoming',
  'calendar',
  'kanban',
  'projects',
  'goals',
  'focus',
  'analytics',
  'archive',
  'settings',
  'help',
  'smart',
]);

export const ROUTE_TITLES = {
  overview: 'Overview',
  tasks: 'My Tasks',
  today: 'Today',
  upcoming: 'Upcoming',
  calendar: 'Calendar',
  kanban: 'Kanban Board',
  projects: 'Projects',
  goals: 'Goals',
  focus: 'Focus Mode',
  analytics: 'Analytics',
  archive: 'Archive',
  settings: 'Settings',
  help: 'Help & Support',
  smart: 'Smart View',
};

let currentRoute = 'overview';
let currentSmartViewId = '';
let onChangeCallback = null;

function parseHashLocation() {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  if (raw.startsWith('smart/')) {
    const id = decodeURIComponent(raw.slice('smart/'.length));
    return { route: 'smart', smartViewId: id };
  }
  return { route: ROUTES.has(raw) ? raw : 'overview', smartViewId: '' };
}

export function getRouteFromHash() {
  return parseHashLocation().route;
}

export function getCurrentRoute() {
  return currentRoute;
}

export function getCurrentSmartViewId() {
  return currentSmartViewId;
}

export function navigateTo(route, smartViewId = '') {
  if (route === 'smart' && smartViewId) {
    const targetHash = `#smart/${encodeURIComponent(smartViewId)}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      currentRoute = 'smart';
      currentSmartViewId = smartViewId;
      if (onChangeCallback) onChangeCallback(currentRoute, currentSmartViewId);
    }
    return;
  }

  const target = ROUTES.has(route) ? route : 'overview';
  if (window.location.hash !== `#${target}`) {
    window.location.hash = `#${target}`;
  } else if (currentRoute !== target) {
    currentRoute = target;
    currentSmartViewId = '';
    if (onChangeCallback) onChangeCallback(currentRoute, '');
  } else if (onChangeCallback) {
    onChangeCallback(currentRoute, currentSmartViewId);
  }
}

export function initRouter(onChange) {
  onChangeCallback = onChange;
  const parsed = parseHashLocation();
  currentRoute = parsed.route;
  currentSmartViewId = parsed.smartViewId;

  window.addEventListener('hashchange', () => {
    const next = parseHashLocation();
    currentRoute = next.route;
    currentSmartViewId = next.smartViewId;
    if (onChangeCallback) onChangeCallback(currentRoute, currentSmartViewId);
  });

  return currentRoute;
}
