"""Playtest simulado de la sesión 0 completa: DM + 5 reclusos, de las celdas al criosueño, por la prisión nueva.
Mide tiempos por escena, cuenta clics, junta errores de consola y saca capturas para revisar a ojo.
Las 'NOTAS' que imprime son molestias detectadas automáticamente (para el informe)."""
import os, sys, json, time; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
NAMES = ['OKAFOR', 'VEGA', 'IKEDA', 'MORROW', 'SAAVEDRA']
notes = []; times = {}; T0 = time.time(); fails = []
def note(m): print('  NOTA', m, flush=True); notes.append(m)
def check(c, m):
    print(('  ok  ' if c else '  FAIL ') + m, flush=True)
    if not c: fails.append(m)
async def diag(pg, label):
    d = await pg.evaluate("() => [window.nox.sheet.name, window.nox.board.data.id, !!window.nox.combat(), window.nox.logs.slice(-5).map(l=>l.text)]")
    print('   DIAG', label, json.dumps(d, ensure_ascii=False), flush=True)
def mark(k): times[k] = round(time.time() - T0); print(f'== {k} @ {times[k]}s', flush=True)
ACT = """() => { const g=window.nox; if(!g.myTurn()) return 'wait'; const ap=g.apOf(g.myId()); const m=g.hexOf(g.myId());
  const hd=(a,b)=>(Math.abs(a.q-b.q)+Math.abs(a.r-b.r)+Math.abs(a.q+a.r-b.q-b.r))/2;
  const tg=Object.values(g.world.enemies).filter(e=>!e.dead&&!e.surrendered&&e.map===g.board.data.id).map(e=>({e,h:g.board.map.get(e.q,e.r)})).sort((x,y)=>hd(m,x.h)-hd(m,y.h))[0];
  if(!tg){ g.endTurn(); return 'none'; } const A=g.entity(g.myId()); const d=hd(m,tg.h);
  if(d<=A.weapon.range && ap>=A.weapon.ap && g.board.los(m.wx,m.wy,tg.h.wx,tg.h.wy)){ g.resolveAttack(g.myId(),'e:'+tg.e.id,null); return 'attack'; }
  const me=g.board.actors.get(g.myId()); if(ap>0 && !me.moving && d>1){ const before=ap; g.moveTo(tg.h); return before===g.apOf(g.myId()) && !me.moving ? (g.endTurn(),'stuck') : 'move'; }
  if(me.moving) return 'moving'; g.endTurn(); return 'end'; }"""
async def goto_exit(pg, to, wait=40000):
    """como un jugador: clic en la puerta (camina y la abre), luego clic en la salida"""
    t = time.time()
    while time.time() - t < wait / 1000:
        st = await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board; if (b.data.id==='{to}' && !g.loading) return 'here'; if (g.loading) return 'loading';
          const ex=b.data.exits.find(e=>e.to==='{to}'); if(!ex) return 'noexit'; const me=b.actors.get(g.myId()); if (me.moving) return 'moving';
          if (g.combat() && g.combat().map===b.data.id && !g.myTurn()) return 'combat';
          if (b.data.doors[ex.door] && !b.doorOpen[ex.door]) {{ if (g.world.sealed?.[b.data.id]?.[ex.door]) {{ g.useDoor(ex.door); const k=document.querySelector('#panels .y'); k && k.click(); return 'sealed'; }} g.useDoor(ex.door); return 'door'; }}
          const h=b.map.hexes.filter(x=>!x.b).sort((p,q)=>Math.hypot(p.wx-ex.at[0],p.wy-ex.at[1])-Math.hypot(q.wx-ex.at[0],q.wy-ex.at[1]))[0]; g.moveTo(h); return 'walk'; }}""")
        if st == 'here': return True
        if st == 'noexit': return False
        await pg.wait_for_timeout(800)
    return False
async def click_actor(pg, aid, wait=6000):
    for _ in range(20):
        if await pg.evaluate(f"() => !!window.nox.board.actors.get('{aid}')"): break
        await pg.wait_for_timeout(500)
    else:
        note(f'{aid} no aparece en {await pg.evaluate("() => window.nox.board.data.id")}'); return
    x, y = await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board; const a=b.actors.get('{aid}'); b.follow=false; b.centerOn(a.view.x,a.view.y,false);
      const r=document.querySelector('#game canvas').getBoundingClientRect(); const s=r.width/640; return [r.left+(a.view.x-b.camX)*s, r.top+(a.view.y-20-b.camY)*s]; }}""")
    await pg.mouse.move(x, y); await pg.wait_for_timeout(120); await pg.mouse.click(x, y); await pg.wait_for_timeout(wait)
async def click_terminal(pg, tid, wait=8000):
    if not await pg.evaluate(f"() => !!(window.nox.board.data.terminals||[]).find(t=>t.id==='{tid}')"):
        note(f'{tid}: no está en el mapa actual'); await diag(pg, tid); return
    x, y = await pg.evaluate(f"""() => {{ const g=window.nox,b=g.board; const t=b.data.terminals.find(t=>t.id==='{tid}'); const [px,py]=b.project((t.rect[0]+t.rect[2])/2,(t.rect[1]+t.rect[3])/2,0.8);
      b.follow=false; b.centerOn(px,py,false); const r=document.querySelector('#game canvas').getBoundingClientRect(); const s=r.width/640; return [r.left+(px-b.camX)*s, r.top+(py-b.camY)*s]; }}""")
    await pg.mouse.move(x, y); await pg.wait_for_timeout(120); await pg.mouse.click(x, y); await pg.wait_for_timeout(wait)
async def dialog_text(pg): return await pg.evaluate("() => document.getElementById('dialog')?.innerText || ''")
async def pick(pg, contains):
    return await pg.evaluate(f"""() => {{ const li=[...document.querySelectorAll('#dialog .dlg-opts li, #dialog [data-a]')].find(l=>l.innerText.includes({json.dumps(contains)})); if(!li) return false; li.click(); return true; }}""")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        ctx = await b.new_context(viewport={'width': 1300, 'height': 840}); errs = []
        z = await login(ctx, 'ZZ', False, errs); await reset_world(z)
        await z.evaluate("() => { for (const k of ['flags','npcs','talk','outcome','echoes','ship','challenge','combats','combatEnd','sealed','unlocked','marks']) window.nox.net.setWorld(k,null) }"); await z.close()
        mark('inicio')
        dm = await login(ctx, 'MAURICIO', True, errs)
        P = []
        for n in NAMES:
            t = time.time(); P.append(await login(ctx, n, False, errs)); lt = time.time() - t
            if lt > 8: note(f'login de {n} tardó {lt:.1f}s')
        uids = [await pg.evaluate("() => window.nox.net.uid") for pg in P]
        await P[0].screenshot(path=f'{SHOTS}/s00_primer_vistazo.png')
        mark('login')
        # ---------------- ESCENA 1: celdas
        await dm.evaluate("() => window.nox.net.setWorld('echoes', {uid: '%s', res: 1})" % uids[3])
        await dm.evaluate("() => window.nox.net.setWorld('talk', {npc:'varga', text:'Last ration. Eat it slow, it is the last one.', t: Date.now(), map:'blockc'})")
        await P[0].wait_for_timeout(800); check('VARGA' in await dialog_text(P[0]), 'Varga habla con retrato al empezar')
        await P[0].screenshot(path=f'{SHOTS}/s01_varga.png')
        for pg in P: await pg.evaluate("() => document.getElementById('dialog')?.remove()")
        # cada recluso revisa su catre (como sugiere el juego)
        for i, pg in enumerate(P):
            bunk = await pg.evaluate("() => { const g=window.nox, m=g.hexOf(g.myId()); const cs=g.board.data.containers.filter(c=>c.id.startsWith('bunk')); return cs.sort((a,b)=>Math.abs((a.rect[0]+a.rect[2])/2-m.wx)-Math.abs((b.rect[0]+b.rect[2])/2-m.wx))[0].id }")
            await click_container(pg, bunk, 5000)
            if await pg.evaluate("() => window.nox.inv.isOpen()"): await pg.click('#inv .take'); await pg.wait_for_timeout(300); await pg.keyboard.press('Escape')
            else: note(f'{NAMES[i]} no pudo abrir su catre')
            await pg.evaluate("() => { const g=window.nox; const w=[...g.save.inv.pockets,...g.save.inv.pack].find(i=>['shiv','pipe'].includes(i.id)); if (w) g.useItem(w); }")
        await dm.evaluate("() => window.nox.openAllCells()"); await dm.wait_for_timeout(800)
        # los reclusos salen al pasillo del bloque: alguien termina viendo a un guardia → combate
        for i, pg in enumerate(P):
            await pg.evaluate(f"() => {{ const g=window.nox; const m=g.hexOf(g.myId()); g.moveTo(g.board.map.nearestWorld(m.wx, 0.4+{i%2}*0.6)); }}")
        await dm.wait_for_timeout(5000)
        if not await dm.evaluate("() => !!window.nox.combat()"):
            note('salir de la celda no inició el combate solo: el DM tuvo que hacerlo'); await dm.evaluate("() => window.nox.startCombat('> The guards open fire!')")
        await dm.wait_for_timeout(800)
        await dm.evaluate("() => window.nox.net.setWorld('combats/'+window.nox.combat().map+'/ai', true)")   # el DM pulsa AUTO
        await P[0].screenshot(path=f'{SHOTS}/s02_combate_inicio.png')
        # el novato: alguien con buena labia lo convence
        await P[1].evaluate("() => { window.nox.save.sheet.skills.PERSUASION = (window.nox.save.sheet.skills.PERSUASION||0)+6; }")
        rounds = 0; t_combat = time.time(); waits = []
        for it in range(160):
            c = await dm.evaluate("() => { const c=window.nox.combat(); return c ? [c.round, window.nox.curId(c), c.map] : null }")
            if not c: break
            rounds = max(rounds, c[0])
            if c[1] == 'TEAM':
                if c[0] == 1 and it < 3: await P[1].evaluate("() => { const g=window.nox; if (!g.world.enemies.guard2?.surrendered) g.talkDown('e:guard2'); }")
                for pg in P:
                    for _ in range(3):
                        r = await pg.evaluate(ACT)
                        if r in ('wait', 'end', 'none', 'stuck'): break
                        await pg.wait_for_timeout(450)
                    await pg.evaluate("() => { const g=window.nox; if (g.myTurn() && !g.board.actors.get(g.myId()).moving) g.endTurn(); }")
                t = time.time()
                await dm.wait_for_timeout(600)
            else:
                t = time.time(); await dm.wait_for_timeout(900); waits.append(time.time() - t)
                if c[1].startswith('e:') and c[1] != 'e:drone1':
                    # IA del DM apagada: el DM hace NEXT TURN si no se mueve solo
                    if not await dm.evaluate("() => window.nox.combat()?.ai"): await dm.evaluate("() => { const g=window.nox; const c=g.combat(); if (c && g.curId(c)==='%s') g.dmTurn ? g.dmTurn() : g.endTurn(); }" % c[1])
        dt = time.time() - t_combat
        await P[0].screenshot(path=f'{SHOTS}/s03_combate_fin.png')
        alive = await dm.evaluate("() => Object.values(window.nox.world.enemies).filter(e=>e.map==='blockc'&&!e.dead&&!e.surrendered).length")
        print(f'   combate: {rounds} rondas, {dt:.0f}s reales, enemigos en pie {alive}')
        if rounds >= 7: note(f'el combate de celdas llegó a la ronda {rounds}: el bloqueo selló la puerta')
        mark('celdas')
        # ---------------- PRISIÓN: cada uno a un lugar
        for pg in P:
            await pg.evaluate("() => document.getElementById('dialog')?.remove()")
            ok = await goto_exit(pg, 'corridor', 30000)
            if not ok:
                note(f'{await pg.evaluate("() => window.nox.sheet.name")} no pudo salir del bloque C a pie'); await pg.evaluate("() => window.nox.enterMap('corridor')")
                await pg.wait_for_function("() => window.nox.board.data.id==='corridor' && !window.nox.loading")
        await P[0].screenshot(path=f'{SHOTS}/s04_pasillo.png')
        mark('pasillo')
        # P0 → enfermería: doctora (curar + venir)
        if not await goto_exit(P[0], 'infirmary'): await P[0].evaluate("() => window.nox.enterMap('infirmary')"); await P[0].wait_for_function("() => window.nox.board.data.id==='infirmary' && !window.nox.loading")
        await P[0].evaluate("() => { window.nox.save.sheet.skills.MEDICINE = 8; }")
        await click_actor(P[0], 'n:doctora', 9000)
        d = await dialog_text(P[0]); check('ELENA' in d, 'OKAFOR habla con la doctora con un clic')
        if 'ELENA' not in d: await diag(P[0], 'doctora')
        await pick(P[0], 'patching'); await P[0].wait_for_timeout(500); await pick(P[0], 'Thanks'); await P[0].wait_for_timeout(300)
        await pick(P[0], 'Come with us'); await P[0].wait_for_timeout(300); await pick(P[0], 'Let me look'); await P[0].wait_for_timeout(600)
        await P[0].screenshot(path=f'{SHOTS}/s05_doctora.png'); await pick(P[0], 'Move'); await pick(P[0], 'Leave')
        await P[0].evaluate("() => document.getElementById('dialog')?.remove()")
        # el jugador de los Ecos (MORROW) habla con 0001
        if not await goto_exit(P[3], 'infirmary'): await P[3].evaluate("() => window.nox.enterMap('infirmary')"); await P[3].wait_for_function("() => window.nox.board.data.id==='infirmary' && !window.nox.loading")
        await click_actor(P[3], 'n:aislado', 9000)
        d = await dialog_text(P[3]); check('You hear them too' in d, 'el jugador de los Ecos ve su opción secreta con 0001')
        if 'You hear' not in d: await diag(P[3], '0001')
        await pick(P[3], 'You hear them too'); await P[3].wait_for_timeout(400); await P[3].screenshot(path=f'{SHOTS}/s06_0001.png')
        await P[3].evaluate("() => document.getElementById('dialog')?.remove()")
        # P1 → comedor: cocinero, despensa
        if not await goto_exit(P[1], 'mess'): await P[1].evaluate("() => window.nox.enterMap('mess')"); await P[1].wait_for_function("() => window.nox.board.data.id==='mess' && !window.nox.loading")
        await click_actor(P[1], 'n:cocinero', 9000)
        await pick(P[1], 'Which guards'); await P[1].wait_for_timeout(300); await pick(P[1], 'Good to know'); await pick(P[1], 'food'); await P[1].wait_for_timeout(300)
        await pick(P[1], 'Name your price'); await pick(P[1], 'Deal'); await P[1].wait_for_timeout(300); await pick(P[1], 'Go')
        check(await P[1].evaluate("() => [...window.nox.save.inv.pockets, ...window.nox.save.inv.pack].some(i=>i.id==='key_pantry')"), 'VEGA consigue la llave de la despensa')
        await P[1].evaluate("() => { const g=window.nox; g.useDoor('pantry'); }"); await P[1].wait_for_timeout(5000)
        await click_container(P[1], 'mess_pantry', 7000)
        if await P[1].evaluate("() => window.nox.inv.isOpen()"):
            await P[1].click('#inv .take'); await P[1].wait_for_timeout(600); await P[1].keyboard.press('Escape')
        else: note('no se pudo abrir la despensa tras abrir la puerta')
        # P2 → fusibles + control
        await P[2].evaluate("() => { window.nox.save.sheet.skills.ENGINEERING = 6; window.nox.save.sheet.skills.PERSUASION = 6; window.nox.save.sheet.skills.HACKING = 6; }")
        await click_terminal(P[2], 'fusebox', 22000)
        if not await dm.evaluate("() => !!window.nox.world.unlocked?.corridor?.control"):
            note('la caja de fusibles no se resolvió al primer clic (caminata larga o tirada fallida)'); await click_terminal(P[2], 'fusebox', 14000)
        await diag(P[2], 'fusibles')
        if not await goto_exit(P[2], 'control'): await diag(P[2], 'a control'); await P[2].evaluate("() => window.nox.enterMap('control')"); await P[2].wait_for_function("() => window.nox.board.data.id==='control' && !window.nox.loading")
        await P[2].wait_for_timeout(1500)
        if await dm.evaluate("() => !!window.nox.combat()"):
            note('entrar a control inicia combate con el guardia: el técnico no alcanza a hablar antes')
            for it in range(60):
                c = await dm.evaluate("() => { const c=window.nox.combat(); return c ? window.nox.curId(c) : null }")
                if not c: break
                if c == 'TEAM':
                    for _ in range(4):
                        r = await P[2].evaluate(ACT)
                        if r in ('wait', 'end', 'none', 'stuck'): break
                        await P[2].wait_for_timeout(450)
                    await P[2].evaluate("() => { const g=window.nox; if (g.myTurn() && !g.board.actors.get(g.myId()).moving) g.endTurn(); }")
                await dm.wait_for_timeout(900)
        await click_actor(P[2], 'n:tecnico', 9000)
        await pick(P[2], 'Help us'); await P[2].wait_for_timeout(500)
        await P[2].screenshot(path=f'{SHOTS}/s07_tecnico.png')
        await pick(P[2], 'Open the isolation'); await P[2].wait_for_timeout(300); await pick(P[2], 'Leave')
        await P[2].evaluate("() => document.getElementById('dialog')?.remove()")
        await diag(P[2], 'antes de la consola')
        if await P[2].evaluate("() => window.nox.board.data.id") != 'control': note('IKEDA no quedó en la sala de control')
        else: await click_terminal(P[2], 'lockdown', 6000)
        if not await pick(P[2], 'Open wing B'): await pick(P[2], 'Break the login'); await P[2].wait_for_timeout(400); await pick(P[2], 'Open wing B')
        await P[2].wait_for_timeout(400); await P[2].screenshot(path=f'{SHOTS}/s08_consola.png'); await P[2].evaluate("() => document.getElementById('dialog')?.remove()")
        # P4 → patio: sombra del muro
        if not await goto_exit(P[4], 'yard'): await diag(P[4], 'al patio')
        await P[4].evaluate("() => { window.nox.save.sheet.skills.STEALTH = 6; }")
        hp0 = await P[4].evaluate("() => window.nox.save.body.hp")
        await click_terminal(P[4], 'shadow', 9000)
        await P[4].screenshot(path=f'{SHOTS}/s09_patio.png')
        hp1 = await P[4].evaluate("() => window.nox.save.body.hp")
        print(f'   patio: vida {hp0}→{hp1}, combate={await dm.evaluate("() => !!window.nox.combat()")}')
        mark('prision')
        # ---------------- HANGAR
        for pg in P:
            await pg.evaluate("() => document.getElementById('dialog')?.remove()")
            if await pg.evaluate("() => window.nox.board.data.id") != 'hangar':
                await pg.evaluate("() => window.nox.enterMap('hangar')"); await pg.wait_for_function("() => window.nox.board.data.id==='hangar' && !window.nox.loading")
        await dm.evaluate("() => window.nox.enterMap('hangar')"); await dm.wait_for_function("() => window.nox.board.data.id==='hangar' && !window.nox.loading")
        await P[0].evaluate("() => window.nox.ship.boardClicked()"); await P[0].wait_for_timeout(600)
        await P[0].screenshot(path=f'{SHOTS}/s10_hangar.png')
        for cg in ['fuel', 'ammo']: await P[1].click(f'#challenge [data-cg="{cg}"]'); await P[1].wait_for_timeout(200)
        order = [('suits', 4, False), ('hatch', 2, True), ('reactor', 0, False), ('clamps', 3, False), ('hatch', 1, False), ('reactor', 4, True), ('clamps', 0, True)]
        for t_id, who, careful in order:
            if await P[0].evaluate("() => window.nox.world.challenge?.done"): break
            if await P[0].evaluate(f"() => !!window.nox.world.challenge.tasks?.['{t_id}']"): continue
            sel = f'#challenge [data-t="{t_id}"]' + ('[data-c]' if careful else ':not([data-c])')
            await P[who].wait_for_timeout(300)
            if await P[0].evaluate("() => window.nox.world.challenge?.done"): break
            try: await P[who].click(sel, timeout=4000)
            except Exception: note(f'el panel del hangar no estaba abierto para {NAMES[who]} (hay que hacer clic en la nave primero)'); await P[who].evaluate("() => window.nox.ship.boardClicked()"); await P[who].wait_for_timeout(500); await P[who].click(sel)
            await P[who].wait_for_timeout(400)
        ch = await dm.evaluate("() => window.nox.world.challenge")
        print(f"   hangar: {ch['succ']} éxitos, {ch['fail']} fallos, cuidado {ch.get('careful',0)}, carga {ch.get('cargo')}")
        for pg in P:
            await pg.evaluate("() => window.nox.ship.embark()")
        for pg in P: await pg.wait_for_function("() => window.nox.board.data.id==='mlr7' && !window.nox.loading", timeout=40000)
        await P[0].screenshot(path=f'{SHOTS}/s11_interior.png')
        sts = ['eng', 'comms', 'helm', 'gun', 'nav']
        for pg, st in zip(P, sts):
            await click_terminal(pg, 'st_' + st, 12000)
            if await pg.evaluate(f"() => window.nox.world.ship.stations?.['{st}'] !== window.nox.net.uid"):
                note(f'{st}: el clic en la consola no tomó la estación (lejos o tapado)'); await pg.evaluate(f"() => window.nox.ship.stationTerminal('{st}')")
        mark('hangar')
        # ---------------- PERSECUCIÓN
        await dm.evaluate("() => window.nox.ship.toggleBridge(true)"); await dm.wait_for_timeout(300)
        await dm.click('#bridge .start'); await P[0].wait_for_timeout(5200)
        await P[0].screenshot(path=f'{SHOTS}/s12_puente.png')
        t_chase = time.time(); r0 = 0
        for it in range(40):
            s = await dm.evaluate("() => { const s=window.nox.world.ship; return [s.phase, s.round, s.charges, s.broken||{}, s.mlr.hull] }")
            if s[0] != 'chase': break
            for pg, st in zip(P, sts):
                if st == 'helm': await pg.evaluate("() => window.nox.ship.pickRoute(['debris','rad','void'][Math.floor(Math.random()*3)])")
                rr = {'eng': 'split', 'comms': 'jam'}.get(st, st)
                if st == 'eng' and any(s[3].values()): rr = 'fix-' + [k for k, v in s[3].items() if v][0]
                if st == 'comms' and s[1] % 2 == 1: rr = 'spoof'
                await pg.evaluate(f"() => window.nox.ship.rollInstead('{rr}')")
            await dm.wait_for_timeout(1200)
        s = await dm.evaluate("() => window.nox.world.ship")
        print(f"   persecución: {s['round']} rondas, casco {s['mlr']['hull']}/{s['mlr']['max']}, fragata {s['foe']['hull']}, cargas {s['charges']}, {time.time()-t_chase:.0f}s")
        await P[0].screenshot(path=f'{SHOTS}/s13_salto.png')
        mark('persecucion')
        # ---------------- SALTO
        await P[0].evaluate("() => { window.nox.ship.togglePurge('weapon'); }"); await P[1].evaluate("() => { window.nox.ship.togglePurge('cryo2'); }")
        await P[4].click('#bridge .ds[data-ds="signal"]'); await P[4].wait_for_timeout(300)
        await P[4].click('#bridge .plot'); await P[4].wait_for_timeout(7000)
        await P[2].screenshot(path=f'{SHOTS}/s14_criosueno.png')
        oc = await dm.evaluate("() => window.nox.world.outcome")
        check(oc and oc['dest'] == 'UNKNOWN SIGNAL', f'el salto queda guardado: {oc and oc["state"]}, a bordo {oc and oc.get("passengers")}')
        mark('salto')
        print('TIEMPOS', json.dumps(times)); print('NOTAS', json.dumps(notes, ensure_ascii=False))
        e = [x for x in errs if '404' not in x]; print('ERRS', len(e), e[:8])
        await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
