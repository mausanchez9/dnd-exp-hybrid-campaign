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

## Desarrollo
```
npm install
npm run dev
```
Cada push a `main` se publica solo en GitHub Pages.
