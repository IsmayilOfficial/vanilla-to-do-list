# TASKFLOW NEXUS

A dark-first productivity and task management platform built with HTML5, modular CSS3, Vanilla JavaScript (ES Modules), Express.js, and `localStorage` persistence. Evolved from the original `vanilla-to-do-list` repository with structured data storage and non-destructive legacy migration.

## Screenshots

### Overview Dashboard
Live KPI counters, today's priorities, upcoming deadlines, weekly productivity bar chart, and task completion breakdown.

![TASKFLOW NEXUS Overview Dashboard](./src/assets/images/overview_dashboard_1797661915768.jpg)

### Kanban Board
Three-column workflow (`To Do`, `In Progress`, `Completed`) with desktop drag-and-drop and accessible stage selectors.

![TASKFLOW NEXUS Kanban Board](./src/assets/images/kanban_board_1797661917123.jpg)

### Focus Mode (Pomodoro Timer)
Timestamp-synced focus and break timer with circular SVG progress ring, task linking, daily statistics, and session history.

![TASKFLOW NEXUS Focus Mode](./src/assets/images/focus_mode_1797661918126.jpg)

### Analytics Dashboard
Interactive Chart.js insights with timeframe filters, priority distribution, and horizontal project performance bars.

![TASKFLOW NEXUS Analytics Dashboard](./src/assets/images/analytics_dashboard_1797661919009.jpg)

## Languages Used

Codebase breakdown across source files (excluding `node_modules`, lockfiles, and `README.md`):

| Language | Files | Lines | Share | Distribution |
| :--- | ---: | ---: | ---: | :--- |
| **JavaScript (ES6+ / ES Modules & Node.js)** | 14 | 5,966 | 74.0% | `███████████████░░░░░` |
| **CSS (CSS3 & Custom Properties)** | 5 | 1,848 | 22.9% | `█████░░░░░░░░░░░░░░░` |
| **HTML (HTML5)** | 1 | 229 | 2.8% | `█░░░░░░░░░░░░░░░░░░░` |
| **JSON (`package.json`)** | 1 | 17 | 0.2% | `░░░░░░░░░░░░░░░░░░░░` |

### Tech Stack & Libraries

- **Frontend**: HTML5, modular CSS3 (design tokens, dark/light/system themes), Vanilla JavaScript (ES Modules)
- **Typography**: `Plus Jakarta Sans` (display), `DM Sans` (body), `JetBrains Mono` (tabular metrics & timer)
- **Icons**: `lucide` (served locally via Express at `/vendor/lucide`)
- **Data Visualization**: `chart.js` (served locally via Express at `/vendor/chartjs`)
- **Backend / Static Server**: Node.js + Express (`server.js`) on port `3000`
- **Persistence**: Browser `localStorage` (`taskflow_nexus_v1` schema + non-destructive migration from legacy `todos`)

## Animations & Motion System

TASKFLOW NEXUS uses lightweight, CSS-first micro-interactions tuned for low latency and reduced-motion accessibility.

### Motion Tokens (`css/variables.css`)

| Token | Value | Purpose |
| :--- | :--- | :--- |
| `--ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | Smooth deceleration curve across all UI transitions |
| `--duration-fast` | `150ms` | Hover states, button feedback, checkboxes, borders, opacity |
| `--duration-base` | `200ms` | Sidebar collapse and mobile drawer slide transitions |

### Implemented Animations & Transitions

- **Collapsible Desktop Sidebar (`css/layout.css`)**: Smooth `grid-template-columns` transition (`200ms var(--ease-out)`) between full (`256px`) and compact (`72px`) navigation, with instant hover tooltips while collapsed.
- **Mobile Navigation Drawer (`css/responsive.css`)**: Hardware-accelerated slide-in/out drawer using `transform: translateX(-100%)` to `translateX(0)` over `200ms var(--ease-out)`.
- **Tactile Button Feedback (`css/components.css`)**: Primary, secondary, and ghost buttons transition background, border, color, and press feedback (`transform: scale(0.98)`) over `150ms`.
- **Interactive Task & Board States (`css/components.css`)**:
  - Task rows, nav items, dropdowns, and icon buttons animate hover/active color and border shifts (`150ms`).
  - Task completion checkboxes transition fill, border, and check visibility smoothly (`150ms`).
  - Kanban cards highlight border color and elevation feedback during hover and drag-and-drop interactions (`dragging` opacity state and `drag-over` column highlight).
  - Calendar quick-add buttons fade in on cell hover/focus via `opacity` transition (`150ms`).
- **Progress Bars (`css/components.css`)**: Daily Today progress, Project progress, and Goal completion bars smoothly animate `width` over `240ms var(--ease-out)`.
- **Focus Mode Circular Ring (`js/focus.js` + `css/components.css`)**: Dynamic SVG ring rotated `-90deg` with live `stroke-dashoffset` updates synced to `Date.now()` (`250ms` interval + `visibilitychange` tab-switch recovery).
- **Interactive Charts (`js/analytics.js`)**: Bar, doughnut, and horizontal bar charts rendered and animated via Chart.js with theme-aware palette updates.
- **Reduced Motion Compliance (`css/reset.css`)**: Respects `@media (prefers-reduced-motion: reduce)` by clamping `animation-duration` and `transition-duration` to `0.01ms` and resetting `scroll-behavior` to `auto`.

## Features

- **Overview Dashboard**: Live KPI counters (total, completed, pending, overdue), today's priorities, upcoming deadlines, project progress, productivity streak, activity log, and Chart.js visualizations.
- **Task Management**: Full CRUD with priorities (`Low`, `Medium`, `High`, `Urgent`), statuses (`To Do`, `In Progress`, `Completed`, `Archived`), categories, projects, goals, tags, due dates/times, estimated/actual durations, and subtasks. Includes search, sorting, filtering, duplication, archiving, and bulk actions.
- **Today & Upcoming**: Daily progress tracking, overdue task alerts with one-click rescheduling, and 7-day / 30-day / all-scheduled timeline grouping.
- **Kanban Board**: Drag-and-drop workflow across `To Do`, `In Progress`, and `Completed` columns, plus accessible stage selectors for keyboard and mobile users.
- **Calendar**: Month, Week, and Day views with priority indicators, task creation from any date, and drag-and-drop rescheduling.
- **Projects & Goals**: Project cards with timelines and per-project task dashboards; personal goals with interactive milestones and linked tasks.
- **Focus Mode**: Timestamp-synced Pomodoro timer (`Focus`, `Short Break`, `Long Break`), task time logging, session history, and daily focus stats.
- **Analytics**: Interactive Chart.js dashboards with timeframe filters (`7 Days`, `30 Days`, `90 Days`, `All Time`) computed from stored data.
- **Global Search & Command Palette**: Instant search across tasks, projects, goals, tags, and quick actions (`Cmd/Ctrl + K`).
- **Notifications & Themes**: In-app notification center for overdue tasks, upcoming deadlines, and milestones, plus `Dark`, `Light`, and `System` themes.
- **Data Management**: Versioned `localStorage` schema (`taskflow_nexus_v1`), automatic migration of legacy `"todos"` entries, JSON export/import backups, and confirmed data reset.

## Project Structure

```text
/
├── index.html
├── package.json
├── server.js
├── README.md
├── css/
│   ├── reset.css
│   ├── variables.css
│   ├── layout.css
│   ├── components.css
│   └── responsive.css
├── js/
│   ├── app.js
│   ├── router.js
│   ├── storage.js
│   ├── state.js
│   ├── tasks.js
│   ├── projects.js
│   ├── goals.js
│   ├── calendar.js
│   ├── analytics.js
│   ├── focus.js
│   ├── notifications.js
│   ├── search.js
│   └── utils.js
└── src/
    └── assets/
        └── images/
            ├── overview_dashboard_1797661915768.jpg
            ├── kanban_board_1797661917123.jpg
            ├── focus_mode_1797661918126.jpg
            └── analytics_dashboard_1797661919009.jpg
```

## Keyboard Shortcuts

- `Cmd/Ctrl + K`: Open Global Search & Command Palette
- `N`: Create a new task (when not typing in a form field)
- `Cmd/Ctrl + Enter`: Save active Task, Project, or Goal modal
- `Escape`: Close active modal, palette, or dropdown

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the server:
   ```bash
   npm run dev
   ```
3. Open `http://localhost:3000` in your browser.

## Scripts

- `npm run dev` / `npm start` — Starts the Express server on `0.0.0.0:3000`
- `npm run build` / `npm run lint` — Runs Node syntax validation across `server.js` and all `/js/*.js` modules
