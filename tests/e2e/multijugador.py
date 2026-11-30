import os, sys; sys.path.insert(0, os.path.dirname(__file__))
import asyncio
from playwright.async_api import async_playwright
from helpers import *
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs); a=await login(ctx,'OKAFOR',False,errs); c=await login(ctx,'VEGA',False,errs)
        for pg in (a,c):
            st=await pg.evaluate("() => { const g=window.nox; const m=g.board.actors.get(g.myId()); return [m.hex.wx] }")
            cell=await dm.evaluate(f"""() => {{ const b=window.nox.board; let best=null,bd=1e9; for (const [id,d] of Object.entries(b.data.doors)) {{ if(!id.startsWith('c')) continue; const dd=Math.abs((d.rect[0]+d.rect[2])/2-({st[0]})); if(dd<bd){{bd=dd;best=id}} }} return best; }}""")
            await dm.evaluate(f"() => window.nox.setDoor('{cell}', true, '')")
        await a.wait_for_timeout(600)
        print('cells', await a.evaluate("() => window.nox.board.actors.get(window.nox.myId()).hex.wx"), await c.evaluate("() => window.nox.board.actors.get(window.nox.myId()).hex.wx"))
        va=await a.evaluate("() => window.nox.board.visible.size"); vc=await c.evaluate("() => window.nox.board.visible.size"); print('visible A/C', va, vc)
        await click_container(a, 'blockc_supply', 7000)
        if await a.evaluate('() => window.nox.inv.isOpen()'):
            await a.click('#inv .take'); await a.wait_for_timeout(300); await a.keyboard.press('Escape')
        await click_container(c, 'blockc_supply', 8000)
        print('C sees crate items:', await c.evaluate("() => (window.nox.world.containers.blockc_supply||{items:[]}).items.length"))
        # posiciones vistas por cada uno
        print('A sees C at', await a.evaluate("() => { const g=window.nox; const x=[...g.board.actors.values()].filter(a=>a.id!==g.myId()&&a.id.startsWith('p:')).map(a=>[a.hex.wx,a.hex.wy]); return x }"))
        print('C at', await c.evaluate("() => { const m=window.nox.board.actors.get(window.nox.myId()).hex; return [m.wx,m.wy] }"))
        await c.screenshot(path=f'{SHOTS}/30_vega.png'); await a.screenshot(path=f'{SHOTS}/31_okafor.png'); await dm.screenshot(path=f'{SHOTS}/32_dm.png')
        print('ERRS', errs[:8]); await b.close()
asyncio.run(main())
