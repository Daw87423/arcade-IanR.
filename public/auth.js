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
  function showToast(title, text) {
    const t = document.createElement('div');
    t.style.cssText = 'pointer-events:auto;max-width:340px;background:#12121f;border:1px solid rgba(176,107,255,.5);border-left:4px solid #b06bff;color:#f0f2ff;border-radius:12px;padding:12px 14px;box-shadow:0 14px 40px rgba(0,0,0,.5);font-family:system-ui,-apple-system,sans-serif;font-size:14px;opacity:0;transform:translateY(-8px);transition:opacity .2s,transform .2s';
    t.innerHTML = '<div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#b06bff;font-weight:700;margin-bottom:3px">✉ ' + esc(title) + '</div>' + esc(text);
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
  const ST_KEY = 'arcade_settings', ST_DEF = { sound: true, fx: true, tsize: 'M' };
  Arcade.settings = function () { let o = {}; try { o = JSON.parse(localStorage.getItem(ST_KEY)) || {}; } catch (_) {} return Object.assign({}, ST_DEF, o); };
  Arcade.setSettings = function (o) { const n = Object.assign(Arcade.settings(), o); try { localStorage.setItem(ST_KEY, JSON.stringify(n)); } catch (_) {} Arcade.applySettings(); return n; };
  Arcade.applySettings = function () {
    const st = Arcade.settings(), de = document.documentElement;
    de.setAttribute('data-fx', st.fx ? 'on' : 'off');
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
