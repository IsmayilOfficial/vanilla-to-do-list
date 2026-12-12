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
};

let currentRoute = 'overview';
let onChangeCallback = null;

export function getRouteFromHash() {
  const hash = window.location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  return ROUTES.has(hash) ? hash : 'overview';
}

export function getCurrentRoute() {
  return currentRoute;
}

export function navigateTo(route) {
  const target = ROUTES.has(route) ? route : 'overview';
  if (window.location.hash !== `#${target}`) {
    window.location.hash = `#${target}`;
  } else if (currentRoute !== target) {
    currentRoute = target;
    if (onChangeCallback) onChangeCallback(currentRoute);
  } else if (onChangeCallback) {
    onChangeCallback(currentRoute);
  }
}

export function initRouter(onChange) {
  onChangeCallback = onChange;
  currentRoute = getRouteFromHash();

  window.addEventListener('hashchange', () => {
    const next = getRouteFromHash();
    currentRoute = next;
    if (onChangeCallback) onChangeCallback(currentRoute);
  });

  return currentRoute;
}
