import { usersStore, worldStore, json, readBody, ADMIN_KEY, getSession } from '../lib/store.mjs';

// Catalogue de créatures (rate = cash/seconde, price = coût d'achat)
const CREATURES = {
  zizou:  { rate: 1,   price: 0    },
  ratata: { rate: 4,   price: 60   },
  bombo:  { rate: 12,  price: 280  },
  croco:  { rate: 30,  price: 900  },
  saturn: { rate: 80,  price: 3200 },
  goldo:  { rate: 200, price: 11000 },
};
// Prix de revente chez le vendeur (miroir du client)
const SELL = { zizou: 3, ratata: 30, bombo: 140, croco: 450, saturn: 1600, goldo: 5500 };
const SELLER = { x: 0, z: -10 };
const NUM_PLOTS = 8, MAX_SLOTS = 8;
const LOCK_MS = 15000, LOCK_CYCLE_MS = 45000;   // durée du laser, délai avant de pouvoir le relancer (depuis le début)
const BAT_COOL_MS = 500, BAT_RANGE = 6;
const ACTIVE_MS = 9000;

function hashInt(s){ let h=2166136261; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return (h>>>0); }
function newId(){ return Math.random().toString(36).slice(2,9); }

async function allRecords(ws){
  const { blobs } = await ws.list();
  const out = [];
  for (const b of blobs){
    let r=null; try { r = await ws.get(b.key,{type:'json'}); } catch(e){}
    if (r) out.push([b.key, r]);
  }
  return out;
}

const publicOwn = (c) => c ? { id:c.id, type:c.type, own:true } : null;
const publicItem = (c) => c ? { id: c.id, type: c.type } : null;
function meView(rec, now){
  return { cash:rec.cash, creatures:rec.creatures, carrying:rec.carrying?{id:rec.carrying.id,type:rec.carrying.type,own:!!rec.carrying.own}:null, plot:rec.plot, skin:rec.skin,
           lockLeft:Math.max(0,(rec.lockUntil||0)-now), lockWait:Math.max(0,(rec.lockReady||0)-now),
           bat:true, sell:true, hit:rec.hit||null };
}
function rateOf(creatures){ let s=0; for(const c of (creatures||[])){ const d=CREATURES[c.type]; if(d) s+=d.rate; } return s; }

async function loadOrInit(ws, key, name){
  let rec = null;
  try { rec = await ws.get(key,{type:'json'}); } catch(e){}
  const now = Date.now();
  if (!rec){
    // attribuer une parcelle libre
    const recs = await allRecords(ws);
    const taken = new Set(recs.filter(([k,r])=> (now-(r.ts||0))<ACTIVE_MS).map(([k,r])=>r.plot));
    let plot = hashInt(key)%NUM_PLOTS;
    for (let i=0;i<NUM_PLOTS;i++){ const p=(hashInt(key)+i)%NUM_PLOTS; if(!taken.has(p)){ plot=p; break; } }
    rec = { name, skin: hashInt(key)%100000, plot,
            x:0, z:0, ry:0, cash:0,
            creatures:[{id:newId(), type:'zizou'}], carrying:null,
            ts:now, incomeTs:now };
  }
  rec.name = name;
  return rec;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const body = await readBody(req);
  const { token, action } = body;
  if (!token) return json({ error: 'Non authentifié' }, 401);
  const sess = await getSession(token);
  if (!sess || sess === ADMIN_KEY) return json({ error: 'Session invalide' }, 401);
  const key = sess;
  const user = await usersStore().get(key, { type: 'json' });
  const name = (user && user.name) || 'Joueur';
  const ws = worldStore();
  const now = Date.now();

  const rec = await loadOrInit(ws, key, name);

  // accumulation de revenu depuis le dernier passage (créatures posées sur la base)
  const dt = Math.min(60, Math.max(0, (now - (rec.incomeTs||now))/1000));
  rec.cash = Math.floor((rec.cash||0) + rateOf(rec.creatures)*dt);
  rec.incomeTs = now;

  if (action === 'sync'){
    if (typeof body.x==='number') rec.x=body.x;
    if (typeof body.z==='number') rec.z=body.z;
    if (typeof body.ry==='number') rec.ry=body.ry;
    rec.ts = now;
    await ws.setJSON(key, rec);
    const recs = await allRecords(ws);
    const players = recs
      .filter(([k,r]) => k!==key && (now-(r.ts||0))<ACTIVE_MS)
      .map(([k,r]) => ({ key:k, name:r.name, skin:r.skin, x:r.x||0, z:r.z||0, ry:r.ry||0,
                         plot:r.plot, carrying:publicItem(r.carrying),
                         lockLeft:Math.max(0,(r.lockUntil||0)-now), swing:r.swing||0, hitId:(r.hit&&r.hit.id)||null,
                         creatures:(r.creatures||[]).map(c=>({id:c.id,type:c.type})) }));
    return json({ me:meView(rec, now), players });
  }

  if (action === 'steal'){
    if (rec.carrying) return json({ error:'Déjà en train de porter' }, 400);
    const vkey = body.victimKey, cid = body.creatureId;
    if (!vkey || !cid) return json({ error:'Cible manquante' }, 400);
    let vrec=null; try { vrec = await ws.get(vkey,{type:'json'}); } catch(e){}
    if (!vrec) return json({ error:'Cible introuvable' }, 404);
    if (vkey===key) return json({ error:'Tu ne peux pas te voler toi-même' }, 400);
    if ((vrec.lockUntil||0) > now) return json({ error:'Base verrouillée !' }, 403);
    let item=null;
    const idx=(vrec.creatures||[]).findIndex(c=>c.id===cid);
    if (idx>=0){ item=vrec.creatures[idx]; vrec.creatures.splice(idx,1); }
    else if (vrec.carrying && vrec.carrying.id===cid){ item=vrec.carrying; vrec.carrying=null; }
    if (!item) return json({ error:'Trop tard, déjà volé !' }, 409);
    rec.carrying = { id:item.id, type:item.type, from:vkey };
    await ws.setJSON(vkey, vrec);
    await ws.setJSON(key, rec);
    return json({ ok:true, carrying:publicItem(item), cash:rec.cash, creatures:rec.creatures });
  }

  if (action === 'stealBot'){
    if (rec.carrying) return json({ error:'Déjà en train de porter' }, 400);
    const type = CREATURES[body.type] ? body.type : 'zizou';
    rec.carrying = { id:newId(), type, from:'bot' };
    await ws.setJSON(key, rec);
    return json({ ok:true, carrying:publicItem(rec.carrying) });
  }

  if (action === 'claim'){
    if (!rec.carrying) return json({ error:'Rien à déposer' }, 400);
    rec.creatures.push(publicItem(rec.carrying)); rec.carrying=null;
    await ws.setJSON(key, rec);
    return json({ ok:true, cash:rec.cash, creatures:rec.creatures, carrying:null });
  }

  if (action === 'buy'){
    const type = body.type;
    const def = CREATURES[type];
    if (!def) return json({ error:'Créature inconnue' }, 400);
    if (rec.cash < def.price) return json({ error:'Pas assez de cash' }, 400);
    if ((rec.creatures||[]).length >= MAX_SLOTS) return json({ error:'Base pleine : vends une créature' }, 400);
    rec.cash -= def.price;
    rec.creatures.push({ id:newId(), type });
    await ws.setJSON(key, rec);
    return json({ ok:true, cash:rec.cash, creatures:rec.creatures });
  }

  if (action === 'pickup'){
    if (rec.carrying) return json({ error:'Tu portes déjà quelque chose' }, 400);
    const idx=(rec.creatures||[]).findIndex(c=>c.id===body.creatureId);
    if (idx<0) return json({ error:'Introuvable' }, 404);
    const c=rec.creatures.splice(idx,1)[0];
    rec.carrying = { id:c.id, type:c.type, own:true };
    await ws.setJSON(key, rec);
    return json({ ok:true, carrying:publicOwn(rec.carrying), cash:rec.cash, creatures:rec.creatures });
  }

  if (action === 'sell'){
    // vente de la créature portée (à proximité du vendeur)
    if (rec.carrying && rec.carrying.own){
      const x=+body.x, z=+body.z;
      if (!isFinite(x) || !isFinite(z) || Math.hypot(x-SELLER.x, z-SELLER.z) > 7) return json({ error:'Trop loin du vendeur' }, 400);
      const gain = SELL[rec.carrying.type] || 1;
      rec.cash += gain; rec.carrying = null;
      await ws.setJSON(key, rec);
      return json({ ok:true, gain, cash:rec.cash, creatures:rec.creatures, carrying:null });
    }
    // ancien mode : vente directe d'une créature posée
    const cid = body.creatureId;
    const idx=(rec.creatures||[]).findIndex(c=>c.id===cid);
    if (idx<0) return json({ error:'Tu dois porter la créature à vendre' }, 400);
    const gain = SELL[rec.creatures[idx].type] || 1;
    rec.cash += gain; rec.creatures.splice(idx,1);
    await ws.setJSON(key, rec);
    return json({ ok:true, gain, cash:rec.cash, creatures:rec.creatures });
  }

  if (action === 'lock'){
    if (now < (rec.lockReady||0)){
      return json({ error:'Verrou pas encore prêt', lockLeft:Math.max(0,(rec.lockUntil||0)-now), lockWait:rec.lockReady-now }, 400);
    }
    rec.lockUntil = now + LOCK_MS; rec.lockReady = now + LOCK_CYCLE_MS;
    await ws.setJSON(key, rec);
    return json({ ok:true, lockLeft:LOCK_MS, lockWait:LOCK_CYCLE_MS });
  }

  if (action === 'hit'){
    if (rec.carrying) return json({ error:'Tu as les mains prises' }, 400);
    if (now - (rec.batAt||0) < BAT_COOL_MS) return json({ error:'Trop vite !' }, 429);
    const vkey = body.victimKey;
    if (!vkey || vkey===key) return json({ error:'Cible invalide' }, 400);
    let vrec=null; try { vrec = await ws.get(vkey,{type:'json'}); } catch(e){}
    if (!vrec || now-(vrec.ts||0) > ACTIVE_MS) return json({ error:'Cible introuvable' }, 404);
    const x=+body.x, z=+body.z;
    if (!isFinite(x) || !isFinite(z) || Math.hypot(x-(vrec.x||0), z-(vrec.z||0)) > BAT_RANGE) return json({ error:'Trop loin' }, 400);
    rec.batAt = now; rec.swing = (rec.swing||0) + 1;
    let dropped = null;
    if (vrec.carrying){
      const c = vrec.carrying; vrec.carrying = null; dropped = c.type;
      if (c.own) vrec.creatures.push(publicItem(c));          // sa propre créature retourne dans sa base
      else if (c.from===key) rec.creatures.push(publicItem(c));   // c'est ma propre créature volée : elle me revient
      else if (c.from && c.from!=='bot' && c.from!==vkey){        // une créature volée retourne à son propriétaire
        let orec=null; try { orec = await ws.get(c.from,{type:'json'}); } catch(e){}
        if (orec){ orec.creatures.push(publicItem(c)); await ws.setJSON(c.from, orec); }
      }
    }
    vrec.hit = { id:newId(), x, z, by:name, dropped };
    await ws.setJSON(vkey, vrec);
    await ws.setJSON(key, rec);
    return json({ ok:true, dropped });
  }

  await ws.setJSON(key, rec);
  return json({ error:'Action inconnue' }, 400);
};
