// ============ Helper d'authentification + présence + messages, partagé ============
(function () {
  const TOKEN_KEY = 'arcade_token';
  const NAME_KEY = 'arcade_name';
  let hbTimer = null, lastMsgTs = 0, lastNewsTs = 0, firstPoll = true;

  function toastHost() {
    let h = document.getElementById('arcadeToasts');
    if (!h) {
      h = document.createElement('div');
      h.id = 'arcadeToasts';
      h.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none';
      document.body.appendChild(h);
    }
    return h;
  }
  // Bandeau « serveur injoignable » (apparaît seulement si le navigateur est en ligne mais que le serveur ne répond pas)
  let netTimer = null;
  function netBanner(show) {
    let b = document.getElementById('arcNet');
    if (!show) { if (b) { b.remove(); } clearTimeout(netTimer); netTimer = null; return; }
    if (b || !document.body) return;
    b = document.createElement('div'); b.id = 'arcNet'; b.setAttribute('role', 'status');
    b.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:100001;background:#2a1220;border:1px solid #ff5a5f;color:#ffd6d8;padding:9px 16px;border-radius:12px;font:600 13px system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);max-width:92vw;text-align:center';
    b.textContent = 'Serveur injoignable — on réessaie automatiquement. Tu peux continuer à jouer.';
    document.body.appendChild(b);
  }
  function esc(s){ return String(s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])); }
  function showToast(title, text, icon) {
    const t = document.createElement('div');
    t.style.cssText = 'pointer-events:auto;max-width:340px;background:#12121f;border:1px solid rgba(176,107,255,.5);border-left:4px solid #b06bff;color:#f0f2ff;border-radius:12px;padding:12px 14px;box-shadow:0 14px 40px rgba(0,0,0,.5);font-family:system-ui,-apple-system,sans-serif;font-size:14px;opacity:0;transform:translateY(-8px);transition:opacity .2s,transform .2s';
    t.innerHTML = '<div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#b06bff;font-weight:700;margin-bottom:3px">' + (icon || '✉') + ' ' + esc(title) + '</div>' + esc(text);
    toastHost().appendChild(t);
    requestAnimationFrame(() => { t.style.opacity = '1'; t.style.transform = 'translateY(0)'; });
    setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 250); }, 7000);
  }

  const Arcade = {
    token() { return localStorage.getItem(TOKEN_KEY); },
    name() { return localStorage.getItem(NAME_KEY); },
    setSession(token, name) { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(NAME_KEY, name); this.startHeartbeat(); },
    clear() { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(NAME_KEY); this.stopHeartbeat(); },
    showToast,
    async api(path, body) {
      try {
        const r = await fetch('/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
        let d = {}; try { d = await r.json(); } catch (_) {}
        if (r.status >= 500) { if (navigator.onLine !== false) netBanner(true); } else netBanner(false);
        // session expirée ou supprimée (ex. mot de passe changé ailleurs) : retour à l'écran de connexion
        if (r.status === 401 && d && d.error === 'Session invalide' && !/(^|\/)(index\.html)?$/.test(location.pathname)) { this.clear(); location.replace('index.html'); }
        if (path === 'score' && r.ok && d && d.scores) { try { Arcade._onScore(d); } catch (_) {} }
        return { ok: r.ok, status: r.status, data: d };
      } catch (e) {
        if (navigator.onLine !== false) { netBanner(true); clearTimeout(netTimer); netTimer = setTimeout(() => netBanner(false), 20000); }
        return { ok: false, status: 0, data: { error: 'Connexion au serveur impossible.' } };
      }
    },
    async loadBest(game) {
      const t = this.token();
      if (!t) { location.replace('index.html'); return 0; }
      const { ok, status, data } = await this.api('score', { token: t, game, score: 0, open: true });
      if (!ok && (status === 401 || status === 403)) { this.clear(); location.replace('index.html'); return 0; }
      if (!ok) { showToast('Connexion', 'Serveur injoignable : ton record n’a pas pu être chargé. Tu peux quand même jouer.'); return 0; }
      return (data && data.best) || 0;
    },
    async saveBest(game, score) {
      const t = this.token(); if (!t) return;
      await this.api('score', { token: t, game, score });
    },
    // Lecture du record sans compter une partie lancée
    async getBest(game) {
      const t = this.token(); if (!t) return 0;
      const { ok, data } = await this.api('score', { token: t, game, score: 0 });
      return ok && data ? (data.best || 0) : 0;
    },
    // +1 sur un compteur cumulé (victoires, etc.)
    async bump(game) {
      const t = this.token(); if (!t) return;
      Arcade._dayAdd(game, 1);
      const b = await this.getBest(game);
      await this.saveBest(game, b + 1);
    },
    // Envoi d'un score en cours de partie : seulement s'il progresse, au plus toutes les 5 s
    report(game, score) {
      score = Math.floor(Number(score)); if (!(score > 0)) return;
      const st = (this._rep = this._rep || {}); const r = (st[game] = st[game] || { sent: 0, pend: 0, t: 0 });
      if (score <= r.sent) return; r.pend = Math.max(r.pend, score);
      if (r.timer) return;
      const go = () => { r.timer = null; if (r.pend > r.sent) { r.sent = r.pend; r.t = Date.now(); this.saveBest(game, r.sent); } };
      const wait = Math.max(0, 5000 - (Date.now() - r.t)); r.timer = setTimeout(go, wait);
      if (!r.hooked) { r.hooked = true; this.onHide(() => { if (r.timer) { clearTimeout(r.timer); go(); } }); }
    },
    // Succès débloqué (liste blanche côté serveur)
    async ach(id) {
      const t = this.token(); if (!t) return;
      this._ach = this._ach || {}; if (this._ach[id]) return; this._ach[id] = 1;
      await this.api('score', { token: t, ach: id });
    },
    // Présence (toutes les 12 s) + remontée des messages de l'admin
    startHeartbeat() {
      if (hbTimer) return;
      const tick = async () => {
        const t = this.token(); if (!t) return;
        if (localStorage.getItem('arcade_isadmin')) return; // l'admin ne pointe pas comme joueur
        const playing = !/Arcade/.test(document.title); // une page de jeu => true
        await this.api('presence', { token: t, playing });
        const { ok, data } = await this.api('account', { token: t, action: 'messages' });
        if (ok && data && data.messages) {
          const adminMsgs = data.messages.filter(m => m.from === 'admin');
          if (!firstPoll) { for (const m of adminMsgs) { if ((m.ts || 0) > lastMsgTs) showToast('Administrateur', m.text); } }
          for (const m of adminMsgs) lastMsgTs = Math.max(lastMsgTs, m.ts || 0);
        }
        const news = await this.api('news', { token: t, action: 'list' });
        if (news.ok && news.data && news.data.feed) {
          const posts = news.data.feed.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
          if (!firstPoll) { for (const p of posts) { if ((p.ts || 0) > lastNewsTs) showToast('Fil d’actualités', p.text); } }
          for (const p of posts) lastNewsTs = Math.max(lastNewsTs, p.ts || 0);
        }
        firstPoll = false;
      };
      tick(); hbTimer = setInterval(tick, 12000);
    },
    stopHeartbeat() { if (hbTimer) { clearInterval(hbTimer); hbTimer = null; } firstPoll = true; lastMsgTs = 0; lastNewsTs = 0; },
  };
  /* Croix directionnelle + boutons d'action à l'écran (téléphones/tablettes seulement).
     Arcade.touchPad({ up:'w', down:'s', left:'a', right:'d', repeat:150, buttons:[{label:'💣', key:' '}] })
     Elle simule des touches clavier : le jeu n'a rien d'autre à gérer. */
  /* Réglages globaux (son, effets lumineux, taille des boutons tactiles) : stockés dans le navigateur, appliqués par chaque page. */
  const ST_KEY = 'arcade_settings', ST_DEF = { sound: true, fx: true, tsize: 'M', theme: 'dark', neon: 'rose' };
  Arcade.NEONS = { rose: ['Rose', '#ff3df0', '255,61,240'], cyan: ['Cyan', '#23e7ff', '35,231,255'], vert: ['Vert', '#39ff9e', '57,255,158'], citron: ['Citron', '#b6ff3c', '182,255,60'], jaune: ['Jaune', '#ffe21a', '255,226,26'], orange: ['Orange', '#ff8a2b', '255,138,43'], rouge: ['Rouge', '#ff3b4e', '255,59,78'], violet: ['Violet', '#a766ff', '167,102,255'], bleu: ['Bleu', '#3d7bff', '61,123,255'], glace: ['Blanc glacé', '#e6f4ff', '230,244,255'] };
  Arcade.settings = function () { let o = {}; try { o = JSON.parse(localStorage.getItem(ST_KEY)) || {}; } catch (_) {} return Object.assign({}, ST_DEF, o); };
  Arcade.setSettings = function (o) { const n = Object.assign(Arcade.settings(), o); try { localStorage.setItem(ST_KEY, JSON.stringify(n)); } catch (_) {} Arcade.applySettings(); return n; };
  Arcade.applySettings = function () {
    const st = Arcade.settings(), de = document.documentElement;
    de.setAttribute('data-fx', st.fx ? 'on' : 'off');
    de.setAttribute('data-theme', st.theme === 'light' || st.theme === 'neon' ? st.theme : 'dark');
    const nc = Arcade.NEONS[st.neon] || Arcade.NEONS.rose; de.style.setProperty('--neon', nc[1]); de.style.setProperty('--nr', nc[2]);
    de.style.setProperty('--arcpad-scale', st.tsize === 'S' ? '.8' : st.tsize === 'L' ? '1.25' : '1');
    window.__arcSound = !!st.sound; window.__arcFx = !!st.fx;
    document.querySelectorAll('audio,video').forEach(m => { m.muted = !st.sound; });
  };
  (function patchOnce() {
    if (window.__arcPatched) return; window.__arcPatched = true;
    // Son : la sortie des jeux passe par un gain à 0 quand le son est coupé (réglage relu en direct)
    try {
      const proto = (window.BaseAudioContext || window.AudioContext || {}).prototype, d = proto && Object.getOwnPropertyDescriptor(proto, 'destination');
      if (d && d.get) Object.defineProperty(proto, 'destination', { configurable: true, get() {
        if (!this.__arcGain) { const real = d.get.call(this); const g = this.createGain(); g.connect(real); this.__arcGain = g; this.__arcGainTimer = setInterval(() => { try { g.gain.value = window.__arcSound === false ? 0 : 1; } catch (_) {} }, 400); }
        try { this.__arcGain.gain.value = window.__arcSound === false ? 0 : 1; } catch (_) {}
        return this.__arcGain;
      } });
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () { if (window.__arcSound === false) this.muted = true; return play.apply(this, arguments); };
    } catch (_) {}
    // Effets lumineux : les lueurs dessinées en canvas (shadowBlur) sont supprimées quand ils sont réduits
    try {
      const cp = CanvasRenderingContext2D.prototype, sb = Object.getOwnPropertyDescriptor(cp, 'shadowBlur');
      Object.defineProperty(cp, 'shadowBlur', { configurable: true, get() { return sb.get.call(this); }, set(v) { sb.set.call(this, window.__arcFx === false ? 0 : v); } });
    } catch (_) {}
    const css = document.createElement('style');
    css.textContent = ':root[data-fx=off] *{animation-duration:.001s!important;animation-iteration-count:1!important;text-shadow:none!important;box-shadow:none!important;filter:none!important;transition-duration:.001s!important}'
      + '#arcPad .dp,#arcPad .ab{transform:scale(var(--arcpad-scale,1))}#arcPad .dp{transform-origin:left bottom}#arcPad .ab{transform-origin:right bottom}';
    document.head.appendChild(css);
  })();
  Arcade.applySettings();
  /* Arcade.onHide(fn) : appelle fn quand l'onglet est masqué ou que le téléphone se verrouille (pour mettre en pause). */
  Arcade.onHide = function (fn) {
    const h = () => { if (document.hidden) { try { fn(); } catch (_) {} } };
    document.addEventListener('visibilitychange', h); addEventListener('pagehide', () => { try { fn(); } catch (_) {} });
  };
  Arcade.touchPad = function (o) {
    if (!window.matchMedia || !matchMedia('(pointer:coarse)').matches || document.getElementById('arcPad')) return;
    const st = document.createElement('style');
    st.textContent = '#arcPad{position:fixed;left:0;right:0;bottom:0;z-index:50;display:flex;justify-content:space-between;align-items:flex-end;padding:10px 14px calc(10px + env(safe-area-inset-bottom));pointer-events:none;user-select:none;-webkit-user-select:none;touch-action:none}'
      + '#arcPad .dp{display:grid;grid-template-columns:repeat(3,56px);grid-template-rows:repeat(3,56px);gap:4px}'
      + '#arcPad .ab{display:flex;flex-direction:column;gap:10px}'
      + '#arcPad button{pointer-events:auto;border:1px solid rgba(120,255,200,.45);background:rgba(10,14,30,.72);color:#bfffe6;font-size:22px;border-radius:14px;width:56px;height:56px;touch-action:none;-webkit-tap-highlight-color:transparent;backdrop-filter:blur(3px)}'
      + '#arcPad .ab button{width:72px;height:72px;border-radius:50%;font-size:28px}'
      + '#arcPad button.on{background:rgba(60,255,170,.35)}';
    document.head.appendChild(st);
    const root = document.createElement('div'); root.id = 'arcPad';
    const dp = document.createElement('div'); dp.className = 'dp';
    const ab = document.createElement('div'); ab.className = 'ab';
    const fire = (type, key) => dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
    const bind = (btn, key, rep) => {
      let t = null;
      const down = e => { e.preventDefault(); if (t !== null) return; btn.classList.add('on'); fire('keydown', key); if (navigator.vibrate) navigator.vibrate(8); if (rep) t = setInterval(() => fire('keydown', key), rep); else t = -1; };
      const up = e => { if (e) e.preventDefault(); if (t === null) return; if (t > 0) clearInterval(t); t = null; btn.classList.remove('on'); fire('keyup', key); };
      btn.addEventListener('pointerdown', down); ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => btn.addEventListener(n, up));
      btn.addEventListener('contextmenu', e => e.preventDefault());
    };
    const cells = [[null], ['up', '▲'], [null], ['left', '◀'], [null], ['right', '▶'], [null], ['down', '▼'], [null]];
    cells.forEach(c => {
      if (!c[0]) { dp.appendChild(document.createElement('span')); return; }
      const b = document.createElement('button'); b.textContent = c[1]; b.setAttribute('aria-label', c[0]);
      if (o[c[0]]) bind(b, o[c[0]], o.repeat || 0); dp.appendChild(b);
    });
    (o.buttons || []).forEach(x => { const b = document.createElement('button'); b.textContent = x.label; if (x.title) b.setAttribute('aria-label', x.title); bind(b, x.key, x.repeat || 0); ab.appendChild(b); });
    root.appendChild(dp); root.appendChild(ab); document.body.appendChild(root);
  };
  // ---------- Succès (partagés : profil + notifications) ----------
  let catP = null;
  const catalog = () => catP || (catP = fetch('games.json', { cache: 'no-cache' }).then(r => r.json()).then(j => j.games || []).catch(() => []));
  // ctx : { sc, pl, op, ac, top, keys, daily }  → [[catégorie, [[icône, nom, description, valeur, objectif]]]]
  // Succès par jeu : [id, clés de score, icône, nom, description ({n} = palier), 4 paliers, 4 noms, nombre de parties pour « Fidèle »]
  const GAME_ACH = [
    ["snake",["snake"],"\ud83d\udc0d","Snake","Atteindre {n} points",[10, 25, 50, 100],["Petite faim", "Gourmand", "Anaconda", "Serpent légendaire"],20],
    ["sucre-frenesie",["sucre-frenesie"],"\ud83c\udf6c","Sucré Frénésie","Atteindre le niveau {n}",[2, 4, 7, 10],["Première bonbonnière", "Bec sucré", "Maître confiseur", "Roi du sucre"],15],
    ["terra-blocs",["terra-blocs"],"\ud83c\udf0d","Terra Blocs","Vivre {n} jour(s) dans un monde",[1, 3, 7, 15],["Première aube", "Campeur", "Habitant", "Vieux sage des blocs"],10],
    ["2048",["2048"],"\ud83d\udd22","2048","Faire {n} points",[1000, 2048, 5000, 20000],["Échauffement", "Fusion", "Tuile d’or", "Puissance deux"],20],
    ["motus",["motus"],"\ud83d\udd24","Motus","Gagner {n} partie(s)",[1, 5, 15, 30],["Premier mot", "Lexicographe", "Dictionnaire vivant", "Immortel de l’Académie"],20],
    ["morpion",["morpion"],"\u274c","Morpion","Gagner {n} partie(s)",[1, 5, 15, 30],["Trois en ligne", "Croix gagnante", "Stratège du carré", "Invaincu"],20],
    ["pacman",["pacman"],"\ud83d\udfe1","Pac-Man","Atteindre {n} points",[1000, 5000, 10000, 25000],["Croqueur", "Chasseur de fantômes", "Boulimique", "Roi du labyrinthe"],20],
    ["tetris",["tetris"],"\ud83e\uddf1","Tetris","Atteindre {n} points",[1000, 5000, 15000, 40000],["Première ligne", "Empileur", "Architecte", "Maître des briques"],20],
    ["arkanoid",["arkanoid"],"\ud83c\udfd3","Arkanoid","Atteindre {n} points",[500, 2000, 5000, 12000],["Casse-briques", "Rebond précis", "Démolisseur", "Mur effondré"],20],
    ["puissance4",["p4_easy", "p4_normal", "p4_hard"],"\ud83d\udd34","Puissance 4","Totaliser {n} victoire(s) (toutes difficultés)",[1, 5, 15, 30],["Quatre alignés", "Pion en main", "Alignement parfait", "Grand maître du plateau"],20],
    ["spaceinvaders",["spaceinvaders"],"\ud83d\udc7e","Space Invaders","Atteindre {n} points",[500, 2000, 5000, 12000],["Défenseur", "Chasseur d’envahisseurs", "Escadron d’élite", "Sauveur de la Terre"],20],
    ["asteroides",["asteroides"],"\u2604\ufe0f","Astéroïdes","Atteindre {n} points",[500, 2000, 5000, 15000],["Pilote débutant", "Briseur de roches", "Ceinture dégagée", "As de l’espace"],20],
    ["simon",["simon"],"\ud83c\udfb5","Simon","Mémoriser une suite de {n}",[5, 8, 12, 16],["Bonne oreille", "Mémoire d’éléphant", "Cerveau musical", "Mémoire absolue"],20],
    ["sokoban",["sokoban"],"\ud83d\udce6","Sokoban","Débloquer le niveau {n}",[3, 6, 9, 12],["Livreur", "Déménageur", "Chef d’entrepôt", "Maître des caisses"],15],
    ["pacman256",["pacman256"],"\ud83d\udd79\ufe0f","Pac-Man 256","Atteindre {n} points",[2000, 10000, 30000, 80000],["Glitch léger", "Course folle", "Écran qui se brise", "Maître de l’infini"],20],
    ["pong",["pong"],"\ud83c\udff8","Pong","Gagner {n} partie(s)",[1, 5, 15, 30],["Premier échange", "Raquette rapide", "Champion de salon", "Roi de la balle"],20],
    ["geometrydash",["geometrydash"],"\ud83d\udd37","Geometry Dash","Parcourir {n} m",[100, 300, 600, 1200],["Premier saut", "Bon rythme", "Esquive parfaite", "Marathon de blocs"],20],
    ["brainrot",["brainrot"],"\ud83e\udde0","Steal a Brainrot 3D","Gagner {n} $",[1000, 25000, 500000, 10000000],["Petit pécule", "Collectionneur", "Magnat", "Milliardaire"],10],
    ["neon-survivor",["neon-survivor"],"\ud83e\udddf","Neon Survivor","Battre {n} ennemis en une partie",[25, 100, 300, 800],["Rescapé", "Tueur de nuit", "Fléau des ombres", "Légende du néon"],20],
    ["neon-defense",["neon-defense"],"\ud83d\udee1\ufe0f","Neon Défense","Repousser {n} vagues",[3, 7, 12, 20],["Sentinelle", "Rempart", "Forteresse", "Citadelle imprenable"],20],
    ["stack",["stack"],"\ud83c\udfd7\ufe0f","Stack","Empiler {n} étages",[10, 25, 50, 100],["Fondations", "Gratte-ciel", "Tour de Babel", "Vertige"],20],
    ["bomber",["bomber"],"\ud83d\udca3","Néon Bombe","Atteindre le niveau {n}",[3, 6, 10, 15],["Premier boum", "Artificier", "Démineur fou", "Maître explosif"],20],
    ["donjon",["donjon"],"\ud83d\udddd\ufe0f","Néon Donjon","Atteindre l’étage {n}",[3, 6, 10, 15],["Aventurier", "Explorateur de cachots", "Seigneur des profondeurs", "Abysses atteints"],20],
    ["combat-de-boss",["combat-de-boss"],"\ud83d\udc09","Combat de Boss","Vaincre {n} boss",[1, 3, 5, 8],["Premier boss", "Tueur de géants", "Chasseur de dragons", "Roi des boss"],15],
    ["echecs",["echecs"],"\u265f\ufe0f","Néon Échecs","Gagner {n} partie(s)",[1, 3, 10, 25],["Échec et mat", "Tacticien", "Maître des cases", "Grand maître"],15],
    ["bataille-navale",["bataille-navale"],"\ud83d\udea2","Bataille Navale","Gagner {n} partie(s)",[1, 5, 15, 30],["Touché !", "Capitaine", "Amiral", "Terreur des mers"],15],
    ["echo",["echo"],"\ud83d\udd14","Néon Écho","Atteindre le niveau {n}",[3, 7, 12, 20],["Premier écho", "Oreille fine", "Voix de la caverne", "Maître des échos"],15],
    ["labyrinthe",["labyrinthe"],"\ud83c\udf00","Labyrinthe 3D","Atteindre {n} points",[500, 2000, 5000, 12000],["Premiers pas", "Sans se perdre", "Chasseur de trésors", "Maître du dédale"],15],
    ["rythme", ["rythme"], "🎶", "Néon Rythme", "Atteindre {n} points", [5000, 20000, 60000, 120000], ["Premier tempo", "Métronome", "Virtuose", "Maître du groove"], 15],
    ["sprint", ["sprint"], "🚀", "Néon Sprint", "Atteindre {n} points", [500, 1500, 3500, 7000], ["Décollage", "Esquive fine", "Pilote d’élite", "Comète"], 15],
    ["bastion3d", ["bastion3d"], "🏰", "Néon Bastion 3D", "Repousser {n} vagues", [3, 8, 15, 20], ["Garde du cristal", "Stratège 3D", "Gardien des tours", "Bastion imprenable"], 10]
  ];
  const fmtN = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const perGameAch = (sc, pl) => GAME_ACH.map(([id, ks, ic, nm, tp, th, names, plays]) => {
    const v = Math.max(0, ...ks.map(k => +sc[k] || 0)), p = ks.reduce((s, k) => s + (+pl[k] || 0), 0);
    return [id === 'terra-blocs' ? 'Terra Blocs · progression' : nm, th.map((t, i) => [ic, names[i], tp.replace('{n}', fmtN(t)), v, t]).concat([['⏱️', 'Fidèle · ' + nm, 'Lancer ' + plays + ' parties de ' + nm, p, plays]])];
  });
  Arcade.achDefs = function (c) {
    const sc = c.sc || {}, ac = c.ac || {}, pl = c.pl || {}, op = c.op || {};
    const sumPl = Object.values(pl).reduce((a, b) => a + (+b || 0), 0), sumOp = Object.values(op).reduce((a, b) => a + (+b || 0), 0), total = Math.max(sumPl, sumOp);
    const opened = new Set(Object.keys(op).filter(k => op[k] > 0));
    (c.cat || []).forEach(g => { if ((g.scores || []).some(k => pl[k.k] > 0)) opened.add(g.id); });
    const keys = c.keys || [], recs = keys.filter(k => sc[k] > 0).length, top = c.top || {};
    let podium = 0, first = 0, podiumN = 0, firstN = 0;
    for (const k of keys) { const l = top[k]; if (!l || l.length < 2) continue; const i = l.findIndex(e => e.me && !e.rank); if (i >= 0) { podium = 1; podiumN++; if (i === 0) { first = 1; firstN++; } } }
    const best = (c.daily && c.daily.best) || 0;
    const base = [
      ['Premiers pas', [['🧭', 'Curieux', 'Ouvrir 5 jeux différents', opened.size, 5], ['🗺️', 'Explorateur', 'Ouvrir 15 jeux différents', opened.size, 15], ['🎮', 'Habitué', 'Lancer 50 parties', total, 50]]],
      ['Records', [['🧱', 'Tetris', 'Atteindre 1 000 points à Tetris', sc.tetris || 0, 1000], ['🔢', '2048', 'Faire 2 048 points à 2048', sc['2048'] || 0, 2048], ['🐍', 'Serpent', 'Atteindre 50 à Snake', sc.snake || 0, 50], ['🔴', 'Stratège', 'Gagner 3 fois à Puissance 4 en difficile', sc.p4_hard || 0, 3]]],
      ['Régularité', [['⭐', 'Touche-à-tout', 'Avoir un record dans 5 jeux', recs, 5], ['🌟', 'Pro des arcades', 'Avoir un record dans 10 jeux', recs, 10]]],
      ['Classements', [['🏅', 'Sur le podium', 'Être sur le podium d’un jeu', podium, 1], ['🥇', 'Numéro 1', 'Être premier dans un jeu', first, 1]]],
      ['Défis du jour', [['🎯', 'Défi relevé', 'Réussir un défi du jour', best, 1], ['🔥', 'En série', 'Réussir le défi 3 jours de suite', best, 3], ['🚀', 'Inarrêtable', 'Réussir le défi 7 jours de suite', best, 7]]],
      ['Terra Blocs', [['🌍', 'Bâtisseur', 'Créer un monde', ac.terra_monde ? 1 : 0, 1], ['🐴', 'Cavalier', 'Dompter un cheval', ac.terra_cheval ? 1 : 0, 1], ['🐺', 'Ami des loups', 'Apprivoiser un loup', ac.terra_loup ? 1 : 0, 1], ['⛵', 'Marin', 'Poser un bateau sur l’eau', ac.terra_bateau ? 1 : 0, 1], ['🎂', 'Pâtissier', 'Cuisiner un gâteau', ac.terra_gateau ? 1 : 0, 1], ['🌙', 'Survivant', 'Survivre à une nuit en mode Survie', ac.terra_nuit ? 1 : 0, 1]]]
    ];
    const all = base.concat(perGameAch(sc, pl));
    const wkn = (c.weekly && c.weekly.count) || 0;
    all.push(['Défi de la semaine', [['🏅', 'Semaine bouclée', 'Réussir un défi de la semaine', wkn, 1], ['📅', 'Un mois de défis', 'Réussir 4 défis de la semaine', wkn, 4], ['🏆', 'Trimestre d’or', 'Réussir 12 défis de la semaine', wkn, 12]]]);
    const ON = ['morpion_online', 'puissance4_online', 'echecs_online', 'bataille-navale_online'], onW = ON.reduce((n, k) => n + (+sc[k] || 0), 0), onG = ON.filter(k => (+sc[k] || 0) > 0).length;
    all.push(['Multijoueur en ligne', [['⚔️', 'Premier duel', 'Gagner une partie en ligne', onW, 1], ['🤺', 'Duelliste', 'Gagner 10 parties en ligne', onW, 10], ['🏅', 'Champion en ligne', 'Gagner 30 parties en ligne', onW, 30], ['🎯', 'Touche-à-tout en ligne', 'Gagner en ligne à Morpion, Puissance 4, Échecs et Bataille navale', onG, 4]]]);
    all.push(['Modes difficiles 🔥', [
      ['🔥', 'Peau de serpent', 'Snake difficile : 10 points', sc.snake_hard || 0, 10], ['🐉', 'Reptile de feu', 'Snake difficile : 25 points', sc.snake_hard || 0, 25],
      ['🏗️', 'Tour bancale', 'Stack difficile : 8 étages', sc.stack_hard || 0, 8], ['🤹', 'Équilibriste', 'Stack difficile : 20 étages', sc.stack_hard || 0, 20],
      ['🛡️', 'Garde de fer', 'Néon Défense difficile : 10 vagues', sc['neon-defense_hard'] || 0, 10], ['🏰', 'Invincible', 'Néon Défense difficile : 30 vagues', sc['neon-defense_hard'] || 0, 30]]]);
    // Succès secrets : n'apparaissent qu'une fois débloqués (6e valeur = true)
    const doneN = all.reduce((n, [, l]) => n + l.filter(a => a[3] >= a[4]).length, 0), maxPl = Math.max(0, ...Object.values(pl).map(v => +v || 0));
    all.push(['Secrets', [
      ['🏎️', 'Mort subite', 'Perdre à Snake en moins de 5 secondes, sans avoir mangé', ac.snake_vite ? 1 : 0, 1, true],
      ['🕹️', 'Fou d’arcade', 'Lancer 500 parties', total, 500, true],
      ['🔁', 'Accro', 'Lancer 150 parties du même jeu', maxPl, 150, true],
      ['🧭', 'Tour du catalogue', 'Ouvrir tous les jeux du site', opened.size, Math.max(28, (c.cat || []).length), true],
      ['📜', 'Complétiste', 'Avoir un record dans chaque jeu', recs, Math.max(keys.length, 30), true],
      ['🏛️', 'Roi du podium', 'Être sur le podium de 5 jeux', podiumN, 5, true],
      ['👑', 'Triple couronne', 'Être premier dans 3 jeux', firstN, 3, true],
      ['🌠', 'Inusable', 'Réussir le défi du jour 14 jours de suite', best, 14, true],
      ['🏆', 'Légende de l’arcade', 'Débloquer 60 succès', doneN, 60, true]
    ]]);
    return all;
  };
  // Compare avec les succès déjà vus : affiche une notification pour chaque nouveau. Première fois : on mémorise sans notifier.
  Arcade._lastTop = null; let achBusy = false;
  Arcade.achCheck = async function (d, top) {
    if (achBusy || !d || !d.scores) return; achBusy = true;
    try {
      const cat = await catalog(), keys = []; cat.forEach(g => (g.scores || []).forEach(k => keys.push(k.k)));
      if (top) Arcade._lastTop = top;
      const defs = Arcade.achDefs({ sc: d.scores, pl: d.plays, op: d.opened, ac: d.ach, top: Arcade._lastTop, keys, cat, daily: d.daily, weekly: d.weekly });
      const done = []; defs.forEach(([, l]) => l.forEach(a => { if (a[3] >= a[4]) done.push(a[1]); }));
      let seen = null; try { seen = JSON.parse(localStorage.getItem('arcade_ach_seen')); } catch (_) {}
      if (!Array.isArray(seen)) { localStorage.setItem('arcade_ach_seen', JSON.stringify(done)); return; }
      if (!localStorage.getItem('arcade_ach_v2')) { localStorage.setItem('arcade_ach_v2', '1'); localStorage.setItem('arcade_ach_seen', JSON.stringify(Array.from(new Set(seen.concat(done))))); return; }
      const fresh = done.filter(n => !seen.includes(n));
      if (fresh.length) {
        localStorage.setItem('arcade_ach_seen', JSON.stringify(seen.concat(fresh)));
        defs.forEach(([, l]) => l.forEach(a => { if (fresh.includes(a[1])) showToast('Succès débloqué', a[0] + ' ' + a[1] + ' — ' + a[2], '🏆'); }));
      }
    } finally { achBusy = false; }
  };
  Arcade._onScore = function (d) { if (d.daily) { try { localStorage.setItem('arcade_daily', JSON.stringify(d.daily)); } catch (_) {} } Arcade.achCheck(d); };

  // ---------- Défi du jour : même défi pour tous, tiré de la date ----------
  const POOL = [
    { g: 'snake', n: 'Snake', t: [12, 20, 30], f: t => 'Atteins ' + t + ' points à Snake' },
    { g: 'tetris', n: 'Tetris', t: [300, 600, 1000], f: t => 'Marque ' + t + ' points à Tetris' },
    { g: '2048', n: '2048', t: [1000, 2000, 3000], f: t => 'Atteins ' + t + ' points à 2048' },
    { g: 'arkanoid', n: 'Arkanoid', t: [300, 600, 1000], f: t => 'Marque ' + t + ' points à Arkanoid' },
    { g: 'asteroides', n: 'Astéroïdes', t: [500, 1000, 2000], f: t => 'Marque ' + t + ' points à Astéroïdes' },
    { g: 'spaceinvaders', n: 'Space Invaders', t: [300, 600, 1000], f: t => 'Marque ' + t + ' points à Space Invaders' },
    { g: 'pacman', n: 'Pac-Man', t: [800, 1500, 2500], f: t => 'Marque ' + t + ' points à Pac-Man' },
    { g: 'stack', n: 'Stack', t: [8, 15, 25], f: t => 'Empile ' + t + ' étages à Stack' },
    { g: 'neon-survivor', n: 'Néon Survivor', t: [25, 50, 100], f: t => 'Bats ' + t + ' ennemis à Néon Survivor' },
    { g: 'geometrydash', n: 'Geometry Dash', t: [30, 60, 100], f: t => 'Atteins ' + t + ' en distance à Geometry Dash' },
    { g: 'labyrinthe', n: 'Labyrinthe 3D', t: [300, 700, 1300], f: t => 'Marque ' + t + ' points au Labyrinthe 3D' },
    { g: 'pong', n: 'Pong', t: [1, 1, 2], f: t => 'Gagne ' + t + ' partie' + (t > 1 ? 's' : '') + ' de Pong contre l’ordi' },
    { g: 'morpion', n: 'Morpion', t: [1, 2, 3], f: t => 'Gagne ' + t + ' fois au Morpion contre l’ordi' },
    { g: 'motus', n: 'Motus', t: [1, 1, 2], f: t => 'Trouve ' + t + ' mot' + (t > 1 ? 's' : '') + ' à Motus' },
    { g: 'bataille-navale', n: 'Bataille navale', t: [1, 1, 1], f: () => 'Gagne une Bataille navale' }
  ];
  const pad = n => (n < 10 ? '0' : '') + n;
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  Arcade.today = today;
  Arcade.dailyChallenge = function (date) {
    date = date || today(); let h = 2166136261;
    for (let i = 0; i < date.length; i++) { h ^= date.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    const e = POOL[h % POOL.length], lv = (h >>> 8) % 3, t = e.t[lv];
    return { date, game: e.g, name: e.n, target: t, text: e.f(t), level: lv };
  };
  const dayState = () => { let o = null; try { o = JSON.parse(localStorage.getItem('arcade_day')); } catch (_) {} const d = today(); if (!o || o.d !== d) o = { d, p: {}, done: false }; return o; };
  Arcade.dailyProgress = function () { const ch = Arcade.dailyChallenge(), o = dayState(); return { ch, value: o.p[ch.game] || 0, done: !!o.done }; };
  function dayCommit(o, game) {
    try { localStorage.setItem('arcade_day', JSON.stringify(o)); } catch (_) {}
    const ch = Arcade.dailyChallenge();
    if (!o.done && game === ch.game && (o.p[game] || 0) >= ch.target) {
      o.done = true; try { localStorage.setItem('arcade_day', JSON.stringify(o)); } catch (_) {}
      showToast('Défi du jour réussi !', ch.text + ' — bravo !', '🎯'); weekDaily();
      const t = Arcade.token(); if (t) Arcade.api('score', { token: t, daily: ch.date });
    }
  }
  Arcade.day = function (game, score) { score = Number(score); if (!(score > 0)) return; const o = dayState(); o.p[game] = Math.max(o.p[game] || 0, score); dayCommit(o, game); weekCommit(game, score); };

  // ---------- Défi de la semaine : 3 objectifs (record sur un jeu, record sur un autre, 4 défis du jour) ----------
  const weekStart = (d) => { d = d ? new Date(d.getTime()) : new Date(); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  Arcade.weekStart = weekStart;
  Arcade.weeklyChallenge = function (wk) {
    wk = wk || weekStart(); let h = 2166136261;
    for (let i = 0; i < wk.length; i++) { h ^= wk.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    const sc = POOL.slice(0, 11), a = h % sc.length; let b = (h >>> 9) % sc.length; if (b === a) b = (b + 1) % sc.length;
    const big = (e) => Math.round(e.t[2] * 1.5 / 5) * 5 || e.t[2], mid = (e) => e.t[2];
    const A = sc[a], B = sc[b], ta = big(A), tb = mid(B);
    return { week: wk, goals: [
      { game: A.g, name: A.n, target: ta, text: A.f(ta) },
      { game: B.g, name: B.n, target: tb, text: B.f(tb) },
      { game: '', name: 'Défis du jour', target: 4, text: 'Réussis 4 défis du jour cette semaine' }
    ] };
  };
  const weekState = () => { let o = null; try { o = JSON.parse(localStorage.getItem('arcade_week')); } catch (_) {} const w = weekStart(); if (!o || o.w !== w) o = { w, p: {}, dd: 0, done: false }; return o; };
  Arcade.weeklyProgress = function () {
    const ch = Arcade.weeklyChallenge(), o = weekState();
    const vals = [o.p[ch.goals[0].game] || 0, o.p[ch.goals[1].game] || 0, o.dd || 0];
    return { ch, vals, done: !!o.done, ok: ch.goals.map((g, i) => vals[i] >= g.target) };
  };
  function weekCheck(o) {
    try { localStorage.setItem('arcade_week', JSON.stringify(o)); } catch (_) {}
    if (o.done) return;
    const ch = Arcade.weeklyChallenge(), ok = ch.goals.every((g, i) => (i === 2 ? o.dd : (o.p[g.game] || 0)) >= g.target);
    if (!ok) return;
    o.done = true; try { localStorage.setItem('arcade_week', JSON.stringify(o)); } catch (_) {}
    showToast('Défi de la semaine réussi !', 'Les 3 objectifs sont remplis — bravo !', '🏅');
    const t = Arcade.token(); if (t) Arcade.api('score', { token: t, weekly: ch.week });
  }
  function weekCommit(game, score) { const o = weekState(); o.p[game] = Math.max(o.p[game] || 0, score); weekCheck(o); }
  function weekDaily() { const o = weekState(); o.dd = (o.dd || 0) + 1; weekCheck(o); }
  Arcade._dayAdd = function (game, n) { const o = dayState(); o.p[game] = (o.p[game] || 0) + n; dayCommit(o, game); };

  window.Arcade = Arcade;
  if (Arcade.token() && !localStorage.getItem('arcade_isadmin')) Arcade.startHeartbeat();

  // ---------- Écran de chargement, bouton plein écran, bandeau hors-ligne ----------
  try {
    const page = location.pathname.split('/').pop() || 'index.html';
    const isHome = page === 'index.html' || page === '';
    // Compte l'ouverture de la page d'un jeu (statistiques du profil et succès)
    if (!isHome && Arcade.token() && !localStorage.getItem('arcade_isadmin') && !/^(admin|404|reset|offline)\.html$/.test(page)) {
      Arcade.api('score', { token: Arcade.token(), openGame: page.replace(/\.html$/, '') });
    }
    const css = document.createElement('style');
    css.textContent = '#arcLoad{position:fixed;inset:0;z-index:100000;background:radial-gradient(ellipse at 50% 30%,#1a1030 0%,#08080f 70%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;transition:opacity .4s}'
      + '#arcLoad.out{opacity:0;pointer-events:none}'
      + '#arcLoad b{font:900 34px system-ui,sans-serif;letter-spacing:.3em;color:#f0f2ff;text-shadow:0 0 14px #39ff9e,0 0 34px #39ff9e;padding-left:.3em}'
      + '#arcLoad i{display:block;width:min(220px,60vw);height:6px;border-radius:4px;background:rgba(255,255,255,.1);overflow:hidden;position:relative}'
      + '#arcLoad i::after{content:"";position:absolute;top:0;bottom:0;width:40%;border-radius:4px;background:#39ff9e;box-shadow:0 0 10px #39ff9e;animation:arcBar 1s infinite ease-in-out}'
      + '@keyframes arcBar{0%{left:-40%}100%{left:100%}}'
      + '#arcLoad small{font:12px system-ui,sans-serif;letter-spacing:.2em;color:#8189a8}'
      + '#arcFs{position:fixed;top:6px;right:6px;z-index:9000;width:32px;height:32px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:rgba(10,12,24,.55);color:#fff;font-size:16px;line-height:1;cursor:pointer;opacity:.4;display:flex;align-items:center;justify-content:center;padding:0}'
      + '#arcFs:hover,#arcFs:focus{opacity:1}'
      + '#arcOff{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:100001;background:#2a1220;border:1px solid #ff5a5f;color:#ffd6d8;padding:9px 16px;border-radius:12px;font:600 13px system-ui,sans-serif;display:none;box-shadow:0 6px 24px rgba(0,0,0,.5)}';
    document.head.appendChild(css);

    if (!window.NO_LOADER) {
      const ld = document.createElement('div');
      ld.id = 'arcLoad';
      ld.innerHTML = '<b>ARCADE</b><i></i><small>CHARGEMENT…</small>';
      document.documentElement.appendChild(ld);
      const t0 = performance.now();
      let gone = false;
      const hide = () => { if (gone) return; gone = true; setTimeout(() => { ld.classList.add('out'); setTimeout(() => ld.remove(), 450); }, Math.max(0, 350 - (performance.now() - t0))); };
      if (document.readyState === 'complete') hide(); else window.addEventListener('load', hide);
      setTimeout(hide, 8000); // filet de sécurité
    }

    const canFs = document.fullscreenEnabled && !isHome && !window.NO_FS_BTN;
    if (canFs) {
      const mk = () => {
        if (document.getElementById('fsBtn') || document.getElementById('arcFs')) return;
        const b = document.createElement('button');
        b.id = 'arcFs'; b.type = 'button'; b.title = 'Plein écran'; b.setAttribute('aria-label', 'Plein écran'); b.textContent = '⛶';
        b.addEventListener('click', () => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (_) {} b.blur(); });
        document.body.appendChild(b);
      };
      if (document.body) mk(); else document.addEventListener('DOMContentLoaded', mk);
    }

    const off = document.createElement('div');
    off.id = 'arcOff'; off.textContent = '📡 Connexion perdue — ta partie continue, mais les scores ne seront pas enregistrés.';
    const addOff = () => document.body.appendChild(off);
    if (document.body) addOff(); else document.addEventListener('DOMContentLoaded', addOff);
    const sync = () => { off.style.display = navigator.onLine ? 'none' : 'block'; };
    window.addEventListener('offline', sync); window.addEventListener('online', sync); sync();
  } catch (_) {}

  /* Détection d'une nouvelle version du site après un déploiement (comparaison de l'empreinte d'auth.js). */
  (function () {
    let base = null, shown = false;
    const sig = r => r.headers.get('etag') || r.headers.get('last-modified') || null;
    const check = async () => {
      if (shown || document.hidden || navigator.onLine === false) return;
      try {
        const r = await fetch('auth.js', { method: 'HEAD', cache: 'no-store' }); if (!r.ok) return;
        const v = sig(r); if (!v) return;
        if (base === null) { base = v; return; }
        if (v !== base) {
          shown = true;
          const b = document.createElement('div'); b.id = 'arcNew';
          b.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:100000;background:#10202a;border:1px solid #39ff9e;color:#d8fff0;padding:9px 12px 9px 16px;border-radius:12px;font:600 13px system-ui,sans-serif;display:flex;gap:12px;align-items:center;box-shadow:0 8px 30px rgba(0,0,0,.5)';
          b.innerHTML = '<span>Nouvelle version disponible</span>';
          const go = document.createElement('button'); go.textContent = 'Recharger'; go.style.cssText = 'background:#39ff9e;color:#04120b;border:0;border-radius:8px;padding:6px 12px;font:700 13px system-ui,sans-serif;cursor:pointer';
          go.onclick = () => location.reload();
          const x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Fermer'); x.style.cssText = 'background:none;border:0;color:#9fb;font-size:18px;cursor:pointer';
          x.onclick = () => b.remove();
          b.appendChild(go); b.appendChild(x); document.body.appendChild(b);
        }
      } catch (_) {}
    };
    check(); setInterval(check, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  })();
})();
