"""Playtest simulado del MODO LIBRE completo: DM + 5 reclusos, de la cubierta de la MLR-7 a la colina de Erebus.
Juega como jugadores (clics en terminales, contenedores y puertas; combates con un bot), mide tiempos y anota molestias (NOTAS)."""
import os, sys, json, time; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
NAMES = ['OKAFOR', 'VEGA', 'IKEDA', 'MORROW', 'SAAVEDRA']
SKILLS = {'OKAFOR': {'ENGINEERING': 4, 'FIREARMS': 2}, 'VEGA': {'MEDICINE': 4, 'FIREARMS': 1}, 'IKEDA': {'HACKING': 4, 'ENGINEERING': 2},
          'MORROW': {'FIREARMS': 4, 'MELEE': 2}, 'SAAVEDRA': {'FIREARMS': 3, 'SURVIVAL': 3}}
notes = []; times = {}; T0 = time.time(); fails = []
def note(m): print('  NOTA', m, flush=True); notes.append(m)
def check(c, m):
    print(('  ok  ' if c else '  FAIL ') + m, flush=True)
    if not c: fails.append(m)
def mark(k): times[k] = round(time.time() - T0); print(f'== {k} @ {times[k]}s', flush=True)
async def diag(pg, label):
    d = await pg.evaluate("() => [window.nox.sheet.name, window.nox.board.data.id, !!window.nox.combat(), window.nox.save.body.hp, Math.round(window.nox.save.body.cold??100), window.nox.logs.slice(-4).map(l=>l.text)]")
    print('   DIAG', label, json.dumps(d, ensure_ascii=False), flush=True)
ACT = """() => { const g=window.nox; if(!g.combat() || !g.myTurn()) return 'wait'; const ap=g.apOf(g.myId()); const m=g.hexOf(g.myId());
  const hd=(a,b)=>(Math.abs(a.q-b.q)+Math.abs(a.r-b.r)+Math.abs(a.q+a.r-b.q-b.r))/2;
  const ids=g.combat().order.filter(x=>x.startsWith('e:'));
  const tg=Object.values(g.world.enemies).filter(e=>!e.dead&&!e.surrendered&&e.map===g.board.data.id&&ids.includes('e:'+e.id)).map(e=>({e,h:g.board.map.get(e.q,e.r)})).sort((x,y)=>hd(m,x.h)-hd(m,y.h))[0];
  if(!tg){ g.endTurn(); return 'none'; } const A=g.entity(g.myId()); const d=hd(m,tg.h); const w=g.save.inv.slots.primary||g.save.inv.slots.secondary;
  if(d<=A.weapon.range && ap>=A.weapon.ap && !(A.weapon.mag && w && !w.ammo) && g.board.los(m.wx,m.wy,tg.h.wx,tg.h.wy)){ g.resolveAttack(g.myId(),'e:'+tg.e.id,null); return 'attack'; }
  if(w && A.weapon.mag && !w.ammo){ const res=[...g.save.inv.pockets,...g.save.inv.pack].some(i=>i.id===A.weapon.ammo);
    if(!res){ if(g.save.inv.slots.primary===w) delete g.save.inv.slots.primary; else delete g.save.inv.slots.secondary; g.save.inv.pack.push(w); g.persist(); g.updateHud(); return 'fists'; }
    if(ap>=2){ g.reload(); return 'reload'; } }
  const me=g.board.actors.get(g.myId()); if(ap>0 && !me.moving && d>1){ const before=ap; g.moveTo(tg.h); return before===g.apOf(g.myId()) && !me.moving ? (g.endTurn(),'stuck') : 'move'; }
  if(me.moving) return 'moving'; g.endTurn(); return 'end'; }"""
ALL = []
async def fight(pages, label, limit=240):
    """bot de combate: juega por todos los reclusos que estén en una pelea (como harían los jugadores)"""
    pages = ALL or pages; t = time.time(); rt = time.time(); stalled = False; rounds = 0; seen = {}
    while time.time() - t < limit:
        live = [pg for pg in pages if await pg.evaluate("() => !!window.nox.combat()")]
        if not live: break
        if not any([await pg.evaluate("() => !!window.nox.combat()") for pg in live]): break
        for pg in live:
            try: r = await pg.evaluate(ACT)
            except Exception as e: r = 'EXC ' + str(e)[:80]
            seen[r] = seen.get(r, 0) + 1
        r = await live[0].evaluate("() => window.nox.combat()?.round || 0")
        if r != rounds: rounds = max(rounds, r); rt = time.time()
        elif time.time() - rt > 40 and not stalled:
            stalled = True
            st = await live[0].evaluate("() => { const c=window.nox.combatAny(); return c && {map:c.map, phase:c.phase, order:c.order, pap:c.pap, done:c.done, fled:c.fled} }")
            who = [await pg.evaluate("() => [window.nox.sheet.name, window.nox.net.uid.slice(0,6), window.nox.board.data.id, !!window.nox.combat(), window.nox.myTurn&&window.nox.myTurn(), window.nox.save.body.dead]") for pg in pages]
            print('   ATASCO', json.dumps(st)[:600], json.dumps(who), flush=True)
        await pages[0].wait_for_timeout(700)
    dur = round(time.time() - t)
    if dur >= limit: note(f'{label}: el combate no terminó en {limit} s'); await diag(pages[0], label)
    print(f'   combate {label}: {dur} s, {rounds} rondas, bot {seen}', flush=True); return dur
async def walk_exit(pg, to, land=None, wait=60000):
    """como un jugador: abre la puerta si hay, camina a la salida; pelea si lo detectan"""
    land = land or to; t = time.time()
    while time.time() - t < wait / 1000:
        st = await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board; if (b.data.id==='{land}' && !g.loading) return 'here'; if (g.loading) return 'loading';
          if (g.combat()) return 'combat'; const ex=b.data.exits.find(e=>e.to==='{to}'); if(!ex) return 'noexit'; const me=b.actors.get(g.myId()); if (me.moving) return 'moving';
          if (ex.door && b.data.doors[ex.door] && !b.doorOpen[ex.door]) {{ g.useDoor(ex.door); return 'door'; }}
          const h=b.map.hexes.filter(x=>!x.b).sort((p,q)=>Math.hypot(p.wx-ex.at[0],p.wy-ex.at[1])-Math.hypot(q.wx-ex.at[0],q.wy-ex.at[1]))[0]; g.moveTo(h); return 'walk'; }}""")
        if st == 'here': return True
        if st == 'noexit': note(f'no hay salida a {to} desde {await pg.evaluate("() => window.nox.board.data.id")}'); return False
        if st == 'combat': await fight([pg], f'camino a {to}'); t = time.time()   # el reloj del camino no cuenta la pelea
        if await pg.evaluate("() => window.nox.save.body.dead"): note(f'{await pg.evaluate("() => window.nox.sheet.name")} cayó camino a {to}'); return False
        await pg.wait_for_timeout(700)
    note(f'no se llegó a {land} en {wait//1000} s'); await diag(pg, f'walk {to}'); return False
GRAPH = {'mlr7d': ['mlr7'], 'mlr7': ['mlr7d', 'erebus_town'], 'erebus_town': ['mlr7', 'er_dorm', 'er_cantina', 'er_foreman', 'er_clinic', 'erebus_mine', 'erebus_hill'],
         'erebus_mine': ['erebus_town', 'er_mine_in', 'er_depot'], 'erebus_hill': ['erebus_town', 'er_observatory'], 'er_mine_in': ['erebus_mine'], 'er_depot': ['erebus_mine'],
         'er_observatory': ['erebus_hill'], 'er_dorm': ['erebus_town'], 'er_cantina': ['erebus_town'], 'er_foreman': ['erebus_town'], 'er_clinic': ['erebus_town']}
async def goto(pg, dest):
    """camina mapa por mapa hasta dest (como haría un jugador que conoce el camino)"""
    cur = await pg.evaluate("() => window.nox.board.data.id")
    prev = {cur: None}; q = [cur]
    while q:
        m = q.pop(0)
        for n in GRAPH.get(m, []):
            if n not in prev: prev[n] = m; q.append(n)
    if dest not in prev: note(f'sin ruta de {cur} a {dest}'); return False
    path = []; n = dest
    while n != cur: path.append(n); n = prev[n]
    for st in reversed(path):
        here = await pg.evaluate("() => window.nox.board.data.id")
        ex = 'hangar' if (here == 'mlr7' and st == 'erebus_town') else st
        if not await walk_exit(pg, ex, st): return False
    return True
async def group_to(pages, to, land=None):
    import asyncio
    r = await asyncio.gather(*[walk_exit(pg, to, land) for pg in pages]); return all(r)
async def click_terminal(pg, tid, wait=7000):
    if not await pg.evaluate(f"() => !!(window.nox.board.data.terminals||[]).find(t=>t.id==='{tid}')"):
        note(f'{tid}: no está en el mapa actual'); await diag(pg, tid); return False
    x, y = await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board; const t=b.data.terminals.find(t=>t.id==='{tid}'); const [px,py]=b.project((t.rect[0]+t.rect[2])/2,(t.rect[1]+t.rect[3])/2,0.8);
      b.follow=false; b.centerOn(px,py,false); const r=document.querySelector('#game canvas').getBoundingClientRect(); const s=r.width/640; return [r.left+(px-b.camX)*s, r.top+(py-b.camY)*s]; }}""")
    await pg.mouse.move(x, y); await pg.wait_for_timeout(120); await pg.mouse.click(x, y)
    for _ in range(int(wait / 400)):
        if await pg.evaluate("() => !!document.querySelector('.hw') || !!document.querySelector('#dialog:not(.hidden)')"): return True
        if await pg.evaluate("() => !!window.nox.combat()"): await fight([pg], f'terminal {tid}')
        await pg.wait_for_timeout(400)
    return True
async def loot(pg, cid, wait=9000):
    """clic en el contenedor (su volumen) y TAKE ALL"""
    await click_container(pg, cid, 400)
    for _ in range(int(wait / 400)):
        if await pg.evaluate("() => !document.getElementById('inv').classList.contains('hidden') && !!document.querySelector('#inv .take')"): break
        if await pg.evaluate("() => !!window.nox.combat()"): await fight([pg], f'saqueo {cid}')
        await pg.wait_for_timeout(400)
    else:
        log = await pg.evaluate("() => window.nox.logs.slice(-2).map(l=>l.text).join(' | ')")
        note(f'{cid}: no se abrió con un clic ({log})'); return []
    await pg.evaluate("() => document.querySelector('#inv .take').click()"); await pg.wait_for_timeout(500)
    msg = await pg.evaluate("() => window.nox.logs.slice(-1)[0]?.text || ''")
    if 'No room' in msg: note(f'{cid}: sin lugar para todo ({msg})')
    await pg.evaluate("() => window.nox.inv.close()")
    return msg
async def panel(pg): return await pg.evaluate("() => document.querySelector('.hw .scr')?.innerText || ''")
async def close(pg): await pg.evaluate("() => { document.querySelector('.hw .x')?.click(); document.querySelector('#dialog .dlg-x, #dialog .x')?.click(); window.nox.inv.close(); }")
async def main():
    import asyncio
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        ctx = await b.new_context(viewport={'width': 1300, 'height': 840}); errs = []
        z = await login(ctx, 'ZZ', False, errs); await reset_world(z)
        await z.evaluate("""() => { const g=window.nox; for (const k of ['mode','free','archive','flags','npcs','ship','combats','combatEnd','sealed','unlocked','echoes']) g.net.setWorld(k,null);
          g.net.setWorld('outcome', {dest:'Unknown signal', state:'rough', purge:['food','cannon'], hull:11, max:20, damaged:true, cargo:['fuel'], crew:false}); localStorage.removeItem('nox-journal'); localStorage.setItem('nox-craft-speed','30'); }""")
        await z.close()
        dm = await login(ctx, 'MAURICIO', True, errs)
        P = []
        for n in NAMES:
            pg = await login(ctx, n, False, errs); P.append(pg)
            # lo que traen de la sesión 0: una pistola con balas; dos tienen traje
            suit = "g.save.inv.slots.armor={uid:'s'+Math.random(), id:'suit', x:-1,y:-1,rot:false};" if n in ('OKAFOR', 'SAAVEDRA') else ''
            if n in ('OKAFOR', 'MORROW', 'SAAVEDRA'): suit += "g.save.inv.slots.back={uid:'b'+Math.random(), id:'duffel', x:-1,y:-1,rot:false};"
            await pg.evaluate(f"""() => {{ const g=window.nox; Object.assign(g.save.sheet.skills, {json.dumps(SKILLS[n])}); g.save.inv={{pockets:[],pack:[],slots:{{}}}};
              g.save.inv.slots.primary={{uid:'p'+Math.random(), id:'pistol', x:-1,y:-1,rot:false, ammo:6}}; g.save.inv.pockets.push({{uid:'a'+Math.random(), id:'ammo9', x:0,y:0,rot:false, qty:12}}); {suit}
              g.save.body.hp=g.save.body.maxhp; g.save.body.dead=false; g.save.body.cold=100; g.persist(); }}""")
        OK, VE, IK, MO, SA = P; ALL.extend(P)
        mark('logins')
        # ---------------------------------------------------------------- el DM enciende el modo libre desde su consola
        await dm.evaluate("() => window.nox.openMenu()"); await dm.wait_for_timeout(500)
        await dm.evaluate("() => document.querySelector('.hw .fm').click()"); await dm.wait_for_timeout(400)
        await dm.evaluate("() => document.querySelector('.hw .y').click()")
        for pg in P: await pg.wait_for_function("() => window.nox.board.data.id==='mlr7d' && !window.nox.loading", timeout=60000)
        await OK.wait_for_timeout(1500); await OK.screenshot(path=f'{SHOTS}/L1_despertar.png'); mark('despertar en la cubierta')
        # ---------------------------------------------------------------- tablero y energía
        await click_terminal(OK, 'ws_board'); t = await panel(OK)
        check('RESTORE POWER' in t, 'OKAFOR lee el tablero de encargos'); await close(OK)
        await click_terminal(IK, 'ws_print'); check('NO POWER' in await IK.evaluate("() => window.nox.logs.slice(-2).map(l=>l.text).join(' ')"), 'la impresora sin energía lo dice')
        ok = await group_to([OK, VE], 'mlr7') and await group_to([OK, VE], 'hangar', 'erebus_town')
        check(ok, 'OKAFOR y VEGA salen por la esclusa a Shackleton Row'); mark('primera salida')
        await OK.screenshot(path=f'{SHOTS}/L2_pueblo.png')
        m = await loot(OK, 'lz_crate'); check(await OK.evaluate("() => window.nox.home.count('powercell')")==1, f'OKAFOR encuentra la celda de energía ({m})')
        cold = await VE.evaluate("() => Math.round(window.nox.save.body.cold)")
        if cold < 60: note(f'VEGA (sin traje) ya tiene {cold}% de aire/calor al llegar a la caja')
        ok = await group_to([OK, VE], 'mlr7', 'mlr7') and await group_to([OK, VE], 'mlr7d')
        await click_terminal(OK, 'ws_board'); await OK.evaluate("() => document.querySelector('.hw .pw')?.click()"); await OK.wait_for_timeout(800); await close(OK)
        check(await dm.evaluate("() => !!window.nox.world.free?.power"), 'la celda se instala desde el tablero y se enciende la cubierta'); mark('energía')
        # ---------------------------------------------------------------- almacén, impresora, plano
        mats = await IK.evaluate("() => ['scrap','circuit','chems','filament','cloth'].map(k=>window.nox.home.count(k))")
        check(sum(mats) > 0, f'en la cubierta, IKEDA ve los repuestos del almacén sin cargarlos {mats}')
        await click_terminal(IK, 'ws_print'); await IK.evaluate("() => [...document.querySelectorAll('.hw [data-r]')].find(x=>x.dataset.r==='ammo')?.click()"); await IK.wait_for_timeout(800)
        job = await dm.evaluate("() => window.nox.world.free?.jobs?.print")
        if not job: note('IKEDA falló la tirada de la impresora (Ingeniería 2): perdió la mitad de los materiales'); await IK.evaluate("() => [...document.querySelectorAll('.hw [data-r]')].find(x=>x.dataset.r==='ammo')?.click()"); await IK.wait_for_timeout(800)
        await IK.wait_for_timeout(4500); await IK.evaluate("() => document.querySelector('.hw .col')?.click()"); await IK.wait_for_timeout(800)
        check(await dm.evaluate("() => !!window.nox.world.free?.tasks?.print"), 'IKEDA imprime munición (FIRST PRINT)')
        await IK.screenshot(path=f'{SHOTS}/L3_impresora.png'); await close(IK)
        bp = await IK.evaluate("() => { const g=window.nox; const it=[...g.save.inv.pockets,...g.save.inv.pack].find(i=>i.id==='blueprint'); if (it) { g.useItem(it); return it.bp } return null }")
        if not bp:
            note('el plano de premio no cupo en los bolsillos de IKEDA: fue al almacén de la nave')
            await loot(IK, 'ship_storage')
            bp = await IK.evaluate("() => { const g=window.nox; const it=[...g.save.inv.pockets,...g.save.inv.pack].find(i=>i.id==='blueprint'); if (it) { g.useItem(it); return it.bp } return null }")
        check(bp == 'sight', f'IKEDA usa el plano de premio ({bp})'); mark('crafteo')
        # ---------------------------------------------------------------- simulador: MORROW y SAAVEDRA
        await click_terminal(MO, 'ws_sim'); await MO.evaluate("() => document.querySelector('.hw [data-s=\"guards\"]')?.click()"); await MO.wait_for_timeout(2500)
        hp0 = [await pg.evaluate("() => window.nox.save.body.hp") for pg in (MO, SA)]
        await fight([MO, SA, OK, VE, IK], 'simulador')
        await MO.wait_for_timeout(4000)
        hp1 = [await pg.evaluate("() => window.nox.save.body.hp") for pg in (MO, SA)]
        won = await dm.evaluate("() => !!window.nox.world.free?.tasks?.sim")
        check(hp0 == hp1, f'después del simulador la vida vuelve a como estaba ({hp0}→{hp1})')
        if not won: note('el simulador no se ganó a la primera (dos guardias contra los que estaban en la cubierta)')
        mark('simulador')
        # ---------------------------------------------------------------- todos al pueblo: TEC, máquina, cerraduras
        ok = await group_to(P, 'mlr7') and await group_to(P, 'hangar', 'erebus_town')
        check(ok, 'los cinco bajan a Erebus'); mark('los cinco en el pueblo')
        await click_terminal(OK, 'tec'); await OK.evaluate("() => document.querySelector('.hw .rg')?.click()"); await OK.wait_for_timeout(500); await close(OK)
        for pg in P[1:]:
            await click_terminal(pg, 'tec'); await pg.evaluate("() => document.querySelector('.hw .rg')?.click()"); await pg.wait_for_timeout(300); await close(pg)
        nreg = await dm.evaluate("() => Object.keys(window.nox.world.free?.tecReg||{}).length")
        if nreg < 5:
            for n, pg in zip(NAMES, P):
                if not await pg.evaluate("() => !!window.nox.world.free?.tecReg?.[window.nox.net.uid]"): await diag(pg, f'sin registro {n}')
        check(nreg==5, f'los cinco se registran en la TEC (5 vales cada uno) [{nreg}]')
        await click_terminal(VE, 'vend'); t = await panel(VE); await VE.screenshot(path=f'{SHOTS}/L4_maquina.png')
        await VE.evaluate("() => [...document.querySelectorAll('.hw [data-k]')].find(x=>x.dataset.k==='thermwrap')?.click()"); await VE.wait_for_timeout(600); await close(VE)
        check(await VE.evaluate("() => window.nox.home.count('thermwrap')")>=1, 'VEGA compra una venda térmica con vales')
        for pg, cid in ((MO, 'town_car'), (SA, 'town_crates'), (IK, 'town_shed'), (OK, 'town_miner'), (VE, 'pod_locker')): await loot(pg, cid)
        mark('saqueo del pueblo')
        # dormitorio: el almacén con cerradura
        await group_to([OK, IK], 'er_dorm')
        for i in range(4):
            await loot(OK, 'dorm_store', 6000)
            if await dm.evaluate("() => !!window.nox.world.unlocked?.er_dorm?.dorm_store"): break
        else: note('OKAFOR no pudo forzar el almacén del dormitorio en 4 intentos (Ingeniería 4, DC 13)')
        await click_terminal(IK, 'lore_dorm'); t = await panel(IK); check('Quota' in t, 'IKEDA lee el SHIFT LOG del dormitorio'); await IK.screenshot(path=f'{SHOTS}/L5_terminal.png'); await close(IK)
        await group_to([OK, IK], 'erebus_town')
        # casa del capataz: el levantador y la terminal
        await group_to([MO, SA, IK], 'er_foreman')
        await fight([MO, SA, IK], 'capataz')
        for i in range(3):
            await click_terminal(IK, 'lore_foreman'); await close(IK)
            if await dm.evaluate("() => !!window.nox.world.free?.tasks?.tec_audit"): break
        else: note('IKEDA no pudo hackear la terminal del capataz en 3 intentos (Hackeo 4, DC 13)')
        await group_to([MO, SA, IK], 'erebus_town'); mark('pueblo hecho')
        # ---------------------------------------------------------------- la mina
        ok = await group_to(P, 'erebus_mine'); check(ok, 'los cinco llegan a la mina'); await OK.screenshot(path=f'{SHOTS}/L6_mina.png')
        await group_to([OK, VE], 'er_mine_in')
        if await OK.evaluate("() => !!window.nox.combat()"): await fight([OK, VE], 'galería')
        # turno doble: cada uno a su palanca
        import asyncio
        await asyncio.gather(click_terminal(OK, 'lever_a', 15000), click_terminal(VE, 'lever_b', 15000))
        await OK.wait_for_timeout(1500)
        if not await dm.evaluate("() => !!window.nox.world.free?.tasks?.tec_double"):
            note('el turno doble no salió a la primera: las palancas están lejos y cada uno tarda distinto en llegar (ventana de 8 s)')
            await asyncio.gather(click_terminal(OK, 'lever_a', 3000), click_terminal(VE, 'lever_b', 3000)); await OK.wait_for_timeout(1000)
        check(await dm.evaluate("() => !!window.nox.world.free?.tasks?.tec_double"), 'OKAFOR y VEGA abren la galería profunda (DOUBLE SHIFT)')
        await group_to([OK, VE], 'erebus_mine'); mark('turno doble')
        # el almacén de explosivos: los cinco contra el equipo de perforación
        await group_to(P, 'er_depot'); await OK.screenshot(path=f'{SHOTS}/L7_jefe.png')
        if not await OK.evaluate("() => !!window.nox.combat()") and await OK.evaluate("() => window.nox.board.data.id==='er_depot'"):
            await click_actor(OK, 'e:md_boss1', 1500)   # MORROW... no: OKAFOR dispara primero
        dur = await fight(P, 'jefe', 420)
        dead = [n for n, pg in zip(NAMES, P) if await pg.evaluate("() => window.nox.save.body.dead")]
        boss = await dm.evaluate("() => window.nox.world.enemies.md_boss1?.dead")
        check(boss, f'el equipo de perforación cae ({dur} s; caídos: {dead or "nadie"})'); mark('jefe')
        # ---------------------------------------------------------------- muerte y rescate
        if not dead:
            await SA.evaluate("() => { const g=window.nox; g.save.body.hp=1; g.applyDmCmd({kind:'heal', n:-4, from:'a falling drill bit', t:Date.now()}); }"); dead = ['SAAVEDRA']
            await SA.wait_for_timeout(1000)
        victim = P[NAMES.index(dead[0])]; uid = await victim.evaluate("() => window.nox.net.uid")
        print('   muerte:', await victim.evaluate("() => { const g=window.nox; return JSON.stringify({dead:g.save.body.dead, hp:g.save.body.hp, snap:!!g.home.simSnap, sim:g.world.free?.sim, body:g.world.free?.bodies?.[g.net.uid]}) }"), flush=True)
        bmap = await dm.evaluate(f"() => window.nox.world.free?.bodies?.['{uid}']?.map")
        alive = [pg for n, pg in zip(NAMES, P) if n not in dead]
        here = [pg for pg in alive if await pg.evaluate("() => window.nox.board.data.id") == bmap]
        carrier = here[0] if here else alive[0]
        if not here: await goto(carrier, bmap)
        await click_actor(carrier, f'b:{uid}' if await carrier.evaluate(f"() => !!window.nox.board.actors.get('b:{uid}')") else f'p:{uid}')
        await carrier.evaluate("() => document.querySelector('.hw .cy')?.click()"); await carrier.wait_for_timeout(500)
        check(await carrier.evaluate(f"() => window.nox.rescue.carrying==='{uid}'"), f'alguien carga a {dead[0]}')
        t0 = time.time()
        ok = await goto(carrier, 'mlr7d')
        took = round(time.time() - t0); print(f'   llevar el cuerpo de la mina a la cubierta: {took} s')
        if took > 150: note(f'cargar un cuerpo de la mina a la nave tarda {took} s (camina lento y son 4 mapas)')
        await carrier.evaluate("() => { const g=window.nox; g.home.give({uid:'mkx', id:'medkit', x:-1,y:-1,rot:false}); g.persist(); }")
        print('   rescate: cargador en', await carrier.evaluate("() => window.nox.board.data.id"), 'carga a', await carrier.evaluate("() => window.nox.rescue.carrying"), flush=True)
        for i in range(4):
            await click_terminal(carrier, 'ws_med'); await carrier.evaluate("() => document.querySelector('.hw .y')?.click()"); await carrier.wait_for_timeout(1500)
            if await victim.evaluate("() => !window.nox.save.body.dead"): break
        check(await victim.evaluate("() => !window.nox.save.body.dead"), f'{dead[0]} revive en la enfermería'); mark('rescate')
        # ---------------------------------------------------------------- la colina
        hill = [pg for n, pg in zip(NAMES, P) if n in ('OKAFOR', 'IKEDA', 'MORROW')]
        r = await asyncio.gather(*[goto(pg, 'erebus_hill') for pg in hill]); ok = all(r); check(ok, 'tres reclusos suben a la colina'); await OK.screenshot(path=f'{SHOTS}/L8_colina.png')
        await click_terminal(MO, 'keypad'); await MO.evaluate("() => window.nox.erebus.tryCode('0000')"); await close(MO)
        await asyncio.gather(goto(OK, 'er_observatory'), goto(IK, 'er_observatory'))
        obs = [pg for pg in (OK, IK) if await pg.evaluate("() => window.nox.board.data.id==='er_observatory' && !window.nox.save.body.dead")]
        if not obs: note('nadie llegó vivo al observatorio')
        fx = obs[0] if obs else OK; rd = obs[-1] if obs else IK
        for i in range(4):
            await fx.evaluate("() => { const g=window.nox; g.home.giveMat('circuit',2); g.home.giveMat('scrap',2); g.persist(); }")
            await click_terminal(fx, 'telescope'); await fx.evaluate("() => document.querySelector('.hw .fx')?.click()"); await fx.wait_for_timeout(1500)
            if await dm.evaluate("() => !!window.nox.world.free?.tasks?.scope"): break
            await close(fx)
        else: note('el telescopio no se reparó en 4 intentos (DC 13) y cada fallo gasta 2+2 materiales')
        await fx.screenshot(path=f'{SHOTS}/L9_telescopio.png'); await close(fx)
        await click_terminal(rd, 'charts'); await rd.wait_for_timeout(500); await close(rd)
        check(await dm.evaluate("() => !!window.nox.world.free?.charts"), 'alguien baja las cartas estelares'); mark('colina')
        # ---------------------------------------------------------------- resumen
        cold = {n: round(await pg.evaluate("() => window.nox.save.body.cold ?? 100")) for n, pg in zip(NAMES, P)}
        print('   aire/calor al final', cold)
        tasks = await dm.evaluate("() => Object.keys(window.nox.world.free?.tasks||{})"); print('   encargos hechos', tasks)
        j = await dm.evaluate("() => JSON.parse(localStorage.getItem('nox-journal')||'[]').length"); print('   entradas del registro', j)
        await dm.evaluate("() => window.nox.openMenu()"); await dm.wait_for_timeout(300); await dm.evaluate("() => document.querySelector('.hw .jr')?.click()"); await dm.wait_for_timeout(800)
        await dm.screenshot(path=f'{SHOTS}/L10_registro.png')
        e = [x for x in errs if 'favicon' not in x]
        print('errores de consola:', e[:8]); check(not e, 'sin errores de consola')
        await b.close()
    print('TIEMPOS', json.dumps(times)); print('NOTAS', json.dumps(notes, ensure_ascii=False)); print('FALLOS:', fails if fails else 'ninguno')
    sys.exit(1 if fails else 0)
async def click_actor(pg, aid, wait=6000):
    for _ in range(20):
        if await pg.evaluate(f"() => !!window.nox.board.actors.get('{aid}')"): break
        await pg.wait_for_timeout(500)
    x, y = await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board; const a=b.actors.get('{aid}'); b.follow=false; b.centerOn(a.view.x,a.view.y,false);
      const r=document.querySelector('#game canvas').getBoundingClientRect(); const s=r.width/640; return [r.left+(a.view.x-b.camX)*s, r.top+(a.view.y-8-b.camY)*s]; }}""")
    await pg.mouse.move(x, y); await pg.wait_for_timeout(120); await pg.mouse.click(x, y); await pg.wait_for_timeout(wait)
asyncio.run(main())
