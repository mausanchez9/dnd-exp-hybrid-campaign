"""modo libre, fase 5: muerte y rescate (bolsa, botín que vuelve, baliza, cargar el cuerpo, revivir en la enfermería, cuerpo de quien se desconecta, el DM revive)"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
async def goto(pg, m):
    await pg.evaluate(f"() => window.nox.enterMap('{m}')"); await pg.wait_for_function(f"() => window.nox.board.data.id==='{m}' && !window.nox.loading", timeout=40000); await pg.wait_for_timeout(800)
GIVE="(a) => { const g=window.nox; const it={uid:a[0], id:a[1], x:-1, y:-1, rot:false}; g.home.give(it); if (a[2]) { const x=[...g.save.inv.pockets,...g.save.inv.pack].find(i=>i.uid===a[0]); x.src=a[2]; } g.persist(); }"
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        z=await login(ctx,'ZZ',False,errs); await reset_world(z)
        await z.evaluate("() => { const g=window.nox; g.net.setWorld('free', {power:true}); g.net.setWorld('mode','free'); }"); await z.close()
        dm=await login(ctx,'MAURICIO',True,errs); a=await login(ctx,'OKAFOR',False,errs); bb=await login(ctx,'VEGA',False,errs)
        for pg in (a,bb): await pg.evaluate("() => { const g=window.nox; g.hiddenUntil=Date.now()+9e6; g.save.inv={pockets:[],pack:[],slots:{}}; g.persist(); }")
        await goto(a,'erebus_town'); await goto(bb,'erebus_town')
        for pg in (a,bb): await pg.evaluate("() => { const g=window.nox; for (const e of Object.values(g.world.enemies||{})) g.net.setWorld('enemies/'+e.id, {...e, dead:true, hp:0}); g.net.setWorld('combats', null); }")
        # el coche ya fue abierto (existe en el mundo) y OKAFOR se llevó la caja de herramientas; además trae una foto de antes
        await a.evaluate("() => window.nox.net.setWorld('containers/town_car', {items:[], opened:true})")
        await a.evaluate(GIVE, ['tk1','toolkit','town_car']); await a.evaluate(GIVE, ['ph1','photo',None])
        await a.evaluate("() => { const g=window.nox; g.teleportNear(-6.5, -3.0); }"); await bb.evaluate("() => { const g=window.nox; g.teleportNear(-5.5, -3.0); }"); await a.wait_for_timeout(800)
        # OKAFOR muere
        await a.evaluate("() => { const g=window.nox; g.save.body.hp=1; g.applyDmCmd({kind:'heal', n:-5, from:'TEST', t:Date.now()}); }"); await a.wait_for_timeout(1200)
        bd=await bb.evaluate("() => window.nox.world.free?.bodies && Object.values(window.nox.world.free.bodies)[0]")
        check(bd and bd['name']=='OKAFOR' and bd['map']=='erebus_town', f'el cuerpo queda en el mapa con su baliza ({bd and bd["map"]})')
        car=await a.evaluate("() => (window.nox.world.containers.town_car?.items||[]).map(i=>i.id)")
        check('toolkit' in car, f'lo que tomó desde la última visita a la nave vuelve a su contenedor ({car})')
        bag=await a.evaluate("() => { const g=window.nox; return (g.world.containers['bag_'+g.net.uid]?.items||[]).map(i=>i.id) }")
        check(bag==['photo'], f'lo que ya tenía queda en la bolsa ({bag})')
        check(await a.evaluate("() => { const i=window.nox.save.inv; return !i.pockets.length && !i.pack.length && !Object.keys(i.slots).length }"), 'el muerto queda sin nada encima')
        ban=await bb.evaluate("() => document.querySelector('.banner')?.innerText || ''")
        check('DISTRESS' in ban, f'a los demás les llega la baliza ({ban[:40]!r})')
        await bb.screenshot(path=f'{SHOTS}/r1_baliza.png')
        # VEGA lo carga y lo lleva a la cubierta inferior
        ua=await a.evaluate("() => window.nox.net.uid")
        await bb.evaluate(f"() => {{ const g=window.nox; const h=g.hexOf('p:{ua}'); g.hover=h; g.click(); }}"); await bb.wait_for_timeout(2500)
        panel=await bb.evaluate("() => document.querySelector('.hw .plate')?.innerText || ''")
        check('DOWN' in panel, f'clic en el cuerpo abre CARRY / SEARCH BAG ({panel!r})')
        await bb.evaluate("() => document.querySelector('.hw .cy')?.click()"); await bb.wait_for_timeout(600)
        check(await bb.evaluate(f"() => window.nox.rescue.carrying === '{ua}'"), 'VEGA carga a OKAFOR')
        await goto(bb,'mlr7d'); await bb.wait_for_timeout(1500)
        await a.wait_for_function("() => window.nox.board.data.id==='mlr7d' && !window.nox.loading", timeout=40000)
        check(await bb.evaluate(f"() => window.nox.world.free.bodies['{ua}'].map")=='mlr7d', 'el cuerpo viaja con quien lo carga, también entre mapas')
        await bb.screenshot(path=f'{SHOTS}/r2_cargando.png')
        await bb.evaluate(GIVE, ['mk1','medkit',None])
        await bb.evaluate("() => window.nox.home.station('med')"); await bb.wait_for_timeout(400)
        await bb.evaluate("() => document.querySelector('.hw .y')?.click()"); await bb.wait_for_timeout(1500)
        check(await a.evaluate("() => !window.nox.save.body.dead"), 'en la enfermería, con un botiquín, OKAFOR revive')
        check(not await bb.evaluate(f"() => !!window.nox.world.free.bodies?.['{ua}']"), 'el cuerpo y la baliza desaparecen')
        await a.screenshot(path=f'{SHOTS}/r3_revivido.png')
        # muere y se desconecta: su cuerpo sigue ahí; el DM lo revive con REV
        await a.evaluate("() => { const g=window.nox; g.save.body.hp=1; g.applyDmCmd({kind:'heal', n:-5, from:'TEST', t:Date.now()}); }"); await a.wait_for_timeout(1000)
        await a.close(); await bb.wait_for_timeout(9000)
        check(await bb.evaluate(f"() => window.nox.board.actors.has('b:{ua}')"), 'si el caído se desconecta, su cuerpo sigue en el mapa')
        await dm.evaluate("() => window.nox.openMenu()"); await dm.wait_for_timeout(400)
        await dm.evaluate("() => document.querySelector('.hw [data-rv]')?.click()"); await dm.wait_for_timeout(500)
        a=await login(ctx,'OKAFOR',False,errs); await a.wait_for_timeout(5000)
        check(await a.evaluate("() => !window.nox.save.body.dead") and not await a.evaluate("() => Object.keys(window.nox.world.free.bodies||{}).length>0"), 'el DM puede revivir a cualquiera (REV), aunque estuviera desconectado')
        j=await dm.evaluate("() => JSON.parse(localStorage.getItem('nox-journal')||'[]').map(e=>e.text)")
        check(any('died' in e for e in j) and any('revived' in e for e in j), 'el registro del DM anota muertes y rescates')
        print('errores de consola:', [e for e in errs if 'favicon' not in e][:5])
        await b.close()
    print('FALLOS:', fails if fails else 'ninguno'); sys.exit(1 if fails else 0)
asyncio.run(main())
