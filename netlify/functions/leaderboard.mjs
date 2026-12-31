import { usersStore, json, readBody, getSession } from '../lib/store.mjs';

// Podium : les 3 meilleurs scores de chaque jeu, avec le nom du joueur (sauf s'il a choisi de se masquer dans ses réglages).
// Réservé aux joueurs connectés. Résultat gardé 60 s en mémoire pour éviter de relire tous les comptes à chaque ouverture.
let cache = { ts: 0, data: null };

async function compute() {
  const us = usersStore();
  const { blobs } = await us.list();
  const per = {}; // jeu -> [{ s, who, n, hide }]
  for (const b of blobs) {
    let u = null; try { u = await us.get(b.key, { type: 'json' }); } catch (e) {}
    if (!u || !u.scores) continue;
    const sc = { ...u.scores };
    if (sc['2048'] == null && typeof u.best === 'number') sc['2048'] = u.best;
    for (const [g, v] of Object.entries(sc)) {
      const n = Number(v); if (!(n > 0)) continue;
      (per[g] = per[g] || []).push({ s: n, who: b.key, n: String(u.name || b.key).slice(0, 30), hide: !!u.hideRank, t: String(u.title || '').slice(0, 40) });
    }
  }
  for (const g in per) per[g].sort((a, b) => b.s - a.s);
  return per;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const { token } = await readBody(req);
  if (!token) return json({ error: 'Non authentifié' }, 401);
  const key = await getSession(token);
  if (!key) return json({ error: 'Session invalide' }, 401);

  if (!cache.data || Date.now() - cache.ts > 60000) { cache = { ts: Date.now(), data: await compute() }; }
  const out = {};
  for (const [g, list] of Object.entries(cache.data)) {
    const nm = (e) => (e.who === key || !e.hide) ? e.n : null; // null = joueur masqué
    out[g] = list.slice(0, 3).map(e => ({ s: e.s, me: e.who === key, n: nm(e), t: nm(e) ? e.t : '' }));
    const idx = list.findIndex(e => e.who === key);
    if (idx >= 3) out[g].push({ s: list[idx].s, me: true, rank: idx + 1, n: list[idx].n, t: list[idx].t }); // ma place si je ne suis pas sur le podium
  }
  return json({ top: out });
};
