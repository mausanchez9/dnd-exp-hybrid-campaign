"""modo libre, fase 3 (mina): superficie de la mina, galería, turno doble con dos palancas, nivel 9 sellado, almacén con el dron jefe"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
async def goto(pg, m, at=None):
    a = f", undefined, [{at[0]},{at[1]}]" if at else ''
    await pg.evaluate(f"() => window.nox.enterMap('{m}'{a})"); await pg.wait_for_function(f"() => window.nox.board.data.id==='{m}' && !window.nox.loading", timeout=40000); await pg.wait_for_timeout(800)
async def use_term(pg, tid, wait=4000):
    await pg.evaluate(f"() => {{ const g=window.nox, b=g.board; const t=b.data.terminals.find(t=>t.id==='{tid}'); g.hover=b.hexNearRect(t.rect); g.click(); }}"); await pg.wait_for_timeout(wait)
async def open_cont(pg, cid, wait=5000):
    await pg.evaluate(f"() => {{ const g=window.nox, b=g.board; const c=b.data.containers.find(c=>c.id==='{cid}'); g.hover=b.hexNearRect(c.rect); g.click(); }}"); await pg.wait_for_timeout(wait)
PREP="() => { const g=window.nox; Object.assign(g.save.sheet.skills, {ENGINEERING:30, HACKING:30}); g.save.inv.slots.back={uid:'hl'+Math.random(), id:'hauler', x:-1,y:-1,rot:false}; g.hiddenUntil = Date.now()+9e6; g.persist(); }"
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        z=await login(ctx,'ZZ',False,errs); await reset_world(z)
        await z.evaluate("() => { const g=window.nox; g.net.setWorld('free', {tec:true}); g.net.setWorld('mode','free'); g.net.setWorld('outcome', {dest:'x', state:'clean', purge:[], hull:20, max:20, damaged:false, cargo:[], crew:false}); }"); await z.close()
        a=await login(ctx,'OKAFOR',False,errs); bb=await login(ctx,'VEGA',False,errs)
        for pg in (a,bb): await pg.evaluate(PREP)
        # del pueblo a la mina por el portón del este
        await goto(a,'erebus_town')
        await a.evaluate("() => { const g=window.nox, ex=g.board.data.exits.find(e=>e.to==='erebus_mine'); g.teleportNear(ex.at[0], ex.at[1]); }")
        await a.wait_for_function("() => window.nox.board.data.id==='erebus_mine' && !window.nox.loading", timeout=40000); await a.wait_for_timeout(1500)
        check(True, 'el portón del este del pueblo lleva a la mina')
        check(await a.evaluate("() => window.nox.erebus.climate()")=='out', 'la mina está a la intemperie')
        await a.screenshot(path=f'{SHOTS}/m1_mina.png')
        await open_cont(a,'ore_cart')
        check('shard' in await a.evaluate("() => (window.nox.world.containers.ore_cart?.items||[]).map(i=>i.id)"), 'en la vagoneta hay un cristal extraño')
        await a.evaluate("() => window.nox.inv.close()")
        await use_term(a,'lore_mine',3000)
        check('DRILL' in await a.evaluate("() => document.querySelector('.hw .plate')?.innerText || ''"), 'la terminal de telemetría abre')
        await a.evaluate("() => document.querySelector('.hw .x')?.click()")
        # la galería: nivel 9 sellado y la reja de la galería profunda
        await goto(a,'er_mine_in'); await goto(bb,'er_mine_in')
        await a.evaluate("() => { const g=window.nox; const e=g.world.enemies.md_lifter2; if (e) g.net.setWorld('enemies/md_lifter2', {...e, dead:true, hp:0}); g.net.setWorld('combats', null); }"); await a.wait_for_timeout(600)
        await a.screenshot(path=f'{SHOTS}/m2_galeria.png')
        await a.evaluate("() => window.nox.useDoor('nine')"); await a.wait_for_timeout(300)
        check('Welded shut' in await a.evaluate("() => window.nox.logs.slice(-2).map(l=>l.text).join(' ')"), 'la puerta del nivel 9 no se abre')
        await a.evaluate("() => window.nox.useDoor('deep')"); await a.wait_for_timeout(300)
        check(not await a.evaluate("() => !!window.nox.board.doorOpen.deep"), 'la reja de la galería profunda está cerrada')
        # una sola palanca no alcanza
        await a.evaluate("() => window.nox.erebus.lever('a')"); await a.wait_for_timeout(9000)
        await a.evaluate("() => window.nox.erebus.lever('a')"); await a.wait_for_timeout(500)
        check(not await a.evaluate("() => !!window.nox.world.free?.tasks?.tec_double"), 'una sola persona no puede abrir el turno doble')
        await bb.evaluate("() => window.nox.erebus.lever('b')"); await bb.wait_for_timeout(1200)
        check(await a.evaluate("() => !!window.nox.world.free?.tasks?.tec_double") and await a.evaluate("() => !!window.nox.board.doorOpen.deep"), 'dos palancas a la vez abren la galería profunda (DOUBLE SHIFT)')
        await open_cont(a,'deep_cache',8000)
        check('arc' in await a.evaluate("() => (window.nox.world.containers.deep_cache?.items||[]).map(i=>i.id)"), 'la galería profunda guarda un rifle de arco')
        await a.evaluate("() => window.nox.inv.close()")
        # almacén de explosivos con el dron jefe
        await goto(a,'er_depot')
        boss=await a.evaluate("() => { const e=window.nox.world.enemies.md_boss1; return e ? [e.kind, e.hp] : null }")
        check(boss is not None and boss[0]=='md_boss' and boss[1]==40, f'en el almacén está el equipo de perforación ({boss})')
        await a.screenshot(path=f'{SHOTS}/m3_almacen.png')
        await a.evaluate("() => { const g=window.nox; const e=g.world.enemies.md_boss1; g.net.setWorld('enemies/md_boss1', {...e, dead:true, hp:0}); g.net.setWorld('combats', null); }")
        for _ in range(12):
            if await a.evaluate("() => !!window.nox.world.free?.tasks?.tec_depot"): break
            await a.wait_for_timeout(500)
        check(await a.evaluate("() => !!window.nox.world.free?.tasks?.tec_depot"), 'destruirlo completa CLEAR THE EXPLOSIVES DEPOT')
        check(await a.evaluate("() => window.nox.world.outcome.max")==25, 'el blindaje del equipo sube el casco máximo de la nave (+5)')
        print('errores de consola:', [e for e in errs if 'favicon' not in e][:5])
        await b.close()
    print('FALLOS:', fails if fails else 'ninguno'); sys.exit(1 if fails else 0)
asyncio.run(main())
