// Service worker : réseau d'abord (le site change souvent), avec copie gardée des pages déjà visitées
// pour pouvoir les rouvrir hors ligne. Hors ligne, les scores ne sont pas enregistrés.
const OFFLINE = '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hors-ligne</title><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px;background:#08080f;color:#f0f2ff;font-family:system-ui,sans-serif;text-align:center;padding:24px"><div style="font-size:56px">📡</div><h1 style="margin:0;font-size:24px">Pas de connexion</h1><p style="color:#8189a8;max-width:320px">L\'arcade a besoin d\'internet pour charger les jeux et enregistrer tes scores. Reconnecte-toi puis réessaie.</p><button onclick="location.reload()" style="padding:12px 22px;border:0;border-radius:12px;font-weight:700;background:#39ff9e;color:#06140d;font-size:16px">Réessayer</button></body>';
const CACHE = 'arcade-v1';
const SHELL = ['index.html', 'auth.js', 'games.json', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/.netlify/')) return;
  const page = r.mode === 'navigate';
  if (!page && !/\.(js|json|png|webmanifest|svg|css)$/.test(u.pathname)) return;
  e.respondWith(fetch(r).then(res => {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)).catch(() => {}); }
    return res;
  }).catch(() => caches.match(r, { ignoreSearch: true }).then(hit => hit || (page ? new Response(OFFLINE, { headers: { 'content-type': 'text/html;charset=utf-8' } }) : Response.error()))));
});
