# NOX PERPETUA

Juego web táctico (estilo Fallout 2) para la campaña híbrida NOX PERPETUA.

**Jugar:** https://mausanchez9.github.io/dnd-exp-hybrid-campaign/
En línea con Firebase (proyecto `nox-perpetua`). Modo local para probar sin servidor: agrega `?local` a la dirección (código `NOX`, contraseña de DM `dm`).

- `REVIEW.md` — qué hay en las fases 1 a 3, cómo probarlo y qué falta.
- `src/` — juego (TypeScript + PixiJS): `game.ts` núcleo y combate, `board.ts` tablero y niebla, `inventory.ts`, `panels.ts`, `hudui.ts`, `net.ts` (local / Firebase), `data.ts` objetos y enemigos.
- `public/maps/` — mapas renderizados (fondo + objetos recortados + hexes). Se generan con el pipeline de Blender que vive en la carpeta de la campaña.
- `database.rules.json` — reglas de Firebase (pegar en Realtime Database → Reglas).

## Firebase (conectado el 30 nov)
1. Crear proyecto en console.firebase.google.com, activar Auth anónima y Realtime Database.
2. Pegar `database.rules.json` en Reglas.
3. Crear `secrets/campaignCode` y `secrets/dmPassword` a mano.
4. Pegar la configuración web en `src/config.ts`.

## Controles del DM
- Lista **UNITS** a la derecha (U la esconde): cada enemigo con su clave (G1, G2, D1, BRANN), vida, arma y estado.
- **Clic izquierdo** en un enemigo, en la lista o **TAB**: seleccionar (pulso ámbar).
- **Clic derecho**: en el piso mueve a la unidad seleccionada; sobre un recluso, ataca. Fuera de combate se mueve libre.
- En combate, al llegar el turno de un enemigo queda seleccionado solo. **ESPACIO** termina su turno.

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
