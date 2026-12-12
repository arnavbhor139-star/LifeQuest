# LifeQuest

LifeQuest is a gamified personal development dashboard. Players turn routines and goals into daily or weekly quests, earn XP, build streaks, unlock achievements, and review their progress in an RPG-inspired interface.

## Problem statement

Personal goals are easy to lose track of and can feel unrewarding when progress is not visible. LifeQuest makes activity more concrete with repeatable quests, immediate feedback, and a record of progress.

## Project objectives

- Provide a clear view of player level, XP, streaks, quests, and achievements.
- Make quest completion and XP awards reliable and resistant to duplicate requests.
- Let the player create and manage personal quests.
- Show statistics and history calculated from saved database records.
- Provide a persistent demo profile without changing the real development profile.

## Technologies

- HTML, CSS, and vanilla JavaScript
- Node.js and Express
- SQLite through `better-sqlite3`
- Node's built-in test runner (`node:test`)

No authentication, sessions, or leaderboard are part of this project. Both modes use the development player with ID `1` in their own database.

## Features

- Responsive futuristic dashboard with optional sound, XP progress, animations, and loading/error states.
- Daily and weekly quests using the `Asia/Kolkata` calendar; weekly periods begin Monday.
- XP and level progression, current and longest streak, and XP-threshold achievements.
- Custom quest create, edit, archive, and completion flows with input validation.
- Search and combined frequency, status, category, and difficulty filters.
- Recent completion history, progress charts, and custom quest statistics.
- Persistent Demo Mode with separate player, quest, completion, achievement, and analytics records.

## Architecture

```text
Browser (public/index.html, style.css, script.js)
                 │ JSON over HTTP
                 ▼
       Express application (server.js)
          ┌──────┴─────────┐
          ▼                ▼
 Real API routers      Demo API routers
          │                │
          ▼                ▼
 lifequest.db       lifequest-demo.db
```

The frontend is served from `public/`. Express mounts the real routers under `/api/` and the same router factories under `/api/demo/`, passing each group a different SQLite connection. The browser chooses the API prefix from the `/demo/` page path; it does not copy data between databases.

## Database structure

`database/initializeDatabase.js` creates missing tables and applies additive migrations. Existing database files and records are retained.

- `players`: development profile, total XP, level, streak fields, and last activity date.
- `quests`: predefined and custom quest fields, owner, difficulty, deadline, and active/archive status.
- `player_quests`: completion timestamp and snapshots of XP, title, category, and frequency at completion.
- `achievements`: XP thresholds and badge details.
- `player_achievements`: unlocked achievements per player.

`database/database.js` opens `lifequest.db`. `database/demoDatabase.js` opens `lifequest-demo.db` and idempotently seeds example content. The database files are ignored by Git to reduce the risk of committing local player progress. Keep backups of any progress you need; these local files are the source of saved data.

Custom quest deletion is a soft archive (`is_active = 0`), not a SQL row deletion. This hides the quest from the board while retaining completion history and statistics.

## API endpoints

All endpoints return JSON. The demo equivalents use the `/api/demo/` prefix.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/player` | Player profile and XP-to-level progress |
| GET | `/api/quests` | Active quests and current-period completion status |
| POST | `/api/quests` | Create a custom quest |
| PATCH | `/api/quests/:id` | Edit an owned custom quest |
| DELETE | `/api/quests/:id` | Archive an owned custom quest, preserving history |
| POST | `/api/quests/:id/complete` | Complete a quest and award XP once per allowed period |
| GET | `/api/streaks` | Current and longest streak |
| GET | `/api/achievements` | Achievement catalog and unlocked status |
| GET | `/api/statistics` | Player totals, custom quest statistics, history, and chart data |
| GET | `/ping` | Simple server health response |

Quest creation and updates validate required text, category, difficulty, frequency, deadline, and XP bounds on the server. Difficulty suggestions are Easy 20 XP, Medium 50 XP, Hard 100 XP, and Legendary 200 XP; accepted ranges are Easy 10–50, Medium 20–100, Hard 50–200, and Legendary 100–500. SQL values use prepared statement parameters.

## Real Mode and Demo Mode

- **Real Mode** (`http://localhost:3000/`) reads and writes `lifequest.db` for player ID 1.
- **Demo Mode** (`http://localhost:3000/demo/`) reads and writes `lifequest-demo.db` for its separate player ID 1 (the sample profile is Alex).
- Demo progress persists when refreshed. Real and demo quests, XP, streaks, achievements, and analytics are isolated.
- Demo Mode is a real saved sample, not a reset-on-refresh sandbox. Completing a demo quest changes the demo database only.

## Optional internet hosting (Render)

The repository includes `render.yaml` as a deployment blueprint. It runs the Express app and keeps both SQLite files under `/var/data`, which is configured as a persistent disk. The cloud databases start independently from local databases: Real Mode creates a generic development player if ID 1 is missing, while Demo Mode seeds its own Alex profile. Local SQLite files are not uploaded or copied.

This blueprint selects Render's paid `starter` web service because its free web service does not support persistent disks. Check Render's current [pricing](https://render.com/pricing) before deploying; persistent storage is separately priced. Render documents that free services use an ephemeral filesystem and that SQLite files there are lost on restarts, while persistent disks are available on paid web services ([free service limitations](https://render.com/docs/free), [persistent disks](https://render.com/docs/disks)).

The hosted app has no login. Anyone who can access its public URL can use the same shared Real and Demo profiles and change their progress. Do not use it to store private personal information. The Render terms prohibit use by people under 16; if that applies to you, ask a parent/guardian or college supervisor to review and manage any hosting account rather than creating one yourself ([Render terms](https://render.com/terms)).

To deploy after reviewing those conditions, push this project to GitHub, create a Render Blueprint from that repository, and review the selected service and disk before confirming deployment. Render provides a public `onrender.com` address for web services. The deployment creates a new cloud database; it does not import your local player data.

## Install and run on Windows

Open PowerShell or the VS Code terminal and run:

```powershell
cd C:\Users\prana\Desktop\lifeQuest
npm install
npm start
```

Leave the server terminal running. Open these URLs in a browser:

- Real dashboard: [http://localhost:3000/](http://localhost:3000/)
- Demo dashboard: [http://localhost:3000/demo/](http://localhost:3000/demo/)
- Health check: [http://localhost:3000/ping](http://localhost:3000/ping)

Stop the server with `Ctrl+C` in its terminal.

## Test the project

Run the automated checks from the project directory:

```powershell
npm test
```

The tests use temporary or in-memory SQLite databases for quest validation, duplicate protection, date boundaries, progression, custom quest management, analytics, and demo isolation. They do not reset the real player database.

For a manual demo, open the Demo Mode URL, create a custom quest, complete an available quest, and observe the XP, level, streak, achievement, history, and charts update. Refresh Demo Mode to confirm its saved progress remains. Use the header link to return to Real Mode and confirm it still shows the real profile.

## Project notes

- The server uses `PORT` if set; otherwise it listens on port `3000`.
- `routes/auth.js` intentionally exports an empty router. Login and sessions are not implemented.
- `reset-password.js` is disabled; running it exits with a message and does not write to SQLite.
- `database/sessions.sqlite` may be a legacy local file and is not used by the current server.
- An internet connection is only needed to load the optional Google Fonts stylesheet; system fallbacks are used if it is unavailable.
