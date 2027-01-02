// Serves main's site and this branch's with `wrangler dev`, and pictures both as if at
// https://novelroute.app (so the live page's public map token works). No usage statistics are sent.
import { createRequire } from 'node:module';
import { execSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire('/tmp/pw/');
const { chromium } = require('playwright-core');
const OUT = '/tmp/shots';
mkdirSync(OUT, { recursive: true });
const live = await (await fetch('https://novelroute.app/map')).text();
const token = live.match(/name="mapbox-token" content="([^"]*)"/)?.[1] ?? '';
console.log('token found:', token.length > 0);
const log = [];
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const SIZES = { wide: { width: 1920, height: 1080, dpr: 1 }, laptop: { width: 1100, height: 700, dpr: 1 }, short: { width: 1366, height: 560, dpr: 1 }, low: { width: 844, height: 390, dpr: 1 }, phone: { width: 390, height: 844, dpr: 2 }, small: { width: 340, height: 640, dpr: 2 }, tablet: { width: 820, height: 1180, dpr: 1 }, desktop: { width: 1440, height: 900, dpr: 1 } };

async function run(label, ref, port, pages) {
  if (ref) execSync(`git checkout -q ${ref} -- apps/site packages/shared && git clean -fdq apps/site/public`, { stdio: 'inherit' });
  execSync(`sed -i 's/^export const CONTENT/const CONTENT/' apps/site/src/index.ts`);
  writeFileSync('apps/site/.dev.vars', `MAPBOX_TOKEN=${token}\n`);
  const server = spawn('npx', ['wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(port)], { cwd: 'apps/site', detached: true, stdio: 'inherit' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(base + '/')).ok) break; } catch (e) { if (i % 10 === 9) console.log(String(e), String(e.cause)); }
    if (i > 40) throw new Error('no server');
    await new Promise((r) => setTimeout(r, 1000));
  }
  for (const path of ['/app', '/app/', '/app.html', '/testing', '/map', '/privacy', '/nope']) {
    const r = await fetch(base + path, { redirect: 'manual' });
    log.push(`${label} ${path} ${r.status} ${r.headers.get('location') ?? ''}`);
  }
  for (const [name, path, sizes, schemes, opts = {}] of pages) for (const size of sizes) for (const scheme of schemes) {
    const { width, height, dpr } = SIZES[size];
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, colorScheme: scheme, reducedMotion: opts.motion ? 'no-preference' : 'reduce', isMobile: ['phone', 'small', 'tablet', 'low'].includes(size), hasTouch: ['phone', 'small', 'tablet', 'low'].includes(size) });
    await ctx.route(/novelroute\.app\/v1\/events|cloudflareinsights/, (r) => r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }));
    await ctx.route('https://novelroute.app/**', async (route) => {
      const u = new URL(route.request().url());
      const r = await fetch(base + u.pathname + u.search, { redirect: 'manual' });
      const headers = Object.fromEntries(r.headers); delete headers['content-encoding']; delete headers['content-length'];
      await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
    });
    await ctx.route('https://play.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'play' }));
    const page = await ctx.newPage();
    const tag = `${label}-${name}-${size}-${scheme}`;
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(`${tag} console ${m.type()}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => log.push(`${tag} pageerror: ${e.message}`));
    page.on('request', (r) => { if (/v1\/events/.test(r.url())) log.push(`${tag} stats: ${r.postData()}`); });
    await page.goto('https://novelroute.app' + path, { waitUntil: 'load' });
    // The fonts a phone (Android) and a computer (Windows) would use, or their nearest free match.
    const fonts = !['phone', 'small', 'tablet', 'low'].includes(size) ? '--serif:"P052"!important;--sans:"Open Sans"!important' : '--serif:"Noto Serif"!important;--sans:Roboto!important';
    await page.addStyleTag({ content: `:root{${fonts}}` });
    if (opts.map) await page.waitForTimeout(15000); else await page.waitForTimeout(opts.motion ? 1500 : 500);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) log.push(`${tag} OVERFLOWS by ${over}px`);
    await page.screenshot({ path: `${OUT}/${tag}.png`, fullPage: !!opts.full });
    if (opts.motion) { for (let i = 0; i < 4; i++) { await page.waitForTimeout(350); await page.screenshot({ path: `${OUT}/${tag}-m${i}.png` }); } await page.waitForTimeout(8000); await page.screenshot({ path: `${OUT}/${tag}-end.png` }); }
    if (opts.click) {
      await page.click('a[href*="play.google.com"]', { modifiers: ['Control'] });
      await page.waitForTimeout(2500);
      await page.click('a[href*="play.google.com"]');
      await page.waitForTimeout(1500);
      log.push(`${tag} after tap: ${page.url()}`);
    }
    await ctx.close();
  }

}
const all = ['light', 'dark'];
async function measure(port) {
  const page = await browser.newPage();
  for (const font of ['P052', 'Noto Serif', 'Gelasio', 'Liberation Serif']) for (const w of [320, 360, 390, 430, 768, 961, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.addStyleTag({ content: `:root{--serif:"${font}"!important}` });
    log.push(`measure ${font} ${w}: ` + await page.evaluate(() => {
      const h = document.querySelector('h1'), col = h.parentElement.getBoundingClientRect().width, fs = parseFloat(getComputedStyle(h).fontSize);
      const t = document.querySelector('.spin-text'); t.textContent = 'adventure.';
      const ws = [...h.querySelectorAll('.line')].map((l) => { const r = document.createRange(); r.selectNodeContents(l); return r.getBoundingClientRect().width; });
      return `col ${col.toFixed(0)} font ${fs.toFixed(1)} lines ${ws.map((x) => x.toFixed(0) + ' (' + (x / fs).toFixed(2) + 'em)').join(', ')}`;
    }));
  }
  await page.close();
}
const V = '/map#view=14/-34.884/138.597';
await run('after', null, 8801, [
  ['home', '/', ['phone', 'desktop'], all],
  ['home', '/', ['small', 'tablet', 'wide', 'laptop', 'short', 'low'], ['light'], { full: true }],
  ['homemotion', '/', ['desktop'], ['light'], { motion: true, click: true }],
  ['map', V, ['phone', 'desktop'], ['light'], { map: true }],
  ['404', '/nope', ['phone'], ['dark']],
]);
{ // tapping the map, and the headline's link order for keyboards
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const [x, y, what] of [[1250, 300, 'map'], [500, 800, 'blank paper'], [1250, 20, 'top right']]) {
    await page.goto('http://127.0.0.1:8801/');
    log.push(`click ${what}: ` + await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return (e.closest('a')?.getAttribute('href') ?? 'no link') + ' <' + e.tagName + ' ' + e.className + '>'; }, [x, y]));
  }
  log.push('tab order: ' + await page.evaluate(() => [...document.querySelectorAll('a')].filter((a) => a.tabIndex >= 0).map((a) => a.textContent.trim() || a.querySelector('img')?.alt).join(' | ')));
  await page.close();
}
await browser.close();
writeFileSync(`${OUT}/log.txt`, log.join('\n'));
console.log(log.join('\n'));
process.exit(0);
