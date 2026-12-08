-- Browsers ask for /favicon.ico (and Apple devices for apple-touch-icon.png)
-- by themselves. Before 0.1.0-rc.6 those were counted as broken links, and
-- admin pages could be named as where a broken link was found. Forget them.
DELETE FROM stats_daily
WHERE kind = 'missing'
  AND (key = '/favicon.ico' OR key LIKE '/apple-touch-icon%');

DELETE FROM stats_daily
WHERE kind = 'missing-from'
  AND (key LIKE '/favicon.ico' || char(10) || '%'
    OR key LIKE '/apple-touch-icon%'
    OR key LIKE '%' || char(10) || '/admin%'
    OR key LIKE '%' || char(10) || '/setup%');