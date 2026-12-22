import { cloudStore, json, readBody, getSession, hitLimit, ADMIN_KEY } from '../lib/store.mjs';

// Sauvegarde cloud des mondes de Terra Blocs : 5 emplacements par compte, données déjà compressées côté navigateur.
const MAX_CHARS = 4_500_000; // limite des fonctions Netlify : ~6 Mo par requête
const SLOTS = 5;

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const { token, action, slot, data, name, ts, enc, mode, seed } = await readBody(req);
  if (!token) return json({ error: 'Non authentifié' }, 401);
  const key = await getSession(token);
  if (!key) return json({ error: 'Session invalide' }, 401);
  if (key === ADMIN_KEY) return json({ error: 'Le compte administrateur n’a pas de sauvegarde cloud.' }, 403);
  const st = cloudStore(), pre = encodeURIComponent(key) + '__';
  const n = Number(slot), okSlot = Number.isInteger(n) && n >= 1 && n <= SLOTS;

  if (action === 'list') {
    const out = [];
    for (let i = 1; i <= SLOTS; i++) {
      const m = await st.getMetadata(pre + i);
      if (m && m.metadata) out.push({ slot: i, ...m.metadata });
    }
    return json({ worlds: out });
  }
  if (!okSlot) return json({ error: 'Emplacement inconnu.' }, 400);

  if (action === 'put') {
    if (await hitLimit('cloud:' + key, 12, 60 * 1000)) return json({ error: 'Trop d’envois, patiente un peu.' }, 429);
    if (typeof data !== 'string' || data.length < 20) return json({ error: 'Données vides.' }, 400);
    if (data.length > MAX_CHARS) return json({ error: 'Monde trop volumineux pour le cloud (plus de 4,5 Mo compressés).' }, 413);
    const meta = { name: String(name || 'Monde').slice(0, 40), ts: Number(ts) || Date.now(), mode: mode === 'creatif' ? 'creatif' : 'survie', seed: Number(seed) || 0, size: data.length, enc: enc === 'gzip' ? 'gzip' : 'json', saved: Date.now() };
    await st.set(pre + n, data, { metadata: meta });
    return json({ ok: true, meta });
  }
  if (action === 'get') {
    const r = await st.getWithMetadata(pre + n, { type: 'text' });
    if (!r || r.data == null) return json({ error: 'Rien dans cet emplacement du cloud.' }, 404);
    return json({ data: r.data, meta: r.metadata || {} });
  }
  if (action === 'del') { await st.delete(pre + n); return json({ ok: true }); }
  return json({ error: 'Action inconnue.' }, 400);
};
