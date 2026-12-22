import { labdayStore, json, readBody, getSession, ADMIN_KEY } from '../lib/store.mjs';

// Labyrinthe du jour : une seule participation par joueur et par jour, classement au meilleur temps (sans pseudo).
const dayNum = (d) => Date.parse(d + 'T00:00:00Z') / 86400000;
const MIN_MS = 12000;

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const { token, action, date, time } = await readBody(req);
  if (!token) return json({ error: 'Non authentifié' }, 401);
  const key = await getSession(token);
  if (!key) return json({ error: 'Session invalide' }, 401);
  if (key === ADMIN_KEY) return json({ error: 'Le compte administrateur ne participe pas.' }, 403);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return json({ error: 'Date invalide.' }, 400);
  const now = Math.floor(Date.now() / 86400000);
  if (!(Math.abs(dayNum(date) - now) <= 1)) return json({ error: 'Ce labyrinthe n’est pas celui du jour.' }, 400);

  const st = labdayStore();
  const day = (await st.get(date, { type: 'json' })) || { e: {} };
  let me = day.e[key];

  const view = () => {
    const done = Object.entries(day.e).filter(([, v]) => v.t != null).map(([k, v]) => ({ k, t: v.t })).sort((a, b) => a.t - b.t);
    const rank = me && me.t != null ? done.findIndex((x) => x.k === key) + 1 : 0;
    return { used: !!me, mine: me ? me.t : null, rank, players: done.length, top: done.slice(0, 3).map((x) => ({ t: x.t, me: x.k === key })) };
  };

  if (action === 'start') {
    if (!me) { me = day.e[key] = { s: Date.now(), t: null }; await st.setJSON(date, day); return json({ started: true, ...view() }); }
    return json({ started: false, ...view() });
  }
  if (action === 'finish') {
    if (!me) return json({ error: 'Aucune participation en cours.' }, 400);
    if (me.t != null) return json({ ...view(), already: true });
    const t = Math.round(Number(time));
    const wall = Date.now() - me.s;
    if (!Number.isFinite(t) || t < MIN_MS || t > wall + 3000) return json({ error: 'Temps invalide.' }, 400);
    me.t = t; await st.setJSON(date, day);
    return json(view());
  }
  return json(view()); // status
};
