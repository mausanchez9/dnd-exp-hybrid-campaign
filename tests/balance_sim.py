"""Simulación Monte Carlo del encuentro de la escena 1 (Bloque C) con las reglas del juego.

Reglas que reproduce (game.ts): d20 + ataque contra Defensa (+2 de cobertura a veces), 20 crítico x2, 1 pifia,
zona al azar (cabeza x1.5), sangrado 1 por turno si el daño llega a 1/3 de la vida o es crítico, aturdido pierde
el turno, AP por turno. Los reclusos empiezan a puño limpio (1d4, +1) y caminan hasta el enemigo.
Brann llega en la ronda 4 si el combate sigue. No usa botiquines: el resultado real es un poco más amable.

Los números de ENEMIGOS deben coincidir con ENEMIES en src/data.ts.
Uso: python3 tests/balance_sim.py
"""
import random
import statistics as st

R = random.Random(7)
ZONAS = ['head', 'torso', 'torso', 'torso', 'torso', 'larm', 'rarm', 'lleg', 'lleg', 'rleg']


def unidad(hp, df, atk, ap, dado, costo, alcance, aturde=None):
    return dict(hp=hp, df=df, atk=atk, ap=ap, dado=dado, costo=costo, alcance=alcance, aturde=aturde)


def tirar(n, caras, mas=0):
    return sum(R.randint(1, caras) for _ in range(n)) + mas


def atacar(a, t, cobertura):
    d = R.randint(1, 20)
    if not (d == 20 or (d != 1 and d + a['atk'] >= t['df'] + cobertura)):
        return d == 1                                   # pifia: pierde el resto del turno
    dmg = tirar(*a['dado']) * (2 if d == 20 else 1)
    if R.choice(ZONAS) == 'head':
        dmg = int(dmg * 1.5)
    t['hp'] -= max(1, dmg)
    if d == 20 or dmg >= -(-t['maxhp'] // 3):
        t['sangra'] = 1
    if a['aturde'] and d >= a['aturde']:
        t['aturdido'] = True
    return False


def nueva(u, lado, dist):
    return dict(u, maxhp=u['hp'], sangra=0, aturdido=False, lado=lado, dist=dist)


def combate(cfg, n):
    P = [nueva(cfg['recluso'], 'p', R.randint(3, 7)) for _ in range(n)]
    E = [nueva(e, 'e', R.randint(3, 7)) for e in cfg['enemigos']]
    brann = False
    for ronda in range(1, 16):
        if ronda == 4 and not brann:
            E.append(nueva(cfg['brann'], 'e', 9)); brann = True
        orden = [x for x in P + E if x['hp'] > 0]; R.shuffle(orden)
        for u in orden:
            if u['hp'] <= 0:
                continue
            u['hp'] -= u['sangra']
            if u['hp'] <= 0 or u['aturdido']:
                u['aturdido'] = False; continue
            ap = u['ap']; paso = min(max(0, u['dist'] - u['alcance']), ap); ap -= paso; u['dist'] -= paso
            while ap >= u['costo'] and u['dist'] <= u['alcance']:
                rivales = [x for x in (E if u['lado'] == 'p' else P) if x['hp'] > 0]
                if not rivales:
                    break
                t = min(rivales, key=lambda x: x['hp']) if u['lado'] == 'p' else R.choice(rivales)
                ap -= u['costo']
                if atacar(u, t, 2 if u['alcance'] > 1 and R.random() < 0.3 else 0):
                    ap = 0
        if all(x['hp'] <= 0 for x in P) or all(x['hp'] <= 0 for x in E):
            break
    muertos = sum(1 for x in P if x['hp'] <= 0)
    gana = all(x['hp'] <= 0 for x in E) and muertos < n
    perdida = st.mean(min(x['maxhp'], x['maxhp'] - max(0, x['hp'])) for x in P)
    return gana, muertos, perdida


def resumen(cfg, n, veces=8000):
    r = [combate(cfg, n) for _ in range(veces)]
    return (f"ganan {100 * sum(g for g, _, _ in r) / veces:5.1f}%  ·  muere alguien {100 * sum(m > 0 for _, m, _ in r) / veces:5.1f}%"
            f"  ·  vida perdida prom {st.mean(p for _, _, p in r):4.1f}/20")


RECLUSO = unidad(20, 12, 1, 7, (1, 4), 3, 1)          # puños 1d4, ataque +2 de FUE −1 sin arma, 7 AP
ANTES = dict(recluso=unidad(20, 12, 1, 7, (1, 3), 3, 1),
             enemigos=[unidad(12, 12, 4, 7, (1, 8), 3, 8), unidad(12, 12, 4, 7, (1, 6), 3, 1, 18), unidad(8, 14, 4, 8, (1, 6), 3, 3, 18)],
             brann=unidad(20, 13, 5, 8, (1, 10), 4, 14))
AHORA = dict(recluso=RECLUSO,
             enemigos=[unidad(10, 11, 1, 5, (1, 6), 4, 8),           # guardia con pistola: un disparo por turno
                       unidad(10, 11, 1, 6, (1, 4), 3, 1, 19),       # guardia con bastón
                       unidad(6, 12, 1, 6, (1, 4), 3, 3, 20)],       # dron con táser
             brann=unidad(14, 12, 3, 6, (1, 6), 4, 14))

if __name__ == '__main__':
    for nombre, cfg in (('ANTES', ANTES), ('AHORA', AHORA)):
        print(nombre)
        for n in (3, 4, 5):
            print(f'  {n} reclusos: {resumen(cfg, n)}')
