// Service worker minimal : aucune mise en cache des jeux (ils changent souvent et exigent une connexion).
// Il sert seulement à afficher un message clair quand le téléphone est hors-ligne.
const OFFLINE = '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hors-ligne</title><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px;background:#08080f;color:#f0f2ff;font-family:system-ui,sans-serif;text-align:center;padding:24px"><div style="font-size:56px">📡</div><h1 style="margin:0;font-size:24px">Pas de connexion</h1><p style="color:#8189a8;max-width:320px">L\'arcade a besoin d\'internet pour charger les jeux et enregistrer tes scores. Reconnecte-toi puis réessaie.</p><button onclick="location.reload()" style="padding:12px 22px;border:0;border-radius:12px;font-weight:700;background:#39ff9e;color:#06140d;font-size:16px">Réessayer</button></body>';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'content-type': 'text/html;charset=utf-8' } })));
  }
});
