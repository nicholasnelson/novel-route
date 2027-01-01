// Points the test build at the stand-in server only: no real API, Sentry or Mapbox style.
import { readFileSync, writeFileSync } from 'node:fs';
const edit = (file, pairs) => {
  let s = readFileSync(file, 'utf8');
  for (const [a, b] of pairs) {
    const n = s.replace(a, () => b);
    if (n === s) throw new Error(`${file}: no match for ${a}`);
    s = n;
  }
  writeFileSync(file, s);
};
const app = 'apps/mobile/app.json';
const json = JSON.parse(readFileSync(app, 'utf8'));
json.expo.plugins.find((p) => p[0] === 'expo-build-properties')[1].android.usesCleartextTraffic = true;
if (process.argv[2] === 'before') json.expo.plugins = json.expo.plugins.filter((p) => p !== './plugins/withR8Optimisation');
writeFileSync(app, JSON.stringify(json, null, 2));
edit('apps/mobile/src/monitoring/sentry.ts', [[/'https:\/\/[^']*ingest[^']*'/, "'http://abcdef0123456789abcdef0123456789@10.0.2.2:8787/1'"]]);
edit('apps/mobile/src/map/LibraryMap.tsx', [
  ['styleURL={MAP_STYLE}', 'styleJSON={TEST_STYLE}'],
  [/<StyleImport id="basemap"[^\n]*\/>/, ''],
  ["const FOLLOW_ZOOM", `const TEST_STYLE = JSON.stringify({ version: 8, glyphs: 'http://10.0.2.2:8787/glyphs/{fontstack}/{range}.pbf', sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe8df' } }] });\nconst FOLLOW_ZOOM`],
]);
