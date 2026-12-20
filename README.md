# Arcade — 6 jeux avec comptes joueurs

Snake, 2048, Motus, Morpion, Pac-Man et Tetris réunis derrière **une seule connexion**.
Les comptes sont stockés côté serveur (Netlify Blobs), mots de passe hachés (scrypt).

## Comment ça marche

- `public/index.html` : menu + écran de connexion / inscription + espace admin.
- Les 4 jeux sont **protégés** : sans session valide, on est renvoyé au menu.
- Les records sont enregistrés **par compte et par jeu** (Snake, 2048, Pac-Man, Tetris).
- L'accès admin (engrenage ⚙ en haut à droite) affiche la liste des identifiants
  et leurs records.

## Accès administrateur

L'identifiant et le code admin ne sont **pas** dans le dépôt : ils se définissent uniquement
dans les variables d'environnement `ADMIN_ID` et `ADMIN_CODE`
(Netlify → Site settings → Environment variables). Sans `ADMIN_CODE`, l'accès admin est désactivé.

## ⚠️ Conserver les comptes déjà créés sur le 2048

Les comptes existants sont stockés dans le **store Netlify Blobs « users » du site**.
Pour les conserver, **déployez ce projet sur le MÊME site Netlify** que la version
2048 précédente (re-déploiement du site existant), et non sur un nouveau site.
Un nouveau site = un nouveau stockage = comptes repartis de zéro.

## Déploiement

Le glisser-déposer (Netlify Drop) ne suffit pas : le backend doit installer ses
dépendances. Deux méthodes :

### A — via GitHub (sans terminal)
1. Créez (ou réutilisez) un dépôt sur https://github.com.
2. Déposez **tout le contenu de ce dossier** dans le dépôt.
3. Sur Netlify, ouvrez le site existant → onglet **Deploys**, ou
   **Add new site → Import an existing project → GitHub**, puis choisissez le dépôt.
4. Réglages par défaut (le `netlify.toml` configure tout) → **Deploy**.

### B — via le terminal (Netlify CLI)
```bash
npm install -g netlify-cli
netlify login
netlify link        # pour relier au site existant (conserve les comptes)
netlify deploy --build --prod
```

## Structure

```
public/index.html     menu + connexion + admin
public/auth.js        helper d'authentification partagé
public/snake.html     jeux (protégés)
public/2048.html
public/motus.html
public/morpion.html
netlify/functions/    signup, login, score, admin
netlify/lib/store.mjs stockage + hachage
```

## Messagerie, présence et compte

- **Joueur connecté** : l'engrenage ⚙ ouvre « Mon compte » → écrire à l'administrateur
  ou supprimer son compte. (La connexion admin n'est plus proposée tant qu'un joueur
  est connecté.)
- **Administrateur** : se connecte via l'engrenage (quand personne n'est connecté) avec
  l'identifiant et le code admin. Il voit la liste des joueurs avec un **point vert**
  pour ceux en ligne (et « joue » s'ils sont sur un jeu), et peut **discuter** avec
  chaque joueur. Les joueurs reçoivent les messages de l'admin en notification sur
  toutes les pages.
- Stockage : comptes, présence et messages dans Netlify Blobs.

## Ajouter un jeu (procédure)

1. Crée `public/mon-jeu.html` (garde de connexion stricte après `<title>`, `<script src="auth.js"></script>`, balise `viewport`).
2. Ajoute une entrée dans `public/games.json` : `id` (nom du fichier sans `.html`), `name`, `desc`, `icon` (SVG 34×34), et `color` (ex. `"#ff8800"`) ou `cls` (classe CSS existante).
   Ajoute `"added": "AAAA-MM-JJ"` : une annonce « Nouveau jeu » apparaît automatiquement dans le fil des joueurs pendant 21 jours.
3. `python3 tools/build_catalog.py` : régénère la grille et le compteur de jeux de l'accueil.
4. `python3 tests/check.py` (cohérence, rapide) puis `python3 tests/smoke.py` et `python3 tests/mobile.py` (navigateur).
