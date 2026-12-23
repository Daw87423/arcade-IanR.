import { getStore } from '@netlify/blobs';
import { usersStore, worldStore, json, readBody, ADMIN_KEY, getSession } from '../lib/store.mjs';

// ==== DÉBUT RÈGLES COMMUNES (texte identique dans brainrot.html et game.mjs : modifier les deux) ====
// rate = $/s, price = prix sur le tapis, sell = prix du vendeur, w = fréquence sur le tapis
const CREATURES={
  zizou:   {name:'Zizou',      rate:1,    price:0,      sell:3,     rar:'Commun',    w:26},
  moustik: {name:'Moustikou',  rate:2,    price:25,     sell:12,    rar:'Commun',    w:20},
  ratata:  {name:'Ratata',     rate:4,    price:60,     sell:30,    rar:'Peu commun',w:18},
  poulet:  {name:'Poulettino', rate:8,    price:150,    sell:75,    rar:'Peu commun',w:14},
  bombo:   {name:'Bombolino',  rate:12,   price:280,    sell:140,   rar:'Rare',      w:11},
  pizza:   {name:'Pizzarino',  rate:20,   price:520,    sell:260,   rar:'Rare',      w:8},
  croco:   {name:'Crocopotame',rate:30,   price:900,    sell:450,   rar:'Épique',    w:6},
  cactus:  {name:'Cactuccio',  rate:48,   price:1700,   sell:850,   rar:'Épique',    w:4.5},
  saturn:  {name:'Saturnin',   rate:80,   price:3200,   sell:1600,  rar:'Légendaire',w:3.5},
  frigo:   {name:'Frigolin',   rate:125,  price:6000,   sell:3000,  rar:'Légendaire',w:2.6},
  goldo:   {name:'Goldo Or',   rate:200,  price:11000,  sell:5500,  rar:'Mythique',  w:2},
  robot:   {name:'Robotello',  rate:360,  price:22000,  sell:11000, rar:'Mythique',  w:1.2},
  pieuvre: {name:'Pieuvrax',   rate:650,  price:45000,  sell:22500, rar:'Mythique',  w:.7},
  fantome: {name:'Fantomolo',  rate:1500, price:120000, sell:60000, rar:'Secret',    w:.3},
  dragon:  {name:'Dragonoir',  rate:4200, price:400000, sell:200000,rar:'Secret',    w:.12},
  cosmo:   {name:'Cosmocorne', rate:13000,price:1500000,sell:750000,rar:'Secret',    w:.05},
};
const ORDER=Object.keys(CREATURES);
const BOT_TYPES=ORDER.filter(t=>CREATURES[t].price<=1700);          // ce que les bots possèdent
// mutations : gains x rate, prix d'achat et de vente x price, p = chance d'apparition
const MUTS={or:{name:'Or',rate:2,price:1.5,p:.06},dia:{name:'Diamant',rate:5,price:3,p:.015},arc:{name:'Arc-en-ciel',rate:10,price:5,p:.004}};
const BASE_SLOTS=8, FLOOR_SLOTS=8;                                  // 8 places, +8 par étage
const UPGRADES={
  floor:{name:'Étage',              prices:[20000,250000]},
  shoes:{name:'Chaussures rapides', prices:[2500,15000,80000]},
  bat:  {name:'Meilleure batte',    prices:[3000,25000]},
  lock: {name:'Verrou plus long',   prices:[5000,30000,150000]},
  trap: {name:'Piège',              prices:[1500], max:3},          // se rachète après usage
};
const LOCK_SECS=[30,40,50,60];
const BELT={every:3200,x0:-11.4,speed:1.6,travel:14300};            // un brainrot toutes les 3,2 s
const EVENT_EVERY=20*60000, EVENT_LEN=90000;
const SELLER={x:0,z:-10};
function h01(n,s){let h=Math.imul(n^0x9E3779B9,0x85EBCA6B)^Math.imul(s+1,0xC2B2AE35);h^=h>>>15;h=Math.imul(h,0x2C1B3C6D);h^=h>>>12;h=Math.imul(h,0x297A2D39);h^=h>>>15;return (h>>>0)/4294967296;}
function eventNo(k){return {type:k%2?'x2':'pluie',start:k*EVENT_EVERY,end:k*EVENT_EVERY+EVENT_LEN};}
function eventAt(t){const e=eventNo(Math.floor(t/EVENT_EVERY));return t<e.end?e:null;}
function doubleMs(a,b){let s=0;for(let k=Math.floor(a/EVENT_EVERY);k*EVENT_EVERY<b;k++){const e=eventNo(k);if(e.type==='x2')s+=Math.max(0,Math.min(b,e.end)-Math.max(a,e.start));}return s;}
// le n-ième brainrot du tapis se déduit de son numéro : tout le monde voit donc le même
function beltItem(n){
  const e=eventAt(n*BELT.every),rain=!!e&&e.type==='pluie',w=t=>CREATURES[t].w*(rain?(CREATURES[t].price>=900?8:CREATURES[t].price>=280?1:0):1);
  let s=0;for(const t of ORDER)s+=w(t);
  let r=h01(n,1)*s,type='zizou';for(const t of ORDER){r-=w(t);if(r<=0){type=t;break;}}
  let q=h01(n,2)/(rain?2:1),m;for(const k of ['arc','dia','or']){if(q<MUTS[k].p){m=k;break;}q-=MUTS[k].p;}
  return m?{type,m}:{type};
}
const known=c=>CREATURES[c.type]||CREATURES.zizou, mutOf=c=>MUTS[c.m]||{rate:1,price:1};
const priceOf=c=>Math.round(known(c).price*mutOf(c).price), sellOf=c=>Math.round(known(c).sell*mutOf(c).price), unitRate=c=>known(c).rate*mutOf(c).rate;
const rateOf=l=>(l||[]).reduce((s,c)=>s+unitRate(c),0);
const rebirthCost=n=>50000*Math.pow(4,n), rebirthMult=n=>Math.pow(1.5,n);
const EMOTES=['GG !','Rends-le !','Salut !','On échange ?','Haha !','Au secours !'];
// ==== FIN RÈGLES COMMUNES ====

const NUM_PLOTS = 8;
const ACTIVE_MS = 9000;         // au-delà, le joueur est considéré comme parti
const LOCK_COOL_MS = 30000;     // recharge après la fin du verrou
const BAT_COOL_MS = 400;        // délai minimal entre deux coups
const BAT_SAFE_MS = 2500;       // répit après avoir été touché
const BAT_RANGE = 6;            // portée large : les positions reçues ont un léger retard
const OFFLINE_RATE = 0.5;       // gains quand on ne joue pas
const OFFLINE_MAX_S = 72*3600;  // au plus 3 jours d'absence comptées
const TRADE_MS = 30000;         // durée de vie d'une offre d'échange

// Chaque joueur est le SEUL à écrire sa propre fiche : une sync ne peut donc rien effacer.
// Ce que les autres lui font (coup, vol, retour, piège) passe par une « boîte aux lettres »,
// et ce qui ne doit arriver qu'une fois passe par claimKey (écriture refusée si la clé existe).
//   world_mail : <joueur>/t:<créature> volée · g:<id> rendue · p:<piège> déclenché
const hitsStore = () => getStore('world_hits');
const mailStore = () => getStore('world_mail');
const beltStore = () => getStore('world_belt');
const tradeStore = () => getStore('world_trades');
const boxOf = (key) => encodeURIComponent(key)+'/';

// Lecture à jour (les Blobs peuvent sinon renvoyer une version périmée) ; repli sur la lecture normale
async function readRec(st, key){
  try { return await st.get(key,{type:'json',consistency:'strong'}); }
  catch(e){ try { return await st.get(key,{type:'json'}); } catch(e2){ return null; } }
}
async function claimKey(st, key, val){ const r = await st.setJSON(key, val, { onlyIfNew:true }); return !(r && r.modified===false); }

function hashInt(s){ let h=2166136261; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return (h>>>0); }
function newId(){ return Math.random().toString(36).slice(2,9); }
const bare = (c) => c.m ? { id:c.id, type:c.type, m:c.m } : { id:c.id, type:c.type };
const num = (v, d) => (typeof v==='number' && Number.isFinite(v)) ? v : d;

// --- places dans la base ---
const lvl = (rec, k) => (rec.up && rec.up[k]) || 0;
const capOf = (rec) => BASE_SLOTS + FLOOR_SLOTS*lvl(rec,'floor');
// places prises : posées + portée + réservées par une offre d'échange en cours
const usedOf = (rec) => rec.creatures.length + (rec.carrying?1:0) + (rec.escrow?Math.max(rec.escrow.give.length,rec.escrow.want.length):0);
const FULL = 'Ta base est pleine';
// Ce qui dépasse attend dans rec.waiting (sans rapporter) et revient dès qu'une place se libère
function fit(rec){
  const cap = capOf(rec);
  while (rec.creatures.length>cap){
    let i=0; rec.creatures.forEach((c,j)=>{ if (unitRate(c)<unitRate(rec.creatures[i])) i=j; });
    rec.waiting.push(rec.creatures.splice(i,1)[0]);
  }
  while (rec.waiting.length && usedOf(rec)<cap) rec.creatures.push(rec.waiting.shift());
}

// --- lecture de tous les joueurs (les absents sont relus moins souvent) ---
const cache = new Map();
async function allRecords(ws, now){
  const { blobs } = await ws.list();
  const out = await Promise.all(blobs.map(async (b) => {
    const c = cache.get(b.key);
    if (c && now-c.at<3000 && now-(c.r.ts||0)>30000) return [b.key, c.r];
    let r=null; try { r = await ws.get(b.key,{type:'json'}); } catch(e){}
    if (r) cache.set(b.key,{ r, at:now });
    return [b.key, r];
  }));
  return out.filter(([,r]) => r);
}
function freePlot(recs, key, now, wish){
  const taken = new Set(recs.filter(([k,r]) => k!==key && (now-(r.ts||0))<ACTIVE_MS).map(([,r]) => r.plot));
  for (let i=0;i<NUM_PLOTS;i++){ const p=(wish+i)%NUM_PLOTS; if (!taken.has(p)) return p; }
  return wish;
}
async function loadOrInit(ws, key, name, now){
  let rec = await readRec(ws, key);
  if (!rec){
    const plot = freePlot(await allRecords(ws,now), key, now, hashInt(key)%NUM_PLOTS);
    rec = { skin: hashInt(key)%100000, plot, x:0, z:0, ry:0, cash:0,
            creatures:[{id:newId(), type:'zizou'}], carrying:null, ts:now, incomeTs:now };
  }
  rec.name = name;
  rec.creatures = rec.creatures||[]; rec.waiting = rec.waiting||[]; rec.up = rec.up||{}; rec.done = rec.done||{};
  rec.rb = rec.rb||0; rec.cash = rec.cash||0;
  return rec;
}

function lockInfo(r, now){
  const until = r.lockUntil||0;   // durées restantes plutôt que des heures : l'horloge des joueurs peut être déréglée
  return { lockLeft: Math.max(0, until-now), lockWait: until ? Math.max(0, until+LOCK_COOL_MS-now) : 0 };
}

function addIncome(rec, now){
  const from = rec.incomeTs||now, gap = Math.max(0, now-from), rate = rateOf(rec.creatures)*rebirthMult(rec.rb);
  let gain;
  if (gap>15000){
    gain = rate*Math.min(gap/1000, OFFLINE_MAX_S)*OFFLINE_RATE;
    if (gap>60000 && gain>=1) rec.away = { gain:Math.floor(gain+((rec.away&&rec.away.gain)||0)) };
  } else gain = rate*(gap+doubleMs(from,now))/1000;
  rec.cash += gain; rec.incomeTs = now;
}

// Applique le dernier coup reçu : la créature portée retourne à son propriétaire
async function settleHit(ws, key, rec, now){
  const h = await readRec(hitsStore(), key);
  if (!h || h.id===rec.lastHit || now-h.ts>15000) return;
  const item = rec.carrying;
  rec.lastHit = h.id;
  rec.hit = { id:h.id, ts:h.ts, by:h.by, x:h.x, z:h.z, f:h.f||0, dropped: item ? { type:item.type, m:item.m } : null };
  rec.carrying = null;
  if (item && item.own) rec.creatures.push(bare(item));   // c'était la sienne : retour dans sa base
  else if (item && item.from && item.from!==key) await mailStore().setJSON(boxOf(item.from)+'g:'+h.id, bare({ ...item, id:h.id }));
  await ws.setJSON(key, rec);
}
// Relève la boîte aux lettres ; renvoie les clés à effacer une fois la fiche enregistrée
async function readMail(key, rec, now){
  const old = [], box = boxOf(key), seen = new Set();
  try {
    const { blobs } = await mailStore().list({ prefix: box });
    for (const b of blobs){
      const k = b.key.slice(box.length), id = k.slice(2); seen.add(k);
      if (rec.done[k]){ if (now-rec.done[k]>10000) old.push(b.key); continue; }   // déjà traité : effacé un peu plus tard
      if (k[0]==='t'){
        rec.creatures = rec.creatures.filter(c => c.id!==id);
        if (rec.carrying && rec.carrying.own && rec.carrying.id===id) rec.carrying = null;
      } else if (k[0]==='g'){
        const it = await readRec(mailStore(), b.key);
        if (!it) continue;
        rec.waiting.push(it);
      } else if (k[0]==='p'){
        if (rec.trapId===id){ rec.traps = Math.max(0,(rec.traps||0)-1); rec.trapId = newId(); rec.trapHit = now; }
      }
      rec.done[k] = now;
    }
  } catch(e){}
  for (const k in rec.done) if (!seen.has(k) && now-rec.done[k]>60000) delete rec.done[k];
  return old;
}
// Termine l'offre d'échange du joueur : acceptée, refusée ou expirée
async function settleTrade(rec, now, cancel){
  const e = rec.escrow; if (!e) return;
  let res = await readRec(tradeStore(), e.id);
  if (!res && (cancel || now-e.ts>TRADE_MS)){
    const mine = { state: cancel ? 'cancel' : 'expire' };
    res = await claimKey(tradeStore(), e.id, mine) ? mine : await readRec(tradeStore(), e.id);
  }
  if (!res) return;
  rec.escrow = null;
  if (res.state==='ok'){ rec.waiting.push(...res.items); rec.cash += res.cash||0; }
  else { rec.waiting.push(...e.give); rec.cash += e.cash; }
  rec.tradeMsg = { id:e.id, state:res.state, name:e.toName, ts:now };
  rec.tradeKeys = [...(rec.tradeKeys||[]), e.id];
  while (rec.tradeKeys.length>4){ const k = rec.tradeKeys.shift(); try { await tradeStore().delete(k); } catch(x){} }
}
const isTaken = (owner, id) => readRec(mailStore(), boxOf(owner)+'t:'+id);
// Retrouve les créatures demandées dans une fiche ; null s'il en manque une
async function pickItems(owner, rec, ids){
  const list = [...new Set(Array.isArray(ids)?ids:[])].slice(0,4).map(id => rec.creatures.find(c => c.id===id));
  if (list.some(c => !c)) return null;
  for (const c of list) if (await isTaken(owner, c.id)) return null;
  return list.map(bare);
}
const money = (v) => Math.max(0, Math.min(1e15, Math.floor(num(Number(v),0))));

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const body = await readBody(req);
  const { token, action } = body;
  if (!token) return json({ error: 'Non authentifié' }, 401);
  const key = await getSession(token);   // vérifie aussi l'expiration de la session
  if (!key || key === ADMIN_KEY) return json({ error: 'Session invalide' }, 401);
  const user = await usersStore().get(key, { type: 'json' });
  const name = (user && user.name) || 'Joueur';
  const ws = worldStore();
  const now = Date.now();

  const rec = await loadOrInit(ws, key, name, now);
  await settleHit(ws, key, rec, now);
  addIncome(rec, now);

  const mine = () => ({ cash:Math.floor(rec.cash), creatures:rec.creatures.map(bare), carrying:rec.carrying, cap:capOf(rec), waiting:rec.waiting.length });
  const done = async (extra) => { fit(rec); await ws.setJSON(key, rec); return json({ ok:true, ...mine(), ...extra }); };
  const no = (error, status) => json({ error, cash:Math.floor(rec.cash) }, status||400);

  if (action === 'sync'){
    const back = now-(rec.ts||0)>=ACTIVE_MS;
    rec.x = num(body.x,rec.x); rec.z = num(body.z,rec.z); rec.ry = num(body.ry,rec.ry);
    rec.lvl = Math.max(0, Math.min(2, num(body.lvl,0)|0));
    if (EMOTES[body.emote]) rec.emote = { i:body.emote, ts:now };
    rec.ts = now;
    const old = await readMail(key, rec, now);
    await settleTrade(rec, now);
    fit(rec);
    const recs = await allRecords(ws, now);
    if (back) rec.plot = freePlot(recs, key, now, rec.plot);   // sa base a pu être prise pendant son absence
    const away = rec.away; rec.away = null;
    await ws.setJSON(key, rec);
    cache.set(key,{ r:rec, at:now });
    for (const k of old){ try { await mailStore().delete(k); } catch(e){} }

    const others = recs.filter(([k,r]) => k!==key && (now-(r.ts||0))<ACTIVE_MS);
    const players = others.map(([k,r]) => ({ key:k, name:r.name, skin:r.skin, x:r.x||0, z:r.z||0, ry:r.ry||0, lvl:r.lvl||0,
      plot:r.plot, carrying:r.carrying ? bare(r.carrying) : null, lockLeft:lockInfo(r,now).lockLeft,
      swing:r.batTs||0, hitId:r.hit ? r.hit.id : null, rb:r.rb||0, floor:lvl(r,'floor'), trap:(r.traps||0)>0,
      emote:r.emote && now-r.emote.ts<4000 ? r.emote : null, creatures:(r.creatures||[]).map(bare) }));
    const offers = others.filter(([,r]) => r.escrow && r.escrow.to===key && now-r.escrow.ts<TRADE_MS-1500)
      .map(([k,r]) => ({ id:r.escrow.id, from:k, name:r.name, give:r.escrow.give, cash:r.escrow.cash, want:r.escrow.want, wantCash:r.escrow.wantCash }));
    const cur = Math.floor(now/BELT.every), sold = [];
    for (const [k,r] of recs) for (const n of ((k===key?rec:r).bought||[])) if (n>cur-8) sold.push(n);
    const top = recs.map(([k,r]) => k===key ? rec : r).filter(r => r.name).sort((a,b) => (b.cash||0)-(a.cash||0)).slice(0,5)
      .map(r => ({ name:r.name, cash:Math.floor(r.cash||0), rb:r.rb||0 }));
    return json({ now:Date.now(), players, offers, sold, top, me:{ ...mine(), plot:rec.plot, skin:rec.skin, ...lockInfo(rec,now), bat:true, sell:true, v2:true,
      up:{ ...rec.up, trap:rec.traps||0 }, rb:rec.rb, away, trapHit:rec.trapHit||0, offer:rec.escrow ? { id:rec.escrow.id } : null, tradeMsg:rec.tradeMsg||null,
      hit: rec.hit && now-rec.hit.ts<6000 ? rec.hit : null } });
  }

  if (action === 'steal'){
    if (rec.carrying) return no('Déjà en train de porter');
    if (usedOf(rec)>=capOf(rec)) return no(FULL);
    const vkey = body.victimKey, cid = body.creatureId;
    if (!vkey || !cid || vkey===key) return no('Cible manquante');
    const vrec = await readRec(ws, vkey);
    if (!vrec) return no('Cible introuvable', 404);
    const found = (vrec.creatures||[]).find(c=>c.id===cid);
    if (found && (vrec.lockUntil||0)>now) return no('Base verrouillée !', 423);
    if (!found || !await claimKey(mailStore(), boxOf(vkey)+'t:'+cid, { by:key, ts:now })) return no('Trop tard, déjà volé !', 409);
    rec.carrying = { ...bare(found), from:vkey };   // « from » : pour la rendre si le voleur se fait frapper
    return done();
  }

  if (action === 'stealBot'){
    if (rec.carrying) return no('Déjà en train de porter');
    if (usedOf(rec)>=capOf(rec)) return no(FULL);
    if (!BOT_TYPES.includes(body.type)) return no('Impossible');
    rec.carrying = { id:newId(), type:body.type };
    return done();
  }

  if (action === 'claim'){
    if (!rec.carrying) return no(rec.hit && now-rec.hit.ts<6000 ? 'Tu l’as lâché !' : 'Rien à déposer');
    rec.creatures.push(bare(rec.carrying)); rec.carrying = null;
    return done();
  }

  // Achat du n-ième brainrot du tapis : le premier arrivé l'emporte
  if (action === 'buy'){
    const n = body.n;
    if (!Number.isInteger(n)) return no('Recharge la page pour la nouvelle version');
    const t0 = n*BELT.every;
    if (now<t0-1500 || now>t0+BELT.travel+1500) return no('Il est déjà parti', 409);
    const c = beltItem(n), price = priceOf(c);
    if (usedOf(rec)>=capOf(rec)) return no(FULL);
    if (rec.cash<price) return no('Pas assez d’argent');
    if (!await claimKey(beltStore(), 'n'+n, { by:key })) return no('Trop tard, déjà acheté !', 409);
    rec.cash -= price;
    rec.creatures.push({ id:newId(), ...c });
    rec.bought = [...(rec.bought||[]), n];
    const old = rec.bought.filter(x => x<Math.floor(now/BELT.every)-20);
    rec.bought = rec.bought.filter(x => !old.includes(x));
    for (const x of old){ try { await beltStore().delete('n'+x); } catch(e){} }
    return done();
  }

  // Prendre en main une créature de SA base (pour la vendre ou la reposer)
  if (action === 'pickup'){
    if (rec.carrying) return no('Tu as déjà les mains prises');
    const idx = rec.creatures.findIndex(c=>c.id===body.creatureId);
    if (idx<0 || await isTaken(key, body.creatureId)) return no('Il n’est plus dans ta base', 409);
    rec.carrying = { ...bare(rec.creatures.splice(idx,1)[0]), own:true };
    return done();
  }

  // Vendre la créature portée, seulement si elle vient de sa propre base
  if (action === 'sell'){
    const item = rec.carrying;
    if (!item) return no(rec.hit && now-rec.hit.ts<6000 ? 'Tu l’as lâché !' : 'Rien à vendre');
    if (!item.own) return no('Dépose-le d’abord dans ta base', 403);
    rec.x = num(body.x,rec.x); rec.z = num(body.z,rec.z);
    if (Math.hypot(rec.x-SELLER.x,rec.z-SELLER.z)>7) return no('Trop loin du vendeur', 409);
    const gain = sellOf(item);
    rec.cash += gain; rec.carrying = null;
    return done({ gain });
  }

  if (action === 'upgrade'){
    const u = UPGRADES[body.item];
    if (!u) return no('Objet inconnu');
    if (body.item==='trap'){
      if ((rec.traps||0)>=u.max) return no('Tu as déjà '+u.max+' pièges');
      if (rec.cash<u.prices[0]) return no('Pas assez d’argent');
      rec.cash -= u.prices[0]; rec.traps = (rec.traps||0)+1; rec.trapId = rec.trapId||newId();
    } else {
      const l = lvl(rec, body.item);
      if (l>=u.prices.length) return no('Déjà au maximum');
      if (rec.cash<u.prices[l]) return no('Pas assez d’argent');
      rec.cash -= u.prices[l]; rec.up[body.item] = l+1;
    }
    return done({ up:{ ...rec.up, trap:rec.traps||0 } });
  }

  // Le joueur qui marche sur le piège d'une base le déclenche (une seule fois par piège)
  if (action === 'trapped'){
    const v = body.ownerKey && body.ownerKey!==key ? await readRec(ws, body.ownerKey) : null;
    if (!v || !((v.traps||0)>0) || !await claimKey(mailStore(), boxOf(body.ownerKey)+'p:'+v.trapId, { by:key, ts:now })) return no('Pas de piège', 409);
    return done();
  }

  if (action === 'rebirth'){
    if (rec.carrying) return no('Pose d’abord ce que tu portes');
    if (rec.escrow) return no('Termine d’abord ton échange');
    if (rec.cash<rebirthCost(rec.rb)) return no('Pas assez d’argent');
    rec.rb += 1; rec.cash = 0; rec.waiting = []; rec.creatures = [{ id:newId(), type:'zizou' }];
    return done({ rb:rec.rb });
  }

  // --- échanges : ce que l'on propose est mis de côté tant que l'autre n'a pas répondu ---
  if (action === 'tradeOffer'){
    if (rec.escrow) return no('Tu as déjà une offre en cours');
    const to = body.to, v = to && to!==key ? await readRec(ws, to) : null;
    if (!v || now-(v.ts||0)>=ACTIVE_MS) return no('Joueur parti', 404);
    const give = await pickItems(key, rec, body.give), want = await pickItems(to, v, body.want), cash = money(body.cash), wantCash = money(body.wantCash);
    if (!give || !want) return no('Un des brainrots n’est plus là', 409);
    if (!give.length && !want.length) return no('Choisis au moins un brainrot');
    if (cash>rec.cash) return no('Pas assez d’argent');
    if (usedOf(rec)-give.length+Math.max(give.length,want.length)>capOf(rec)) return no(FULL);
    rec.creatures = rec.creatures.filter(c => !give.some(g => g.id===c.id));
    rec.cash -= cash;
    rec.escrow = { id:newId()+newId(), to, toName:v.name, give, cash, want, wantCash, ts:now };
    return done({ offer:{ id:rec.escrow.id } });
  }
  if (action === 'tradeCancel'){ await settleTrade(rec, now, true); return done(); }
  if (action === 'tradeAnswer'){
    const p = body.from ? await readRec(ws, body.from) : null, e = p && p.escrow;
    if (!e || e.id!==body.id || e.to!==key || now-e.ts>TRADE_MS) return no('Cette offre a expiré', 409);
    if (!body.accept){ await claimKey(tradeStore(), e.id, { state:'no' }); return done(); }
    const want = await pickItems(key, rec, e.want.map(c => c.id));
    if (!want) return no('Un de tes brainrots n’est plus là', 409);
    if (rec.cash<e.wantCash) return no('Pas assez d’argent');
    if (usedOf(rec)-want.length+e.give.length>capOf(rec)) return no(FULL);
    const fresh = (c) => ({ ...bare(c), id:newId() });
    if (!await claimKey(tradeStore(), e.id, { state:'ok', items:want.map(fresh), cash:e.wantCash })) return no('Cette offre a expiré', 409);
    rec.creatures = rec.creatures.filter(c => !want.some(w => w.id===c.id)).concat(e.give.map(fresh));
    rec.cash += e.cash-e.wantCash;
    return done();
  }
  // Un bot accepte si on lui donne au moins 10 % de plus que ce qu'il cède
  if (action === 'tradeBot'){
    const give = await pickItems(key, rec, body.give), want = (Array.isArray(body.want)?body.want:[]).slice(0,4), cash = money(body.cash);
    if (!give || !want.length || want.some(t => !BOT_TYPES.includes(t))) return no('Échange impossible');
    if (cash>rec.cash) return no('Pas assez d’argent');
    if (usedOf(rec)-give.length+want.length>capOf(rec)) return no(FULL);
    const v = (l) => l.reduce((s,c) => s+2*sellOf(c), 0);
    if (v(give)+cash<1.1*v(want.map(type => ({type})))) return no('Non merci, ce n’est pas assez !', 409);
    rec.creatures = rec.creatures.filter(c => !give.some(g => g.id===c.id)).concat(want.map(type => ({ id:newId(), type })));
    rec.cash -= cash;
    return done();
  }

  if (action === 'hit'){
    if (rec.carrying) return no('Tu as les mains prises');
    if (now-(rec.batTs||0)<BAT_COOL_MS) return no('Trop rapide', 429);
    const vkey = body.victimKey;
    if (!vkey || vkey===key) return no('Cible manquante');
    rec.x = num(body.x,rec.x); rec.z = num(body.z,rec.z);
    rec.batTs = now;
    await ws.setJSON(key, rec);
    const [v, last] = await Promise.all([readRec(ws, vkey), readRec(hitsStore(), vkey)]);
    if (!v || now-(v.ts||0)>=ACTIVE_MS) return no('Joueur parti', 404);
    if (Math.hypot((v.x||0)-rec.x,(v.z||0)-rec.z)>BAT_RANGE+lvl(rec,'bat')*.5) return no('Trop loin', 409);
    if (last && now-last.ts<BAT_SAFE_MS) return no('Déjà sonné', 409);
    await hitsStore().setJSON(vkey, { id:newId(), ts:now, by:name, x:rec.x, z:rec.z, f:lvl(rec,'bat') });
    return json({ ok:true, dropped: v.carrying ? { type:v.carrying.type, m:v.carrying.m } : null });
  }

  if (action === 'lock'){
    if (lockInfo(rec,now).lockWait>0) return json({ error:'Verrou en recharge', ...lockInfo(rec,now) }, 429);
    rec.lockUntil = now+LOCK_SECS[lvl(rec,'lock')]*1000;
    return done(lockInfo(rec,now));
  }

  return no('Action inconnue');
};
