import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire('/tmp/pw/')('playwright-core');
mkdirSync('/tmp/shots', { recursive: true });
const s = spawn('python3', ['-m', 'http.server', '8900', '-d', 'apps/site/public'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
const b = await chromium.launch({ channel: 'chrome' });
const S = { desktop: [1440, 900, 1], phone: [390, 844, 2], wide: [1920, 1080, 1], tablet: [820, 1180, 1], laptop: [1280, 700, 1] };
await Promise.all((process.env.MOCKS ?? 'a,b,c').split(',').flatMap((m) => Object.entries(S).flatMap(([n, [width, height, d]]) => (n === 'desktop' || n === 'phone' ? ['light', 'dark'] : ['light']).map(async (c) => {
  const x = await b.newContext({ viewport: { width, height }, deviceScaleFactor: d, colorScheme: c, isMobile: n === 'phone' });
  const p = await x.newPage();
  await p.goto(`http://127.0.0.1:8900/mock/${m}.html`);
  await p.addStyleTag({ content: `:root{${n === 'phone' || n === 'tablet' ? '--serif:"Noto Serif"!important;--sans:Roboto!important' : '--serif:"P052"!important;--sans:"Open Sans"!important'}}` });
  await p.waitForTimeout(600);
  await p.screenshot({ path: `/tmp/shots/mock-${m}-${n}-${c}.png`, fullPage: n === 'phone' });
  await x.close();
}))));
await b.close(); s.kill();
