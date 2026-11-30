import os, sys; sys.path.insert(0, os.path.dirname(__file__))
import asyncio
from playwright.async_api import async_playwright
from helpers import *
async def main():
    global BAD

    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        a=await login(ctx,'IKEDA',False,errs); 
        # dar una pistola, una mochila y munición para probar el arrastre
        await a.evaluate("""async () => { const g=window.nox; const D=await import('/src/data.ts').catch(()=>null); }""")
        await a.evaluate("""() => { const g=window.nox; const mk=(id,x,y,extra={})=>({uid:Math.random().toString(36).slice(2),id,x,y,rot:false,...extra});
          g.save.inv.pockets=[mk('pistol',0,0,{ammo:6}), mk('ammo9',2,0,{qty:12}), mk('stim',3,0,{uses:1})]; g.persist(); g.toggleInv(); }""")
        await a.wait_for_timeout(500)
        await a.screenshot(path=f'{SHOTS}/20_inv_before.png')
        before=await a.inner_text('#inv .stats'); print('BEFORE', before.replace('\n',' | '))
        # arrastrar la pistola a PRIMARY
        src=await a.locator('#inv .grid[data-kind=pockets] .item').first.bounding_box()
        dst=await a.locator('#inv .slot[data-slot=primary]').bounding_box()
        await a.mouse.move(src['x']+8,src['y']+8); await a.mouse.down(); await a.mouse.move(dst['x']+20,dst['y']+15,steps=8); await a.mouse.up(); await a.wait_for_timeout(300)
        # arrastrar el stim a QUICK 1 rotándolo con R
        src=await a.locator('#inv .grid[data-kind=pockets] .item').nth(1).bounding_box()
        dst=await a.locator('#inv .slot[data-slot=q1]').bounding_box()
        await a.mouse.move(src['x']+5,src['y']+5); await a.mouse.down(); await a.mouse.move(dst['x']+10,dst['y']+10,steps=8); await a.mouse.up(); await a.wait_for_timeout(300)
        after=await a.inner_text('#inv .stats'); print('AFTER', after.replace('\n',' | '))
        await a.screenshot(path=f'{SHOTS}/21_inv_after.png')
        print(await a.evaluate("() => JSON.stringify(Object.fromEntries(Object.entries(window.nox.save.inv.slots).map(([k,v])=>[k,v.id])))"))
        print('ERRS', errs[:10]); await b.close()
asyncio.run(main())
