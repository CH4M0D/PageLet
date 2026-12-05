/**
 * Maps a logical asset name ("admin.css") to its built, content-hashed file
 * ("/assets/admin-3F2A9C1B.css"), using the manifest that
 * scripts/build-client.ts writes. Hashed names let browsers cache assets
 * forever: a new build has new names.
 *
 * In development the manifest is re-read on every call, because the client
 * watcher rewrites it after each change.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export type AssetResolver = (name: string) => string;

export function createAssetResolver(assetsDir: string, cache: boolean): AssetResolver {
  let manifest: Record<string, string> | undefined;

  const load = (): Record<string, string> => {
    if (cache && manifest) return manifest;
    try {
      manifest = JSON.parse(readFileSync(path.join(assetsDir, 'manifest.json'), 'utf8')) as Record<
        string,
        string
      >;
    } catch {
      // Not built yet (e.g. in unit tests): fall back to unhashed names.
      manifest = {};
    }
    return manifest;
  };

  return (name) => `/assets/${load()[name] ?? name}`;
}
