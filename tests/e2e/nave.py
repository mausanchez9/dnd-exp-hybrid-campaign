# Escenas 2-4: desafío del hangar, puente, persecución con consolas y salto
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
        await a.evaluate("() => { const g=window.nox; g.save.sheet.skills.HACKING=10; g.save.sheet.skills.ENGINEERING=10; g.save.sheet.skills.SURVIVAL=10; g.save.sheet.skills.ATHLETICS=10; g.persist(); }")
        await a.evaluate("() => window.nox.enterMap('hangar')"); await a.wait_for_timeout(2500)
        # clic en la nave: aparece el desafío
        await a.evaluate("() => window.nox.ship.boardClicked()"); await a.wait_for_timeout(400)
        check(await a.evaluate("() => !document.getElementById('challenge').classList.contains('hidden')"), 'el desafío del hangar aparece')
        await a.screenshot(path=f'{SHOTS}/72_challenge.png')
        for t in ['hatch','reactor','clamps','suits']:
            if await a.evaluate("() => window.nox.world.challenge.done"): break
            for _ in range(4):
                if await a.evaluate(f"() => !!window.nox.world.challenge.tasks?.['{t}'] || window.nox.world.challenge.done"): break
                await a.click(f'#challenge [data-t="{t}"]'); await a.wait_for_timeout(250)
        ch=await a.evaluate("() => window.nox.world.challenge")
        check(ch['done'] and (ch['succ']>=3 or ch['fail']>=3), f"el desafío termina: {ch['succ']} éxitos, {ch['fail']} fallos")
        check(await a.evaluate("() => window.nox.world.ship.adv")==ch['fail'], 'cada fallo es ventaja de la fragata')
        await a.click('#challenge .embark'); await a.wait_for_timeout(500)
        check(await a.evaluate("() => !document.getElementById('bridge').classList.contains('hidden') && window.nox.save.aboard"), 'abordar abre el puente')
        # tomar todas las estaciones (un solo jugador)
        for st in ['eng','comms','helm','gun','nav']:
            await a.click(f'#bridge .take[data-st="{st}"]'); await a.wait_for_timeout(150)
        check(len(await a.evaluate("() => Object.keys(window.nox.world.ship.stations)"))==5, 'OKAFOR ocupa las 5 estaciones')
        await dm.evaluate("() => window.nox.ship.toggleBridge(true)"); await dm.wait_for_timeout(300)
        await dm.click('#bridge .start'); await a.wait_for_timeout(600)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['phase']=='chase' and s['round']==1, 'empieza la persecución')
        await a.screenshot(path=f'{SHOTS}/73_bridge.png')
        # ronda 1 con resultados de consola (como los que manda la consola real al terminar)
        await a.click('#bridge .con[data-st="eng"]'); await a.wait_for_timeout(1500)
        check(await a.evaluate("() => !!document.querySelector('#console iframe')"), 'la consola de ingeniería se abre en pantalla completa')
        await a.screenshot(path=f'{SHOTS}/74_console.png')
        await a.evaluate("() => window.postMessage({nox:'console',title:'POWER ROUTED · CLEAN',desc:'SHIELDS +3 · ENGINES +2 · WEAPONS +1. Faults fixed: 2.'},'*')"); await a.wait_for_timeout(400)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['mods']['S']==3 and s['mods']['E']==2 and s['mods']['W']==1 and s['step']==1, f"ingeniería reparte energía y pasa a COMMS {s['mods']}")
        check(await a.evaluate("() => !document.getElementById('console')"), 'la consola se cierra sola al terminar')
        await a.click('#bridge .con[data-st="comms"]'); await a.wait_for_timeout(800)
        await a.evaluate("() => window.postMessage({nox:'console',title:'CRITICAL JAM · 97%',desc:''},'*')"); await a.wait_for_timeout(300)
        await a.click('#bridge .con[data-st="helm"]'); await a.wait_for_timeout(800)
        await a.evaluate("() => window.postMessage({nox:'console',title:'CLEAN EVASION · 1 HIT',desc:''},'*')"); await a.wait_for_timeout(300)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['mods']['jam']==4 and s['mods']['def']==2 and s['step']==3, 'COMMS (−4 a la fragata) y PILOTO (+2 DEF) aplicados')
        foe0=s['foe']['hull']
        await a.click('#bridge .con[data-st="gun"]'); await a.wait_for_timeout(800)
        await a.evaluate("() => window.postMessage({nox:'console',title:'CRITICAL · 3/3 HITS',desc:''},'*')"); await a.wait_for_timeout(400)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['step']==4 and s['res'].get('gun'), f"el artillero dispara con +4: {s['res'].get('gun')} (casco fragata {foe0}→{s['foe']['hull']})")
        await a.click('#bridge .roll[data-r="nav"]'); await a.wait_for_timeout(400)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['step']==5, f"NAV tira para cargar: {s['res'].get('nav')}")
        h0=s['mlr']['hull']
        await dm.click('#bridge .fire'); await a.wait_for_timeout(500)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['round']==2 and s['step']==0 and s['mods']['jam']==0, f"la fragata dispara y empieza la ronda 2 (casco {h0}→{s['mlr']['hull']})")
        # cargar el salto rápido y saltar
        await dm.evaluate("() => window.nox.net.setWorld('ship/charges', 3)")
        await dm.evaluate("() => { const g=window.nox; g.net.setWorld('ship/step', 4); }"); await a.wait_for_timeout(300)
        for _ in range(6):
            if await a.evaluate("() => window.nox.world.ship.phase")=='jump': break
            await a.click('#bridge .roll[data-r="nav"]'); await a.wait_for_timeout(300)
            if await a.evaluate("() => window.nox.world.ship.phase")=='jump': break
            await dm.evaluate("() => { const g=window.nox; g.net.setWorld('ship/step', 4); }"); await a.wait_for_timeout(200)
        check(await a.evaluate("() => window.nox.world.ship.phase")=='jump', 'con 4 cargas, NAV traza el salto')
        await a.click('#bridge .con[data-st="nav"]'); await a.wait_for_timeout(1500)
        await a.evaluate("() => window.postMessage({nox:'jump'},'*')"); await a.wait_for_timeout(2500)
        check(await dm.evaluate("() => document.getElementById('jumpfx').className.includes('tear')"), 'el DM ve la falla del salto')
        await a.wait_for_timeout(4000)
        check('CRYOSLEEP' in await dm.evaluate("() => document.getElementById('jumpfx').innerText"), 'todos terminan en criosueño')
        await dm.screenshot(path=f'{SHOTS}/75_cryo.png')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
