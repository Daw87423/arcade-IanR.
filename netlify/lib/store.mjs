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
export const presenceStore = () => getStore('presence');
export const messagesStore = () => getStore('messages');
export const worldStore = () => getStore('world');
export const newsStore = () => getStore('news');
export const resetsStore = () => getStore({ name: 'resets', consistency: 'strong' });
export const limitStore = () => getStore({ name: 'ratelimit', consistency: 'strong' });
export const NEWS_KEY = 'feed';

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
