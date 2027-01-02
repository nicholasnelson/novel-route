// Looks at the live site in Chrome (with WebGL, for the map). Sends no usage statistics.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire('/tmp/pw/')('playwright-core');
mkdirSync('/tmp/shots', { recursive: true });
const log = [];
const O = 'https://novelroute.app';
for (const p of ['/', '/map', '/app', '/app.html', '/testing', '/privacy', '/nope', '/sitemap.xml', '/images/google-play-badge.svg']) {
  const r = await fetch(O + p, { redirect: 'manual' }); log.push(`${p} ${r.status} ${r.headers.get('location') ?? ''} ${r.headers.get('content-type') ?? ''}`);
}
for (const p of ['/v1/config', '/v1/snapshot']) { const r = await fetch('https://api.novelroute.app' + p); const t = await r.text(); log.push(`api ${p} ${r.status} ${t.length} chars`); }
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
await Promise.all([['home', '/', 1440, 900], ['home', '/', 390, 844], ['map', '/map#view=14/-34.884/138.597', 1440, 900], ['map', '/map#view=14/-34.884/138.597', 390, 844]].map(async ([n, path, width, height]) => {
  const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: width < 500 ? 2 : 1, isMobile: width < 500 });
  await c.route(/\/v1\/events|cloudflareinsights/, (r) => r.abort());
  const p = await c.newPage();
  p.on('pageerror', (e) => log.push(`${n} ${width} pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/ERR_FAILED/.test(m.text()) && log.push(`${n} ${width} ${m.text().slice(0, 200)}`));
  await p.goto(O + path); await p.waitForTimeout(n === 'map' ? 14000 : 9000);
  await p.screenshot({ path: `/tmp/shots/live-${n}-${width}.png` });
  log.push(`${n} ${width}: badge -> ${await p.getAttribute('.play-badge', 'href')}; images broken: ${await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).length)}; overflow ${await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)}`);
  if (n === 'map') log.push(`map ${width}: ${await p.locator('#nearest li').count()} in the list; status "${await p.textContent('#status')}"`);
  await c.close();
}));
await b.close();
writeFileSync('/tmp/shots/log.txt', log.join('\n'));
