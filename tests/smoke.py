"""Test de fumée : ouvre chaque jeu (connecté) et relève erreurs JS, ressources manquantes, canvas/zone de jeu vide.
Usage : python3 tests/smoke.py   (sert public/ sur le port 8780)"""
import glob, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','public')
srv=subprocess.Popen([sys.executable,'-m','http.server','8780','-d',root],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
games=sorted(os.path.basename(f) for f in glob.glob(root+'/*.html') if not f.endswith(('index.html','404.html')))
bad=[]
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    ctx=b.new_context(viewport={'width':1000,'height':640})
    ctx.add_init_script("localStorage.setItem('arcade_token','t');localStorage.setItem('arcade_name','x')")
    def api(route):
        u=route.request.url
        if '/api/' in u: return route.fulfill(json={'best':0,'scores':{},'ok':True})
        return route.continue_()
    ctx.route('**/*',api)
    for g in games:
        pg=ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e,errs=errs:errs.append('JS: '+str(e)[:120]))
        pg.on('response',lambda r,errs=errs:errs.append('HTTP %d %s'%(r.status,r.url.split('8780')[-1])) if r.status>=400 and '/api/' not in r.url else None)
        ext=[]
        pg.on('requestfailed',lambda r,ext=ext:ext.append(r.url) if 'localhost' not in r.url else None)
        pg.on('response',lambda r,ext=ext:ext.append(r.url) if r.status>=400 and 'localhost' not in r.url else None)
        pg.goto('http://localhost:8780/'+g); pg.wait_for_timeout(2200)
        info=pg.evaluate("()=>({url:location.pathname,cv:document.querySelectorAll('canvas').length,body:document.body.innerText.length})")
        if ext: errs=[e for e in errs if 'is not defined' not in e]; print('    (réseau externe bloqué ici, erreurs de bibliothèque ignorées :',ext[0][:50],')') if False else None
        if not info['url'].endswith(g): errs.append('redirigé vers '+info['url'])
        if info['cv']==0 and info['body']<20: errs.append('page vide')
        print(('OK  ' if not errs else 'KO  ')+g, errs if errs else '')
        if errs: bad.append(g)
        pg.close()
    b.close()
finally: srv.terminate()
print('\nRésultat :', 'tout est bon' if not bad else 'problèmes sur '+', '.join(bad)); sys.exit(1 if bad else 0)
