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
        # carga: caben 2 de 3
        for cg in ['fuel','plates','ammo']: await a.click(f'#challenge [data-cg="{cg}"]'); await a.wait_for_timeout(150)
        check(await a.evaluate("() => window.nox.world.challenge.cargo")==['fuel','plates'], 'solo caben 2 contenedores de carga')
        await dm.evaluate("() => window.nox.ship.openWingB()"); await a.wait_for_timeout(300)
        # sin trajes las tareas van a -2; con cuidado +2 y la fragata gana una ronda
        lab=await a.evaluate("() => document.querySelector('#challenge [data-t=\"hatch\"]').textContent")
        check('FAST' in lab, f'cada tarea ofrece RÁPIDO / CON CUIDADO ({lab})')
        await a.click('#challenge [data-t="suits"][data-c="1"]'); await a.wait_for_timeout(250)
        for t in ['hatch','reactor','clamps','suits']:
            if await a.evaluate("() => window.nox.world.challenge.done"): break
            for _ in range(4):
                if await a.evaluate(f"() => !!window.nox.world.challenge.tasks?.['{t}'] || window.nox.world.challenge.done"): break
                await a.click(f'#challenge [data-t="{t}"]:not([data-c])'); await a.wait_for_timeout(250)
        await a.screenshot(path=f'{SHOTS}/72_challenge.png')
        ch=await a.evaluate("() => window.nox.world.challenge")
        check(ch['done'] and (ch['succ']>=3 or ch['fail']>=3), f"el desafío termina: {ch['succ']} éxitos, {ch['fail']} fallos")
        check(await a.evaluate("() => window.nox.world.ship.adv")==ch['fail']+ch['careful'], f"fallos + cuidado + ala B = ventaja de la fragata ({ch['careful']})")
        await a.click('#challenge .embark'); await a.wait_for_function("() => window.nox.board && window.nox.board.data.id==='mlr7' && !window.nox.loading", timeout=30000); await a.wait_for_timeout(500)
        check(await a.evaluate("() => window.nox.save.aboard && window.nox.board.data.id==='mlr7'"), 'abordar lleva al interior de la MLR-7')
        await a.screenshot(path=f'{SHOTS}/71_interior_mlr7.png')
        await a.evaluate("() => window.nox.ship.stationTerminal('helm')"); await a.wait_for_timeout(400)
        check(await a.evaluate("() => !document.getElementById('bridge').classList.contains('hidden') && window.nox.world.ship.stations.helm===window.nox.net.uid"), 'la consola del timón toma la estación y abre el puente')
        # tomar todas las estaciones (un solo jugador)
        for st in ['eng','comms','gun','nav']:
            await a.click(f'#bridge .take[data-st="{st}"]'); await a.wait_for_timeout(150)
        check(len(await a.evaluate("() => Object.keys(window.nox.world.ship.stations)"))==5, 'OKAFOR ocupa las 5 estaciones')
        await dm.evaluate("() => window.nox.ship.toggleBridge(true)"); await dm.wait_for_timeout(300)
        await dm.click('#bridge .start'); await a.wait_for_timeout(1500)
        check(await a.evaluate("() => !!document.getElementById('launchfx')"), 'al empezar la persecución se ve el despegue')
        await a.screenshot(path=f'{SHOTS}/72b_despegue.png'); await a.wait_for_timeout(3500)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['phase']=='chase' and s['charges']==1 and s['mlr']['max']==40 and s['crew'], f"la carga y la tripulación se aplican (cargas {s['charges']}, casco {s['mlr']['max']})")
        await a.wait_for_timeout(400); await a.screenshot(path=f'{SHOTS}/73_bridge.png')
        # planeación simultánea: todas las estaciones actúan en la misma ronda
        await a.click('#bridge .con[data-st="eng"]'); await a.wait_for_timeout(1500)
        await a.evaluate("() => window.postMessage({nox:'console', title:'POWER ROUTED', desc:'SHIELDS +2 · ENGINES +3 · WEAPONS +1'},'*')"); await a.wait_for_timeout(400)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['mods']['E']==3 and s['plan'].get('eng'), 'la consola de ING aplica su reparto al instante')
        await a.click('#bridge .roll[data-r="spoof"]'); await a.wait_for_timeout(300)
        await a.click('#bridge .route[data-rt="debris"]'); await a.wait_for_timeout(300)
        await a.click('#bridge .roll[data-r="helm"]'); await a.wait_for_timeout(300)
        await a.click('#bridge .roll[data-r="gun"]'); await a.wait_for_timeout(300)
        r0=await a.evaluate("() => window.nox.world.ship.round")
        await a.click('#bridge .roll[data-r="nav"]'); await a.wait_for_timeout(1500)
        s=await a.evaluate("() => window.nox.world.ship")
        check(s['round']==r0+1 and not s.get('plan'), f'con las 5 listas la ronda se resuelve sola (ronda {s["round"]})')
        txt=await a.evaluate("() => document.getElementById('bridge').innerText")
        check('PLANNING' in txt and 'NEXT: CANNONS' in txt, 'la fragata anuncia su próximo ataque')
        # daño: al cruzar 20 se apaga un sistema; ING lo repara
        await dm.evaluate("() => { window.nox.net.setWorld('ship/mlr/hull', 22); window.nox.net.setWorld('ship/breaks', 0); window.nox.net.setWorld('ship/broken', {}); window.nox.ship['damage'](3, 'test'); }"); await a.wait_for_timeout(1200)
        br=await a.evaluate("() => Object.keys(window.nox.world.ship.broken||{}).filter(k=>window.nox.world.ship.broken[k])")
        check(len(br)==1, f'al bajar de 20 se apaga un sistema ({br})')
        await a.screenshot(path=f'{SHOTS}/74_sistema_caido.png')
        await a.evaluate("() => { window.nox.save.sheet.skills.ENGINEERING=30; }")
        await a.click(f'#bridge .roll[data-r="fix-{br[0]}"]'); await a.wait_for_timeout(400)
        check(not await a.evaluate(f"() => !!window.nox.world.ship.broken?.['{br[0]}']"), 'ING repara el sistema caído')
        # el DM fuerza la resolución sin esperar a nadie
        r0=await a.evaluate("() => window.nox.world.ship.round")
        await dm.click('#bridge .next'); await a.wait_for_timeout(600)
        check(await a.evaluate("() => window.nox.world.ship.round")==r0+1, 'el DM puede resolver la ronda sin esperar')
        # salto: purga 2 de 4 + destino
        await dm.evaluate("() => { window.nox.net.setWorld('ship/charges', 4); window.nox.net.setWorld('ship/phase', 'jump'); }"); await a.wait_for_timeout(400)
        check(await a.evaluate("() => document.querySelector('#bridge .plot').disabled"), 'sin purga ni destino no se puede trazar el salto')
        for k in ['food','weapon','navmem']: await a.click(f'#bridge .pg[data-pg="{k}"]'); await a.wait_for_timeout(150)
        check(await a.evaluate("() => window.nox.world.ship.purge")==['food','weapon'], 'solo se purgan 2 sistemas')
        await a.click('#bridge .ds[data-ds="barnard"]'); await a.wait_for_timeout(300)
        await a.screenshot(path=f'{SHOTS}/74_purga.png')
        await a.click('#bridge .plot'); await a.wait_for_timeout(2200)
        check(await dm.evaluate("() => document.getElementById('jumpfx').className.includes('tear')"), 'el DM ve la falla del salto')
        await a.wait_for_timeout(4000)
        check('CRYOSLEEP' in await dm.evaluate("() => document.getElementById('jumpfx').innerText"), 'todos terminan en criosueño')
        oc=await dm.evaluate("() => window.nox.world.outcome")
        check(oc and oc['dest']=="BARNARD'S STAR" and oc['purge']==['food','weapon'], f'el resultado queda para la sesión 1 ({oc and oc["state"]})')
        await dm.screenshot(path=f'{SHOTS}/75_cryo.png')
        # el DM sale de la pantalla de criosueño: RESET SHIP la quita y el menú queda usable
        await dm.click('#jumpfx .rs'); await dm.wait_for_timeout(500)
        check('hidden' in await dm.evaluate("() => document.getElementById('jumpfx').className"), 'RESET SHIP saca al DM del criosueño')
        check(await dm.evaluate("() => window.nox.world.ship?.phase")=='dock', 'la nave queda reiniciada')
        await dm.keyboard.press('Escape'); await dm.wait_for_timeout(200)
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
