"""Génère public/engines.js (copie navigateur) à partir de netlify/lib/engines.mjs (source unique, utilisée aussi par le serveur).
Usage : python3 tools/sync_engines.py          -> écrit public/engines.js
        python3 tools/sync_engines.py --check  -> échoue si public/engines.js n'est pas à jour"""
import re,sys,os
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(root+'/netlify/lib/engines.mjs',encoding='utf-8').read()
body=re.sub(r'^export ','',src,flags=re.M)
out=("// GÉNÉRÉ par tools/sync_engines.py depuis netlify/lib/engines.mjs — ne pas modifier à la main.\n"
     "(function (g) {\n"+body+"\n  g.Engines = { morpion, puissance4, echecs, navale, ENGINES, chessLegal, chessFromFen, navaleCheckShips, FLEET, NB };\n})(typeof window !== 'undefined' ? window : globalThis);\n")
p=root+'/public/engines.js'
if '--check' in sys.argv:
    cur=open(p,encoding='utf-8').read() if os.path.exists(p) else ''
    if cur!=out: print("public/engines.js n'est pas à jour : lance  python3 tools/sync_engines.py"); sys.exit(1)
    print('public/engines.js à jour'); sys.exit(0)
open(p,'w',encoding='utf-8').write(out); print('public/engines.js écrit')
