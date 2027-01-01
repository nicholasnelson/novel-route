import http from 'node:http';
import zlib from 'node:zlib';
const LAT = -34.9285, LNG = 138.6007;
const libs = [['101', 'Test library one', 0, 0], ['102', 'Test library two', 0.002, 0.001], ['103', 'Test library three', -0.002, 0.002], ['104', 'Test library four', 0.001, -0.003]];
const now = new Date().toISOString();
http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    let body = Buffer.concat(chunks);
    try { if (req.headers['content-encoding'] === 'gzip') body = zlib.gunzipSync(body); } catch {}
    const text = body.toString('utf8');
    console.log(req.method, req.url, text.length, req.url.includes('envelope') ? summary(text) : text.slice(0, 600));
    const send = (obj, h = {}) => { res.writeHead(200, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(obj)); };
    if (req.url === '/v1/snapshot') return send({ version: 'v1', generatedAt: now, libraries: libs.map(([id, t, a, b]) => [id, t, LAT + a, LNG + b, null, null, 0]) }, { etag: 'W/"v1"' });
    if (req.url.startsWith('/v1/tiles/')) return send({ tile: req.url.split('/').pop(), status: 'fresh', fetchedAt: now, libraries: [] });
    if (req.url === '/v1/sightings') return send({ generatedAt: now, libraries: [] });
    if (req.url.startsWith('/glyphs/')) { res.writeHead(200, { 'content-type': 'application/x-protobuf' }); return res.end(); }
    send({});
  });
}).listen(8787, '0.0.0.0');
function summary(text) {
  const out = [];
  for (const line of text.split('\n')) {
    try {
      const e = JSON.parse(line);
      for (const x of e.exception?.values ?? []) {
        out.push(`\n  EXCEPTION ${x.type}: ${x.value}`);
        for (const f of (x.stacktrace?.frames ?? []).slice(-12)) out.push(`\n    at ${f.module}.${f.function}(${f.filename}:${f.lineno})`);
      }
      if (e.type) out.push(`item:${e.type}`);
      if (e.release) out.push(`release:${e.release}`);
    } catch {}
  }
  return out.join(' ');
}
