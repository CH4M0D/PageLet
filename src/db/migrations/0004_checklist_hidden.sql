-- Whether this person closed the "Getting started" list on their dashboard.
-- Each person decides for themselves; it can be shown again.
ALTER TABLE users ADD COLUMN checklist_hidden INTEGER NOT NULL DEFAULT 0 CHECK (checklist_hidden IN (0, 1));
