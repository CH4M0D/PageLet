-- A page's feature image: shown on its card in lists, and when the page is
-- shared. Like the title and description, the draft has its own and readers
-- see the published one. Each holds an uploaded file's name (see media).
ALTER TABLE pages ADD COLUMN feature_image TEXT;
ALTER TABLE pages ADD COLUMN published_feature_image TEXT;