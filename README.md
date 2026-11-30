# NOX PERPETUA

Juego web táctico (estilo Fallout 2) para la campaña híbrida NOX PERPETUA.

**Jugar:** https://mausanchez9.github.io/dnd-exp-hybrid-campaign/
Modo local (sin Firebase): código `NOX`, contraseña de DM `dm`. Varias pestañas del mismo navegador se ven entre sí.

- `REVIEW.md` — qué hay en las fases 1 a 3, cómo probarlo y qué falta.
- `src/` — juego (TypeScript + PixiJS): `game.ts` núcleo y combate, `board.ts` tablero y niebla, `inventory.ts`, `panels.ts`, `hudui.ts`, `net.ts` (local / Firebase), `data.ts` objetos y enemigos.
- `public/maps/` — mapas renderizados (fondo + objetos recortados + hexes). Se generan con el pipeline de Blender que vive en la carpeta de la campaña.
- `database.rules.json` — reglas de Firebase (pegar en Realtime Database → Reglas).

## Conectar Firebase (pendiente)
1. Crear proyecto en console.firebase.google.com, activar Auth anónima y Realtime Database.
2. Pegar `database.rules.json` en Reglas.
3. Crear `secrets/campaignCode` y `secrets/dmPassword` a mano.
4. Pegar la configuración web en `src/config.ts`.

## Controles del DM
- Lista **UNITS** a la derecha (U la esconde): cada enemigo con su clave (G1, G2, D1, BRANN), vida, arma y estado.
- **Clic izquierdo** en un enemigo, en la lista o **TAB**: seleccionar (pulso ámbar).
- **Clic derecho**: en el piso mueve a la unidad seleccionada; sobre un recluso, ataca. Fuera de combate se mueve libre.
- En combate, al llegar el turno de un enemigo queda seleccionado solo. **ESPACIO** termina su turno.

## Sesión 0 en el sitio
- **Trueque:** clic sobre otro recluso a 2 casillas o menos → pantalla BARTER. Cada quien elige qué ofrece, ambos marcan READY y el cambio se hace solo. No funciona en combate.
- **Herramientas del DM (MENU):** OPEN ALL CELLS; por recluso +5, FULL, REV (revivir) y MSG (mensaje privado). Quien llega con el combate empezado entra al final del orden.
- **Escena 2:** clic en la MLR-7 en el hangar → desafío con 4 tareas, 3 éxitos antes de 3 fallos; cada fallo es ventaja para la fragata. Al terminar, BOARD THE MLR-7.
- **Escenas 3 y 4:** puente con 5 estaciones (TAKE). El DM abre el puente desde MENU → MLR-7 BRIDGE y pulsa START CHASE. En su turno, cada estación abre su consola (`public/consoles/`) o tira sin consola; el resultado se aplica solo. Con 4 cargas, NAV traza el salto y todos a bordo ven la falla y el criosueño. SETTINGS: corrupción, segundos, destino, distancia, mensaje de los Ecos y glitch.

## Desarrollo
```
npm install
npm run dev
```
Cada push a `main` se publica solo en GitHub Pages.

## Pruebas
- `npm test` — colisiones: ninguna casilla caminable dentro de muros u obstáculos, nadie cruza muros, todo se alcanza desde cada celda.
- `tests/e2e/*.py` — pruebas de navegador con Playwright (`npm run build && npx vite preview --port 4173`, luego `python3 tests/e2e/auditoria.py`).
- `python3 tests/balance_sim.py` — simulación del primer combate (cuántas veces ganan y cuántas muere alguien).
