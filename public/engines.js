// GÉNÉRÉ par tools/sync_engines.py depuis netlify/lib/engines.mjs — ne pas modifier à la main.
(function (g) {
// Moteurs de règles des jeux à 2 joueurs en ligne (Morpion, Puissance 4, Échecs, Bataille navale).
// Source unique : le serveur les importe, et tools/sync_engines.py en génère la copie public/engines.js pour le navigateur.
// Joueurs : 0 et 1. Chaque moteur : init(), move(state, p, mv) -> { ok, state?, error? }, view(state, p).
// state.w : null = en cours, 0 ou 1 = gagnant, -1 = nul.

// ---------------- Morpion ----------------
const LINES3 = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const morpion = {
  init() { return { b: Array(9).fill(-1), turn: 0, w: null }; },
  move(s, p, mv) {
    if (s.w !== null) return { ok: false, error: 'Partie terminée.' };
    if (s.turn !== p) return { ok: false, error: 'Ce n’est pas ton tour.' };
    const i = mv && mv.i;
    if (!Number.isInteger(i) || i < 0 || i > 8 || s.b[i] !== -1) return { ok: false, error: 'Case impossible.' };
    const n = { b: s.b.slice(), turn: 1 - p, w: null }; n.b[i] = p;
    if (LINES3.some(l => l.every(k => n.b[k] === p))) n.w = p; else if (n.b.every(x => x !== -1)) n.w = -1;
    return { ok: true, state: n };
  },
  view(s) { return s; }
};

// ---------------- Puissance 4 ----------------
const P4W = 7, P4H = 6;
const puissance4 = {
  init() { return { b: Array(P4W * P4H).fill(-1), turn: 0, w: null, last: -1 }; }, // b[r*7+c], r=0 en haut
  move(s, p, mv) {
    if (s.w !== null) return { ok: false, error: 'Partie terminée.' };
    if (s.turn !== p) return { ok: false, error: 'Ce n’est pas ton tour.' };
    const c = mv && mv.c;
    if (!Number.isInteger(c) || c < 0 || c >= P4W) return { ok: false, error: 'Colonne impossible.' };
    let r = P4H - 1; while (r >= 0 && s.b[r * P4W + c] !== -1) r--;
    if (r < 0) return { ok: false, error: 'Colonne pleine.' };
    const n = { b: s.b.slice(), turn: 1 - p, w: null, last: r * P4W + c }; n.b[r * P4W + c] = p;
    const at = (rr, cc) => (rr >= 0 && rr < P4H && cc >= 0 && cc < P4W) ? n.b[rr * P4W + cc] : -2;
    for (const [dr, dc] of [[0,1],[1,0],[1,1],[1,-1]]) {
      let k = 1; for (let d = 1; at(r + dr * d, c + dc * d) === p; d++) k++; for (let d = 1; at(r - dr * d, c - dc * d) === p; d++) k++;
      if (k >= 4) n.w = p;
    }
    if (n.w === null && n.b.every(x => x !== -1)) n.w = -1;
    return { ok: true, state: n };
  },
  view(s) { return s; }
};

// ---------------- Échecs ----------------
// Cases 0..63 : r*8+c, r=0 = rangée 8 (côté noir). Pièces : majuscule = blancs (joueur 0), minuscule = noirs (joueur 1).
const isW = ch => ch !== '' && ch === ch.toUpperCase();
const colorOf = ch => (ch === '' ? -1 : (isW(ch) ? 0 : 1));
const KN = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]], KG = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
const DIAG = [[-1,-1],[-1,1],[1,-1],[1,1]], ORTH = [[-1,0],[1,0],[0,-1],[0,1]];
function attacked(b, sq, by) { // la case sq est-elle attaquée par la couleur by ?
  const r = sq >> 3, c = sq & 7, get = (rr, cc) => (rr < 0 || rr > 7 || cc < 0 || cc > 7) ? null : b[rr * 8 + cc];
  const pw = by === 0 ? 'P' : 'p', kn = by === 0 ? 'N' : 'n', bi = by === 0 ? 'B' : 'b', ro = by === 0 ? 'R' : 'r', qu = by === 0 ? 'Q' : 'q', ki = by === 0 ? 'K' : 'k';
  const pr = by === 0 ? r + 1 : r - 1; // un pion blanc attaque vers le haut (r-1) : il est donc en r+1
  if (get(pr, c - 1) === pw || get(pr, c + 1) === pw) return true;
  for (const [dr, dc] of KN) if (get(r + dr, c + dc) === kn) return true;
  for (const [dr, dc] of KG) if (get(r + dr, c + dc) === ki) return true;
  for (const [dr, dc] of DIAG) { let rr = r + dr, cc = c + dc, x; while ((x = get(rr, cc)) === '') { rr += dr; cc += dc; } if (x === bi || x === qu) return true; }
  for (const [dr, dc] of ORTH) { let rr = r + dr, cc = c + dc, x; while ((x = get(rr, cc)) === '') { rr += dr; cc += dc; } if (x === ro || x === qu) return true; }
  return false;
}
function kingSq(b, col) { return b.indexOf(col === 0 ? 'K' : 'k'); }
function pseudo(s, from) { // [{to, promo?, ep?, castle?}]
  const b = s.b, ch = b[from], col = colorOf(ch); if (ch === '' || col !== s.turn) return [];
  const r = from >> 3, c = from & 7, out = [], t = ch.toLowerCase();
  const push = (to, extra) => out.push(Object.assign({ to }, extra || {}));
  const inb = (rr, cc) => rr >= 0 && rr < 8 && cc >= 0 && cc < 8;
  if (t === 'p') {
    const dir = col === 0 ? -1 : 1, start = col === 0 ? 6 : 1, last = col === 0 ? 0 : 7;
    const add = (to, extra) => { if ((to >> 3) === last) for (const pr of ['q','r','b','n']) push(to, Object.assign({ promo: pr }, extra || {})); else push(to, extra); };
    if (inb(r + dir, c) && b[(r + dir) * 8 + c] === '') { add((r + dir) * 8 + c); if (r === start && b[(r + 2 * dir) * 8 + c] === '') push((r + 2 * dir) * 8 + c); }
    for (const dc of [-1, 1]) { if (!inb(r + dir, c + dc)) continue; const to = (r + dir) * 8 + c + dc;
      if (b[to] !== '' && colorOf(b[to]) !== col) add(to); else if (to === s.ep) push(to, { ep: true }); }
  } else if (t === 'n' || t === 'k') {
    for (const [dr, dc] of (t === 'n' ? KN : KG)) { if (!inb(r + dr, c + dc)) continue; const to = (r + dr) * 8 + c + dc; if (colorOf(b[to]) !== col) push(to); }
    if (t === 'k') { // roques
      const row = col === 0 ? 7 : 0, ks = col === 0 ? 'K' : 'k', qs = col === 0 ? 'Q' : 'q', rk = col === 0 ? 'R' : 'r', en = 1 - col;
      if (from === row * 8 + 4 && !attacked(b, from, en)) {
        if (s.cr.includes(ks) && b[row * 8 + 7] === rk && b[row * 8 + 5] === '' && b[row * 8 + 6] === '' && !attacked(b, row * 8 + 5, en) && !attacked(b, row * 8 + 6, en)) push(row * 8 + 6, { castle: 'k' });
        if (s.cr.includes(qs) && b[row * 8] === rk && b[row * 8 + 1] === '' && b[row * 8 + 2] === '' && b[row * 8 + 3] === '' && !attacked(b, row * 8 + 3, en) && !attacked(b, row * 8 + 2, en)) push(row * 8 + 2, { castle: 'q' });
      }
    }
  } else {
    const dirs = t === 'b' ? DIAG : t === 'r' ? ORTH : DIAG.concat(ORTH);
    for (const [dr, dc] of dirs) { let rr = r + dr, cc = c + dc; while (inb(rr, cc)) { const to = rr * 8 + cc; if (b[to] === '') push(to); else { if (colorOf(b[to]) !== col) push(to); break; } rr += dr; cc += dc; } }
  }
  return out;
}
function applyRaw(s, from, m) { // applique sans vérifier l'échec ; renvoie un nouvel état
  const b = s.b.slice(), ch = b[from], col = colorOf(ch), t = ch.toLowerCase(), to = m.to;
  let cr = s.cr, ep = -1, half = s.half + 1;
  if (t === 'p' || b[to] !== '') half = 0;
  b[to] = ch; b[from] = '';
  if (m.ep) b[to + (col === 0 ? 8 : -8)] = '';
  if (m.promo) b[to] = col === 0 ? m.promo.toUpperCase() : m.promo;
  if (m.castle) { const row = col === 0 ? 7 : 0; if (m.castle === 'k') { b[row * 8 + 5] = b[row * 8 + 7]; b[row * 8 + 7] = ''; } else { b[row * 8 + 3] = b[row * 8]; b[row * 8] = ''; } }
  if (t === 'p' && Math.abs(to - from) === 16) ep = (from + to) / 2;
  const strip = chs => { cr = cr.split('').filter(x => !chs.includes(x)).join(''); };
  if (ch === 'K') strip('KQ'); if (ch === 'k') strip('kq');
  if (from === 63 || to === 63) strip('K'); if (from === 56 || to === 56) strip('Q'); if (from === 7 || to === 7) strip('k'); if (from === 0 || to === 0) strip('q');
  return { b, turn: 1 - s.turn, cr, ep, half, w: null };
}
function chessLegal(s, from) {
  const col = s.turn, out = [];
  for (const m of pseudo(s, from)) { const n = applyRaw(s, from, m); if (!attacked(n.b, kingSq(n.b, col), 1 - col)) out.push(m); }
  return out;
}
function anyLegal(s) { for (let i = 0; i < 64; i++) if (colorOf(s.b[i]) === s.turn && chessLegal(s, i).length) return true; return false; }
function insufficient(b) {
  const rest = b.filter(x => x !== '' && x.toLowerCase() !== 'k'); if (!rest.length) return true;
  return rest.length === 1 && 'bn'.includes(rest[0].toLowerCase());
}
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
function chessFromFen(fen) { // utilisé par les tests
  const [pl, tn, cr, ep] = fen.split(' '); const b = [];
  for (const ch of pl) { if (ch === '/') continue; if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) b.push(''); else b.push(ch); }
  return { b, turn: tn === 'w' ? 0 : 1, cr: cr === '-' ? '' : cr, ep: (!ep || ep === '-') ? -1 : (8 - +ep[1]) * 8 + ep.charCodeAt(0) - 97, half: 0, w: null };
}
function chessPerft(s, d) {
  if (d === 0) return 1; let n = 0;
  for (let i = 0; i < 64; i++) if (colorOf(s.b[i]) === s.turn) for (const m of chessLegal(s, i)) n += chessPerft(applyRaw(s, i, m), d - 1);
  return n;
}
const echecs = {
  init() { const s = chessFromFen(START + ' w KQkq -'); s.last = null; s.check = false; return s; },
  move(s, p, mv) {
    if (s.w !== null) return { ok: false, error: 'Partie terminée.' };
    if (s.turn !== p) return { ok: false, error: 'Ce n’est pas ton tour.' };
    const from = mv && mv.from, to = mv && mv.to, promo = (mv && mv.promo) || 'q';
    if (![from, to].every(x => Number.isInteger(x) && x >= 0 && x < 64)) return { ok: false, error: 'Coup impossible.' };
    const m = chessLegal(s, from).find(x => x.to === to && (!x.promo || x.promo === promo));
    if (!m) return { ok: false, error: 'Coup illégal.' };
    const n = applyRaw(s, from, m); n.last = [from, to];
    n.check = attacked(n.b, kingSq(n.b, n.turn), 1 - n.turn);
    if (!anyLegal(n)) n.w = n.check ? p : -1; else if (insufficient(n.b) || n.half >= 100) n.w = -1;
    return { ok: true, state: n };
  },
  view(s) { return s; }
};

// ---------------- Bataille navale ----------------
const FLEET = [5, 4, 3, 3, 2], NB = 10;
function navaleCheckShips(ships) { // [{x,y,len,h}] -> cases occupées ou null
  if (!Array.isArray(ships) || ships.length !== FLEET.length) return null;
  const lens = ships.map(s => s && s.len).sort((a, b) => b - a);
  if (lens.join() !== FLEET.join()) return null;
  const used = new Set(), cells = [];
  for (const sh of ships) {
    const { x, y, len, h } = sh;
    if (![x, y, len].every(Number.isInteger) || typeof h !== 'boolean') return null;
    const cs = [];
    for (let k = 0; k < len; k++) { const cx = h ? x + k : x, cy = h ? y : y + k; if (cx < 0 || cy < 0 || cx >= NB || cy >= NB) return null; const key = cy * NB + cx; if (used.has(key)) return null; used.add(key); cs.push(key); }
    cells.push(cs);
  }
  return cells; // un tableau de cases par bateau
}
const navale = {
  init() { return { ph: 'place', fleets: [null, null], shots: [[], []], turn: 0, w: null, ready: [false, false] }; },
  // placement : mv = { ships } ; tir : mv = { x, y }
  move(s, p, mv) {
    if (s.w !== null) return { ok: false, error: 'Partie terminée.' };
    const n = JSON.parse(JSON.stringify(s));
    if (s.ph === 'place') {
      if (s.ready[p]) return { ok: false, error: 'Flotte déjà placée.' };
      const cells = navaleCheckShips(mv && mv.ships); if (!cells) return { ok: false, error: 'Placement invalide.' };
      n.fleets[p] = cells; n.ready[p] = true; if (n.ready[0] && n.ready[1]) n.ph = 'play';
      return { ok: true, state: n };
    }
    if (s.turn !== p) return { ok: false, error: 'Ce n’est pas ton tour.' };
    const x = mv && mv.x, y = mv && mv.y;
    if (![x, y].every(Number.isInteger) || x < 0 || y < 0 || x >= NB || y >= NB) return { ok: false, error: 'Tir impossible.' };
    const key = y * NB + x; if (n.shots[p].some(t => t[0] === key)) return { ok: false, error: 'Déjà tiré ici.' };
    const hit = n.fleets[1 - p].some(f => f.includes(key)); n.shots[p].push([key, hit ? 1 : 0]);
    const shotSet = new Set(n.shots[p].filter(t => t[1]).map(t => t[0]));
    if (n.fleets[1 - p].every(f => f.every(k => shotSet.has(k)))) n.w = p; else n.turn = 1 - p;
    return { ok: true, state: n, hit };
  },
  view(s, p) { // chaque joueur ne voit que sa flotte, ses tirs et les bateaux coulés de l'adversaire
    const o = 1 - p, mine = s.fleets[p], shotsOnMe = s.shots[o], myShots = s.shots[p];
    const sunk = [];
    if (s.fleets[o]) { const hitSet = new Set(myShots.filter(t => t[1]).map(t => t[0])); for (const f of s.fleets[o]) if (f.every(k => hitSet.has(k))) sunk.push(f); }
    const reveal = s.w !== null && s.fleets[o] ? s.fleets[o] : null; // en fin de partie on montre la flotte adverse
    return { ph: s.ph, turn: s.turn, w: s.w, ready: s.ready, mine, shotsOnMe, myShots, sunk, reveal };
  }
};

const ENGINES = { morpion, puissance4, echecs, 'bataille-navale': navale };

  g.Engines = { morpion, puissance4, echecs, navale, ENGINES, chessLegal, chessFromFen, navaleCheckShips, FLEET, NB };
})(typeof window !== 'undefined' ? window : globalThis);
