"""Contrôle avant publication (rapide, sans navigateur) : python3 tests/check.py
Vérifie catalogue, tuiles, fichiers, garde de connexion, compteur, et qu'aucun secret n'est dans le dépôt."""
import glob, json, os, re, subprocess, sys
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'); pub=root+'/public'
errs=[]; warn=[]
cat=json.load(open(pub+'/games.json',encoding='utf-8'))['games']
ids=[g['id'] for g in cat]
if len(ids)!=len(set(ids)): errs.append('identifiants en double dans games.json')
for g in cat:
    for f in ('id','name','desc','icon'):
        if not g.get(f): errs.append('%s : champ « %s » manquant'%(g.get('id','?'),f))
    if not (g.get('cls') or g.get('color')): errs.append('%s : ni « cls » ni « color »'%g['id'])
    if not re.match(r'^[a-z0-9-]+$',g.get('id','')): errs.append('identifiant invalide : '+g.get('id',''))
    if not os.path.exists('%s/%s.html'%(pub,g['id'])): errs.append('%s : fichier %s.html introuvable'%(g['id'],g['id']))
    if g.get('added') and not re.match(r'^\d{4}-\d{2}-\d{2}$',g['added']): errs.append('%s : date « added » invalide (AAAA-MM-JJ)'%g['id'])
files={os.path.basename(f)[:-5] for f in glob.glob(pub+'/*.html')}-{'index','404','multi'}
for f in sorted(files-set(ids)): errs.append('%s.html existe mais n\'est pas dans games.json'%f)
GUARD="<script>if(!localStorage.getItem('arcade_token'))location.replace('index.html');</script>"
for gid in ids:
    p='%s/%s.html'%(pub,gid)
    if not os.path.exists(p): continue
    s=open(p,encoding='utf-8').read()
    if GUARD not in s: errs.append('%s : garde de connexion stricte absente'%gid)
    if '<script src="auth.js"></script>' not in s: warn.append('%s : auth.js absent (pas de scores, de présence ni de bandeaux sur cette page)'%gid)
    if 'name="viewport"' not in s: errs.append('%s : balise viewport absente'%gid)
    if not re.search(r'<title>.+</title>',s): errs.append('%s : <title> absent'%gid)
r=subprocess.run([sys.executable,root+'/tools/build_catalog.py','--check'],capture_output=True,text=True)
if r.returncode: errs.append((r.stdout+r.stderr).strip())
r=subprocess.run([sys.executable,root+'/tools/sync_engines.py','--check'],capture_output=True,text=True)
if r.returncode: errs.append((r.stdout+r.stderr).strip())
for f in ('manifest.webmanifest','sw.js','404.html','auth.js','multi.html','engines.js'):
    if not os.path.exists(pub+'/'+f): errs.append('fichier public manquant : '+f)
# secrets : l'ancien code admin ne doit plus jamais apparaître
for dp,dn,fn in os.walk(root):
    dn[:]=[d for d in dn if d not in ('.git','node_modules')]
    for f in fn:
        if f.endswith(('.png','.mp4')): continue
        try: t=open(os.path.join(dp,f),encoding='utf-8').read()
        except Exception: continue
        if ('LeaderIan'+'TheBoss') in t: errs.append('SECRET trouvé dans '+os.path.relpath(os.path.join(dp,f),root))
print('Jeux au catalogue :',len(ids))
for w in warn: print('  attention :',w)
if errs:
    print('\n'.join('  ERREUR : '+e for e in errs)); sys.exit(1)
print('Tout est cohérent.')
