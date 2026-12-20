import { usersStore, resetsStore, hashPassword, json, readBody, getUser, ADMIN_KEY, getSession , purgeSessions } from '../lib/store.mjs';
import { randomInt } from 'node:crypto';

/**
 * admin_reset.mjs — gestion des réinitialisations de mot de passe (admin uniquement).
 * action : 'accept' (applique le mot de passe choisi par le joueur), 'reject', 'temp' (mot de passe provisoire).
 */
export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const { token, user, action } = await readBody(req);
  if (!token) return json({ error: 'Non authentifié' }, 401);
  if ((await getSession(token)) !== ADMIN_KEY) return json({ error: 'Accès réservé à l’administrateur.' }, 403);
  const key = String(user || '').trim().toLowerCase();
  if (!key) return json({ error: 'Joueur manquant.' }, 400);
  const rs = resetsStore(), us = usersStore();

  if (action === 'reject') { try { await rs.delete(key); } catch (e) {} return json({ ok: true }); }

  const u = await getUser(key);
  if (!u) { try { await rs.delete(key); } catch (e) {} return json({ error: 'Ce compte n’existe plus.' }, 404); }

  if (action === 'accept') {
    const r = await rs.get(key, { type: 'json' });
    if (!r) return json({ error: 'Aucune demande en attente pour ce joueur.' }, 404);
    await us.setJSON(key, { ...u, salt: r.salt, hash: r.hash, mustChange: false });
    await purgeSessions(key);
    try { await rs.delete(key); } catch (e) {}
    return json({ ok: true });
  }

  if (action === 'temp') {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = ''; for (let i = 0; i < 8; i++) code += alphabet[randomInt(alphabet.length)];
    const { salt, hash } = hashPassword(code);
    await us.setJSON(key, { ...u, salt, hash, mustChange: true });
    await purgeSessions(key);
    try { await rs.delete(key); } catch (e) {}
    return json({ ok: true, code });
  }
  return json({ error: 'Action inconnue' }, 400);
};
