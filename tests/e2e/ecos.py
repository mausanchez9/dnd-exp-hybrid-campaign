"""los Ecos: el DM elige jugador, manda alertas camufladas y da resonancia; nadie más ve nada"""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from helpers import *
from _reset import reset_world
fails=[]
def check(c,m):
    print(('  ok  ' if c else '  FAIL ')+m)
    if not c: fails.append(m)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader'])
        ctx=await b.new_context(viewport={'width':1300,'height':840}); errs=[]
        dm=await login(ctx,'MAURICIO',True,errs); await reset_world(dm)
        a=await login(ctx,'OKAFOR',False,errs); c=await login(ctx,'VEGA',False,errs)
        ua=await a.evaluate("() => window.nox.net.uid")
        await dm.evaluate("() => window.nox.net.setWorld('echoes', null)")
        await dm.evaluate("() => { const g=window.nox; g.ui ? 0 : 0; }")
        await dm.keyboard.press('Escape')
        await dm.evaluate("() => document.querySelector('.hotspot.menu, [data-hs=menu]')?.click()")
        await dm.evaluate(f"() => window.nox.net.setWorld('echoes', {{uid:'{ua}', res:1}})"); await a.wait_for_timeout(500)
        check(await a.evaluate("() => !!document.getElementById('signal')"), 'el jugador elegido ve su lectura de señal')
        check(not await c.evaluate("() => !!document.getElementById('signal')"), 'los demás no ven nada')
        txt=await a.evaluate("() => document.getElementById('signal').innerText")
        check('ECHO' not in txt.upper() and 'RESON' not in txt.upper(), f'sin spoilers en su pantalla: {txt}')
        await dm.evaluate("() => window.nox.echoSend('Cryo pod 4 reports an occupant. Pod 4 does not exist.')"); await a.wait_for_timeout(600)
        check(await a.evaluate("() => !!document.querySelector('.sysalert')"), 'la alerta le llega disfrazada de error del sistema')
        check(not await c.evaluate("() => !!document.querySelector('.sysalert')"), 'a los demás no')
        await a.screenshot(path=f'{SHOTS}/87_alerta_ecos.png')
        await a.click('.sysalert'); await a.click('#signal [data-s="amplify"]'); await a.wait_for_timeout(400)
        w=await dm.evaluate("() => window.nox.world.echoes")
        check(w.get('boost') and (w.get('res') or 0)==0, f'gastar resonancia arma +3 ({w})')
        await a.evaluate("() => { window.nox.save.sheet.skills.SCIENCE = 0; window.nox.skillRoll('SCIENCE', 10, 'tests') }"); await a.wait_for_timeout(400)
        lg=await a.evaluate("() => window.nox.logs.slice(-1)[0].text")
        w=await dm.evaluate("() => window.nox.world.echoes")
        check(not w.get('boost'), f'el +3 se consume en la siguiente tirada: {lg}')
        print('ERRS', [e for e in errs if '404' not in e][:5]); await b.close(); print('FALLAS:', len(fails))
asyncio.run(main())
