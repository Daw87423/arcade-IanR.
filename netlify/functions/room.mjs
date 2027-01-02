import { usersStore, roomsStore, json, readBody, getSession, hitLimit } from '../lib/store.mjs';
import { ENGINES, navaleCheckShips } from '../lib/engines.mjs';

// Parties en ligne à 2 joueurs (salles à code). Le serveur applique et valide chaque coup (moteurs de règles partagés).
// Le client interroge régulièrement l'action « state » (pas de websocket sur Netlify Functions).
const CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', TTL = 24 * 3600 * 1000;
const newCode = () => Array.from({ length: 5 }, () => CHARS[(Math.random() * CHARS.length) | 0]).join('');

async function getRoom(rs, code) { try { return await rs.get(code, { type: 'json' }); } catch (e) { return null; } }
async function userName(key) { try { const u = await usersStore().get(key, { type: 'json' }); return String((u && u.name) || key).slice(0, 30); } catch (e) { return String(key).slice(0, 30); } }

// Bataille navale : chaque joueur dépose sa flotte dans sa propre clé (pas de perte si les deux placent en même temps),
// puis n'importe quel appel fusionne les deux dans la salle (opération idempotente, refaite à chaque lecture tant que nécessaire).
async function mergeSetups(rs, room) {
  if (room.game !== 'bataille-navale' || room.st.ph !== 'place') return room;
  let st = room.st, changed = false;
  for (const p of [0, 1]) {
    if (st.ready[p]) continue;
    let su = null; try { su = await rs.get(room.code + ':s' + p, { type: 'json' }); } catch (e) {}
    if (!su) continue;
    const r = ENGINES['bataille-navale'].move(st, p, { ships: su.ships });
    if (r.ok) { st = r.state; changed = true; }
  }
  if (!changed) return room;
  const fresh = (await getRoom(rs, room.code)) || room; // relire juste avant d'écrire
  // si entre-temps quelqu'un a déjà fusionné davantage, on garde son travail
  if (fresh.st.ready[0] && fresh.st.ready[1]) return fresh;
  fresh.st = st; fresh.v = (fresh.v || 0) + 1; fresh.u = Date.now();
  await rs.setJSON(room.code, fresh); return fresh;
}

function publicRoom(room, me) {
  const eng = ENGINES[room.game];
  return { v: room.v, game: room.game, code: room.code, me, names: room.n, started: !!room.p[1], view: eng.view(room.st, me), w: room.st.w, res: room.res || null };
}

async function countWin(room) { // +1 victoire en ligne pour le gagnant (une seule fois)
  const w = room.st.w; if (room.counted || (w !== 0 && w !== 1)) return;
  room.counted = true;
  const key = room.p[w], us = usersStore();
  try { const u = await us.get(key, { type: 'json' }); if (u) { u.scores = u.scores || {}; const k = room.game + '_online'; u.scores[k] = Math.min(1e6, (u.scores[k] || 0) + 1); await us.setJSON(key, u); } } catch (e) {}
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const body = await readBody(req), { token, action } = body;
  if (!token) return json({ error: 'Non authentifié' }, 401);
  const key = await getSession(token);
  if (!key || key === '__admin__') return json({ error: 'Session invalide' }, 401);
  const rs = roomsStore();

  if (action === 'create') {
    const game = String(body.game || '');
    if (!ENGINES[game]) return json({ error: 'Jeu inconnu.' }, 400);
    if (await hitLimit('room:' + key, 12, 60 * 1000)) return json({ error: 'Doucement : trop de parties créées.' }, 429);
    let code = newCode(); for (let i = 0; i < 5 && await getRoom(rs, code); i++) code = newCode();
    const room = { code, game, p: [key, null], n: [await userName(key), ''], st: ENGINES[game].init(), v: 1, c: Date.now(), u: Date.now(), res: null };
    await rs.setJSON(code, room);
    return json({ ok: true, code });
  }

  const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  if (code.length !== 5) return json({ error: 'Code invalide.' }, 400);
  let room = await getRoom(rs, code);
  if (!room || Date.now() - room.u > TTL) return json({ error: 'Salle introuvable ou expirée.' }, 404);

  if (action === 'join') {
    if (room.p[0] === key || room.p[1] === key) return json({ ok: true, game: room.game });
    if (room.p[1]) return json({ error: 'Cette salle est déjà complète.' }, 409);
    room.p[1] = key; room.n[1] = await userName(key); room.v++; room.u = Date.now();
    await rs.setJSON(code, room);
    return json({ ok: true, game: room.game });
  }

  const me = room.p.indexOf(key);
  if (me < 0) return json({ error: 'Tu ne fais pas partie de cette salle.' }, 403);

  if (action === 'state') {
    room = await mergeSetups(rs, room);
    if (Number(body.v) === room.v) return json({ changed: false, v: room.v });
    return json({ changed: true, ...publicRoom(room, me) });
  }

  if (action === 'move') {
    if (!room.p[1]) return json({ error: 'Ton adversaire n’est pas encore arrivé.' }, 409);
    if (room.game === 'bataille-navale' && room.st.ph === 'place') {
      const mv = body.mv || {};
      if (!navaleCheckShips(mv.ships)) return json({ error: 'Placement invalide.' }, 400);
      await rs.setJSON(code + ':s' + me, { ships: mv.ships });
      room = await mergeSetups(rs, room);
      return json({ ok: true, ...publicRoom(room, me) });
    }
    const r = ENGINES[room.game].move(room.st, me, body.mv);
    if (!r.ok) return json({ error: r.error }, 400);
    room.st = r.state; room.v++; room.u = Date.now();
    await countWin(room);
    await rs.setJSON(code, room);
    return json({ ok: true, hit: r.hit, ...publicRoom(room, me) });
  }

  if (action === 'resign') {
    if (room.st.w !== null) return json({ ok: true });
    if (!room.p[1]) { room.st.w = -1; room.res = { reason: 'annulée' }; } else { room.st.w = 1 - me; room.res = { reason: 'abandon', by: me }; }
    room.v++; room.u = Date.now(); await countWin(room); await rs.setJSON(code, room);
    return json({ ok: true, ...publicRoom(room, me) });
  }

  return json({ error: 'Action inconnue' }, 400);
};
