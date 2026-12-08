import os, sys; sys.path.insert(0, os.path.dirname(__file__))
# Prueba del control del DM: roster, selección, clic derecho mover/atacar, turnos
import asyncio
from playwright.async_api import async_playwright
from helpers import *
async def rclick_world(pg, wx, wy, wait=600):
    x,y,q,r=await screen_of(pg,wx,wy); await pg.mouse.move(x,y); await pg.wait_for_timeout(150); await pg.mouse.click(x,y,button='right'); await pg.wait_for_timeout(wait)
async def rclick_actor(pg, aid, wait=600):
    x,y=await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board,a=b.actors.get('{aid}'); b.follow=false; b.centerOn(a.view.x,a.view.y,false);
      const c=document.querySelector('#game canvas').getBoundingClientRect(); const s=c.width/640; return [c.left+(a.view.x-b.camX)*s, c.top+(a.view.y-b.camY-30)*s]; }}""")
    await pg.mouse.move(x,y); await pg.wait_for_timeout(150); await pg.mouse.click(x,y,button='right'); await pg.wait_for_timeout(wait)
async def lclick_actor(pg, aid, wait=400):
    x,y=await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board,a=b.actors.get('{aid}'); b.follow=false; b.centerOn(a.view.x,a.view.y,false);
      const c=document.querySelector('#game canvas').getBoundingClientRect(); const s=c.width/640; return [c.left+(a.view.x-b.camX)*s, c.top+(a.view.y-b.camY-30)*s]; }}""")
    await pg.mouse.move(x,y); await pg.wait_for_timeout(150); await pg.mouse.click(x,y); await pg.wait_for_timeout(wait)
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs)
        await dm.evaluate("() => { const g=window.nox; for (const k of Object.keys(g.world.enemies)) {} }")
        a=await login(ctx,'OKAFOR',False,errs)
        rows=await dm.evaluate("() => [...document.querySelectorAll('#roster .unit i')].map(x=>x.textContent)")
        check(rows==['D1','G1','G2'], f'roster lista las unidades del mapa con etiqueta: {rows}')
        check(await a.evaluate("() => !document.getElementById('roster')"), 'el jugador no ve el roster')
        # seleccionar desde el roster
        await dm.click('#roster .unit[data-u="e:drone1"]'); await dm.wait_for_timeout(200)
        check(await dm.evaluate("() => window.nox.sel")=='e:drone1', 'clic en el roster selecciona D1')
        check(await dm.evaluate("() => document.querySelector('#roster .unit.sel i').textContent")=='D1', 'la fila seleccionada se resalta')
        # mover fuera de combate con clic derecho
        before=await dm.evaluate("() => { const e=window.nox.world.enemies.drone1; return [e.q,e.r] }")
        tw=await dm.evaluate("() => { const g=window.nox,b=g.board; const e=g.world.enemies.drone1; const h=b.map.get(e.q,e.r); const r=g.reachable(h,3,'e:drone1'); const t=r.sort((p,q)=>q.y-p.y)[0]; return [t.wx,t.wy,t.q,t.r] }")
        x,y,_,_=await screen_of(dm,tw[0],tw[1]); await dm.mouse.move(x,y); await dm.wait_for_timeout(150)
        check(await dm.evaluate("() => [window.nox.hover.q, window.nox.hover.r]")==tw[2:], 'el cursor apunta a la casilla destino')
        await dm.mouse.click(x,y,button='right'); await dm.wait_for_timeout(2500)
        after=await dm.evaluate("() => { const e=window.nox.world.enemies.drone1; return [e.q,e.r] }")
        seen=await a.evaluate("() => { const e=window.nox.world.enemies.drone1; return [e.q,e.r] }")
        check(before!=after and after==seen, f'clic derecho mueve a D1 {before}→{after} y el jugador lo ve igual')
        # seleccionar con clic izquierdo en el mapa
        await lclick_actor(dm, 'e:guard1')
        check(await dm.evaluate("() => window.nox.sel")=='e:guard1', 'clic izquierdo sobre G1 lo selecciona')
        lbl=await dm.evaluate("() => window.nox.board.actors.get('e:guard1').label.textContent")
        check(lbl.startswith('G1'), f'la etiqueta del DM muestra la clave: {lbl}')
        await dm.keyboard.press('Tab'); await dm.wait_for_timeout(150)
        check(await dm.evaluate("() => window.nox.sel")=='e:guard2', 'TAB pasa a la siguiente unidad')
        # abrir la celda de OKAFOR y acercarlo
        st=await a.evaluate("() => { const m=window.nox.board.actors.get(window.nox.myId()); return [m.hex.wx,m.hex.wy] }")
        cell=await dm.evaluate(f"""() => {{ const b=window.nox.board; let best=null,bd=1e9; for (const [id,d] of Object.entries(b.data.doors)) {{ if(!id.startsWith('c')) continue; const dd=Math.abs((d.rect[0]+d.rect[2])/2-({st[0]})); if(dd<bd){{bd=dd;best=id}} }} return best; }}""")
        await dm.evaluate(f"() => window.nox.setDoor('{cell}', true, '')"); await a.wait_for_timeout(500)
        await click_world(a, st[0], 0.6, 3000)
        # el DM ataca a OKAFOR con G2 fuera de combate → empieza el combate
        await dm.evaluate("() => window.nox.selectUnit('e:guard2', false)")
        await rclick_actor(dm, 'p:'+await a.evaluate("() => window.nox.net.uid"), 900)
        check(await dm.evaluate("() => !!window.nox.combat()"), 'clic derecho sobre un recluso empieza el combate')
        await dm.evaluate("() => { if (window.nox.combat()) window.nox.net.setWorld('combats/'+window.nox.combat().map+'/ai', false) }"); await dm.wait_for_timeout(300)
        # recorrer turnos: en el turno de un enemigo el DM lo tiene seleccionado; con otra unidad, aviso
        acted=False; wrong=False
        for _ in range(12):
            cur=await dm.evaluate("() => { const c=window.nox.combat(); return c ? window.nox.curId(c) : null }")
            if not cur: break
            if cur=='TEAM':
                await a.wait_for_timeout(300); await a.evaluate("() => window.nox.myTurn() && window.nox.endTurn()"); await a.wait_for_timeout(700); continue
            if cur=='e:drone1':   # el dron lo mueve siempre la máquina (marca zona y dispara)
                await dm.wait_for_timeout(2500); continue
            await dm.wait_for_timeout(600)
            now=await dm.evaluate("() => { const c=window.nox.combat(); return c ? window.nox.curId(c) : null }")
            if now!=cur: continue
            check(await dm.evaluate("() => window.nox.sel")==cur, f'al llegar el turno de {cur} queda seleccionado')
            if not wrong:
                other=await dm.evaluate(f"() => window.nox.units().find(u => u !== '{cur}' && u !== 'e:drone1' && !window.nox.isDead(u))")
                await dm.evaluate(f"() => window.nox.selectUnit('{other}', false)")
                apb=await dm.evaluate("() => window.nox.combat().ap")
                await rclick_world(dm, 0.0, -3.0, 500)
                check(await dm.evaluate("() => window.nox.combat().ap")==apb, 'mover una unidad fuera de su turno no gasta AP')
                logs=await dm.evaluate("() => [...document.querySelectorAll('#log div')].slice(-3).map(d=>d.textContent).join(' | ')")
                check("turn, not" in logs, f'aviso de turno equivocado: {logs[-90:]}')
                await dm.evaluate(f"() => window.nox.selectUnit('{cur}', false)"); wrong=True
            if not acted:
                ap0=await dm.evaluate("() => window.nox.combat().ap")
                await rclick_world(dm, *(await dm.evaluate("() => { const g=window.nox; const e=g.world.enemies[g.sel.slice(2)]; const h=g.board.map.get(e.q,e.r); const n=g.board.map.neighbors(h).filter(x=>!g.occupied(g.sel).has(x.q+','+x.r)).sort((p,q)=>q.y-p.y); return [n[0].wx,n[0].wy] }")), 900)
                ap1=await dm.evaluate("() => window.nox.combat().ap")
                check(ap1==ap0-1, f'clic derecho mueve a la unidad activa y gasta 1 AP ({ap0}→{ap1})')
                pid='p:'+await a.evaluate("() => window.nox.net.uid")
                await rclick_actor(dm, pid, 500)
                aim=await dm.evaluate("() => !!document.querySelector('#panels .fire')")
                if aim:
                    await dm.click('#panels .fire'); await dm.wait_for_timeout(900)
                    log=await dm.evaluate("() => [...document.querySelectorAll('#log div')].slice(-4).map(d=>d.textContent).join(' | ')")
                    check('OKAFOR' in log, f'clic derecho sobre el recluso abre apuntar y dispara: {log[-110:]}')
                    acted=True
                else:
                    print('   (fuera de alcance o sin AP, se intenta en otro turno)')
                await dm.screenshot(path=f'{SHOTS}/40_dm_control.png')
            await dm.keyboard.press('Space'); await dm.wait_for_timeout(700)
        check(acted, 'el DM pudo atacar con la unidad activa')
        print('ERRS', [e for e in errs if 'favicon' not in e][:6]); await b.close()
        print('FALLAS:',len(fails))
asyncio.run(main())
