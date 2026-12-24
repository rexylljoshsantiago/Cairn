-- Cairn: task board + GitHub sync: database schema (PostgreSQL)
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS users (
  id          SERIAL PRIMARY KEY,
  github_id   BIGINT UNIQUE NOT NULL,
  username    TEXT NOT NULL,
  avatar_url  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projects (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL,
  owner_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  repo_full_name  TEXT,                    -- e.g. "juan/capstone-app"
  webhook_secret  TEXT NOT NULL,           -- random string per project
  invite_code     TEXT UNIQUE NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id          INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role                TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  last_seen_event_id  INTEGER NOT NULL DEFAULT 0,   -- powers the "needs pull" banner
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id           SERIAL PRIMARY KEY,
  project_id   INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number       INTEGER NOT NULL,           -- per-project number used as #12
  title        TEXT NOT NULL,
  description  TEXT,
  status       TEXT NOT NULL DEFAULT 'todo'
               CHECK (status IN ('todo', 'in_progress', 'in_review', 'done')),
  assignee_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);

CREATE TABLE IF NOT EXISTS github_events (
  id               SERIAL PRIMARY KEY,
  project_id       INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type             TEXT NOT NULL
                   CHECK (type IN ('push', 'pr_opened', 'pr_merged', 'pr_closed')),
  actor_username   TEXT,
  branch           TEXT,
  title            TEXT,
  url              TEXT,
  commit_count     INTEGER NOT NULL DEFAULT 0,
  payload_summary  JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS task_links (
  task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  event_id  INTEGER NOT NULL REFERENCES github_events(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_tasks_project   ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_events_project  ON github_events(project_id, id);

-- ---------- Week 3: GitHub connection ----------
-- Added with ALTER so existing databases upgrade in place.
ALTER TABLE users    ADD COLUMN IF NOT EXISTS github_token_enc TEXT;          -- AES-256-GCM encrypted
ALTER TABLE users    ADD COLUMN IF NOT EXISTS github_scopes    TEXT;          -- e.g. "public_repo,read:user,write:repo_hook"
ALTER TABLE projects ADD COLUMN IF NOT EXISTS default_branch   TEXT;          -- e.g. "main"
ALTER TABLE projects ADD COLUMN IF NOT EXISTS webhook_id       BIGINT;        -- GitHub's id for the hook we created
ALTER TABLE projects ADD COLUMN IF NOT EXISTS webhook_last_delivery_at TIMESTAMPTZ;

-- ---------- Week 4: GitHub activity ----------
ALTER TABLE projects      ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;   -- last history pull from GitHub
ALTER TABLE github_events ADD COLUMN IF NOT EXISTS delivery_id TEXT;             -- GitHub's id for one webhook delivery

-- A re-sent delivery (GitHub's "Redeliver" button) must not create a second feed entry.
CREATE UNIQUE INDEX IF NOT EXISTS idx_events_delivery
  ON github_events (project_id, delivery_id) WHERE delivery_id IS NOT NULL;

-- One row per commit. The same commit can arrive in several pushes (branches, merges),
-- so (project_id, sha) is unique.
CREATE TABLE IF NOT EXISTS commits (
  id            SERIAL PRIMARY KEY,
  project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sha           TEXT NOT NULL,
  author_login  TEXT,                 -- GitHub username when we could tell, otherwise NULL
  author_name   TEXT,
  author_email  TEXT,
  message       TEXT,
  url           TEXT,
  committed_at  TIMESTAMPTZ NOT NULL,
  branch        TEXT,
  UNIQUE (project_id, sha)
);
CREATE INDEX IF NOT EXISTS idx_commits_time ON commits (project_id, committed_at);

-- Current state of each pull request (the feed table above is the history of what happened).
CREATE TABLE IF NOT EXISTS pull_requests (
  project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number        INTEGER NOT NULL,
  title         TEXT,
  author_login  TEXT,
  state         TEXT NOT NULL CHECK (state IN ('open', 'closed', 'merged')),
  url           TEXT,
  branch        TEXT,
  created_at    TIMESTAMPTZ NOT NULL,
  merged_at     TIMESTAMPTZ,
  closed_at     TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (project_id, number)
);
CREATE INDEX IF NOT EXISTS idx_prs_created ON pull_requests (project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_prs_merged  ON pull_requests (project_id, merged_at);

-- ---------- Week 5: task board ----------
ALTER TABLE projects ADD COLUMN IF NOT EXISTS next_task_number INTEGER NOT NULL DEFAULT 1;  -- the next #number to hand out
ALTER TABLE tasks    ADD COLUMN IF NOT EXISTS created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tasks    ADD COLUMN IF NOT EXISTS updated_at  TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE tasks    ADD COLUMN IF NOT EXISTS auto_note   TEXT;   -- e.g. "Moved to In review because pull request #4 was opened"

-- Commits and pull requests that mention a task as #number. "ref" is the commit sha or the PR number.
CREATE TABLE IF NOT EXISTS task_refs (
  task_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('commit', 'pr')),
  ref         TEXT NOT NULL,
  PRIMARY KEY (task_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_task_refs_project ON task_refs (project_id);

-- ---------- Week 6: "needs pull" ----------
-- last_seen_event_id (created in Week 1 as NOT NULL DEFAULT 0) becomes "the newest feed entry this
-- person has already dealt with". NULL means "not looked yet": the first visit starts from now,
-- so old history is not announced as new. The block below runs once, when the column is still NOT NULL.
DO $$
BEGIN
  IF (SELECT is_nullable FROM information_schema.columns
       WHERE table_name = 'project_members' AND column_name = 'last_seen_event_id') = 'NO' THEN
    ALTER TABLE project_members ALTER COLUMN last_seen_event_id DROP NOT NULL;
    ALTER TABLE project_members ALTER COLUMN last_seen_event_id DROP DEFAULT;
    UPDATE project_members SET last_seen_event_id = NULL;
  END IF;
END $$;

-- ---------- Week 7: private repositories, Discord, conflict warning ----------
ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS discord_webhook_enc TEXT;           -- encrypted: the URL is a password
ALTER TABLE projects ADD COLUMN IF NOT EXISTS discord_events JSONB NOT NULL
  DEFAULT '{"pushes":true,"prs":true,"tasks":true,"conflicts":true}';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS discord_last_error TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS discord_last_sent_at TIMESTAMPTZ;

-- Which files each person changed on a branch that has not been merged yet.
CREATE TABLE IF NOT EXISTS file_touches (
  id           SERIAL PRIMARY KEY,
  project_id   INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path         TEXT NOT NULL,
  branch       TEXT NOT NULL,
  author_login TEXT NOT NULL,
  sha          TEXT NOT NULL,
  touched_at   TIMESTAMPTZ NOT NULL,
  closed_at    TIMESTAMPTZ,                 -- set when the branch is merged or deleted
  UNIQUE (project_id, sha, path)
);
CREATE INDEX IF NOT EXISTS idx_file_touches_open ON file_touches (project_id, path) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_file_touches_branch ON file_touches (project_id, branch) WHERE closed_at IS NULL;

-- Remembers which overlaps were already announced, so Discord hears about each only once.
CREATE TABLE IF NOT EXISTS conflict_alerts (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path       TEXT NOT NULL,
  branch_a   TEXT NOT NULL,
  branch_b   TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, path, branch_a, branch_b)
);
