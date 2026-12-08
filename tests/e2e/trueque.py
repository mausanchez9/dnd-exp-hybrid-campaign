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
        await dm.evaluate("() => window.nox.openAllCells()"); await a.wait_for_timeout(800)
        # sin enemigos para que ningún clic empiece un combate
        await dm.evaluate("() => { const g=window.nox; for (const id of ['guard1','guard2','drone1','guard3']) g.net.setWorld('spawned/'+id, true); g.net.setWorld('enemies', {}); g.net.setWorld('combats', null); }"); await a.wait_for_timeout(400)
        # inventarios conocidos
        await a.evaluate("() => { const g=window.nox; g.save.inv={pockets:[{uid:'pA',id:'pistol',x:0,y:0,rot:false,ammo:4},{uid:'aA',id:'ammo9',x:2,y:0,rot:false,qty:12}],pack:[],slots:{}}; g.persist(); }")
        await c.evaluate("() => { const g=window.nox; g.save.inv={pockets:[{uid:'mC',id:'medkit',x:0,y:0,rot:false,uses:2}],pack:[],slots:{}}; g.persist(); }")
        # juntarlos en el pasillo
        await click_world(a, -1.0, 0.0, 6000)
        await a.wait_for_function("() => !window.nox.board.actors.get(window.nox.myId()).moving", timeout=20000)
        ha=await a.evaluate("() => { const g=window.nox,m=g.hexOf(g.myId()); const n=g.board.map.neighbors(m)[0]; return [n.wx,n.wy] }")
        await click_world(c, ha[0], ha[1], 7000)
        await c.wait_for_function("() => !window.nox.board.actors.get(window.nox.myId()).moving", timeout=20000)
        uc=await c.evaluate("() => window.nox.net.uid")
        d=await a.evaluate(f"() => {{ const g=window.nox; const x=g.hexOf(g.myId()), y=g.hexOf('p:{uc}'); return (Math.abs(x.q-y.q)+Math.abs(x.r-y.r)+Math.abs(x.q+x.r-y.q-y.r))/2 }}")
        print('   distancia', d)
        # A hace clic sobre el cuerpo de C
        x,y=await a.evaluate(f"""() => {{ const g=window.nox,b=g.board,ac=b.actors.get('p:{uc}'); b.follow=false; b.centerOn(ac.view.x,ac.view.y,false);
          const r=document.querySelector('#game canvas').getBoundingClientRect(); const s=r.width/640; return [r.left+(ac.view.x-b.camX)*s, r.top+(ac.view.y-b.camY-30)*s]; }}""")
        await a.mouse.move(x,y); await a.wait_for_timeout(200)
        print('   hover', await a.evaluate("() => { const h=window.nox.hover; return h && [h.q,h.r] }"), 'C en', await c.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.q,m.r] }"))
        await a.mouse.click(x,y); await a.wait_for_timeout(600)
        print('   log A', await a.evaluate("() => window.nox.logs.slice(-2).map(e=>e.text)"), 'trades', await a.evaluate("() => JSON.stringify(window.nox.world.trades||{})"))
        check(await c.evaluate("() => !!document.querySelector('#trade .acc')"), 'a VEGA le llega la solicitud de trueque')
        await c.click('#trade .acc'); await a.wait_for_timeout(500)
        check(await a.evaluate("() => !!document.querySelector('#trade .cols')"), 'se abre la pantalla de trueque para OKAFOR')
        await a.click('#trade [data-add="pA"]'); await a.wait_for_timeout(300)
        await c.click('#trade [data-add="mC"]'); await c.wait_for_timeout(300)
        check('9MM PISTOL' in await c.evaluate("() => document.querySelector('#trade').innerText"), 'VEGA ve la pistola ofrecida')
        await a.click('#trade .ready'); await a.wait_for_timeout(300)
        # cambiar la oferta quita el READY
        await c.click('#trade [data-del="mC"]'); await c.wait_for_timeout(300)
        check(not await a.evaluate("() => { const t=window.nox.trading.mine(); return !!t.readyA }"), 'cambiar una oferta obliga a confirmar otra vez')
        await c.click('#trade [data-add="mC"]'); await c.wait_for_timeout(300)
        await a.click('#trade .ready'); await a.wait_for_timeout(300); await c.click('#trade .ready'); await c.wait_for_timeout(1500)
        ia=await a.evaluate("() => window.nox.save.inv.pockets.map(i=>i.id).sort()")
        ic=await c.evaluate("() => window.nox.save.inv.pockets.map(i=>i.id).sort()")
        check(ia==['ammo9','medkit'] and ic==['pistol'], f'intercambio hecho: OKAFOR {ia} · VEGA {ic}')
        check(await a.evaluate("() => !window.nox.world.trades || Object.keys(window.nox.world.trades).length===0"), 'el trueque se limpia del mundo')
        check(await a.evaluate("() => document.getElementById('trade').classList.contains('hidden')"), 'la pantalla se cierra')
        # cancelar
        await a.mouse.move(x,y); await a.mouse.click(x,y); await a.wait_for_timeout(500)
        await c.click('#trade .cancel'); await a.wait_for_timeout(800)
        check(await a.evaluate("() => window.nox.logs.slice(-3).some(e=>/cancelled/.test(e.text))"), 'rechazar avisa al que pidió')
        await a.screenshot(path=f'{SHOTS}/70_trade_after.png')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
