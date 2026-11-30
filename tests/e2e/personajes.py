"""personajes de jugadores: al importar la ficha se elige su aspecto; captura de los tres juntos"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
def ficha(nombre, origen, ant):
    return f"""NOX PERPETUA · EXPEDIENTE DE RECLUSO
{nombre} — Recluso R-1
{origen} · {ant} · Ingeniero
Fuerza: 6
Agilidad: 6
Resistencia: 6
Intelecto: 6
Percepción: 4
Volunt: 4
Vida: 22
Defensa: 13
Iniciativa: 2
Carga: 25
Umbral mental: 12
"""
PCS=[('THEO FINCH','Terrestre','Traficante de IA','pc-theo','aicore'),('MIKEL OTXOA','Lunar','Denunciante','pc-mikel','chip'),('DR. O MÖBIUS','Terrestre','Médico caído','pc-mobius','medkit')]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs); await reset_world(dm); await dm.evaluate("() => window.nox.openAllCells && window.nox.openAllCells()")
        pages=[]
        for (n,o,a,look,item) in PCS:
            pg=await login(ctx,n.split()[-1],False,errs); pages.append(pg)
            await pg.click('#hotspots div[title="CHARACTER"]'); await pg.wait_for_timeout(300)
            await pg.click('#panels details summary'); await pg.fill('#panels .imp', ficha(n,o,a)); await pg.click('#panels .doimp'); await pg.wait_for_timeout(1500)
            got=await pg.evaluate("() => [window.nox.save.look, [...window.nox.save.inv.pockets].map(i=>i.id)]")
            check(got[0]==look, f'{n}: aspecto {got[0]}'); check(item in got[1], f'{n}: recibe {item}')
        await pages[0].wait_for_timeout(500); await pages[0].screenshot(path=f'{SHOTS}/83_char_pc.png')
        await pages[0].evaluate("() => document.querySelectorAll('#panels .hw').forEach(e=>e.remove())")
        # juntarlos en el pasillo para la foto
        for i,pg in enumerate(pages):
            await pg.evaluate(f"() => {{ const g=window.nox; const h=g.hexOf(g.myId()); g.walkTo && 0; }}")
        await pages[0].wait_for_timeout(1200); await pages[0].bring_to_front(); await pages[0].screenshot(path=f'{SHOTS}/84_pcs_en_juego.png')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
