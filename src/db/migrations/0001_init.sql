-- Initial schema. See PLAN.md section 3 for why each table looks the way it does.
-- All timestamps are integer milliseconds since the Unix epoch (UTC).
-- STRICT tables make SQLite reject values of the wrong type.

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'editor')),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  last_login_at INTEGER
) STRICT;

CREATE TABLE sessions (
  id           INTEGER PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  csrf_token   TEXT NOT NULL,
  expires_at   INTEGER NOT NULL,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  ip           TEXT,
  user_agent   TEXT
) STRICT;
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expires ON sessions (expires_at);

-- Keyed by normalised email (not user id) so lockouts behave the same for
-- addresses that don't exist, and can't be used to discover accounts.
CREATE TABLE login_attempts (
  key               TEXT PRIMARY KEY,
  failures          INTEGER NOT NULL DEFAULT 0,
  window_started_at INTEGER NOT NULL,
  locked_until      INTEGER
) STRICT;

CREATE TABLE invites (
  id         INTEGER PRIMARY KEY,
  email      TEXT COLLATE NOCASE, -- NULL for a copyable invite link
  role       TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'editor')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  used_at    INTEGER
) STRICT;

CREATE TABLE password_resets (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  used_at    INTEGER
) STRICT;

CREATE TABLE spaces (
  id          INTEGER PRIMARY KEY,
  title       TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  icon        TEXT,
  position    INTEGER NOT NULL DEFAULT 0,
  visibility  TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
) STRICT;

-- The editor writes title/description/draft_json. Publishing copies them into
-- the published_* columns, which are the only ones readers ever see.
CREATE TABLE pages (
  id                    INTEGER PRIMARY KEY,
  space_id              INTEGER NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
  parent_id             INTEGER REFERENCES pages (id) ON DELETE CASCADE,
  slug                  TEXT NOT NULL,
  position              INTEGER NOT NULL DEFAULT 0,
  title                 TEXT NOT NULL,
  description           TEXT NOT NULL DEFAULT '',
  draft_json            TEXT NOT NULL DEFAULT '{"type":"doc","content":[]}',
  draft_updated_at      INTEGER NOT NULL,
  status                TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  publish_at            INTEGER,
  published_title       TEXT,
  published_description TEXT,
  published_json        TEXT,
  published_html        TEXT,
  toc_json              TEXT,
  plain_text            TEXT,
  reading_minutes       INTEGER,
  created_by            INTEGER REFERENCES users (id) ON DELETE SET NULL,
  updated_by            INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL,
  published_at          INTEGER,
  CHECK (parent_id IS NULL OR parent_id <> id)
) STRICT;
-- UNIQUE (space_id, parent_id, slug) would allow duplicate top-level slugs,
-- because SQLite treats NULLs as distinct. IFNULL makes top level a real group.
CREATE UNIQUE INDEX pages_slug_unique ON pages (space_id, IFNULL(parent_id, 0), slug);
CREATE INDEX pages_tree ON pages (space_id, parent_id, position);
CREATE INDEX pages_visibility ON pages (status, publish_at);

CREATE TABLE page_revisions (
  id           INTEGER PRIMARY KEY,
  page_id      INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  content_json TEXT NOT NULL,
  created_by   INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX page_revisions_page ON page_revisions (page_id, created_at DESC);

CREATE TABLE tags (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE page_tags (
  page_id INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (page_id, tag_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX page_tags_tag ON page_tags (tag_id);

CREATE TABLE media (
  id            INTEGER PRIMARY KEY,
  filename      TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime          TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  size          INTEGER NOT NULL,
  width         INTEGER NOT NULL,
  height        INTEGER NOT NULL,
  alt           TEXT NOT NULL DEFAULT '',
  uploaded_by   INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL
) STRICT;

-- Which pages use which images, rebuilt on every save, so "this image is in
-- use" warnings don't need to scan every page.
CREATE TABLE page_media (
  page_id  INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  media_id INTEGER NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  PRIMARY KEY (page_id, media_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX page_media_media ON page_media (media_id);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL, -- JSON
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE backups (
  id         INTEGER PRIMARY KEY,
  filename   TEXT NOT NULL UNIQUE,
  size       INTEGER NOT NULL DEFAULT 0,
  kind       TEXT NOT NULL CHECK (kind IN ('auto', 'manual', 'pre-migration', 'pre-update', 'pre-restore')),
  status     TEXT NOT NULL CHECK (status IN ('ok', 'failed')),
  error      TEXT,
  created_at INTEGER NOT NULL
) STRICT;

-- Old URLs of pages whose slug or parent changed, answered with a 301.
CREATE TABLE redirects (
  id         INTEGER PRIMARY KEY,
  from_path  TEXT NOT NULL UNIQUE,
  page_id    INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
) STRICT;

-- Full-text search over published content only. External-content table: the
-- text lives in `pages`; FTS stores just the index. The triggers must use the
-- same IFNULL expressions on insert and delete, or the index drifts.
CREATE VIRTUAL TABLE pages_fts USING fts5 (
  published_title,
  published_description,
  plain_text,
  content = 'pages',
  content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER pages_fts_insert AFTER INSERT ON pages BEGIN
  INSERT INTO pages_fts (rowid, published_title, published_description, plain_text)
  VALUES (new.id, IFNULL(new.published_title, ''), IFNULL(new.published_description, ''), IFNULL(new.plain_text, ''));
END;

CREATE TRIGGER pages_fts_delete AFTER DELETE ON pages BEGIN
  INSERT INTO pages_fts (pages_fts, rowid, published_title, published_description, plain_text)
  VALUES ('delete', old.id, IFNULL(old.published_title, ''), IFNULL(old.published_description, ''), IFNULL(old.plain_text, ''));
END;

CREATE TRIGGER pages_fts_update AFTER UPDATE OF published_title, published_description, plain_text ON pages BEGIN
  INSERT INTO pages_fts (pages_fts, rowid, published_title, published_description, plain_text)
  VALUES ('delete', old.id, IFNULL(old.published_title, ''), IFNULL(old.published_description, ''), IFNULL(old.plain_text, ''));
  INSERT INTO pages_fts (rowid, published_title, published_description, plain_text)
  VALUES (new.id, IFNULL(new.published_title, ''), IFNULL(new.published_description, ''), IFNULL(new.plain_text, ''));
END;
