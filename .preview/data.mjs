// Street library positions (our own API) around each city's densest spot, and OpenStreetMap's streets there.
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('/tmp/shots', { recursive: true });
const snap = await (await fetch('https://api.novelroute.app/v1/snapshot')).json();
const libs = snap.libraries.filter((r) => !r[6]).map((r) => [Number(r[2]), Number(r[3]), r[1]]).filter(([a, b]) => isFinite(a) && isFinite(b));
const CITIES = { melbourne: [-37.81, 144.96], sydney: [-33.89, 151.19], brisbane: [-27.47, 153.02], adelaide: [-34.92, 138.6], perth: [-31.95, 115.86], hobart: [-42.88, 147.32], canberra: [-35.28, 149.13], newcastle: [-32.93, 151.77] };
const H = 0.024, W = 0.05; // half-heights in degrees: about 5.3 km by 9 km
const out = { total: libs.length, cities: {} };
for (const [name, [la, ln]] of Object.entries(CITIES)) {
  const near = libs.filter(([a, b]) => Math.abs(a - la) < 0.2 && Math.abs(b - ln) < 0.25);
  let best = null;
  for (let a = la - 0.12; a <= la + 0.12; a += 0.006) for (let b = ln - 0.15; b <= ln + 0.15; b += 0.008) {
    const n = near.filter(([x, y]) => Math.abs(x - a) < H && Math.abs(y - b) < W).length;
    if (!best || n > best.n) best = { n, a: +a.toFixed(4), b: +b.toFixed(4) };
  }
  out.cities[name] = { ...best, near: near.length };
}
console.log(JSON.stringify(out, null, 1));
writeFileSync('/tmp/shots/density.json', JSON.stringify(out));
// Candidates, chosen for water and parks as well as libraries.
const BOXES = { sydney: [-33.915, 151.12, -33.835, 151.24], melbourne: [-37.83, 144.92, -37.75, 145.04], brisbane: [-27.52, 152.96, -27.43, 153.08] };
for (const [name, [s, w, n, e]] of Object.entries(BOXES)) {
  writeFileSync(`/tmp/shots/${name}-libs.json`, JSON.stringify(libs.filter(([a, b]) => a > s && a < n && b > w && b < e)));
  const bb = `(${s},${w},${n},${e})`;
  const q = `[out:json][timeout:90];(way[highway~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|motorway_link|trunk_link|primary_link)$"]${bb};way[leisure~"^(park|golf_course|nature_reserve|garden)$"]${bb};relation[leisure~"^(park|nature_reserve)$"]${bb};way[natural~"^(water|coastline)$"]${bb};relation[natural=water]${bb};way[waterway~"^(river|canal)$"]${bb};way[railway=rail][!service]${bb};);out geom${bb};`;
  for (const host of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    const r = await fetch(host, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'map-image-build/1.0' } });
    if (!r.ok) { console.log(name, host, r.status); continue; }
    const d = await r.json();
    const slim = d.elements.map((x) => ({ t: x.tags, g: x.geometry && x.geometry.map((p) => p && [+p.lat.toFixed(5), +p.lon.toFixed(5)]), m: x.members && x.members.filter((m) => m.geometry).map((m) => ({ r: m.role, g: m.geometry.map((p) => p && [+p.lat.toFixed(5), +p.lon.toFixed(5)]) })) }));
    writeFileSync(`/tmp/shots/${name}-osm.json`, JSON.stringify(slim));
    console.log(name, slim.length);
    break;
  }
}
