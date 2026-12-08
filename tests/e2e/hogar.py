"""modo libre, fase 2: la MLR-7 como hogar (energía, crafteo, planos, desarme, mejoras, simulador, literas, tablero)"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
GIVE="(id, extra={}) => { const g=window.nox; const it={uid:Math.random().toString(36).slice(2,10), id, x:-1, y:-1, rot:false, ...extra}; return g.home.give(it); }"
async def give(pg, id, extra='{}'):
    return await pg.evaluate(f"() => {{ const g=window.nox; const it={{uid:Math.random().toString(36).slice(2,10), id:'{id}', x:-1, y:-1, rot:false, ...{extra}}}; const w=g.home.give(it); g.persist(); return w; }}")
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        z=await login(ctx,'ZZ',False,errs); await reset_world(z)
        await z.evaluate("() => { const g=window.nox; g.net.setWorld('mode', null); g.net.setWorld('free', null); g.net.setWorld('outcome', {dest:'Unknown signal', state:'rough', purge:['food'], hull:9, max:20, damaged:true, cargo:[], crew:false}); localStorage.setItem('nox-craft-speed','2000'); }"); await z.close()
        dm=await login(ctx,'MAURICIO',True,errs); a=await login(ctx,'OKAFOR',False,errs); bb=await login(ctx,'VEGA',False,errs)
        await dm.evaluate("() => window.nox.startFreeMode()")
        await a.wait_for_function("() => window.nox.board.data.id==='mlr7d' && !window.nox.loading", timeout=40000)
        await bb.wait_for_function("() => window.nox.board.data.id==='mlr7d' && !window.nox.loading", timeout=40000); await a.wait_for_timeout(1500)
        check(True, 'el modo libre despierta a todos en la cubierta inferior de la MLR-7')
        await a.screenshot(path=f'{SHOTS}/h1_cubierta.png')
        ex=await a.evaluate("() => window.nox.board.data.exits.map(e=>e.to)"); check(ex==['mlr7'], f'la escalera lleva al puente ({ex})')
        await a.evaluate("() => { const g=window.nox; g.save.sheet.skills.ENGINEERING=30; g.save.sheet.skills.MEDICINE=30; }")
        # sin energía, las estaciones no funcionan
        await a.evaluate("() => window.nox.home.station('print')"); await a.wait_for_timeout(200)
        check('NO POWER' in await a.evaluate("() => window.nox.logs.slice(-3).map(l=>l.text).join(' ')"), 'sin energía, la impresora dice NO POWER')
        # tablero
        await a.evaluate("() => window.nox.home.station('board')"); await a.wait_for_timeout(400)
        txt=await a.evaluate("() => document.querySelector('.hw .scr')?.innerText || ''")
        check('RESTORE POWER' in txt and 'TEC' in txt, 'el tablero muestra los encargos de la nave y los de la TEC')
        await a.screenshot(path=f'{SHOTS}/h2_tablero.png')
        # la celda de energía está en la bodega del puente
        loot=await a.evaluate("() => { const L=window.nox; return null }")
        await give(a,'powercell')
        await a.evaluate("() => window.nox.home.installPower()"); await a.wait_for_timeout(800)
        check(await dm.evaluate("() => !!window.nox.world.free?.power && !!window.nox.world.free?.tasks?.power"), 'instalar la celda enciende la cubierta y completa el encargo 1')
        # almacén de la nave con materiales de inicio
        await a.evaluate("() => { const g=window.nox, b=g.board; const c=b.data.containers.find(c=>c.id==='ship_storage'); g.hover=b.hexNearRect(c.rect); g.click(); }"); await a.wait_for_timeout(7000)
        st=await a.evaluate("() => (window.nox.world.containers.ship_storage?.items||[]).map(i=>i.id+':'+(i.qty||1))")
        check(any('scrap' in x for x in st) and any('chems' in x for x in st), f'el almacén de la nave trae materiales ({st})')
        await a.evaluate("() => { const g=window.nox; g.inv.close(); }")
        await a.evaluate("() => { const g=window.nox; g.save.inv.slots.back={uid:'hauler1', id:'hauler', x:-1, y:-1, rot:false}; g.persist(); }")
        for m,q in [('scrap',6),('circuit',4),('chems',4),('filament',3),('cloth',3)]: await give(a,m,f"{{qty:{q}}}")
        # fabricar munición
        await a.evaluate("() => window.nox.home.station('print')"); await a.wait_for_timeout(400)
        await a.screenshot(path=f'{SHOTS}/h3_impresora.png')
        await a.evaluate("() => { const g=window.nox; g.home.craft({...g.home.constructor.prototype && {} , ...(window.noxRecipes||{})}) }") if False else None
        ok_roll=await a.evaluate("() => { const g=window.nox; const R=g.home.__proto__; return true }")
        await a.evaluate("() => { const g=window.nox; const b=[...document.querySelectorAll('.hw [data-r]')].find(x=>x.dataset.r==='ammo'); b.click(); }"); await a.wait_for_timeout(600)
        job=await dm.evaluate("() => window.nox.world.free?.jobs?.print")
        if not job:  # tirada fallida (1 natural): se intenta otra vez
            await a.evaluate("() => { const b=[...document.querySelectorAll('.hw [data-r]')].find(x=>x.dataset.r==='ammo'); b && b.click(); }"); await a.wait_for_timeout(600)
            job=await dm.evaluate("() => window.nox.world.free?.jobs?.print")
        check(bool(job), f'la impresora empieza a fabricar munición ({job and job["rid"]})')
        await a.wait_for_timeout(700)
        await a.evaluate("() => window.nox.home.collect('print')"); await a.wait_for_timeout(700)
        n9=await a.evaluate("() => window.nox.home.count('ammo9') + (window.nox.world.containers.ship_storage?.items||[]).filter(i=>i.id==='ammo9').reduce((s,i)=>s+(i.qty||0),0)")
        check(n9>=10, f'al recoger, la munición llega al bolsillo ({n9})')
        check(await dm.evaluate("() => !!window.nox.world.free?.tasks?.print"), 'fabricar munición completa el encargo FIRST PRINT')
        bp=await a.evaluate("() => { const g=window.nox; const it=[...g.save.inv.pockets,...g.save.inv.pack].find(i=>i.id==='blueprint'); return it ? it.bp : null }")
        check(bp=='sight', f'el premio es un plano ({bp})')
        await a.evaluate("() => { const g=window.nox; const it=[...g.save.inv.pockets,...g.save.inv.pack].find(i=>i.id==='blueprint'); g.useItem(it); }"); await a.wait_for_timeout(500)
        check(await bb.evaluate("() => window.nox.home.known('sight')"), 'usar el plano enseña la receta a toda la tripulación')
        # desarmar
        await give(a,'pistol','{ammo:0}')
        s0=await a.evaluate("() => [window.nox.home.count('scrap'), window.nox.home.count('circuit')]")
        await a.evaluate("() => { const g=window.nox; const it=[...g.save.inv.pockets,...g.save.inv.pack].find(i=>i.id==='pistol'); g.home.dismantle(it.uid); }"); await a.wait_for_timeout(300)
        s1=await a.evaluate("() => [window.nox.home.count('scrap'), window.nox.home.count('circuit')]")
        check(s1[0]==s0[0]+2 and s1[1]==s0[1]+1, f'desarmar una pistola da 2 chatarra y 1 electrónica ({s0}→{s1})')
        await a.evaluate("() => window.nox.home.station('repair')"); await a.wait_for_timeout(400); await a.screenshot(path=f'{SHOTS}/h4_reparacion.png')
        # parchar el casco
        for _ in range(4):
            await a.evaluate("() => window.nox.home.patchHull()"); await a.wait_for_timeout(300)
        hull=await dm.evaluate("() => window.nox.world.outcome.hull")
        check(hull>9, f'la mesa de reparación sube el casco de la nave (9→{hull})')
        # mejora de arma: mira
        await give(a,'revolver','{ammo:6}')
        await a.evaluate("() => { const g=window.nox; const it=[...g.save.inv.pockets,...g.save.inv.pack].find(i=>i.id==='revolver'); g.useItem(it); }")
        await a.evaluate("() => { const g=window.nox; const {RECIPES}=window; }")
        await a.evaluate("() => window.nox.home.station('armor')"); await a.wait_for_timeout(300)
        await a.evaluate("() => { const b=[...document.querySelectorAll('.hw [data-r]')].find(x=>x.dataset.r==='sight'); b && b.click(); }"); await a.wait_for_timeout(500)
        if not await dm.evaluate("() => !!window.nox.world.free?.jobs?.armor"):
            await give(a,'scrap','{qty:2}'); await give(a,'circuit','{qty:2}')
            await a.evaluate("() => { const b=[...document.querySelectorAll('.hw [data-r]')].find(x=>x.dataset.r==='sight'); b && b.click(); }"); await a.wait_for_timeout(500)
        await a.wait_for_timeout(600); await a.evaluate("() => window.nox.home.collect('armor')"); await a.wait_for_timeout(600)
        mods=await a.evaluate("() => window.nox.save.inv.slots.primary?.mods || window.nox.save.inv.slots.secondary?.mods || []")
        check('sight' in mods, f'el banco instala la mira en el arma que llevas ({mods})')
        # simulador: dos reclusos contra hologramas; el daño no es real
        await a.evaluate("() => window.nox.home.station('sim')"); await a.wait_for_timeout(300); await a.screenshot(path=f'{SHOTS}/h5_simulador.png')
        await a.evaluate("() => window.nox.home.startSim('guards')"); await a.wait_for_timeout(2500)
        c=await a.evaluate("() => !!window.nox.combat()"); holos=await dm.evaluate("() => Object.keys(window.nox.world.enemies||{}).filter(k=>k.startsWith('holo'))")
        check(c and len(holos)==2, f'el simulador empieza un combate contra 2 hologramas ({holos})')
        await a.screenshot(path=f'{SHOTS}/h6_hologramas.png')
        hp0=await a.evaluate("() => window.nox.save.body.hp")
        await a.evaluate("() => { const g=window.nox; g.save.body.hp = 3; g.persist(); g.updateHud(); }")
        await dm.evaluate("() => { const g=window.nox; for (const k of ['holo1','holo2']) { const e=g.world.enemies[k]; if (e) g.net.setWorld('enemies/'+k, {...e, hp:0, dead:true}); } }")
        for _ in range(30):
            if await dm.evaluate("() => !!window.nox.world.free?.tasks?.sim"): break
            await a.wait_for_timeout(500)
        check(await dm.evaluate("() => !!window.nox.world.free?.tasks?.sim"), 'ganar la simulación completa el encargo CALIBRATE THE SIMULATOR')
        await a.wait_for_timeout(1500)
        hp1=await a.evaluate("() => window.nox.save.body.hp")
        check(hp1==hp0, f'al terminar la simulación la vida vuelve a como estaba ({hp0}→3→{hp1})')
        check(await dm.evaluate("() => !Object.keys(window.nox.world.enemies||{}).some(k=>k.startsWith('holo'))"), 'los hologramas desaparecen')
        # literas
        await bb.evaluate("() => { const g=window.nox; g.save.body.hp = 2; g.persist(); g.home.station('bunk'); }"); await bb.wait_for_timeout(300)
        check(await bb.evaluate("() => window.nox.save.body.hp === window.nox.save.body.maxhp"), 'dormir en una litera cura por completo')
        # registro
        j=await dm.evaluate("() => JSON.parse(localStorage.getItem('nox-journal')||'[]').map(e=>e.name+': '+e.text)")
        check(any('completed task' in e for e in j) and any('made' in e for e in j), f'el registro anota encargos y fabricaciones ({[e for e in j if "task" in e][:2]})')
        await a.evaluate("() => window.nox.home.station('board')"); await a.wait_for_timeout(400); await a.screenshot(path=f'{SHOTS}/h7_tablero_hecho.png')
        print('errores de consola:', [e for e in errs if 'favicon' not in e][:5])
        await b.close()
    print('FALLOS:', fails if fails else 'ninguno'); sys.exit(1 if fails else 0)
asyncio.run(main())
