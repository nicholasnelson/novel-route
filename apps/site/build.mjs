// Builds the browser scripts in web/ into public/, and copies Mapbox GL JS (from npm, pinned in
// package.json) into public/vendor/, so every script the site runs is served from novelroute.app.
// Wrangler runs this before `wrangler dev` and `wrangler deploy` (wrangler.jsonc "build"); the
// output is gitignored. `node build.mjs` runs it by hand.
import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// One file per page script, each loaded by its page with a plain <script src>. Same names and
// paths as before the build step, so the pages didn't change.
await build({
  entryPoints: ['map', 'stats', 'spin', 'testing'].map((name) => join(here, 'web', `${name}.ts`)),
  outdir: join(here, 'public'),
  bundle: true,
  format: 'iife',
  // Browsers from about 2019 on. Mapbox GL JS needs newer ones anyway, but the other pages don't.
  target: ['es2019'],
  minify: true,
  sourcemap: 'linked',
  legalComments: 'none',
  logLevel: 'warning',
});

// Mapbox GL JS stays a file of its own, so a change to map.ts doesn't make visitors download it again.
const vendor = join(here, 'public', 'vendor');
await mkdir(vendor, { recursive: true });
for (const file of ['mapbox-gl.js', 'mapbox-gl.css']) {
  await copyFile(require.resolve(`mapbox-gl/dist/${file}`), join(vendor, file));
}
