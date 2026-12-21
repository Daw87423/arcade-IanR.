import { usersStore, json, readBody, getSession, hitLimit } from '../lib/store.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);

  const { token, game, score, open } = await readBody(req);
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
  if (changed) await usersStore().setJSON(key, user);

  return json({ best: game ? (user.scores[game] || 0) : 0, scores: user.scores, plays: user.plays || {}, name: user.name });
};
