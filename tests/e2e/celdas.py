"""celdas rediseñadas: fase de equipo, hablar con el guardia, dron que marca zona, escapar, bloqueo"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs); await reset_world(dm)
        a=await login(ctx,'OKAFOR',False,errs); c=await login(ctx,'VEGA',False,errs)
        ua=await a.evaluate("() => window.nox.net.uid"); uc=await c.evaluate("() => window.nox.net.uid")
        await dm.evaluate("() => window.nox.openAllCells()"); await dm.wait_for_timeout(800)
        await a.evaluate("() => window.nox.startCombat('test')"); await a.wait_for_timeout(800)
        st=await a.evaluate("() => { const c=window.nox.combat(); return [c.phase, Object.keys(c.pap||{}).length, window.nox.myTurn()] }")
        check(st[0]=='team' and st[1]==2 and st[2], f'el combate empieza en fase de equipo con los 2 reclusos {st}')
        check(await c.evaluate("() => window.nox.myTurn()"), 'los dos pueden actuar a la vez')
        clock=await a.evaluate("() => document.getElementById('teamclock').textContent")
        check('TEAM PHASE' in clock, f'franja de fase visible: {clock}')
        await a.screenshot(path=f'{SHOTS}/85_fase_equipo.png')
        # hablar con el novato
        await a.evaluate("() => { window.nox.save.sheet.skills.PERSUASION = 30; }")
        await a.evaluate("() => window.nox.talkDown('e:guard2')"); await a.wait_for_timeout(700)
        sur=await dm.evaluate("() => !!window.nox.world.enemies.guard2.surrendered")
        key=await a.evaluate("() => [...window.nox.save.inv.pockets].some(i=>i.id==='key_armory')")
        check(sur and key, f'el novato se rinde y entrega la tarjeta ({sur}, {key})')
        # A y C terminan: fase enemiga
        await a.evaluate("() => window.nox.endTurn()"); await c.evaluate("() => window.nox.endTurn()"); await a.wait_for_timeout(800)
        ph=await dm.evaluate("() => window.nox.combat()?.phase"); check(ph=='enemy', f'cuando todos terminan pasa a la fase enemiga ({ph})')
        # el dron marca zona (lo mueve la IA aunque el DM esté)
        await dm.evaluate("() => { const g=window.nox, c=g.combat(); g.net.setWorld('combat', {...c, phase:'enemy', turn: c.order.indexOf('e:drone1'), ap: 6}); }")
        await dm.wait_for_timeout(5000)
        mk=await dm.evaluate("() => window.nox.world.marks && window.nox.world.marks.drone1 ? window.nox.world.marks.drone1.hexes.length : 0")
        check(mk==3, f'el dron marca una zona de 3 casillas ({mk})')
        await dm.screenshot(path=f'{SHOTS}/86_dron_marca.png')
        # bloqueo: al empezar la ronda 7 se sella la puerta oeste
        await dm.evaluate("() => { const g=window.nox, c=g.combat(); if (c) g.net.setWorld('combat', {...c, phase:'enemy', round: 6, turn: c.order.length-1}); }"); await dm.wait_for_timeout(300)
        await dm.evaluate("() => window.nox.endTurn()"); await dm.wait_for_timeout(800)
        sealed=await a.evaluate("() => !!window.nox.world.sealed?.blockc?.west")
        check(sealed, 'en la ronda 7 la puerta oeste queda sellada')
        await a.evaluate("() => window.nox.useDoor('west')"); await a.wait_for_timeout(400)
        lg=await a.evaluate("() => window.nox.logs.slice(-2).map(l=>l.text).join(' | ')")
        check('Sealed' in lg, f'un recluso no puede abrir la puerta sellada: {lg[-80:]}')
        # el DM la abre; A escapa por la salida
        await dm.evaluate("() => { window.nox.net.setWorld('sealed/blockc/west', null); window.nox.net.setWorld('doors/blockc/west', {open:true}); }"); await a.wait_for_timeout(500)
        await a.evaluate(f"() => {{ const g=window.nox, c=g.combat(); g.net.setWorld('combat', {{...c, phase:'team', pap: {{'p:{ua}': 40, 'p:{uc}': 40}}, done: {{}}, deadline: Date.now()+600000}}); }}"); await a.wait_for_timeout(400)
        await a.evaluate("() => { const g=window.nox, ex=g.board.data.exits[0]; const h=g.board.map.hexes.filter(x=>!x.b).sort((p,q)=>Math.hypot(p.wx-ex.at[0],p.wy-ex.at[1])-Math.hypot(q.wx-ex.at[0],q.wy-ex.at[1]))[0]; g.moveTo(h); }")
        await a.wait_for_timeout(9000)
        where=await a.evaluate("() => window.nox.board.data.id"); esc=await dm.evaluate("() => window.nox.combat()?.escaped || []")
        check(where=='corridor' and len(esc)==1, f'salir por la puerta oeste es escapar del combate ({where}, {esc})')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
