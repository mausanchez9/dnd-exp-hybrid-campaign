"""modo libre: el DM lo enciende, todos despiertan en la MLR-7, la esclusa no lleva a la prisión, y el DM ve el registro"""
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
        z=await login(ctx,'ZZ',False,errs); await reset_world(z)
        await z.evaluate("() => { const g=window.nox; g.net.setWorld('mode', null); g.net.setWorld('archive', null); g.net.setWorld('outcome', {dest:'Unknown signal', state:'clean', purge:['food'], hull:14, max:20, damaged:false, cargo:[], crew:false}); localStorage.removeItem('nox-journal'); }"); await z.close()
        dm=await login(ctx,'MAURICIO',True,errs); a=await login(ctx,'OKAFOR',False,errs)
        check(await a.evaluate("() => window.nox.board.data.id")=='blockc', 'antes del modo libre, OKAFOR está en la prisión')
        # el DM enciende el modo libre desde su consola
        await dm.evaluate("() => window.nox.startFreeMode()")
        await a.wait_for_function("() => window.nox.board.data.id==='mlr7d' && !window.nox.loading", timeout=30000); await a.wait_for_timeout(1500)
        check(True, 'al encender el modo libre, OKAFOR despierta en la MLR-7')
        ban=await a.evaluate("() => document.querySelector('.banner')?.innerText || ''")
        check('EREBUS' in ban, f'aparece el aviso de órbita sobre Erebus ({ban[:40]!r})')
        await a.screenshot(path=f'{SHOTS}/l1_modo_libre.png')
        w=await dm.evaluate("() => [window.nox.world.mode, window.nox.world.archive?.s0?.outcome?.dest, window.nox.world.outcome?.dest, Object.keys(window.nox.world.enemies||{}).length]")
        check(w[0]=='free' and w[1]=='Unknown signal' and w[2]=='Unknown signal', f'la sesión 0 queda archivada y el último salto se conserva ({w})')
        # alguien que entra después también aparece en la nave
        bb=await login(ctx,'VEGA',False,errs)
        check(await bb.evaluate("() => window.nox.board.data.id")=='mlr7d', 'quien entra con el modo libre encendido aparece en la MLR-7')
        # la esclusa no lleva a la prisión
        await a.evaluate("() => window.nox.enterMap('mlr7')"); await a.wait_for_function("() => window.nox.board.data.id==='mlr7' && !window.nox.loading", timeout=30000)
        ex=await a.evaluate("() => window.nox.board.data.exits.map(e=>e.to)")
        if ex:
            await a.evaluate("""() => { const g=window.nox, b=g.board, ex=b.data.exits.find(e=>e.to==='hangar'); g.net.setWorld('doors/mlr7/'+ex.door, {open:true}); }"""); await a.wait_for_timeout(400)
            await a.evaluate("""() => { const g=window.nox, ex=g.board.data.exits.find(e=>e.to==='hangar'); g.teleportNear(ex.at[0], ex.at[1]); }"""); await a.wait_for_timeout(1500)
            await a.wait_for_timeout(2500)
            check(await a.evaluate("() => window.nox.board.data.id")=='erebus_town', f'en el modo libre la esclusa lleva a Erebus, no a la prisión (salidas: {ex})')
        # registro del DM
        await a.wait_for_timeout(500)
        j=await dm.evaluate("() => JSON.parse(localStorage.getItem('nox-journal')||'[]').map(e=>e.name+': '+e.text)")
        check(any('OKAFOR' in e and 'entered' in e for e in j) and any('VEGA' in e for e in j), f'el registro anota quién entró y dónde ({j[-3:]})')
        await dm.evaluate("() => window.nox.ui_menu ? 0 : 0")
        # abrir el panel del registro
        await dm.evaluate("() => window.nox.openMenu()"); await dm.wait_for_timeout(400)
        opened=await dm.evaluate("() => { const btn=[...document.querySelectorAll('.key')].find(b=>b.textContent==='JOURNAL'); if(btn){btn.click(); return true} return false }")
        if opened:
            await dm.wait_for_timeout(500); txt=await dm.evaluate("() => document.querySelector('.jr-list')?.innerText || ''")
            check('OKAFOR' in txt, 'el panel JOURNAL del DM muestra las entradas')
            await dm.screenshot(path=f'{SHOTS}/l2_registro.png')
        else: print('  (no se encontró el botón JOURNAL abierto; se revisa con la consola del DM)')
        # apagar el modo libre
        await dm.evaluate("() => window.nox.net.setWorld('mode', null)"); await dm.wait_for_timeout(500)
        check(await a.evaluate("() => !window.nox.free()"), 'el DM puede apagar el modo libre')
        print('errores de consola:', [e for e in errs if 'favicon' not in e][:5])
        await b.close()
    print('FALLOS:', fails if fails else 'ninguno'); sys.exit(1 if fails else 0)
asyncio.run(main())
