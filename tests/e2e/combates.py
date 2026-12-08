"""combate por mapa: dos peleas a la vez en lugares distintos no se traban entre sí"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
async def goto(pg, m):
    await pg.evaluate(f"() => window.nox.enterMap('{m}')"); await pg.wait_for_function(f"() => window.nox.board.data.id==='{m}' && !window.nox.loading", timeout=30000); await pg.wait_for_timeout(700)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        z=await login(ctx,'ZZ',False,errs); await reset_world(z); await z.close()
        dm=await login(ctx,'MAURICIO',True,errs); a=await login(ctx,'OKAFOR',False,errs); bb=await login(ctx,'VEGA',False,errs)
        await goto(bb,'guard'); await goto(dm,'corridor')
        await a.evaluate("() => window.nox.startCombat('test A')"); await a.wait_for_timeout(800)
        await bb.evaluate("() => window.nox.startCombat('test B')"); await bb.wait_for_timeout(1200)
        maps=sorted(await dm.evaluate("() => Object.keys(window.nox.world.combats||{}).filter(k=>window.nox.world.combats[k]?.active)"))
        check(maps==['blockc','guard'], f'hay dos combates a la vez ({maps})')
        ca=await a.evaluate("() => window.nox.combat()?.map"); cb=await bb.evaluate("() => window.nox.combat()?.map")
        check(ca=='blockc' and cb=='guard', f'cada uno ve el combate de su mapa ({ca}, {cb})')
        check(await bb.evaluate("() => window.nox.canSpend(1)"), 'VEGA puede actuar en su pelea aunque haya otra en el bloque C')
        check(await a.evaluate("() => window.nox.canSpend(1)"), 'OKAFOR puede actuar en la suya')
        check(await dm.evaluate("() => !window.nox.combat()"), 'el DM en el pasillo no está en ningún combate')
        await dm.keyboard.press('Escape'); await dm.evaluate("() => window.nox.ui?.menu ? 0 : 0")
        # fin de una pelea: la otra sigue
        await a.evaluate("() => window.nox.endCombat('> fin A')"); await a.wait_for_timeout(800)
        check(await bb.evaluate("() => !!window.nox.combat()"), 'terminar la pelea del bloque C no termina la de la sala de guardias')
        check(await a.evaluate("() => !window.nox.combat()"), 'el bloque C queda sin combate')
        # la otra pelea se resuelve sola (IA) sin el DM
        ai=await bb.evaluate("() => window.nox.combat()?.ai")
        check(ai==True, f'sin DM en el mapa, los enemigos de la sala de guardias se mueven solos (ai={ai})')
        await bb.screenshot(path=f'{SHOTS}/c1_dos_combates.png')
        print('errores de consola:', [e for e in errs if 'favicon' not in e][:5])
        await b.close()
    print('FALLOS:', fails if fails else 'ninguno'); sys.exit(1 if fails else 0)
asyncio.run(main())
