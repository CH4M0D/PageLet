/**
 * Bundles browser code and CSS into dist/assets/ with content-hashed names,
 * and writes manifest.json mapping logical names to built files
 * (e.g. "admin.css" → "admin-3F2A9C1B.css"). The server reads the manifest
 * through src/shared/assets.ts.
 *
 *   tsx scripts/build-client.ts           one production build
 *   tsx scripts/build-client.ts --watch   rebuild on change (used by npm run dev)
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

const OUT_DIR = 'dist/assets';
const watch = process.argv.includes('--watch');

/** Logical name → source file. Add an entry here for each new page script. */
const ENTRIES: Record<string, string> = {
  'admin.js': 'client/admin/main.ts',
  'admin.css': 'client/styles/admin.css',
  'public.css': 'client/styles/public.css',
  'public.js': 'client/public/main.ts',
  // Loaded as a classic script in <head>; it has no imports, so it stays one file.
  'theme-init.js': 'client/public/theme-init.ts',
  'page-tree.js': 'client/admin/page-tree.ts',
  'media.js': 'client/admin/media.ts',
  'editor.js': 'client/editor/main.ts',
  'password-meter.js': 'client/shared/password-meter.ts',
  'setup-look.js': 'client/setup/look.ts',
  'appearance.js': 'client/admin/appearance.ts',
  // One stylesheet per font pairing (Appearance); pages link only the chosen one.
  'fonts-hyperlegible.css': 'client/styles/fonts/hyperlegible.css',
  'fonts-plex.css': 'client/styles/fonts/plex.css',
  'fonts-classic.css': 'client/styles/fonts/classic.css',
  'fonts-system.css': 'client/styles/fonts/system.css',
};

function writeManifest(result: esbuild.BuildResult): void {
  const outputs = result.metafile?.outputs ?? {};
  const manifest: Record<string, string> = {};
  for (const [file, output] of Object.entries(outputs)) {
    if (!output.entryPoint) continue;
    const logical = Object.entries(ENTRIES).find(
      ([, source]) => path.normalize(source) === path.normalize(output.entryPoint ?? ''),
    )?.[0];
    if (logical) manifest[logical] = path.relative(OUT_DIR, file).replaceAll('\\', '/');
  }
  writeFileSync(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

const options: esbuild.BuildOptions = {
  entryPoints: Object.values(ENTRIES),
  outdir: OUT_DIR,
  entryNames: '[name]-[hash]',
  // Code loaded with import() becomes its own file, fetched only when needed.
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  // Font files referenced from the pairing stylesheets.
  assetNames: 'fonts/[name]-[hash]',
  loader: { '.woff2': 'file' },
  bundle: true,
  format: 'esm',
  target: ['es2022', 'chrome111', 'firefox113', 'safari16'],
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  metafile: true,
  legalComments: 'none',
  logLevel: 'info',
  plugins: [
    {
      name: 'manifest',
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length === 0) writeManifest(result);
        });
      },
    },
  ],
};

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

if (watch) {
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
}
