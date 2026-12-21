"""Génère la grille de jeux et le compteur de public/index.html à partir de public/games.json.
Usage :  python3 tools/build_catalog.py          -> met à jour index.html
         python3 tools/build_catalog.py --check  -> échoue si index.html n'est pas à jour"""
import json, os, re, sys, html as H
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
P=root+'/public/index.html'
def tile(g):
    style=' style="--c:%s"'%g['color'] if g.get('color') else ''
    cls=('tile '+g['cls']) if g.get('cls') else 'tile'
    cats=' '.join(g.get('cat',[]))
    return ('      <a class="%s" href="%s.html" data-id="%s" data-cat="%s"%s>\n        <div class="ic">\n          %s\n        </div>\n'
            '        <div class="tx"><div class="nm">%s</div>\n          <div class="ds">%s</div></div>\n        <button type="button" class="fav" data-fav="%s" aria-label="Mettre en favori">&#9734;</button>\n        <div class="go">&rarr;</div>\n      </a>\n')%(cls,g['id'],g['id'],cats,style,g['icon'],g['name'],g['desc'],g['id'])
def build(src):
    games=json.load(open(root+'/public/games.json',encoding='utf-8'))['games']
    grid='\n'.join(tile(g) for g in games).rstrip('\n')
    src,n=re.subn(r'<!-- GAMES:START -->.*?<!-- GAMES:END -->',lambda m:'<!-- GAMES:START -->\n'+grid+'\n      <!-- GAMES:END -->',src,flags=re.S)
    assert n==1,'repères GAMES manquants dans index.html'
    src,n=re.subn(r'(<!--COUNT-->)\d+(<!--/COUNT-->)',lambda m:m.group(1)+str(len(games))+m.group(2),src)
    assert n==1,'repère COUNT manquant dans index.html'
    return src,len(games)
if __name__=='__main__':
    cur=open(P,encoding='utf-8').read(); new,n=build(cur)
    if '--check' in sys.argv:
        if new!=cur: print('index.html n\'est pas à jour : lance  python3 tools/build_catalog.py'); sys.exit(1)
        print('index.html à jour (%d jeux)'%n); sys.exit(0)
    open(P,'w',encoding='utf-8').write(new); print('index.html mis à jour :',n,'jeux')
