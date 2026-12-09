"""Capturas de los arreglos de la fase 6: pelea local, saqueo con mochila y huida."""
import os, sys, json, asyncio; sys.path.insert(0, os.path.dirname(__file__))
os.environ['NOX_SHOTS'] = '/tmp/shots6'
from helpers import *
from _reset import reset_world
OUT = '/tmp/shots6'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        ctx = await b.new_context(viewport={'width': 1300, 'height': 840}); errs = []
        z = await login(ctx, 'ZZ', False, errs); await reset_world(z)
        await z.evaluate("() => { const g=window.nox; for (const k of ['mode','free','archive','combats','containers']) g.net.setWorld(k,null); }"); await z.close()
        dm = await login(ctx, 'MAURICIO', True, errs)
        MO = await login(ctx, 'MORROW', False, errs); VE = await login(ctx, 'VEGA', False, errs)
        for pg in (MO, VE):
            await pg.evaluate("""() => { const g=window.nox; g.save.inv={pockets:[{uid:'s'+Math.random(),id:'scrap',x:0,y:0,rot:false,qty:2}],pack:[],slots:{primary:{uid:'p'+Math.random(),id:'pistol',x:-1,y:-1,rot:false,ammo:6}}};
              g.save.body.hp=g.save.body.maxhp; g.save.body.dead=false; g.save.body.cold=100; g.persist(); }""")
        await dm.evaluate("() => window.nox.startFreeMode()")
        for pg in (MO, VE): await pg.wait_for_function("() => window.nox.board?.data.id==='mlr7d' && !window.nox.loading", timeout=60000)
        await VE.evaluate("() => window.nox.enterMap('erebus_town', undefined, [-10.6, 1.4])")
        await MO.evaluate("() => window.nox.enterMap('erebus_town', undefined, [11.0, 2.0])")
        for pg in (MO, VE): await pg.wait_for_function("() => window.nox.board?.data.id==='erebus_town' && !window.nox.loading", timeout=60000)
        await MO.wait_for_timeout(2500)
        # para la foto: los otros dos drones ya están fuera de servicio (así nadie detecta a VEGA)
        await dm.evaluate("() => { for (const id of ['md_patrol1','md_welder1']) window.nox.net.setWorld(`enemies/${id}/dead`, true); }"); await MO.wait_for_timeout(800)
        # MORROW le dispara al dron que patrulla cerca
        print('pos', await MO.evaluate("() => { const g=window.nox; return Object.values(g.players).filter(p=>p.map==='erebus_town').map(p=>[p.name,p.q,p.r,JSON.stringify(g.hexOf('p:'+p.uid)&&{q:g.hexOf('p:'+p.uid).q,r:g.hexOf('p:'+p.uid).r})]).concat([['dron', JSON.stringify((({q,r})=>({q,r}))(g.hexOf('e:md_patrol2')))]]) }"))
        print('cadena', await MO.evaluate("() => { const g=window.nox; const ids=[g.myId(), ...Object.values(g.players).filter(p=>p.map==='erebus_town'&&!p.dm&&p.uid!==g.net.uid).map(p=>'p:'+p.uid), ...Object.values(g.world.enemies).filter(e=>e.map==='erebus_town'&&!e.dead).map(e=>'e:'+e.id)]; return g.erebus.nearFoes(ids) }"))
        await MO.evaluate("() => { const g=window.nox; const e=g.world.enemies.md_patrol2; g.startCombat('> MORROW opens fire!'); }")
        await MO.wait_for_timeout(2500)
        st = await MO.evaluate("() => { const c=window.nox.combatAny(); return c && c.order }"); print('orden de la pelea', st)
        await MO.screenshot(path=f'{OUT}/F1_morrow_pelea.png')
        # VEGA, al otro lado del pueblo, sigue libre: abre la taquilla (con una mochila y chatarra adentro)
        print('VEGA en combate?', await VE.evaluate("() => !!window.nox.combat()"))
        await VE.evaluate("""() => window.nox.net.setWorld('containers/pod_locker', {opened:true, items:[
           {uid:'d1',id:'duffel',x:0,y:0,rot:false},{uid:'c1',id:'scrap',x:3,y:0,rot:false,qty:3},{uid:'c2',id:'cloth',x:3,y:1,rot:false,qty:2},{uid:'m1',id:'medkit',x:4,y:0,rot:false}]})""")
        await VE.wait_for_timeout(500)
        await click_container(VE, 'pod_locker', 4000)
        await VE.screenshot(path=f'{OUT}/F2_vega_saquea.png')
        await VE.evaluate("() => document.querySelector('#inv .take')?.click()"); await VE.wait_for_timeout(800)
        await VE.screenshot(path=f'{OUT}/F3_vega_mochila.png')
        print('espalda', await VE.evaluate("() => window.nox.save.inv.slots.back?.id"), 'chatarra', await VE.evaluate("() => window.nox.home.count('scrap')"))
        await VE.evaluate("() => window.nox.inv.close()")
        # MORROW sin balas: el mensaje y la huida por la salida de la mina
        await MO.evaluate("() => { const g=window.nox; g.save.inv.slots.primary.ammo=0; g.persist(); }")
        for _ in range(60):
            if await MO.evaluate("() => { const g=window.nox; const c=g.combat(); return !c || g.myTurn() }"): break
            await MO.wait_for_timeout(500)
        await MO.evaluate("() => { const g=window.nox; const e=Object.values(g.world.enemies).find(e=>e.map==='erebus_town'&&!e.dead&&g.combat()?.order.includes('e:'+e.id)); if(e) g.resolveAttack(g.myId(),'e:'+e.id,null); }")
        await MO.wait_for_timeout(600); await MO.screenshot(path=f'{OUT}/F4_sin_balas.png')
        await MO.evaluate("() => { const g=window.nox,b=g.board; const ex=b.data.exits.find(e=>e.to==='erebus_mine'); const h=b.map.hexes.filter(x=>!x.b).sort((p,q)=>Math.hypot(p.wx-ex.at[0],p.wy-ex.at[1])-Math.hypot(q.wx-ex.at[0],q.wy-ex.at[1]))[0]; g.moveTo(h); }")
        for _ in range(40):
            if await MO.evaluate("() => window.nox.board.data.id==='erebus_mine' && !window.nox.loading"): break
            if await MO.evaluate("() => window.nox.combat() && window.nox.myTurn() && !window.nox.board.actors.get(window.nox.myId()).moving && window.nox.apOf(window.nox.myId())===0"): await MO.evaluate("() => window.nox.endTurn()")
            await MO.wait_for_timeout(700)
            await MO.evaluate("() => { const g=window.nox,b=g.board; if (b.data.id!=='erebus_town'||b.actors.get(g.myId()).moving) return; const ex=b.data.exits.find(e=>e.to==='erebus_mine'); const h=b.map.hexes.filter(x=>!x.b).sort((p,q)=>Math.hypot(p.wx-ex.at[0],p.wy-ex.at[1])-Math.hypot(q.wx-ex.at[0],q.wy-ex.at[1]))[0]; g.moveTo(h); }")
        await MO.wait_for_timeout(2500); await MO.screenshot(path=f'{OUT}/F5_huida.png')
        print('MORROW en', await MO.evaluate("() => window.nox.board.data.id"))
        await dm.evaluate("() => window.nox.openMenu()"); await dm.wait_for_timeout(400); await dm.screenshot(path=f'{OUT}/F6_consola_dm.png')
        print('errores', [e for e in errs if 'favicon' not in e and '404' not in e][:5])
        await b.close()
asyncio.run(main())
