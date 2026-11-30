"""catálogo ampliado: íconos, GIVE del DM, objeto de antecedente al importar la ficha, puente con ventanales"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
FICHA = """NOX PERPETUA · EXPEDIENTE DE RECLUSO
DRA. OKAFOR — Recluso 4471-C
Terrestre · Médico caído · Ingeniero
Fuerza: 4
Agilidad: 5
Resistencia: 6
Intelecto: 8
Percepción: 5
Volunt: 4
Vida: 22
Defensa: 12
Iniciativa: 4
Carga: 25
Umbral mental: 10
"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs); await reset_world(dm)
        a=await login(ctx,'OKAFOR',False,errs)
        ua=await a.evaluate("() => window.nox.net.uid")
        # todos los íconos existen
        bad=await a.evaluate("""async () => { const ids = Object.values(window.nox.itemsCatalog()).map(d=>d.icon);
          const out=[]; for (const i of new Set(ids)) { const r = await fetch(`icons/${i}.png`); const t = r.headers.get('content-type')||''; if (!r.ok || !t.includes('image')) out.push(i); } return out; }""")
        check(bad==[], f'todos los íconos del catálogo cargan {bad}')
        n=await a.evaluate("() => Object.keys(window.nox.itemsCatalog()).length")
        check(n>=50, f'catálogo con {n} objetos')
        # importar ficha: recibe el objeto del antecedente una sola vez
        await a.click('#hotspots div[title="CHARACTER"]'); await a.wait_for_timeout(300)
        await a.click('#panels details summary'); await a.fill('#panels .imp', FICHA); await a.click('#panels .doimp'); await a.wait_for_timeout(500)
        med=await a.evaluate("() => { const g=window.nox; const all=[...g.save.inv.pockets, ...g.save.inv.pack]; const m=all.find(i=>i.id==='medkit'); return m ? m.uses : null }")
        check(med==3, f'el médico caído recibe su botiquín de 3 usos ({med})')
        await a.click('#hotspots div[title="CHARACTER"]'); await a.wait_for_timeout(300)
        await a.click('#panels details summary'); await a.fill('#panels .imp', FICHA); await a.click('#panels .doimp'); await a.wait_for_timeout(500)
        cnt=await a.evaluate("() => { const g=window.nox; return [...g.save.inv.pockets, ...g.save.inv.pack].filter(i=>i.id==='medkit').length }")
        check(cnt==1, f'reimportar no lo duplica ({cnt})')
        # GIVE del DM
        await dm.click('#hotspots div[title="MENU"]'); await dm.wait_for_timeout(300)
        await dm.click(f'#panels [data-p="{ua}"][data-k="give"]'); await dm.wait_for_timeout(300)
        await dm.screenshot(path=f'{SHOTS}/80_give_form.png')
        await dm.click('#panels .back'); await dm.wait_for_timeout(300); await dm.screenshot(path=f'{SHOTS}/79_dm_console.png')
        await dm.click(f'#panels [data-p="{ua}"][data-k="give"]'); await dm.wait_for_timeout(300)
        await dm.select_option('#panels .gi', 'laser'); await dm.click('#panels .send'); await a.wait_for_timeout(700)
        await dm.click('#hotspots div[title="MENU"]'); await dm.wait_for_timeout(300)
        await dm.click(f'#panels [data-p="{ua}"][data-k="give"]'); await dm.wait_for_timeout(300)
        await dm.select_option('#panels .gi', 'cell'); await dm.fill('#panels .gq', '10'); await dm.click('#panels .send'); await a.wait_for_timeout(700)
        full=await a.evaluate("() => window.nox.logs.slice(-3).map(l=>l.text||l).join(' | ')")
        check('No room' in str(full), f'sin espacio, avisa en el registro')
        await a.evaluate("() => { const g=window.nox; g.save.inv.pockets=g.save.inv.pockets.filter(i=>i.id!=='medkit'); g.persist(); }")
        await dm.click('#hotspots div[title="MENU"]'); await dm.wait_for_timeout(300)
        await dm.click(f'#panels [data-p="{ua}"][data-k="give"]'); await dm.wait_for_timeout(300)
        await dm.select_option('#panels .gi', 'cell'); await dm.fill('#panels .gq', '10'); await dm.click('#panels .send'); await a.wait_for_timeout(700)
        got=await a.evaluate("() => { const g=window.nox; const all=[...g.save.inv.pockets, ...g.save.inv.pack]; return [!!all.find(i=>i.id==='laser'), (all.find(i=>i.id==='cell')||{}).qty] }")
        check(got[0] and got[1]==10, f'GIVE entrega la pistola láser y 10 celdas {got}')
        # equipar y recargar el láser con celdas
        await a.evaluate("() => { const g=window.nox; const it=g.save.inv.pockets.find(i=>i.id==='laser'); it.ammo=0; g.useItem(it); g.reload(); }"); await a.wait_for_timeout(300)
        am=await a.evaluate("() => { const g=window.nox; return [g.save.inv.slots.primary?.id, g.save.inv.slots.primary?.ammo] }")
        check(am[0]=='laser' and am[1]==10, f'el láser se equipa y se recarga con celdas {am}')
        await a.keyboard.press('i'); await a.wait_for_timeout(500); await a.screenshot(path=f'{SHOTS}/81_inventario_objetos.png'); await a.keyboard.press('i')
        # puente con ventanales
        await dm.evaluate("() => document.querySelectorAll('#panels .hw').forEach(e=>e.remove())")
        await dm.evaluate("() => window.nox.ship.toggleBridge(true)"); await dm.wait_for_timeout(800)
        await dm.screenshot(path=f'{SHOTS}/82_puente_ventanales.png')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
