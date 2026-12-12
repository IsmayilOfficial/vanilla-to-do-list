# TASKFLOW NEXUS

A dark-first productivity and task management platform built with HTML5, modular CSS3, Vanilla JavaScript (ES Modules), Express.js, and `localStorage` persistence. Evolved from the original `vanilla-to-do-list` repository with structured data storage and non-destructive legacy migration.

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

## Tech Stack

- **Frontend**: HTML5, CSS3 (CSS Custom Properties), Vanilla JavaScript (ES Modules)
- **Icons & Charts**: `lucide` and `chart.js` served locally via Express
- **Server**: Node.js + Express (`server.js`) on port `3000`
- **Persistence**: Browser `localStorage`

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
└── js/
    ├── app.js
    ├── router.js
    ├── storage.js
    ├── state.js
    ├── tasks.js
    ├── projects.js
    ├── goals.js
    ├── calendar.js
    ├── analytics.js
    ├── focus.js
    ├── notifications.js
    ├── search.js
    └── utils.js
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
