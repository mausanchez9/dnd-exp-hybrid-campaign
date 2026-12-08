// Prueba de colisiones: ninguna casilla caminable dentro de muros/obstáculos, nadie cruza muros,
// y desde cada aparición se llega a cada salida y a cada contenedor.
import fs from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import { buildSync } from 'esbuild';
// compila src/hex.ts al vuelo para probar el mismo código que corre en el juego
const out = path.join(os.tmpdir(), 'nox-hex-test.mjs');
buildSync({ entryPoints: ['src/hex.ts'], format: 'esm', outfile: out, logLevel: 'warning' });
const { HexMap, segDist, WALL_MARGIN } = await import(out);
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('  FAIL', m); } };
const ALL = {};
const IDS = ['blockc', 'guard', 'hangar', 'corridor', 'infirmary', 'mess', 'control', 'yard', 'mlr7', 'mlr7d', 'erebus_town', 'er_dorm', 'er_cantina', 'er_foreman', 'er_clinic', 'erebus_mine', 'er_mine_in', 'er_depot', 'erebus_hill', 'er_observatory'].filter((id) => fs.existsSync(`public/maps/${id}/map.json`));
for (const id of IDS) {
  const d = JSON.parse(fs.readFileSync(`public/maps/${id}/map.json`, 'utf8'));
  const map = new HexMap(d.hexes, d.walls, d.block);
  for (const h of d.hexes) h.b = !!h.solid; // todas las puertas abiertas
  const walk = d.hexes.filter((h) => !h.b);
  console.log(id, 'hexes', d.hexes.length, 'walkable', walk.length);
  for (const h of walk) if (!h.door) ok(d.walls.every((w) => segDist(h.wx, h.wy, w) >= WALL_MARGIN), `${id} hex ${h.wx},${h.wy} pegado a un muro`);
  const reach = (from) => { const seen = new Set([from]); const q = [from]; while (q.length) { const h = q.shift(); for (const n of map.neighbors(h)) if (!seen.has(n)) { seen.add(n); q.push(n); } } return seen; };
  ALL[id] = { d, map, reach };
  const spawns = [d.spawns.default, ...(d.spawns.cells || [])];
  for (const sp of spawns) {
    const s = map.nearestWorld(sp[0], sp[1]); const R = reach(s);
    for (const ex of d.exits) ok([...R].some((h) => Math.hypot(h.wx - ex.at[0], h.wy - ex.at[1]) < 0.65), `${id}: desde ${sp} no se llega a la salida ${ex.label}`);
    for (const t of d.terminals || []) ok([...R].some((h) => h.wx >= t.rect[0] - 1 && h.wx <= t.rect[2] + 1 && h.wy >= t.rect[1] - 1 && h.wy <= t.rect[3] + 1), `${id}: desde ${sp} no se llega a ${t.label}`);
    for (const c of d.containers) ok([...R].some((h) => h.wx >= c.rect[0] - 1 && h.wx <= c.rect[2] + 1 && h.wy >= c.rect[1] - 1 && h.wy <= c.rect[3] + 1), `${id}: desde ${sp} no se llega a ${c.label}`);
    if (d.board) ok([...R].some((h) => Math.hypot(h.wx - d.board.at[0], h.wy - d.board.at[1]) < 1.4), `${id}: no se llega a abordar`);
  }
  // celdas separadas: con las puertas de celda cerradas no se pasa de una celda a otra
  if (d.spawns.cells) {
    for (const h of d.hexes) h.b = !!h.solid || (!!h.door && h.door.startsWith('c'));
    const cells = d.spawns.cells.map((sp) => map.nearestWorld(sp[0], sp[1]));
    for (let i = 0; i < cells.length; i++) { const R = reach(cells[i]); for (let j = 0; j < cells.length; j++) if (i !== j) ok(!R.has(cells[j]), `${id}: la celda ${i} conecta con la celda ${j} a través del muro`); }
  }
}
console.log(fail ? `${fail} FALLAS` : 'OK colisiones'); process.exit(fail ? 1 : 0);// al cruzar una puerta se aparece en un lugar libre y conectado con el resto del mapa de destino
for (const [id, { d }] of Object.entries(ALL)) for (const ex of d.exits) {
  const T = ALL[ex.to]; if (!T || !ex.spawn) continue;
  const s = T.map.nearestWorld(ex.spawn[0], ex.spawn[1]);
  ok(Math.hypot(s.wx - ex.spawn[0], s.wy - ex.spawn[1]) < 0.8, `${id} → ${ex.to}: el punto de llegada ${ex.spawn} cae en un lugar sólido`);
  const def = T.map.nearestWorld(T.d.spawns.default[0], T.d.spawns.default[1]);
  ok(T.reach(s).has(def), `${id} → ${ex.to}: desde la llegada ${ex.spawn} no se llega al resto del mapa`);
}

