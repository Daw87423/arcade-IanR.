import { sessionsStore, usersStore, presenceStore, messagesStore, json, readBody, getUser, hashPassword, verifyPassword, getSession , purgeSessions, hitLimit } from '../lib/store.mjs';

async function getThread(ms, key) {
  try { return (await ms.get(key, { type: 'json' })) || []; } catch (e) { return []; }
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);

  const body = await readBody(req);
  const { token, action } = body;
  if (!token) return json({ error: 'Non authentifié' }, 401);

  const key = await getSession(token);
  if (!key || key === '__admin__') return json({ error: 'Session invalide' }, 401);

  const us = usersStore(), ms = messagesStore();

  if (action === 'delete') {
    try { await us.delete(key); } catch (e) {}
    try { await presenceStore().delete(key); } catch (e) {}
    try { await ms.delete(key); } catch (e) {}
    try { await sessionsStore().delete(token); } catch (e) {}
    return json({ ok: true });
  }

  if (action === 'password') {
    const u = await getUser(key); if (!u) return json({ error: 'Compte introuvable.' }, 404);
    const oldPw = String(body.old || ''), np = String(body.newPassword || '');
    if (!verifyPassword(oldPw, u.salt, u.hash)) return json({ error: 'Mot de passe actuel incorrect.' }, 401);
    if (np.length < 4) return json({ error: 'Nouveau mot de passe : 4 caractères minimum.' }, 400);
    const { salt, hash } = hashPassword(np);
    await us.setJSON(key, { ...u, salt, hash, mustChange: false });
    await purgeSessions(key, token); // déconnecte les autres appareils
    return json({ ok: true });
  }

  // Réglages du compte : apparaître (ou non) dans les classements
  if (action === 'prefs') {
    const u = await getUser(key); if (!u) return json({ error: 'Compte introuvable.' }, 404);
    const nu = { ...u }; let ch = false;
    if (typeof body.hideRank === 'boolean' && !!u.hideRank !== body.hideRank) { nu.hideRank = body.hideRank; ch = true; }
    if (typeof body.title === 'string') { // titre affiché à côté du nom : texte simple, 40 caractères maximum
      const t = body.title.replace(/[<>&"\u0000-\u001f]/g, '').trim().slice(0, 40);
      if (t !== (u.title || '')) { nu.title = t; ch = true; }
    }
    if (ch) await us.setJSON(key, nu);
    return json({ ok: true, hideRank: !!nu.hideRank, title: nu.title || '' });
  }

  if (action === 'message_send') {
    const text = String(body.text || '').trim().slice(0, 500);
    if (!text) return json({ error: 'Message vide' }, 400);
    if (await hitLimit('msg:' + key, 5, 60 * 1000)) return json({ error: 'Doucement : 5 messages par minute maximum.' }, 429);
    let thread = await getThread(ms, key);
    thread.push({ from: 'user', text, ts: Date.now(), read: false });
    if (thread.length > 200) thread = thread.slice(-200);
    await ms.setJSON(key, thread);
    return json({ ok: true });
  }

  if (action === 'messages') {
    const thread = await getThread(ms, key);
    let changed = false;
    for (const m of thread) { if (m.from === 'admin' && !m.read) { m.read = true; changed = true; } }
    if (changed) await ms.setJSON(key, thread);
    return json({ messages: thread });
  }

  if (action === 'check') {
    const thread = await getThread(ms, key);
    const unread = thread.filter((m) => m.from === 'admin' && !m.read).length;
    return json({ unread });
  }

  return json({ error: 'Action inconnue' }, 400);
};
