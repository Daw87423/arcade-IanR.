"""Import UNIQUE : lit les tuiles actuelles de public/index.html et crée public/games.json. (Déjà exécuté ; gardé pour mémoire.)"""
import re, json, os
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
html=open(root+'/public/index.html',encoding='utf-8').read()
games=[]
for m in re.finditer(r'<a class="tile (t-[\w-]+)" href="([\w-]+)\.html">\s*<div class="ic">\s*(<svg.*?</svg>)\s*</div>\s*<div class="tx"><div class="nm">(.*?)</div>\s*<div class="ds">(.*?)</div></div>',html,re.S):
    cls,gid,svg,nm,ds=m.groups()
    games.append({'id':gid,'name':nm,'desc':ds,'cls':cls,'icon':re.sub(r'\s*\n\s*','\n            ',svg.strip())})
json.dump({'games':games},open(root+'/public/games.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
print(len(games),'jeux importés')
