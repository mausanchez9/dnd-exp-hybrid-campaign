import os, sys; sys.path.insert(0, os.path.dirname(__file__))
import asyncio, sys
from playwright.async_api import async_playwright
from helpers import *
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs)
        a=await login(ctx,'VEGA',False,errs)
        # esta prueba es de puertas y botín: se quita a los guardias (si no, al salir de la celda empieza el combate)
        await dm.evaluate("() => { const g=window.nox; for (const e of Object.values(g.world.enemies||{})) g.net.setWorld('enemies/'+e.id, {...e, dead:true, hp:0}); g.net.setWorld('combats', null); }"); await a.wait_for_timeout(500)
        st=await a.evaluate("() => { const g=window.nox; const m=g.board.actors.get(g.myId()); return [m.hex.wx,m.hex.wy] }")
        cell=await dm.evaluate(f"""() => {{ const b=window.nox.board; let best=null,bd=1e9; for (const [id,d] of Object.entries(b.data.doors)) {{ if(!id.startsWith('c')) continue; const dd=Math.abs((d.rect[0]+d.rect[2])/2-({st[0]})); if(dd<bd){{bd=dd;best=id}} }} return best; }}""")
        await dm.evaluate(f"() => window.nox.setDoor('{cell}', true, '')"); await a.wait_for_timeout(500)
        # abrir la puerta oeste y salir
        dh=await a.evaluate("() => { const h=window.nox.board.data.hexes.filter(h=>h.door==='west').sort((a,b)=>b.wx-a.wx)[0]; return [h.wx,h.wy] }")
        x,y,q,r=await a.evaluate(f"""() => {{ const g=window.nox,b=g.board; const h=b.data.hexes.find(h=>h.door==='west'&&Math.abs(h.wx-({dh[0]}))<0.01); b.follow=false; b.centerOn(h.x,h.y,false); const c=document.querySelector('#game canvas').getBoundingClientRect(); const s=c.width/640; return [c.left+(h.x-b.camX)*s, c.top+(h.y-b.camY)*s,h.q,h.r] }}""")
        await a.mouse.move(x,y); await a.wait_for_timeout(150); await a.mouse.click(x,y); await a.wait_for_timeout(9000)
        print('west open?', await a.evaluate("() => window.nox.board.doorOpen.west"))
        await click_world(a, -9.3, 0.0, 4000)
        print('map now', await a.evaluate("() => window.nox.board.data.id"))
        # desde el 1 dic el bloque C sale al pasillo central: de ahí a la sala de guardias
        if await a.evaluate("() => window.nox.board.data.id")=='corridor':
            await a.evaluate("() => window.nox.enterMap('guard', undefined, [0, 4.4])"); await a.wait_for_function("() => window.nox.board.data.id==='guard' && !window.nox.loading"); await a.wait_for_timeout(800)
        await a.screenshot(path=f'{SHOTS}/10_guard.png')
        # escritorio de guardia: tarjeta
        await click_world(a, -1.5, -2.0, 7000)
        print('inv', await a.evaluate("() => window.nox.inv.isOpen()"))
        await a.screenshot(path=f'{SHOTS}/11_desk.png')
        if await a.evaluate('() => window.nox.inv.isOpen()'):
            await a.click('#inv .take'); await a.wait_for_timeout(300); await a.keyboard.press('Escape')
        # jaula de la armería con la tarjeta
        ah=await a.evaluate("() => { const h=window.nox.board.data.hexes.find(h=>h.door==='armory'); return [h.wx,h.wy] }")
        x,y,q,r=await a.evaluate(f"""() => {{ const g=window.nox,b=g.board; const h=b.data.hexes.find(h=>h.door==='armory'); b.follow=false; b.centerOn(h.x,h.y,false); const c=document.querySelector('#game canvas').getBoundingClientRect(); const s=c.width/640; return [c.left+(h.x-b.camX)*s, c.top+(h.y-b.camY)*s,h.q,h.r] }}""")
        await a.mouse.move(x,y); await a.wait_for_timeout(150); await a.mouse.click(x,y); await a.wait_for_timeout(8000)
        print('armory open?', await a.evaluate("() => window.nox.board.doorOpen.armory"))
        await click_world(a, 4.0, 5.0, 6000)
        await a.screenshot(path=f'{SHOTS}/12_armory.png')
        log=await a.evaluate("() => window.nox.logs.slice(-10).map(e=>e.text)"); print('\n'.join(log))
        print('ERRS'); print('\n'.join(errs[:20]))
        await b.close()
asyncio.run(main())
