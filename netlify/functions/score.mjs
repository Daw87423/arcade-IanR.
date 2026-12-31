import { usersStore, json, readBody, getSession, hitLimit } from '../lib/store.mjs';

const ACH_OK = ['terra_monde', 'terra_cheval', 'terra_loup', 'terra_bateau', 'terra_gateau', 'terra_nuit', 'snake_vite'];

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);

  const { token, game, score, open, ach, openGame, daily, weekly } = await readBody(req);
  if (!token) return json({ error: 'Non authentifié' }, 401);

  const key = await getSession(token);
  if (!key) return json({ error: 'Session invalide' }, 401);
  if (key === '__admin__') return json({ best: 0, scores: {}, name: process.env.ADMIN_ID || 'Ian', admin: true });

  const user = await usersStore().get(key, { type: 'json' });
  if (!user) return json({ error: 'Compte introuvable' }, 404);

  user.scores = user.scores || {};
  // Compatibilité : ancien champ "best" = record 2048 des comptes existants
  if (user.scores['2048'] == null && typeof user.best === 'number') {
    user.scores['2048'] = user.best;
  }

  let changed = false;
  if (game) {
    if (!/^[a-z0-9_-]{1,30}$/i.test(String(game))) return json({ error: 'Jeu inconnu.' }, 400);
    if (await hitLimit('score:' + key, 30, 60 * 1000)) return json({ error: 'Trop de scores envoyés, patiente un peu.' }, 429);
    const s = Number(score);
    const prev = user.scores[game] || 0;
    // plafond de plausibilité : jamais au-dessus de 10 millions, ni plus de 20 fois l'ancien record (au moins 200 000 autorisés)
    const cap = Math.min(10_000_000, Math.max(200_000, prev * 20));
    if (!Number.isFinite(s) || s < 0 || s > cap) return json({ error: 'Score refusé.', best: prev, scores: user.scores, name: user.name }, 400);
    if (open === true) { // ouverture de la page du jeu : compte une partie lancée
      user.plays = user.plays || {};
      if (user.plays[game] != null || Object.keys(user.plays).length < 80) { user.plays[game] = Math.min(1e6, (user.plays[game] || 0) + 1); changed = true; }
    }
    if (s > prev && (user.scores[game] != null || Object.keys(user.scores).length < 60)) {
      user.scores[game] = s;
      changed = true;
    }
  }
  // Ouverture de la page d'un jeu (tous les jeux, même sans score)
  if (openGame && /^[a-z0-9_-]{1,30}$/i.test(String(openGame))) {
    user.opened = user.opened || {};
    if (user.opened[openGame] != null || Object.keys(user.opened).length < 80) { user.opened[openGame] = Math.min(1e6, (user.opened[openGame] || 0) + 1); changed = true; }
  }
  // Défi du jour réussi : série de jours consécutifs
  if (daily && /^\d{4}-\d{2}-\d{2}$/.test(String(daily))) {
    const day = (x) => Date.parse(x + 'T00:00:00Z') / 86400000, now = Math.floor(Date.now() / 86400000), dd = day(daily);
    if (Number.isFinite(dd) && Math.abs(dd - now) <= 1) {
      const dl = user.daily || { last: '', streak: 0, best: 0 };
      if (dl.last !== daily) {
        dl.streak = (dl.last && day(daily) - day(dl.last) === 1) ? dl.streak + 1 : 1;
        dl.last = daily; dl.best = Math.max(dl.best || 0, dl.streak);
        user.daily = dl; changed = true;
      }
    }
  }
  // Défi de la semaine réussi : on compte les semaines (clé = lundi de la semaine, AAAA-MM-JJ)
  if (weekly && /^\d{4}-\d{2}-\d{2}$/.test(String(weekly))) {
    const dt = Date.parse(weekly + 'T00:00:00Z'), now = Date.now();
    if (Number.isFinite(dt) && new Date(dt).getUTCDay() === 1 && Math.abs(dt - now) <= 8 * 86400000) {
      const wk = user.weekly || { last: '', count: 0 };
      if (wk.last !== weekly) { wk.last = weekly; wk.count = Math.min(1000, (wk.count || 0) + 1); user.weekly = wk; changed = true; }
    }
  }
  // Succès propres à un jeu (liste blanche) : débloqués une seule fois
  if (ach) {
    if (!ACH_OK.includes(String(ach))) return json({ error: 'Succès inconnu.' }, 400);
    user.ach = user.ach || {};
    if (!user.ach[ach]) { user.ach[ach] = Date.now(); changed = true; }
  }
  if (changed) await usersStore().setJSON(key, user);

  return json({ best: game ? (user.scores[game] || 0) : 0, scores: user.scores, plays: user.plays || {}, ach: user.ach || {}, opened: user.opened || {}, daily: user.daily || { last: '', streak: 0, best: 0 }, weekly: user.weekly || { last: '', count: 0 }, title: user.title || '', name: user.name });
};
