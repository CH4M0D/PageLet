/**
 * Downloads DB-IP's free "IP to Country Lite" database (CC BY 4.0,
 * https://db-ip.com) to geoip/dbip-country-lite.mmdb. The Statistics screen
 * uses it to show visitors' countries; nothing is asked of DB-IP at runtime.
 *
 *   node scripts/fetch-geoip.mjs
 *
 * Run by the Docker build, so each release carries a recent copy. A new file
 * is published each month; early in a month it may not be out yet, so the
 * previous month's is tried too.
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const DIR = new URL('../geoip/', import.meta.url);
const FILE = new URL('dbip-country-lite.mmdb', DIR);

function month(offset) {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - offset);
  return `${String(date.getUTCFullYear())}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function download(name) {
  const url = `https://download.db-ip.com/free/dbip-country-lite-${name}.mmdb.gz`;
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return gunzipSync(Buffer.from(await response.arrayBuffer()));
}

const errors = [];
for (const offset of [0, 1]) {
  const name = month(offset);
  try {
    const data = await download(name);
    // A database file ends with its metadata marker; anything else is not one.
    if (!data.includes(Buffer.from('\xab\xcd\xefMaxMind.com', 'latin1'))) {
      throw new Error(`dbip-country-lite-${name}: not a database file`);
    }
    mkdirSync(DIR, { recursive: true });
    const temporary = new URL('dbip-country-lite.mmdb.tmp', DIR);
    writeFileSync(temporary, data);
    renameSync(temporary, FILE);
    console.warn(`Country database ${name} saved (${(data.length / 1e6).toFixed(1)} MB)`);
    process.exit(0);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
}
console.error(`Couldn't download the country database:\n  ${errors.join('\n  ')}`);
process.exit(1);
