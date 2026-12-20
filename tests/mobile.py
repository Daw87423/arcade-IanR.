"""Test mobile : chaque jeu en émulation téléphone (390x740, tactile) -> dépassement horizontal, zone de jeu visible, captures dans /tmp/mob/."""
import glob, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','public'); os.makedirs('/tmp/mob',exist_ok=True)
srv=subprocess.Popen([sys.executable,'-m','http.server','8782','-d',root],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
games=sorted(os.path.basename(f)[:-5] for f in glob.glob(root+'/*.html') if not f.endswith(('index.html','404.html')))
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    ctx=b.new_context(viewport={'width':390,'height':740},has_touch=True,is_mobile=True,device_scale_factor=1)
    ctx.add_init_script("localStorage.setItem('arcade_token','t');localStorage.setItem('arcade_name','x')")
    ctx.route('**/api/**',lambda r:r.fulfill(json={'best':0}))
    for g in games:
        pg=ctx.new_page(); pg.goto('http://localhost:8782/%s.html'%g); pg.wait_for_timeout(1500)
        r=pg.evaluate("""()=>{ const de=document.documentElement; const over=de.scrollWidth-innerWidth;
          const cv=[...document.querySelectorAll('canvas')].map(c=>c.getBoundingClientRect()).filter(r=>r.width>50).map(r=>[Math.round(r.width),Math.round(r.height),Math.round(r.right)]);
          const btn=[...document.querySelectorAll('button,[role=button],.btn,.key,.ctl')].filter(e=>e.offsetParent).length;
          return {over,cv,btn,touch:('ontouchstart' in window)}; }""")
        flag=[]
        if r['over']>4: flag.append('dépasse de %dpx'%r['over'])
        if any(c[2]>400 for c in r['cv']): flag.append('canvas hors écran')
        print(('OK  ' if not flag else 'KO  ')+g, r['cv'][:1], 'boutons=%d'%r['btn'], flag)
        pg.screenshot(path='/tmp/mob/%s.png'%g); pg.close()
    b.close()
finally: srv.terminate()
