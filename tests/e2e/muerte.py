import os, sys; sys.path.insert(0, os.path.dirname(__file__))
import asyncio
from playwright.async_api import async_playwright
from helpers import *
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        a=await login(ctx,'TESTER',False,errs)
        # matar a guard1 con un golpe directo de applyHit (sin azar) y ver la animación
        await a.evaluate("() => { const g=window.nox; g.net.setWorld('fx',{t:Date.now(),from:[0,0],to:[g.world.enemies.guard1.q,g.world.enemies.guard1.r],kind:'shot',map:'blockc',hit:true,attacker:g.myId(),target:'e:guard1'}); g.applyHit('e:guard1',{dmg:99,zone:'torso',bleed:0,stun:false,from:'x',t:Date.now()}); }")
        for t in (100,400,1500,3000):
            await a.wait_for_timeout(t if t==100 else t-prev)
            prev=t
            print(t, await a.evaluate("() => { const a=window.nox.board.actors.get('e:guard1'); return [a.anim, window.nox.world.enemies.guard1.dead] }"))
        await b.close()
prev=100
asyncio.run(main())
