/**
 * Country of an IP address, from the DB-IP Lite database bundled with the
 * image (see scripts/fetch-geoip.mjs). Looked up on this server: no address
 * is sent anywhere. The file is read on first use, so a site with
 * statistics switched off never loads it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { Reader, type CountryResponse } from 'mmdb-lib';

/** Two-letter country code, or undefined when unknown (local network, no database). */
export type CountryLookup = (ip: string) => string | undefined;

export function createCountryLookup(file: string, warn: (message: string) => void): CountryLookup {
  let reader: Reader<CountryResponse> | null | undefined;

  const open = (): Reader<CountryResponse> | null => {
    if (reader !== undefined) return reader;
    reader = null;
    if (!existsSync(file)) {
      warn(`No country database at ${file}: visitor countries will show as unknown.`);
      return reader;
    }
    try {
      reader = new Reader<CountryResponse>(readFileSync(file));
    } catch (error) {
      warn(`The country database can't be read: ${error instanceof Error ? error.message : ''}`);
    }
    return reader;
  };

  return (ip) => {
    // "::ffff:1.2.3.4" is an IPv4 address seen through an IPv6 socket.
    const address = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
    if (!isIP(address)) return undefined;
    try {
      const code = open()?.get(address)?.country?.iso_code;
      return code && /^[A-Z]{2}$/.test(code) ? code : undefined;
    } catch {
      return undefined;
    }
  };
}
