import os, sys; sys.path.insert(0, os.path.dirname(__file__))
# Pruebas de los arreglos de la auditoría
import asyncio
from playwright.async_api import async_playwright
from helpers import *
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs)
        await dm.evaluate("() => { const g=window.nox; const w={doors:{},containers:{},enemies:{},combat:null}; for (const k of Object.keys(w)) g.net.setWorld(k,w[k]); g.net.setWorld('spawned',null); g.net.setWorld('unlocked',null); g.net.setWorld('dmg',null); }")
        await dm.reload(); await dm.fill('#f-name','MAURICIO'); await dm.fill('#f-code','NOX'); await dm.check('#f-isdm'); await dm.fill('#f-pass','dm'); await dm.click('#f-go')
        await dm.wait_for_function('() => window.nox && window.nox.board && !window.nox.loading', timeout=60000); await dm.wait_for_timeout(500)
        a=await login(ctx,'OKAFOR',False,errs); c=await login(ctx,'VEGA',False,errs)
        uid=lambda pg: pg.evaluate("() => window.nox.net.uid")
        ua,uc=await uid(a),await uid(c)
        # celdas abiertas por el DM; luego se cierran: deben seguir desbloqueadas
        for pg in (a,c):
            st=await pg.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.wx] }")
            cell=await dm.evaluate(f"""() => {{ const b=window.nox.board; let best=null,bd=1e9; for (const [id,d] of Object.entries(b.data.doors)) {{ if(!id.startsWith('c')) continue; const dd=Math.abs((d.rect[0]+d.rect[2])/2-({st[0]})); if(dd<bd){{bd=dd;best=id}} }} return best; }}""")
            await dm.evaluate(f"() => window.nox.setDoor('{cell}', true, '')"); await pg.evaluate(f"() => window.__cell='{cell}'")
        await a.wait_for_timeout(500)
        cell=await a.evaluate("() => window.__cell")
        await dm.evaluate(f"() => window.nox.setDoor('{cell}', false, '')"); await a.wait_for_timeout(300)
        await a.evaluate(f"() => window.nox.useDoor('{cell}')"); await a.wait_for_timeout(300)
        check(await a.evaluate(f"() => window.nox.board.doorOpen['{cell}']"), 'una celda que el DM ya abrió sigue desbloqueada tras cerrarla')
        # salir y juntarse
        for pg,dx in ((a,0.0),(c,0.0)):
            st=await pg.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.wx] }")
            await click_world(pg, st[0], 0.4, 3000)
        # clic sobre la casilla de otro jugador: se detiene al lado, no encima
        await c.wait_for_function("() => !window.nox.board.actors.get(window.nox.myId()).moving", timeout=20000)
        await a.wait_for_function("() => !window.nox.board.actors.get(window.nox.myId()).moving", timeout=20000)
        hc=await c.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.wx,m.wy,m.q,m.r] }")
        await a.evaluate(f"() => window.nox.moveTo(window.nox.board.map.get({hc[2]},{hc[3]}))"); await a.wait_for_timeout(5000)
        ha=await a.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.q,m.r] }")
        check(ha!=hc[2:], f'no termina encima de otro jugador (A {ha}, C {hc[2:]})')
        # combate: AP exactos al caminar; mover objetos fuera de turno no hace nada
        await dm.evaluate("() => window.nox.startCombat('test')"); await dm.wait_for_timeout(300)
        await dm.evaluate("() => window.nox.net.setWorld('combat/ai', false)")
        # turno de A forzado
        await dm.evaluate(f"() => {{ const g=window.nox, c=g.combat(); g.net.setWorld('combat', {{...c, phase:'team', pap: {{'p:{ua}': 7, 'p:{uc}': 7}}, done: {{'p:{uc}': true}}, deadline: Date.now()+600000}}); }}"); await a.wait_for_timeout(500)
        free=await a.evaluate("() => { const g=window.nox,m=g.hexOf(g.myId()); const n=g.board.map.neighbors(m).filter(x=>!g.occupied(g.myId()).has(x.q+','+x.r)); return [n[0].q,n[0].r] }")
        await a.evaluate(f"() => window.nox.moveTo(window.nox.board.map.get({free[0]},{free[1]}))"); await a.wait_for_timeout(1200)
        check(await a.evaluate(f"() => window.nox.combat().pap['p:{ua}']")==6, f'caminar 1 casilla gasta 1 AP: {await a.evaluate(f"() => window.nox.combat().pap['p:{ua}']")}')
        check(await c.evaluate(f"() => window.nox.combat().pap['p:{ua}']")==6, 'los demás ven los mismos AP')
        # C (no es su turno) intenta usar algo: no gasta ni cambia
        await c.evaluate("() => { const g=window.nox; g.save.inv.pockets.push({uid:'tst1',id:'stim',x:0,y:0,rot:false,uses:1}); g.persist(); }")
        hp0=await c.evaluate("() => window.nox.save.body.hp")
        check(not await c.evaluate("() => window.nox.canSpend(2)"), 'fuera de turno no se pueden gastar AP')
        # granada: clic en una casilla vacía la lanza
        await a.evaluate("() => { const g=window.nox; g.save.inv.pockets.push({uid:'gr1',id:'grenade',x:3,y:0,rot:false}); g.persist(); }")
        tgt=await a.evaluate("""() => { const g=window.nox,b=g.board,m=g.hexOf(g.myId()); const occ=[...b.actors.keys()].map(id=>g.hexOf(id)).filter(Boolean);
           const far=b.map.hexes.filter(h=>!h.b && b.los(m.wx,m.wy,h.wx,h.wy) && occ.every(o=>window.hd(o,h)>2)); const d=far.map(h=>[h,window.hd(m,h)]).filter(x=>x[1]>=3&&x[1]<=5)[0][0]; return [d.wx,d.wy] }""".replace('window.hd','((a,b)=>(Math.abs(a.q-b.q)+Math.abs(a.r-b.r)+Math.abs(a.q+a.r-b.q-b.r))/2)'))
        await a.evaluate("() => window.nox.useItem(window.nox.save.inv.pockets.find(i=>i.id==='grenade'))")
        pos0=await a.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.q,m.r] }")
        await click_world(a, tgt[0], tgt[1], 1200)
        pos1=await a.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.q,m.r] }")
        log=await a.evaluate("() => window.nox.logs.slice(-3).map(e=>e.text).join(' | ')")
        check('BOOM' in log and pos0==pos1, f'clic en una casilla lanza la granada (sin caminar): {log[-80:]}')
        check(not await a.evaluate("() => !!window.nox.save.inv.pockets.find(i=>i.id==='grenade')"), 'la granada se gasta')
        # daño remoto: exactamente una vez
        hpc=await c.evaluate("() => window.nox.save.body.hp")
        await dm.evaluate(f"() => window.nox.applyHit('p:{uc}', {{dmg: 3, zone:'torso', bleed:0, stun:false, from:'TEST', t: Date.now()}})")
        await c.wait_for_timeout(800)
        check(await c.evaluate("() => window.nox.save.body.hp")==hpc-3, f'un golpe remoto resta una sola vez ({hpc} → {await c.evaluate("() => window.nox.save.body.hp")})')
        check(await dm.evaluate(f"() => Object.keys((window.nox.world.dmg||{{}})['{uc}']||{{}}).length")==0, 'el evento de daño se consume')
        # Brann: llega en la ronda 4 y entra al orden de turnos
        await dm.evaluate("() => { const g=window.nox,c=g.combat(); g.net.setWorld('combat', {...c, phase:'enemy', round: 3, turn: c.order.length-1}); }"); await dm.wait_for_timeout(300)
        await dm.evaluate("() => window.nox.endTurn()"); await dm.wait_for_timeout(500)
        order=await a.evaluate("() => window.nox.combat().order")
        check('e:brann' in order, f'Brann entra al orden de turnos: {order}')
        check(await a.evaluate("() => !!window.nox.world.enemies.brann"), 'Brann aparece en el mapa')
        # el botón SPAWN BRANN no lo duplica ni lo cura
        await dm.evaluate("() => window.nox.net.setWorld('enemies/brann/hp', 5)")
        await dm.evaluate("() => window.nox.net.setWorld('combat', window.nox.spawnBrann(window.nox.combat()))"); await dm.wait_for_timeout(200)
        check(await dm.evaluate("() => window.nox.world.enemies.brann.hp")==5 and (await dm.evaluate("() => window.nox.combat().order.filter(x=>x==='e:brann').length"))==1, 'volver a llamar a Brann no lo cura ni lo duplica')
        # control: con el DM en otro mapa, controla un jugador del mapa del combate
        await dm.evaluate("() => window.nox.endCombat()"); await dm.wait_for_timeout(200)
        await dm.evaluate("() => window.nox.enterMap('guard')"); await dm.wait_for_timeout(1500)
        await a.evaluate("() => window.nox.startCombat('t2')"); await a.wait_for_timeout(400)
        ctl=[await pg.evaluate("() => window.nox.controllerOfEnemies()") for pg in (dm,a,c)]
        check(ctl[0]==False and ctl[1]!=ctl[2], f'DM en otro mapa no controla; un solo jugador sí: {ctl}')
        check(await a.evaluate("() => window.nox.combat().ai")==True, 'sin DM en el mapa, la IA queda encendida')
        print('ERRS', [e for e in errs if '404' not in e][:6]); await b.close()
        print('FALLAS:', len(fails))
asyncio.run(main())
