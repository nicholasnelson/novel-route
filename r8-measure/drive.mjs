import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const PKG = 'app.novelroute';
const apk = process.argv[2];
mkdirSync('shots', { recursive: true });
const adb = (...a) => { const r = spawnSync('adb', a, { encoding: 'buffer', maxBuffer: 1 << 28, timeout: 120000 }); return r.stdout; };
const sh = (c) => adb('shell', c).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, asked = 0;
const t0 = Date.now();
function diagnose() {
  console.log('--- events\n' + [...new Set(sh('timeout 6 uiautomator events 2>&1 | cut -c1-420').split('\n').map((l) => l.replace(/EventTime: \d+;|^\S+ \S+ /g, '')))].slice(0, 12).join('\n'));
  console.log('--- top\n' + sh('top -b -n 1 -m 6 | tail -7'));
  console.log('--- anr ' + sh(`dumpsys activity processes | grep -i "notResponding=true\\|ANR" | head -5`));
  console.log('--- focus ' + sh('dumpsys window | grep mCurrentFocus'));
}
function nodes() {
  for (let i = 0; i < 2; i++) {
    const said = sh('rm -f /sdcard/w.xml; uiautomator dump /sdcard/w.xml 2>&1');
    if (!/dumped to/.test(said)) { console.log(`   dump failed: ${said.slice(0, 160)}`); if (!asked++) diagnose(); }
    const x = sh('cat /sdcard/w.xml 2>/dev/null');
    if (x.includes('<hierarchy')) return [...x.matchAll(/<node [^>]*>/g)].map(([t]) => {
      const g = (k) => (t.match(new RegExp(` ${k}="([^"]*)"`)) ?? [])[1] ?? '';
      const [x1, y1, x2, y2] = (g('bounds').match(/\d+/g) ?? []).map(Number);
      return { text: g('text') || g('content-desc'), pkg: g('package'), x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    }).filter((e) => e.text);
  }
  return [];
}
async function look(name) {
  const file = `shots/${String(++n).padStart(2, '0')}-${name}.png`;
  writeFileSync(file, adb('exec-out', 'screencap', '-p'));
  if (Date.now() - t0 > 9 * 60e3) { console.log('OUT OF TIME'); process.exit(3); }
  const colours = spawnSync('bash', ['-c', `convert ${file} -crop 100%x55%+0+12% +repage -resize 25% -depth 8 -colors 10 -format %c histogram:info: | sort -rn | awk '{print $1,$3}' | head -10 | tr '\\n' ' '`]).stdout.toString();
  const pid = sh(`pidof ${PKG}`);
  const fatal = adb('logcat', '-d', '-b', 'crash').toString().split('\n').filter((l) => l.includes('FATAL')).length;
  console.log(`\n== ${name} | pid ${pid || 'NONE'} | fatal ${fatal} | ${nodes().map((e) => e.text).join(' ¦ ').slice(0, 900)}\n   ${Math.round((Date.now() - t0) / 1000)}s colours ${colours}`);
}
async function tap(re, wait = 2500) {
  for (let i = 0; i < 3; i++) {
    const e = nodes().find((e) => re.test(e.text));
    if (e) { sh(`input tap ${e.x} ${e.y}`); await sleep(wait); console.log(`   tap ${re}: ${e.text}`); return true; }
    await sleep(1500);
  }
  console.log(`   NOT FOUND ${re}`);
  return false;
}
const start = async (wait = 15000) => { sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`); await sleep(wait); };
const dismissHints = async () => { for (let i = 0; i < 6; i++) { const e = nodes().find((e) => /^(OK|Not now|Got it|Dismiss hint)$/.test(e.text)); if (!e) break; console.log('   hint:', e.text); sh(`input tap ${e.x} ${e.y}`); await sleep(1500); } };
const back = async () => { sh('input keyevent 4'); await sleep(1500); };
const menu = async (re) => { await tap(/^Menu$/); return tap(re, 4000); };

sh('wm size 720x1440; wm density 320');
console.log(adb('install', '-r', apk).toString());
for (const s of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) sh(`settings put global ${s} 0`);
sh(`pm grant ${PKG} android.permission.ACCESS_FINE_LOCATION; pm grant ${PKG} android.permission.ACCESS_COARSE_LOCATION; pm grant ${PKG} android.permission.CAMERA`);
const fix = () => adb('emu', 'geo', 'fix', '138.6007', '-34.9285');
fix(); const t = setInterval(fix, 4000);
adb('logcat', '-c');
await start(30000); await look('first-start');
await dismissHints(); await look('hints-gone');
await tap(/^You're at Test library one/); await look('details');
await tap(/Add a past visit/); await look('date-picker');
await tap(/^OK$/i); await look('past-visit-added');
await tap(/^I visited/); await look('visited'); await tap(/^Close$/); await dismissHints();
await menu(/^Nearby libraries$/); await look('nearby');
await tap(/^Test library two/, 4000); await look('library-two-on-map');
await tap(/^I visited$/); await look('visit-two-from-far');
await tap(/^I visited$/i); await dismissHints(); await look('visit-two-done');
await tap(/^Centre on me$/);
await menu(/^Plan a walk$/); await look('planner');
await tap(/^Test library three/); await tap(/^Test library four/); await tap(/^Show route$/, 8000); await look('route');
await tap(/^Start walking$/, 4000); await look('walking');
sh(`am force-stop ${PKG}`); await start(); await look('restarted-mid-walk');
await tap(/^End walk$/); await tap(/^END WALK$/); await dismissHints();
await menu(/^My visits$/); await look('my-visits-after-restart'); await tap(/^Close$/);
await menu(/^Add a missing library$/); await look('add-missing');
await tap(/No, a different one/); await tap(/^Take photo$/, 6000); await look('camera');
await tap(/^(Shutter|Take photo)$/i, 5000) || (sh('input keyevent 27'), await sleep(5000)); await look('photo-taken');
await tap(/^Done$/i, 20000); await look('after-camera');
await tap(/^OK$/); if (!/novelroute/.test(sh('dumpsys activity activities | grep -m1 topResumedActivity'))) await back();
await menu(/^Share Novel Route$/); await look('share-sheet'); await back();
await menu(/^Send feedback$/); await look('feedback');
await tap(/^OK$/); if (!/novelroute/.test(sh('dumpsys activity activities | grep -m1 topResumedActivity'))) await back();
sh('cmd uimode night yes'); await sleep(4000); await look('dark');
sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1'); await sleep(4000); await look('landscape');
sh('settings put system user_rotation 0'); await sleep(2000);
sh(`am force-stop ${PKG}`); await start(); await look('third-start');
const realFatals = adb('logcat', '-d', '-b', 'crash').toString();
console.log('\n### crash log before the deliberate crash\n' + realFatals.slice(0, 6000));
const log = adb('logcat', '-d').toString().split('\n');
console.log('\n### warnings\n' + log.filter((l) => /ReactNativeJS|ClassNotFound|NoSuchMethod|NoSuchField|NoClassDef|UnsatisfiedLink|IllegalAccess|ExpoModules|Mapbox.*[EW] /.test(l)).slice(0, 80).join('\n').slice(0, 14000));
sh(`am crash ${PKG}`); await sleep(4000); await start(15000); await look('after-deliberate-crash');
clearInterval(t);
process.exit(/FATAL/.test(realFatals) ? 1 : 0);
