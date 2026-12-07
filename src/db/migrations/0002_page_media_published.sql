-- Whether a page uses an image in its published version (1) or only in its
-- draft (0). Visitors who aren't signed in may only open images that a page
-- they can see uses in its published version.
ALTER TABLE page_media ADD COLUMN published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1));

-- Existing rows: media file names are 24 hex characters, so they can't
-- contain LIKE wildcards.
UPDATE page_media SET published = 1
WHERE EXISTS (
  SELECT 1 FROM pages p JOIN media m ON m.id = page_media.media_id
  WHERE p.id = page_media.page_id
    AND p.published_json LIKE '%"/media/' || m.filename || '"%'
);

CREATE INDEX page_media_published ON page_media (media_id, published);
