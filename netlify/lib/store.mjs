import { getStore } from '@netlify/blobs';
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

// --- Identité administrateur ---
// Le code admin n'est JAMAIS écrit dans le code : il vient uniquement des variables
// d'environnement Netlify (Site settings → Environment variables). Sans ADMIN_CODE,
// la connexion admin est désactivée.
export const ADMIN_ID = process.env.ADMIN_ID || 'Ian';
export const ADMIN_CODE = process.env.ADMIN_CODE || '';
export const ADMIN_KEY = '__admin__'; // valeur sentinelle stockée dans la session admin

// --- Stores Netlify Blobs ---
export const usersStore = () => getStore({ name: 'users', consistency: 'strong' });
export const sessionsStore = () => getStore({ name: 'sessions', consistency: 'strong' });
export const presenceStore = () => getStore({ name: 'presence', consistency: 'strong' });
export const messagesStore = () => getStore({ name: 'messages', consistency: 'strong' });
export const worldStore = () => getStore({ name: 'world', consistency: 'strong' });
export const newsStore = () => getStore({ name: 'news', consistency: 'strong' });
export const resetsStore = () => getStore({ name: 'resets', consistency: 'strong' });
export const cloudStore = () => getStore({ name: 'cloud', consistency: 'strong' });
export const labdayStore = () => getStore({ name: 'labday', consistency: 'strong' });
export const roomsStore = () => getStore({ name: 'rooms', consistency: 'strong' });
export const limitStore = () => getStore({ name: 'ratelimit', consistency: 'strong' });
export const NEWS_KEY = 'feed';

// --- Sessions : durée de vie 10 jours, renouvelée à chaque visite ---
export const SESSION_MS = 10 * 24 * 3600 * 1000;
export async function createSession(token, key) {
  await sessionsStore().set(token, key, { metadata: { exp: Date.now() + SESSION_MS, user: key } });
}
/** Renvoie la clé du joueur (ou ADMIN_KEY) si la session existe et n'est pas expirée, sinon null. */
export async function getSession(token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const ss = sessionsStore();
  let r = null;
  try { r = await ss.getWithMetadata(token, { type: 'text' }); } catch (e) { return null; }
  if (!r || !r.data) return null;
  const exp = r.metadata && r.metadata.exp, now = Date.now();
  if (exp && now > exp) { try { await ss.delete(token); } catch (e) {} return null; }
  // ancienne session sans date (avant ce correctif) ou renouvellement glissant (au plus une fois par jour)
  if (!exp || exp - now < SESSION_MS - 24 * 3600 * 1000) {
    try { await ss.set(token, r.data, { metadata: { exp: now + SESSION_MS, user: r.data } }); } catch (e) {}
  }
  return r.data;
}
/** Supprime toutes les sessions d'un joueur (sauf éventuellement celle de l'appareil en cours). */
export async function purgeSessions(key, exceptToken = null) {
  const ss = sessionsStore(); let n = 0;
  try {
    const { blobs } = await ss.list();
    for (const b of blobs) {
      if (b.key === exceptToken) continue;
      let v = null; try { v = await ss.get(b.key); } catch (e) {}
      if (v === key) { try { await ss.delete(b.key); n++; } catch (e) {} }
    }
  } catch (e) {}
  return n;
}

// --- Mots de passe (scrypt + sel) ---
export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}
export function verifyPassword(password, salt, hash) {
  const test = scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(test, 'hex'), b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
export function safeEqual(a, b) {
  const x = createHash('sha256').update(String(a)).digest(), y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
}
export function newToken() { return randomBytes(24).toString('hex'); }

// --- Helpers ---
export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}
export async function getUser(key) { return await usersStore().get(key, { type: 'json' }); }
export async function readBody(req) { try { return await req.json(); } catch { return {}; } }

// --- Limitation d'essais (par clé, fenêtre glissante simple) ---
export function clientIp(req) {
  return (req.headers.get('x-nf-client-connection-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0] || 'inconnu').trim();
}
export async function hitLimit(key, max, windowMs) {
  const ls = limitStore(), now = Date.now();
  let rec = null;
  try { rec = await ls.get(key, { type: 'json' }); } catch (e) {}
  if (!rec || now - rec.t > windowMs) rec = { n: 0, t: now };
  rec.n += 1;
  try { await ls.setJSON(key, rec); } catch (e) {}
  return rec.n > max;
}
export async function clearLimit(key) { try { await limitStore().delete(key); } catch (e) {} }
