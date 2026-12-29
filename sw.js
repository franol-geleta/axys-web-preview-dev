const root = new URL('./', self.location).pathname, app = root + 'app/';
let state; // {key, map}
const db = () => new Promise((ok, no) => { const r = indexedDB.open('gate-dev', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const readKey = async () => { const d = await db(); return new Promise((ok, no) => { const r = d.transaction('k').objectStore('k').get('key'); r.onsuccess = () => { d.close(); ok(r.result); }; r.onerror = () => no(r.error); }); };
async function open(key, id) {
  const r = await fetch(root + 'd/' + id, { cache: 'no-cache' });
  if (!r.ok) throw Error('missing');
  const b = await r.arrayBuffer();
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: new TextEncoder().encode(id) }, key, b.slice(12));
}
async function ready() {
  if (state) return state;
  const bits = await readKey();
  if (!(bits instanceof ArrayBuffer)) return null;
  const key = await crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['decrypt']);
  const map = JSON.parse(new TextDecoder().decode(await open(key, 'map')));
  return state = { key, map };
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => { if (e.data === 'reset') { state = null; e.waitUntil(ready().catch(() => null).then(s => e.ports[0]?.postMessage(s ? 'ready' : 'no'))); } });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin === location.origin && u.pathname.startsWith(app)) e.respondWith(serve(e.request, decodeURIComponent(u.pathname.slice(app.length)) || 'index.html'));
});
async function serve(req, name) {
  let s = null;
  try { s = await ready(); } catch (_) {}
  if (!s) return Response.redirect(root, 302);
  const f = s.map[name];
  if (!f) return new Response('', { status: 404 });
  let body = await open(s.key, f[0]);
  if (f[2]) body = await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const h = { 'Content-Type': f[1], 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || '');
  if (m) {
    const n = body.byteLength, a = +m[1], z = m[2] ? Math.min(+m[2], n - 1) : n - 1;
    if (a > z) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${n}` } });
    return new Response(body.slice(a, z + 1), { status: 206, headers: { ...h, 'Content-Range': `bytes ${a}-${z}/${n}`, 'Content-Length': String(z - a + 1) } });
  }
  return new Response(body, { headers: h });
}
