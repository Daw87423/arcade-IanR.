import { usersStore, sessionsStore, json, readBody } from '../lib/store.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);

  const { token, action, game, unlocked } = await readBody(req);
  if (!token) return json({ error: 'Non authentifié' }, 401);
  if (!game) return json({ error: 'Jeu manquant' }, 400);

  const key = await sessionsStore().get(token);
  if (!key) return json({ error: 'Session invalide' }, 401);
  if (key === '__admin__') return json({ unlocked: 1, admin: true });

  const user = await usersStore().get(key, { type: 'json' });
  if (!user) return json({ error: 'Compte introuvable' }, 404);

  user.progress = user.progress || {};
  const current = user.progress[game] || { unlocked: 1 };

  if (action === 'save') {
    // On n'écrit que si le niveau proposé fait progresser (jamais de retour en arrière involontaire)
    const proposed = Number(unlocked);
    if (Number.isFinite(proposed) && proposed > current.unlocked) {
      current.unlocked = proposed;
      user.progress[game] = current;
      await usersStore().setJSON(key, user);
    }
  }

  return json({ unlocked: current.unlocked });
};
