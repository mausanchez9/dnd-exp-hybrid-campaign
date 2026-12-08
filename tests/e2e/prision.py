"""la prisión nueva: pasillo central, enfermería con NPCs y diálogo, caja de fusibles, consola de seguridad, patio con calor"""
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
        z=await login(ctx,'ZZ',False,errs); await reset_world(z); await z.evaluate("() => { for (const k of ['flags','npcs','talk']) window.nox.net.setWorld(k,null) }"); await z.close()
        dm=await login(ctx,'MAURICIO',True,errs); a=await login(ctx,'OKAFOR',False,errs)
        ex=await a.evaluate("() => window.nox.board.data.exits.map(e=>e.to)")
        check(ex==['corridor'], f'el bloque C sale al pasillo central ({ex})')
        await goto(a,'corridor'); await a.screenshot(path=f'{SHOTS}/90_pasillo.png')
        ex=sorted(await a.evaluate("() => window.nox.board.data.exits.map(e=>e.to)"))
        check(ex==sorted(['blockc','guard','infirmary','mess','control','yard']), f'el pasillo conecta 6 lugares ({ex})')
        # caja de fusibles: ingeniería abre la sala de control
        await a.evaluate("() => { window.nox.save.sheet.skills.ENGINEERING = 30; }")
        await a.evaluate("() => { const g=window.nox; const t=g.board.data.terminals[0]; const h=g.board.map.hexes.filter(x=>!x.b).sort((p,q)=>Math.hypot(p.wx-(t.rect[0]+t.rect[2])/2,p.wy-t.rect[1]+0.8)-Math.hypot(q.wx-(t.rect[0]+t.rect[2])/2,q.wy-t.rect[1]+0.8))[0]; g.hover=h; g.click(); }")
        for _ in range(30):
            if await dm.evaluate("() => !!window.nox.world.unlocked?.corridor?.control"): break
            await a.wait_for_timeout(700)
        check(await dm.evaluate("() => !!window.nox.world.unlocked?.corridor?.control"), 'la caja de fusibles (ingeniería) abre la sala de control')
        # --- enfermería con NPCs
        await goto(a,'infirmary')
        acts=await a.evaluate("() => [...window.nox.board.actors.keys()].filter(k=>k.startsWith('n:'))")
        check(sorted(acts)==['n:aislado','n:doctora'], f'en la enfermería están la doctora y el preso aislado ({acts})')
        await a.evaluate("() => { const g=window.nox; g.save.body.hp = 5; g.persist(); }")
        await a.evaluate("() => { const g=window.nox, h=g.hexOf('n:doctora') || g.board.actors.get('n:doctora').hex; g.hover=h; g.click(); }"); await a.wait_for_timeout(4000)
        dlg=await a.evaluate("() => document.getElementById('dialog')?.innerText || ''")
        check('ELENA VOSS' in dlg, f'clic en la doctora abre el diálogo con su retrato: {dlg[:60]!r}')
        await a.screenshot(path=f'{SHOTS}/91_dialogo_doctora.png')
        await a.click('#dialog .dlg-opts li:first-child'); await a.wait_for_timeout(800)
        hp=await a.evaluate("() => window.nox.save.body.hp")
        check(hp>5, f'la doctora cura (vida 5→{hp})')
        await a.keyboard.press('Escape'); await a.evaluate("() => document.getElementById('dialog')?.remove()")
        # --- consola de seguridad
        await goto(a,'control')
        await dm.evaluate("() => { const e=window.nox.world.enemies.guard5; if (e) window.nox.net.setWorld('enemies/guard5', {...e, dead:true, hp:0}); window.nox.net.setWorld('combats', null); }"); await a.wait_for_timeout(500)
        await a.evaluate("() => { window.nox.save.sheet.skills.HACKING = 30; }")
        await a.evaluate("() => { const g=window.nox; const t=g.board.data.terminals.find(t=>t.id==='lockdown'); const h=g.board.map.hexes.filter(x=>!x.b).sort((p,q)=>Math.hypot(p.wx-(t.rect[0]+t.rect[2])/2,p.wy-t.rect[1]+0.8)-Math.hypot(q.wx-(t.rect[0]+t.rect[2])/2,q.wy-t.rect[1]+0.8))[0]; g.hover=h; g.click(); }")
        await a.wait_for_timeout(4000)
        await a.evaluate("() => { const li=[...document.querySelectorAll('#dialog [data-a]')].find(l=>l.dataset.a==='login'); li && li.click(); }"); await a.wait_for_timeout(600)
        txt=await a.evaluate("() => document.getElementById('dialog')?.innerText || ''")
        check('Open wing B' in txt, f'la consola abre tras hackear: {txt[:80]!r}')
        await a.evaluate("() => [...document.querySelectorAll('#dialog [data-a]')].find(l=>l.dataset.a==='wingb').click()"); await a.wait_for_timeout(400)
        check(await dm.evaluate("() => !!window.nox.world.flags?.wingb_open"), 'abrir el ala B desde la consola queda en el mundo')
        await a.screenshot(path=f'{SHOTS}/92_consola.png')
        await a.evaluate("() => document.getElementById('dialog')?.remove()")
        # --- patio: el sol quema
        await goto(a,'yard')
        hp0=await a.evaluate("() => window.nox.save.body.hp")
        await a.evaluate("() => { const g=window.nox; for (let i=0;i<6;i++) g.onMyStep(g.board.actors.get(g.myId()).hex); }")
        hp1=await a.evaluate("() => window.nox.save.body.hp")
        check(hp1<hp0 or await a.evaluate("() => !!window.nox.combat()"), f'el patio quema sin traje ({hp0}→{hp1})')
        await a.screenshot(path=f'{SHOTS}/93_patio.png')
        # --- el DM habla con retrato
        await goto(dm,'yard')
        await dm.evaluate("() => window.nox.net.setWorld('talk', {npc:'brann', text:'Sabía que eras tú.', t:Date.now(), map:'yard'})"); await a.wait_for_timeout(600)
        check('BRANN' in await a.evaluate("() => document.getElementById('dialog')?.innerText || ''"), 'el DM habla como Brann y el recluso ve su retrato')
        await a.screenshot(path=f'{SHOTS}/94_dm_retrato.png')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
