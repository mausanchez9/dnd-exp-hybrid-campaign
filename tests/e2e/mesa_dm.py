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
        a=await login(ctx,'OKAFOR',False,errs)
        ua=await a.evaluate("() => window.nox.net.uid")
        # abrir todas las celdas desde el menú
        await dm.click('#hotspots div[title="MENU"]'); await dm.wait_for_timeout(300)
        await dm.click('#panels .cells'); await dm.wait_for_timeout(600)
        opened=await a.evaluate("() => Object.entries(window.nox.board.doorOpen).filter(([k,v])=>/^c\\d/.test(k)&&v).length")
        check(opened==5, f'OPEN ALL CELLS abre las 5 celdas ({opened})')
        # curar y revivir
        await a.evaluate("() => { const g=window.nox; g.save.body.hp=3; g.persist(); }"); await dm.wait_for_timeout(500)
        await dm.click('#hotspots div[title="MENU"]'); await dm.wait_for_timeout(300)
        await dm.click(f'#panels [data-p="{ua}"][data-k="heal"]'); await a.wait_for_timeout(600)
        check(await a.evaluate("() => window.nox.save.body.hp")==8, 'el botón +5 cura 5')
        await a.evaluate("() => { const g=window.nox; g.die(); g.persist(); }"); await dm.wait_for_timeout(500)
        await dm.click('#hotspots div[title="MENU"]'); await dm.wait_for_timeout(300)
        await dm.click(f'#panels [data-p="{ua}"][data-k="revive"]'); await a.wait_for_timeout(800)
        st=await a.evaluate("() => { const g=window.nox; return [g.save.body.dead, g.save.body.hp, g.board.actors.get(g.myId()).anim] }")
        check(st[0]==False and st[1]==10 and st[2]!='death', f'REVIVE lo levanta con media vida y sin animación de muerte {st}')
        # mensaje privado
        await dm.click('#hotspots div[title="MENU"]'); await dm.wait_for_timeout(300)
        await dm.click(f'#panels [data-p="{ua}"][data-k="msg"]'); await dm.wait_for_timeout(200)
        await dm.fill('#panels .wm', 'THEY ARE LISTENING'); await dm.click('#panels .send'); await a.wait_for_timeout(700)
        check('THEY ARE LISTENING' in await a.evaluate("() => document.querySelector('.whisper')?.innerText||''"), 'el mensaje privado le aparece al recluso')
        check(await dm.evaluate("() => !document.querySelector('.whisper')"), 'el DM no lo ve en su pantalla')
        await a.screenshot(path=f'{SHOTS}/71_whisper.png'); await a.click('.whisper', force=True)
        # unirse tarde al combate
        c=await login(ctx,'IKEDA',False,errs)
        await dm.evaluate("() => window.nox.startCombat('test')"); await dm.wait_for_timeout(300)
        d2=await login(ctx,'VEGA',False,errs); await dm.wait_for_timeout(1500)
        uv=await d2.evaluate("() => window.nox.net.uid")
        check(await dm.evaluate(f"() => window.nox.combat().order.includes('p:{uv}')"), 'VEGA entra al combate ya empezado')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
