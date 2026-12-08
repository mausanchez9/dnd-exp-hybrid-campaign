"""Deja el mundo local limpio antes de una prueba."""
async def reset_world(pg):
    await pg.evaluate("""() => { const g=window.nox; for (const k of ['doors','containers','enemies']) g.net.setWorld(k,{});
      for (const k of ['combats','combatEnd','unlocked','spawned','dmg','trades','challenge','ship','dmcmd','whisper']) g.net.setWorld(k,null);
      localStorage.removeItem('nox-log'); }""")
