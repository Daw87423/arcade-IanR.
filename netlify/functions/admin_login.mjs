import {
  sessionsStore, newToken, json, readBody, safeEqual,
  ADMIN_ID, ADMIN_CODE, ADMIN_KEY,
} from '../lib/store.mjs';

/**
 * admin_login.mjs — connexion administrateur UNIQUEMENT.
 * Appelé par la modale engrenage, jamais par le formulaire joueur principal.
 */
export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);

  if (!ADMIN_CODE) return json({ error: 'Accès admin non configuré.' }, 503);
  const { id, password } = await readBody(req);
  if (!id || !password) return json({ error: 'Identifiant et code obligatoires.' }, 400);

  const key = String(id).trim().toLowerCase();

  const okId = safeEqual(key, ADMIN_ID.toLowerCase()), okCode = safeEqual(password, ADMIN_CODE);
  if (!(okId && okCode)) {
    await new Promise(r => setTimeout(r, 800));
    return json({ error: 'Identifiant ou code admin incorrect.' }, 401);
  }

  const token = newToken();
  await sessionsStore().set(token, ADMIN_KEY);
  return json({ token, name: ADMIN_ID, admin: true });
};
