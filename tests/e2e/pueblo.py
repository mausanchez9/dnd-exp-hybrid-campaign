"""modo libre, fase 3 (pueblo): Shackleton Row, frío, botín, TEC, máquina, cerraduras, terminales, drones con patrulla, encargos"""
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
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        z=await login(ctx,'ZZ',False,errs); await reset_world(z)
        await z.evaluate("() => { const g=window.nox; g.net.setWorld('free', null); g.net.setWorld('mode','free'); localStorage.removeItem('nox-journal'); }"); await z.close()
        a=await login(ctx,'OKAFOR',False,errs)
        await a.evaluate("() => { const g=window.nox; Object.assign(g.save.sheet.skills, {ENGINEERING:30, HACKING:30, MEDICINE:30}); g.save.inv.slots.back={uid:'hl1', id:'hauler', x:-1,y:-1,rot:false}; g.hiddenUntil = Date.now()+9e6; g.persist(); }")
        # de la cubierta al puente y por la esclusa: sale a Erebus
        await goto(a,'mlr7')
        await a.evaluate("() => { const g=window.nox, ex=g.board.data.exits.find(e=>e.to==='hangar'); g.net.setWorld('doors/mlr7/'+ex.door, {open:true}); }"); await a.wait_for_timeout(300)
        await a.evaluate("() => { const g=window.nox, ex=g.board.data.exits.find(e=>e.to==='hangar'); g.teleportNear(ex.at[0], ex.at[1]); }")
        await a.wait_for_function("() => window.nox.board.data.id==='erebus_town' && !window.nox.loading", timeout=40000); await a.wait_for_timeout(1500)
        check(True, 'la esclusa de la MLR-7 lleva a Shackleton Row')
        await a.screenshot(path=f'{SHOTS}/p1_pueblo.png')
        c0=await a.evaluate("() => window.nox.save.body.cold"); await a.wait_for_timeout(3200); c1=await a.evaluate("() => window.nox.save.body.cold")
        bar=await a.evaluate("() => document.getElementById('coldbar')?.innerText || ''")
        check(c1 < c0 and 'AIR' in bar, f'afuera baja el aire/calor ({c0:.0f}→{c1:.0f}) y se ve la barra')
        # caja de la zona de aterrizaje con la celda de energía
        await open_cont(a,'lz_crate')
        lz=await a.evaluate("() => (window.nox.world.containers.lz_crate?.items||[]).map(i=>i.id)")
        check('powercell' in lz, f'la celda de energía está en la zona de aterrizaje ({lz})')
        await a.evaluate("() => window.nox.inv.close()")
        # terminal de la TEC y máquina expendedora
        await use_term(a,'tec')
        await a.screenshot(path=f'{SHOTS}/p2_tec.png')
        await a.evaluate("() => document.querySelector('.hw .rg')?.click()"); await a.wait_for_timeout(600)
        check(await a.evaluate("() => !!window.nox.world.free?.tec && window.nox.home.count('scrip')===5"), 'registrarse en la TEC abre las órdenes de trabajo y da 5 vales')
        await use_term(a,'vend',3000)
        await a.evaluate("() => window.nox.erebus.buy('chems')"); await a.wait_for_timeout(600)
        check(await a.evaluate("() => window.nox.home.count('scrip')===3 && window.nox.home.count('chems')>=1"), 'la máquina cobra 2 vales por químicos')
        check(await a.evaluate("() => window.nox.erebus.stock('chems')")==5, 'el stock de la máquina baja (es finito)')
        await a.evaluate("() => window.nox.home.station && 0"); await a.screenshot(path=f'{SHOTS}/p3_maquina.png')
        # patrullas: los drones se mueven solos
        p0=await a.evaluate("() => { const e=window.nox.world.enemies.md_patrol1; return e ? [e.q,e.r] : null }")
        await a.wait_for_timeout(6000)
        p1=await a.evaluate("() => { const e=window.nox.world.enemies.md_patrol1; return e ? [e.q,e.r] : null }")
        check(p0 is not None and p0!=p1, f'el dron de patrulla se mueve solo, sin DM ({p0}→{p1})')
        # la mina está bloqueada
        await a.evaluate("() => { const g=window.nox, ex=g.board.data.exits.find(e=>e.to==='erebus_hill'); g.teleportNear(ex.at[0], ex.at[1]); }"); await a.wait_for_timeout(800)
        check(await a.evaluate("() => window.nox.board.data.id")=='erebus_town' and 'snowed in' in await a.evaluate("() => window.nox.logs.slice(-3).map(l=>l.text).join(' ')"), 'el camino a la colina todavía está bloqueado')
        # dormitorio: almacén con cerradura (encargo de la TEC) y terminal
        await goto(a,'er_dorm')
        cl=await a.evaluate("() => window.nox.erebus.climate()"); check(cl=='shelter', f'el dormitorio es techado ({cl})')
        await a.screenshot(path=f'{SHOTS}/p4_dormitorio.png')
        await open_cont(a,'dorm_store',7000)
        check(await a.evaluate("() => !!window.nox.world.unlocked?.er_dorm?.dorm_store"), 'se fuerza la cerradura del almacén con Ingeniería')
        check(await a.evaluate("() => !!window.nox.world.free?.tasks?.tec_store"), 'abrir el almacén completa la orden INVENTORY SHIFT')
        check(await a.evaluate("() => window.nox.home.count('scrip')")>=23, 'la TEC paga 20 vales')
        await a.evaluate("() => window.nox.inv.close()")
        await use_term(a,'lore_dorm',3000)
        t=await a.evaluate("() => document.querySelector('.term')?.innerText || ''")
        check('SHIFT' in await a.evaluate("() => document.querySelector('.hw .plate')?.innerText || ''") and 'RECOVERY PENDING' in t, 'la terminal del dormitorio abre, con los textos pendientes de aprobación')
        await a.screenshot(path=f'{SHOTS}/p5_terminal.png')
        # casa del capataz: terminal que se hackea
        await goto(a,'er_foreman')
        await a.evaluate("() => { const g=window.nox; const e=g.world.enemies.md_lifter1; if (e) g.net.setWorld('enemies/md_lifter1', {...e, dead:true, hp:0}); g.net.setWorld('combats', null); }"); await a.wait_for_timeout(600)
        await use_term(a,'lore_foreman',4000)
        check(await a.evaluate("() => !!window.nox.world.free?.tasks?.tec_audit"), 'hackear la terminal del capataz completa la orden AUDIT')
        await a.screenshot(path=f'{SHOTS}/p6_capataz.png')
        await a.evaluate("() => window.nox.openMenu && document.querySelector('.hw .x')?.click()")
        # control de plagas: desarmar un dron
        await a.evaluate("() => document.querySelector('.hw .x')?.click()")
        await a.evaluate("""() => { const g=window.nox, h=g.board.map.get(g.world.enemies.md_lifter1.q, g.world.enemies.md_lifter1.r); g.hover=h; g.click(); }"""); await a.wait_for_timeout(5000)
        check(await a.evaluate("() => !!window.nox.world.free?.tasks?.tec_pest"), 'saquear un dron destruido completa PEST CONTROL')
        await a.evaluate("() => window.nox.inv.close()")
        # clínica y cantina (con calefacción)
        await goto(a,'er_cantina'); check(await a.evaluate("() => window.nox.erebus.climate()")=='heated', 'la cantina tiene calefacción')
        await a.screenshot(path=f'{SHOTS}/p7_cantina.png')
        await goto(a,'er_clinic'); await a.screenshot(path=f'{SHOTS}/p8_clinica.png')
        # la antena: ir y volver a la nave
        await goto(a,'erebus_town')
        await use_term(a,'antenna',6000)
        await goto(a,'mlr7d'); await a.wait_for_timeout(2500)
        check(await a.evaluate("() => !!window.nox.world.free?.tasks?.walk"), 'ir a la antena y volver a la nave completa el encargo')
        j=await a.evaluate("() => JSON.parse(localStorage.getItem('nox-journal')||'[]').map(e=>e.text)")
        check(any('TEC' in e for e in j) and any('picked the lock' in e for e in j), 'el registro del DM anota lo del pueblo')
        print('errores de consola:', [e for e in errs if 'favicon' not in e][:5])
        await b.close()
    print('FALLOS:', fails if fails else 'ninguno'); sys.exit(1 if fails else 0)
asyncio.run(main())
