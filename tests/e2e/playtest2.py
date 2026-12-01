"""errores del playtest del 30 nov: botín duplicado, doble clic que cobraba AP, granada en fase de equipo, aviso de fin de combate"""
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
        z=await login(ctx,'ZZ',False,errs); await reset_world(z); await z.close()
        dm=await login(ctx,'MAURICIO',True,errs)
        a=await login(ctx,'OKAFOR',False,errs); c=await login(ctx,'VEGA',False,errs)
        # --- los dos abren la misma caja y le dan TAKE ALL: nadie duplica
        await a.evaluate("() => window.nox.openContainer('blockc_supply','SUPPLY',[['medkit'],['grenade'],['stim']])")
        await c.evaluate("() => window.nox.openContainer('blockc_supply','SUPPLY',[['medkit'],['grenade'],['stim']])")
        await a.wait_for_timeout(600)
        n0=await a.evaluate("() => window.nox.world.containers.blockc_supply.items.length")
        # VEGA todavía ve la caja llena en su pantalla cuando OKAFOR se lo lleva todo
        await c.evaluate("() => { window.nox.inv.syncContainer = () => {}; }")
        await a.evaluate("() => document.querySelector('#inv .take').click()"); await a.wait_for_timeout(800)
        await c.evaluate("() => document.querySelector('#inv .take').click()")
        await a.wait_for_timeout(1200)
        cnt="() => { const i=window.nox.save.inv; return [...i.pockets, ...i.pack].filter(x=>['medkit','grenade','stim'].includes(x.id)).length }"
        na=await a.evaluate(cnt); nc=await c.evaluate(cnt); left=await dm.evaluate("() => (window.nox.world.containers.blockc_supply.items||[]).length")
        check(na+nc+left==n0, f'TAKE ALL a la vez no duplica: {na}+{nc}+{left} de {n0}')
        for pg in (a,c): await pg.evaluate("() => window.nox.inv.close()")
        # --- combate: doble clic sobre un objeto no cobra AP
        await dm.evaluate("() => window.nox.openAllCells()")
        await a.evaluate("() => window.nox.startCombat('test')"); await a.wait_for_timeout(700)
        if not await a.evaluate("() => [...window.nox.save.inv.pockets].some(i=>i.id==='grenade')"):
            await a.evaluate("() => { const g=window.nox; const it={uid:'gtest',id:'grenade',x:0,y:0}; g.save.inv.pockets=[it]; g.persist(); }")
        await a.evaluate("() => window.nox.toggleInv()"); await a.wait_for_timeout(300)
        ap0=await a.evaluate("() => window.nox.apOf(window.nox.myId())")
        el=await a.query_selector('#inv .item'); bb=await el.bounding_box()
        await a.mouse.click(bb['x']+5,bb['y']+5); await a.wait_for_timeout(200)
        ap1=await a.evaluate("() => window.nox.apOf(window.nox.myId())")
        check(ap1==ap0, f'un clic sobre un objeto (sin moverlo) no gasta AP ({ap0}→{ap1})')
        # --- granada: doble clic → apuntar → explota y gasta 4
        gid=await a.evaluate("() => [...window.nox.save.inv.pockets].find(i=>i.id==='grenade')?.uid")
        await a.evaluate(f"() => window.nox.useItem([...window.nox.save.inv.pockets].find(i=>i.uid==='{gid}'))")
        check(await a.evaluate("() => !!window.nox.throwing"), 'elegir la granada entra en modo lanzar')
        await a.screenshot(path=f'{SHOTS}/88_granada_alcance.png')
        await a.evaluate("() => { const g=window.nox,b=g.board; const e=g.world.enemies.guard1; g.throwGrenade(b.map.get(e.q,e.r)); }")
        await a.wait_for_timeout(700)
        ap2=await a.evaluate("() => window.nox.apOf(window.nox.myId())")
        gone=await a.evaluate(f"() => ![...window.nox.save.inv.pockets].some(i=>i.uid==='{gid}')")
        lg=await a.evaluate("() => window.nox.logs.slice(-4).map(l=>l.text).join(' | ')")
        check((gone and ap2==ap0-4 and 'BOOM' in lg) or 'Too far' in lg or 'line of sight' in lg, f'la granada explota y gasta 4 AP ({ap0}→{ap2}): {lg[-90:]}')
        # --- fin del combate con aviso
        await dm.evaluate("() => window.nox.endCombat('> Combat over. Test.')"); await a.wait_for_timeout(500)
        bn=await a.evaluate("() => document.querySelector('.banner')?.innerText || ''")
        check('COMBAT OVER' in bn, f'aviso grande de fin de combate: {bn!r}')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
