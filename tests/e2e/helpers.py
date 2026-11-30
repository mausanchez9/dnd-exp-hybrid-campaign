"""Ayudas para las pruebas de navegador (Playwright). Uso: npm run build && npx vite preview --port 4173, luego python3 tests/e2e/<prueba>.py"""
import asyncio, json, sys
from playwright.async_api import async_playwright
import os
URL=os.environ.get('NOX_URL','http://localhost:4173/?local')
SHOTS=os.environ.get('NOX_SHOTS','/tmp/shots'); os.makedirs(SHOTS, exist_ok=True)
async def login(ctx, name, dm=False, errs=None):
    pg=await ctx.new_page()
    pg.on('console',lambda m: errs.append(f'{name}:{m.type}:{m.text}') if m.type=='error' else None)
    pg.on('pageerror',lambda e: errs.append(f'{name}:PAGEERR:{e}'))
    await pg.goto(URL); await pg.wait_for_timeout(800)
    await pg.fill('#f-name',name); await pg.fill('#f-code','NOX')
    if dm: await pg.check('#f-isdm'); await pg.fill('#f-pass','dm')
    await pg.click('#f-go'); await pg.wait_for_function('() => window.nox && window.nox.board && !window.nox.loading', timeout=60000); await pg.wait_for_timeout(500)
    return pg
async def screen_of(pg, wx, wy):
    """coordenadas de pantalla del hex más cercano a (wx,wy)"""
    return await pg.evaluate(f"""() => {{ const g=window.nox, b=g.board; const h=b.map.nearestWorld({wx},{wy});
      b.follow=false; b.centerOn(h.x,h.y,false); const c=document.querySelector('#game canvas').getBoundingClientRect(); const s=c.width/640;
      return [c.left+(h.x-b.camX)*s, c.top+(h.y-b.camY)*s, h.q, h.r]; }}""")
async def click_world(pg, wx, wy, wait=600):
    x,y,q,r=await screen_of(pg,wx,wy); await pg.mouse.move(x,y); await pg.wait_for_timeout(120); await pg.mouse.click(x,y); await pg.wait_for_timeout(wait)
async def click_container(pg, cid, wait=6000):
    """clic sobre el volumen del contenedor (como haría una persona)"""
    x,y=await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board; const c=b.data.containers.find(c=>c.id==='{cid}'); const cx=(c.rect[0]+c.rect[2])/2, cy=(c.rect[1]+c.rect[3])/2;
      const [px,py]=b.project(cx,cy,0.6); b.follow=false; b.centerOn(px,py,false); const r=document.querySelector('#game canvas').getBoundingClientRect(); const s=r.width/640;
      return [r.left+(px-b.camX)*s, r.top+(py-b.camY)*s]; }}""")
    await pg.mouse.move(x,y); await pg.wait_for_timeout(150); await pg.mouse.click(x,y); await pg.wait_for_timeout(wait)
