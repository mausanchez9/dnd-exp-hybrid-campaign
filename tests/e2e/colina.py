"""modo libre, fase 3 (colina): observatorio, telescopio, cartas estelares, mapa del sistema con candados, keypad del ascensor a Mercy"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
async def goto(pg, m):
    await pg.evaluate(f"() => window.nox.enterMap('{m}')"); await pg.wait_for_function(f"() => window.nox.board.data.id==='{m}' && !window.nox.loading", timeout=40000); await pg.wait_for_timeout(800)
async def use_term(pg, tid, wait=4000):
    await pg.evaluate(f"() => {{ const g=window.nox, b=g.board; const t=b.data.terminals.find(t=>t.id==='{tid}'); g.hover=b.hexNearRect(t.rect); g.click(); }}"); await pg.wait_for_timeout(wait)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        z=await login(ctx,'ZZ',False,errs); await reset_world(z)
        await z.evaluate("() => { const g=window.nox; g.net.setWorld('free', {tec:true}); g.net.setWorld('mode','free'); }"); await z.close()
        dm=await login(ctx,'MAURICIO',True,errs); a=await login(ctx,'OKAFOR',False,errs)
        await a.evaluate("() => { const g=window.nox; Object.assign(g.save.sheet.skills, {ENGINEERING:30}); g.save.inv.slots.back={uid:'hl1', id:'hauler', x:-1,y:-1,rot:false}; g.hiddenUntil=Date.now()+9e6; g.persist(); }")
        # del pueblo a la colina por el camino del norte
        await goto(a,'erebus_town')
        await a.evaluate("() => { const g=window.nox, ex=g.board.data.exits.find(e=>e.to==='erebus_hill'); g.teleportNear(ex.at[0], ex.at[1]); }")
        await a.wait_for_function("() => window.nox.board.data.id==='erebus_hill' && !window.nox.loading", timeout=40000); await a.wait_for_timeout(1500)
        check(True, 'el camino del norte del pueblo lleva a la colina')
        await a.screenshot(path=f'{SHOTS}/c1_colina.png')
        # keypad apagado
        await use_term(a,'keypad',3000)
        await a.evaluate("() => window.nox.erebus.tryCode('1234')"); await a.wait_for_timeout(300)
        check('NO RESPONSE' in await a.evaluate("() => window.nox.logs.slice(-2).map(l=>l.text).join(' ')"), 'el keypad no responde mientras el DM no lo active')
        await a.screenshot(path=f'{SHOTS}/c2_keypad.png')
        # el DM pone el código y lo activa
        await dm.evaluate("() => { const g=window.nox; g.net.setWorld('free/mercy', {code:'7319', active:true}); }"); await a.wait_for_timeout(500)
        for c in ('1111','2222','3333'): await a.evaluate(f"() => window.nox.erebus.tryCode('{c}')"); await a.wait_for_timeout(200)
        check(await a.evaluate("() => (window.nox.world.free.keypadLock||0) > Date.now()"), 'tres códigos malos bloquean el keypad 10 minutos')
        await a.evaluate("() => window.nox.net.setWorld('free/keypadLock', 0)")
        await a.evaluate("() => window.nox.erebus.tryCode('7319')"); await a.wait_for_timeout(500)
        check(await a.evaluate("() => !!window.nox.world.free.mercyOpen"), 'con el código correcto el ascensor responde')
        await a.evaluate("() => document.querySelector('.hw .x')?.click()")
        # observatorio
        await goto(a,'er_observatory')
        check(await a.evaluate("() => window.nox.erebus.climate()")=='heated', 'el observatorio tiene calefacción')
        await use_term(a,'charts',3000)
        check('dark' in await a.evaluate("() => window.nox.logs.slice(-2).map(l=>l.text).join(' ')"), 'la mesa de cartas no funciona sin el telescopio')
        await a.evaluate("() => { const g=window.nox; g.home.giveMat('circuit',3); g.home.giveMat('scrap',3); g.persist(); }")
        await use_term(a,'telescope',3000)
        await a.evaluate("() => document.querySelector('.hw .fx')?.click()"); await a.wait_for_timeout(2500)
        if not await a.evaluate("() => !!window.nox.world.free?.tasks?.scope"):
            await a.evaluate("() => { const g=window.nox; g.home.giveMat('circuit',2); g.home.giveMat('scrap',2); }"); await use_term(a,'telescope',2000)
            await a.evaluate("() => document.querySelector('.hw .fx')?.click()"); await a.wait_for_timeout(2500)
        check(await a.evaluate("() => !!window.nox.world.free?.tasks?.scope"), 'reparar el telescopio completa FIX THE TELESCOPE')
        await a.evaluate("() => document.querySelector('.hw .cat')?.click()"); await a.wait_for_timeout(300)
        check('CATALOG CORRUPTED' in await a.evaluate("() => document.querySelector('.hw .scr')?.innerText || ''"), 'buscar la estrella en el catálogo: NO MATCH')
        await a.screenshot(path=f'{SHOTS}/c3_telescopio.png')
        await use_term(a,'charts',3000)
        check(await a.evaluate("() => !!window.nox.world.free?.charts && window.nox.home.count('starmap')>=1"), 'las cartas estelares quedan en la nave y en el inventario')
        await a.screenshot(path=f'{SHOTS}/c4_mapa_sistema.png')
        await use_term(a,'lore_observatory',3000)
        check('HALE' in await a.evaluate("() => document.querySelector('.hw .plate')?.innerText || ''"), 'el diario del astrónomo abre')
        await a.evaluate("() => document.querySelector('.hw .x')?.click()")
        # mapa del sistema en el puente con candados; el DM abre uno
        await goto(a,'mlr7')
        await use_term(a,'st_nav',4000)
        txt=await a.evaluate("() => document.querySelector('.hw .scr')?.innerText || ''")
        check('LANDED' in txt and await a.evaluate("() => !!document.querySelector('.hw svg')"), 'NAV en el puente abre el mapa del sistema (Erebus: LANDED)')
        await a.evaluate("() => document.querySelector('.hw [data-p=\"resolution\"]').click()"); await a.wait_for_timeout(300)
        check('LOCKED' in await a.evaluate("() => document.querySelector('.hw .scr')?.innerText || ''"), 'los demás planetas tienen candado')
        await dm.evaluate("() => window.nox.net.setWorld('free/planets/resolution', true)"); await a.wait_for_timeout(500)
        await a.evaluate("() => window.nox.erebus.systemMap()"); await a.wait_for_timeout(300)
        await a.evaluate("() => document.querySelector('.hw [data-p=\"resolution\"]').click()"); await a.wait_for_timeout(300)
        check('COURSE AVAILABLE' in await a.evaluate("() => document.querySelector('.hw .scr')?.innerText || ''"), 'el DM quita el candado de un planeta')
        await a.screenshot(path=f'{SHOTS}/c5_nav.png')
        print('errores de consola:', [e for e in errs if 'favicon' not in e][:5])
        await b.close()
    print('FALLOS:', fails if fails else 'ninguno'); sys.exit(1 if fails else 0)
asyncio.run(main())
