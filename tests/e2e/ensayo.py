# Ensayo completo de la sesión 0: DM + 5 reclusos, de las celdas al criosueño
import os, sys, json; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m, flush=True)
    if not c: fails.append(m)
NAMES=['OKAFOR','VEGA','IKEDA','MORROW','SAAVEDRA']
ACT="""() => { const g=window.nox; if(!g.myTurn()) return 'wait'; const c=g.combat(); const ap=g.apOf(g.myId()); const m=g.hexOf(g.myId());
  const hd=(a,b)=>(Math.abs(a.q-b.q)+Math.abs(a.r-b.r)+Math.abs(a.q+a.r-b.q-b.r))/2;
  const tg=Object.values(g.world.enemies).filter(e=>!e.dead&&!e.surrendered&&e.map===g.board.data.id).map(e=>({e,h:g.board.map.get(e.q,e.r)})).sort((x,y)=>hd(m,x.h)-hd(m,y.h))[0];
  if(!tg){ g.endTurn(); return 'none'; } const A=g.entity(g.myId()); const d=hd(m,tg.h);
  if(d<=A.weapon.range && ap>=A.weapon.ap && g.board.los(m.wx,m.wy,tg.h.wx,tg.h.wy)){ g.resolveAttack(g.myId(),'e:'+tg.e.id,null); return 'attack'; }
  const me=g.board.actors.get(g.myId()); if(ap>0 && !me.moving && d>1){ const before=ap; g.moveTo(tg.h); return before===g.apOf(g.myId()) && !me.moving ? (g.endTurn(),'stuck') : 'move'; }
  if(me.moving) return 'moving'; g.endTurn(); return 'end'; }"""
async def same_world(pages, path, label):
    vals=[json.dumps(await pg.evaluate(f"() => {{ const w=window.nox.world; return {path} }}"), sort_keys=True) for pg in pages]
    check(len(set(vals))==1, f'{label}: todos ven lo mismo' + ('' if len(set(vals))==1 else f' → {[v[:80] for v in vals]}'))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs); await reset_world(dm)
        await dm.evaluate("() => window.nox.enterMap('blockc')"); await dm.wait_for_timeout(1500)
        P=[await login(ctx,n,False,errs) for n in NAMES]; ALL=[dm]+P
        uids=[await pg.evaluate("() => window.nox.net.uid") for pg in P]
        await dm.wait_for_timeout(2500)
        check(await dm.evaluate("() => Object.values(window.nox.players).filter(p=>!p.dm).length")==5, 'el DM ve a los 5 reclusos conectados')
        # --- escena 1: celdas y combate
        await dm.evaluate("() => window.nox.openAllCells()"); await dm.wait_for_timeout(800)
        for i,pg in enumerate(P):
            st=await pg.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.wx] }")
            await pg.evaluate(f"() => {{ const g=window.nox; const h=g.board.map.nearestWorld({st[0]}, 0.4+{i%2}*0.6); g.moveTo(h); }}")
        await dm.wait_for_timeout(6000)
        pos_ok=True
        for pg,u in zip(P,uids):
            mine=await pg.evaluate("() => { const m=window.nox.hexOf(window.nox.myId()); return [m.q,m.r] }")
            seen=await dm.evaluate(f"() => {{ const p=window.nox.players['{u}']; return [p.q,p.r] }}")
            pos_ok&= mine==seen
        check(pos_ok, 'las posiciones de los 5 coinciden en la pantalla del DM')
        occ=await dm.evaluate("() => { const g=window.nox; const k=Object.values(g.players).filter(p=>!p.dm).map(p=>p.q+','+p.r); return k.length-new Set(k).size }")
        check(occ==0, 'nadie quedó encima de otro')
        await dm.evaluate("() => { window.nox.startCombat('Loyalists!'); window.nox.net.setWorld('combats/'+window.nox.combat().map+'/ai', true); }"); await dm.wait_for_timeout(500)
        order=await dm.evaluate("() => window.nox.combat().order")
        check(len([o for o in order if o.startswith('p:')])==5, f'los 5 reclusos están en el orden ({len(order)} en total)')
        rounds=0; brann=False
        for it in range(400):
            c=await dm.evaluate("() => { const c=window.nox.combat(); return c ? [c.round, window.nox.curId(c)] : null }")
            if not c: break
            rounds=c[0]; brann|= c[1]=='e:brann'
            if c[1]=='TEAM':
                for pg in P: await pg.evaluate(ACT)
            await dm.wait_for_timeout(350)
        check(await dm.evaluate("() => !window.nox.combat()"), f'el combate termina (ronda {rounds}{", Brann actuó" if brann else ""})')
        dead=[await pg.evaluate("() => window.nox.save.body.dead") for pg in P]
        print(f'   muertos: {sum(dead)} de 5 · vida: {[await pg.evaluate("() => window.nox.save.body.hp") for pg in P]}')
        await same_world(ALL, "Object.fromEntries(Object.entries(w.enemies).map(([k,e])=>[k,[e.hp,e.dead]]))", 'vida de los enemigos')
        # revivir a los caídos para seguir el ensayo
        for pg,u,d in zip(P,uids,dead):
            if d: await dm.evaluate(f"() => window.nox.dmSend('{u}', {{kind:'revive'}})")
        await dm.wait_for_timeout(800)
        alive=[not await pg.evaluate("() => window.nox.save.body.dead") for pg in P]
        check(all(alive), 'el DM revive a los caídos')
        # --- saqueo y trueque
        await P[0].evaluate("() => { const g=window.nox; g.openContainer('blockc_supply','SUPPLY CRATE',[['medkit'],['stim']]); }"); await P[0].wait_for_timeout(300)
        await P[0].click('#inv .take'); await P[0].keyboard.press('Escape'); await dm.wait_for_timeout(400)
        n1=await P[1].evaluate("() => (window.nox.world.containers.blockc_supply?.items||[]).length")
        check(n1==0, 'VEGA ve la caja vacía después de que OKAFOR la saquea')
        # --- sala de guardias y hangar (todos)
        for pg in ALL: await pg.evaluate("() => window.nox.enterMap('hangar')")
        await dm.wait_for_timeout(3000)
        await dm.evaluate("() => window.nox.ship.challengeReset(true)"); await dm.wait_for_timeout(300)
        for k in range(12):
            if await dm.evaluate("() => window.nox.world.challenge.done"): break
            pg=P[k%5]; t=['hatch','reactor','clamps','suits'][k%4]
            await pg.evaluate(f"() => {{ const c=window.nox.world.challenge; if(!c.tasks?.['{t}']) window.nox.ship['attempt']('{t}'); }}"); await pg.wait_for_timeout(250)
        ch=await dm.evaluate("() => window.nox.world.challenge")
        check(ch['done'], f"desafío del hangar terminado ({ch['succ']} éxitos, {ch['fail']} fallos)")
        for pg in P: await pg.evaluate("() => window.nox.ship.embark()")
        await dm.wait_for_timeout(600)
        sts=['eng','comms','helm','gun','nav']
        for pg,st in zip(P,sts): await pg.evaluate(f"() => window.nox.net.setWorld('ship/stations/{st}', window.nox.net.uid)")
        await dm.evaluate("() => { window.nox.ship.toggleBridge(true); window.nox.ship.startChase(); }"); await dm.wait_for_timeout(500)
        # --- persecución: todas las estaciones planean a la vez; al estar todas listas se resuelve sola
        for it in range(60):
            s=await dm.evaluate("() => { const s=window.nox.world.ship; return [s.phase, s.round, s.charges, s.broken||{}] }")
            if s[0]!='chase': break
            for pg,st in zip(P,sts):
                if st=='helm': await pg.evaluate("() => window.nox.ship.pickRoute('rad')")
                r={'eng':'split','comms':'jam'}.get(st,st)
                if st=='eng' and s[3]: r='fix-'+[k for k,v in s[3].items() if v][0]
                await pg.evaluate(f"() => window.nox.ship.rollInstead('{r}')")
            await dm.wait_for_timeout(900)
        s=await dm.evaluate("() => window.nox.world.ship")
        print(f"   persecución: {s['round']} rondas · MLR-7 casco {s['mlr']['hull']}/30 escudos {s['mlr']['shields']} · fragata {s['foe']['hull']}/40 · cargas {s['charges']}")
        check(s['phase']=='jump', 'la persecución termina con el salto cargado')
        await same_world(ALL, "w.ship", 'estado de la nave')
        nav=P[4]
        await P[0].evaluate("() => { window.nox.ship.togglePurge('food'); window.nox.ship.togglePurge('cryo2'); }")
        await nav.evaluate("() => window.nox.net.setWorld('ship/jump', {dest:'proxima'})"); await dm.wait_for_timeout(300)
        await nav.evaluate("() => window.nox.ship.plotJump()"); await dm.wait_for_timeout(7500)
        oc=await dm.evaluate("() => window.nox.world.outcome")
        check(oc and oc['dest']=='PROXIMA CENTAURI' and len(oc['purge'])==2, f'el resultado del salto queda guardado para la sesión 1: {oc and oc["state"]}')
        cr=[('CRYOSLEEP' in await pg.evaluate("() => document.getElementById('jumpfx').innerText")) for pg in ALL]
        check(all(cr), f'los 6 terminan en criosueño {cr}')
        errs2=[e for e in errs if '404' not in e]
        check(not errs2, f'sin errores en la consola ({errs2[:3]})')
        await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
