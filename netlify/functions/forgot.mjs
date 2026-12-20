import { usersStore, resetsStore, hashPassword, json, readBody, getUser, clientIp, hitLimit } from '../lib/store.mjs';

/**
 * forgot.mjs — demande de réinitialisation de mot de passe.
 * Le joueur choisit son nouveau mot de passe ; rien ne change tant que l'admin n'a pas accepté.
 * La réponse est toujours la même (on ne révèle pas si le compte existe).
 */
export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  if (await hitLimit('forgot:' + clientIp(req), 5, 60 * 60 * 1000)) return json({ error: 'Trop de demandes. Réessaie plus tard.' }, 429);

  const { id, password } = await readBody(req);
  if (!id || !password) return json({ error: 'Identifiant et nouveau mot de passe obligatoires.' }, 400);
  if (String(password).length < 4) return json({ error: 'Mot de passe : 4 caractères minimum.' }, 400);

  const key = String(id).trim().toLowerCase();
  const user = key ? await getUser(key) : null;
  if (user) {
    const { salt, hash } = hashPassword(String(password));
    await resetsStore().setJSON(key, { name: user.name, salt, hash, ts: Date.now() });
  }
  return json({ ok: true, message: 'Demande envoyée. L’administrateur doit la valider ; tu pourras ensuite te connecter avec ce nouveau mot de passe.' });
};
