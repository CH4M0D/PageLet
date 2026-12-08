-- Visitor statistics: counts per day, nothing per visitor.
--
-- `kind` says what is counted and `key` which one, e.g. ('page', '/guides/intro')
-- or ('country', 'DE'). Totals use the key ''. Days are in the site's time zone.
CREATE TABLE stats_daily (
  day   TEXT    NOT NULL,
  kind  TEXT    NOT NULL,
  key   TEXT    NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, key)
) WITHOUT ROWID;

CREATE INDEX stats_daily_kind ON stats_daily (kind, day);

-- Today's visitors, as hashes made with a key that changes every day, so a
-- visitor is counted once a day. Rows from earlier days are deleted.
CREATE TABLE stats_visitors (
  day  TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (day, hash)
) WITHOUT ROWID;
