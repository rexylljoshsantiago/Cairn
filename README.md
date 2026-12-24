# Cairn

A group-project board that follows your GitHub repository, so everyone knows when to pull.

**Status:** Week 6, new look, plus Discord notifications, private repositories and overlapping-work warnings

## What works now
- Sign in with GitHub
- Create a project around a **public GitHub repository** (checked against GitHub)
- Invite teammates with a link; see board members and GitHub collaborators side by side
- Webhook created automatically (or added by hand); signed requests from GitHub are verified

## Run it on your computer

### 1. Database
Create a free Postgres database (Supabase, Neon, or local) and copy its connection string.

### 2. GitHub OAuth app
GitHub → Settings → Developer settings → OAuth Apps → New OAuth App
- Homepage URL: `http://localhost:5173`
- Redirect URI: `http://localhost:4000/auth/github/callback`

Turn **off** "Expire user access tokens". Copy the Client ID and generate a Client Secret.

### 3. Backend
```bash
cd backend
cp .env.example .env      # fill in every value (see comments inside)
npm install
npm run db:init           # creates or upgrades the tables; safe to run again
npm start
```
Use `npm run dev` instead of `npm start` if you want it to restart when you edit backend files.

### 4. Frontend
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Open http://localhost:5173. The first time (and after upgrading from an older version) you are asked to sign in again so GitHub can grant the new permissions.

### Webhooks while developing locally
GitHub cannot reach `localhost`, so locally the app tells you the webhook is not connected yet. Either deploy (see [DEPLOY.md](DEPLOY.md)) or run `ngrok http 4000` and put the address it prints into `PUBLIC_URL` in `backend/.env`.

## Deploy
See [DEPLOY.md](DEPLOY.md) for free hosting on Render, one service, step by step.

## Pages and routes
Website pages: `/` (projects), `/p/:id` (one project), `/join/:code` (invite link).
Server routes: `/auth/*`, `/projects/*`, `/github/*`, `/webhooks/*`, `/health`.

## Roadmap
- [x] Week 1: project setup, schema, GitHub login
- [x] Week 2: projects, members, invite links
- [x] Week 3: required and verified repo, collaborators, automatic webhook, deployment
- [x] Week 4: store GitHub events and commits, backfill history, dashboard counts, per-member activity grid, live feed
- [x] Week 5: task board, `#number` linking, automatic card moves
- [x] Week 6: "needs pull" banner, shared live connection
- [ ] Week 7: testing with your group and polish


## Updating to Week 4

1. Copy the new files over your old folder (keep your `.env` files).
2. In `backend/` run `npm run db:init` (adds the new tables), then `npm start`.
3. Open a project and press **Sync from GitHub** once to load the history (default branch, last 90 days).
4. If a webhook delivery failed (for example Render was asleep), open the webhook page on GitHub, go to Recent Deliveries and press **Redeliver**. It is safe, duplicates are ignored.


## Updating to Week 5

1. Copy the new files over your old folder (keep your `.env` files).
2. In `frontend/` run `npm install` (adds the drag-and-drop library).
3. In `backend/` run `npm run db:init`, then `npm start`.

How the board reacts to GitHub (write the task number, like `#3`):
- A commit mentioning `#3` links to the card and moves it from To do to In progress.
- A pull request with `#3` in its title or description puts the card In review (a draft PR only In progress).
- Merging that pull request moves it to Done. Closing it without merging moves it back to In progress.
- Cards only move forward on their own, and anything you drag by hand is left alone.


## Updating to Week 6

1. Copy the new files over your old folder (keep your `.env` files).
2. In `backend/` run `npm run db:init`, then `npm start`. Nothing new to install.
3. Open each project once. The banner starts counting from that moment, so old history is not announced.

How the banner works: it appears when a teammate pushes to the default branch after the last time you pressed
**I have pulled**. Your own pushes never count, and pushes to other branches do not. Each person has their
own marker. A "Pull needed" tag also shows next to the project in the project list.


## New look (after Week 6)

The app now has a left sidebar. Inside a project the pages are:
`/p/1` Overview (activity and the feed), `/p/1/board`, `/p/1/team` (members, collaborators, invite link) and
`/p/1/settings` (owner only: name, repository, webhook, delete).

To update: copy the files over your old folder, then in `frontend/` run `npm install` (three font packages are
new; the fonts are bundled, so nothing is loaded from the internet). Nothing changes in `backend/`.

## New in this update: Discord, private repositories, overlap warnings

**Update steps**
1. Copy the new files over your `taskboard` folder. Keep your own `.env` files (the zip has none).
2. In `backend`, run `npm run db:init` once. It adds the new columns and tables and does not touch your data.
3. Restart the backend and rebuild the website (`npm run build` in `frontend`) if you run the built version.

**Discord notifications** (project Settings, owner only)
Make a webhook in Discord (channel settings, Integrations, Webhooks), paste its URL in Settings, press "Send test message". You can switch pushes, pull requests, card moves and overlap warnings on and off. The URL is stored encrypted. Messages are sent only for new activity, never for history loaded from GitHub.

**Private repositories** (opt in)
GitHub only offers one all-or-nothing permission (`repo`) for private repositories, so Cairn asks for it only when you press "Allow private repositories". To join a private project, GitHub must confirm the person already has access to the repository.

**Overlapping work warning**
When two people change the same file on different unmerged branches, a banner appears for them, the Overview lists it, and Discord is told once. Limits: it only sees pushes that arrive through the webhook (not loaded history), ignores lock files and build folders, looks at the last 21 days, and does not yet cover "main changed a file your branch also edits".

**Git commands page:** a "Git commands" link in the left sidebar opens a searchable cheat sheet (clone, pull, branch, commit with `#3`, undo mistakes) with a Copy button on each command. No update steps needed beyond copying the files.

**Install on your phone:** after you deploy (it needs https), open Cairn in Chrome on Android and choose Install app, or in Safari on iPhone use Share, then Add to Home Screen. The Projects page shows these steps. The app saves only its own screens for fast opening; your projects and activity are never stored offline, so what you see is always live. Phone notifications are not included.

**New look (v2):** lighter and rounder, with a greeting and hero card on the home page, pill navigation, and a Light/Dark toggle in the sidebar (your choice is remembered; otherwise it follows your phone or computer). Only the website changed. Copy the files, then run `npm run build` in `frontend` if you use the built version.

**Logo and icons:** the jumping otter is in `frontend/public` (logo, favicon, phone icons). The service worker cache name was bumped, so phones that already installed Cairn get the new icon files after reopening; to refresh the home-screen icon itself, remove the app and install it again.

## New: see what changed, and the project files

- **See what changed:** under the "Time to pull" banner, and on every push in Recent activity, press "See what changed". You get the commit messages and the files changed with line counts (for example `+24 −3`). Tap a file to see the changed lines in green and red. Files that you are also editing on your own unmerged branch are marked "you edit this".
- **Since you last pulled:** the banner combines every push you have not pulled yet into one list.
- **Files page:** a new "Files" link in the sidebar shows the folders of the main branch. Files changed in the last 14 days are marked with who and when, and tapping the mark shows that push. There is a search box and an "Only recent changes" switch.

How it works: the file names come with each push for free. The line counts and changed lines are fetched from GitHub only when you open them (one request, kept in memory for a few minutes, never saved to the database). The folder list is also fetched from GitHub and kept for 30 seconds. Private repositories use the project owner's login, like the rest of the app.

Limits: pushes made before this update have no preview ("older than the changes preview"). GitHub leaves out the lines for pictures and very large changes, and changes of more than 300 files are cut off. If someone rewrites history (force push), GitHub may not be able to compare, and Cairn says so.

Update steps: copy the files over your folder and keep your `.env`. No database step is needed (the new information is saved inside existing columns). Run `npm run build` in `frontend` if you use the built version.

**Phone bottom bar:** on phones the top menu button is replaced by a bottom tab bar (Overview, Board, Files, Team and Menu inside a project; Projects, New, Commands and Menu elsewhere). A dot on the first tab means a pull is needed. Menu opens the side drawer with Settings, theme and log out.

**Guide page:** "How it works" in the sidebar (and "Guide" in the phone bar on the home screens) explains every part of the app in plain language, with a short troubleshooting list. The text lives in `frontend/src/pages/Guide.jsx` if you want to edit it.

## Update: Home page

Visitors who are not signed in now see a public home page at `/` (what Cairn does, screenshots, how it works, FAQ).
Any other address (an invite link, a project page) still goes straight to sign-in and returns you there afterwards.
Signed-in users still land on their projects. Files: `frontend/src/pages/Landing.jsx`, `frontend/src/landing.css`, `frontend/public/landing/*.webp`.

The home page sections fade in as you scroll, and the nav links scroll smoothly. Both switch off for visitors who have "reduce motion" turned on.
