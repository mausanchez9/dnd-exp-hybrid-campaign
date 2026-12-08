import os, sys; sys.path.insert(0, os.path.dirname(__file__))
import asyncio
from playwright.async_api import async_playwright
from helpers import *
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs)
        a=await login(ctx,'OKAFOR',False,errs)
        await a.screenshot(path=f'{SHOTS}/01_spawn.png')
        st=await a.evaluate("() => { const g=window.nox; const m=g.board.actors.get(g.myId()); return [m.hex.wx,m.hex.wy,g.board.data.id] }"); print('okafor at',st)
        # el DM abre la celda de OKAFOR
        cell=await dm.evaluate(f"""() => {{ const g=window.nox, b=g.board; let best=null,bd=1e9; for (const [id,d] of Object.entries(b.data.doors)) {{ if(!id.startsWith('c')) continue; const cx=(d.rect[0]+d.rect[2])/2; const dd=Math.abs(cx-({st[0]})); if(dd<bd){{bd=dd;best=id}} }} return best; }}""")
        print('cell',cell)
        await dm.evaluate(f"() => window.nox.setDoor('{cell}', true, '> DM opens {cell}')"); await a.wait_for_timeout(600)
        await click_world(a, st[0], 0.5, 3500)
        await a.screenshot(path=f'{SHOTS}/02_out.png')
        # caja de suministros
        await click_container(a, 'blockc_supply')
        await a.screenshot(path=f'{SHOTS}/03_crate.png')
        print('inv open', await a.evaluate("() => window.nox.inv.isOpen()"))
        await a.click('#inv .take'); await a.wait_for_timeout(400)
        await a.screenshot(path=f'{SHOTS}/04_took.png')
        await a.keyboard.press('Escape')
        # atacar al guardia 1
        g1=await a.evaluate("() => { const e=window.nox.world.enemies.guard1; return [e.q,e.r] }")
        await a.evaluate("() => { const g=window.nox; const e=g.world.enemies.guard1; const h=g.board.map.get(e.q,e.r); window._g1=[h.wx,h.wy]; }")
        gw=await a.evaluate("() => window._g1")
        await click_world(a, gw[0], gw[1], 1500)
        await a.screenshot(path=f'{SHOTS}/05_combat.png')
        await dm.evaluate("() => window.nox.net.setWorld('combats/'+window.nox.combat().map+'/ai', true)")
        await a.evaluate("() => { window.hexd=(a,b)=>(Math.abs(a.q-b.q)+Math.abs(a.r-b.r)+Math.abs(a.q+a.r-b.q-b.r))/2 }")
        # dejar correr el combate: el jugador dispara si es su turno, si no espera
        brann_turn=False; maxr=0
        for i in range(120):
            info=await a.evaluate("""() => { const g=window.nox, c=g.combat(); if(!c) return 'none'; return [c.round,c.order[c.turn],c.ap,g.myTurn()] }""")
            if info=='none': break
            if info[3]:
                st=await a.evaluate("""() => { const g=window.nox; const m=g.hexOf(g.myId()); const tg=['guard1','guard2','drone1','brann'].map(k=>g.world.enemies[k]).filter(e=>e&&!e.dead&&e.map===g.board.data.id)
                     .map(e=>({e, h:g.board.map.get(e.q,e.r)})).sort((x,y)=>window.hexd(m,x.h)-window.hexd(m,y.h))[0];
                   if(!tg) return 'none'; const A=g.entity(g.myId()); const d=window.hexd(m,tg.h);
                   if(d<=A.weapon.range && g.combat().ap>=A.weapon.ap){ g.resolveAttack(g.myId(),'e:'+tg.e.id,null); return 'attack'; }
                   if(d>A.weapon.range && g.combat().ap>0 && !g.board.actors.get(g.myId()).moving){ g.moveTo(tg.h); return 'move'; }
                   g.endTurn(); return 'end'; }""")
            await a.wait_for_timeout(1200)
            if i==6: await a.screenshot(path=f'{SHOTS}/06_fight.png'); await dm.screenshot(path=f'{SHOTS}/06_dm.png')
            if info[1]=='e:brann': brann_turn=True
            maxr=max(maxr, info[0])
        if i%30==0: print('brann en el orden:', await dm.evaluate("() => JSON.stringify(window.nox.world.enemies.brann ? {hp:window.nox.world.enemies.brann.hp, dead:window.nox.world.enemies.brann.dead} : null)"))
        print('ronda máx', maxr, '· Brann tuvo turno:', brann_turn)
        await a.screenshot(path=f'{SHOTS}/07_after.png')
        log=await a.evaluate("() => window.nox.logs.slice(-14).map(e=>e.text)"); print('\n'.join(log))
        print('ERRS'); print('\n'.join(errs[:20]))
        await b.close()
asyncio.run(main())
