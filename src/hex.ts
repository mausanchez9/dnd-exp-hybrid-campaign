// Rejilla hexagonal (coordenadas axiales q,r) + búsqueda de ruta A*.
export interface Hex { q: number; r: number; x: number; y: number; wx: number; wy: number; b: boolean; solid?: boolean; poly: [number, number][]; door?: string | null }
export const key = (q: number, r: number) => `${q},${r}`;
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export function hexDist(a: { q: number; r: number }, b: { q: number; r: number }) {
  return (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
}

export class HexMap {
  byKey = new Map<string, Hex>(); private adj = new Map<string, Hex[]>();
  /** walls: segmentos [x0,y0,x1,y1]; blocks: rectángulos [x0,y0,x1,y1] de obstáculos (mundo, metros) */
  constructor(public hexes: Hex[], walls: number[][] = [], blocks: number[][] = []) {
    for (const h of hexes) this.byKey.set(key(h.q, h.r), h);
    // casillas sólidas: pegadas a un muro o encima de un obstáculo (las puertas nunca)
    for (const h of hexes) {
      const nearWall = walls.some((w) => segDist(h.wx, h.wy, w) < WALL_MARGIN);
      const inBlock = blocks.some((r) => h.wx > r[0] - BLOCK_MARGIN && h.wx < r[2] + BLOCK_MARGIN && h.wy > r[1] - BLOCK_MARGIN && h.wy < r[3] + BLOCK_MARGIN);
      h.solid = !h.door && (nearWall || inBlock); h.b = !!h.solid;
    }
    // vecinos fijos: no se cruza un muro entre dos casillas
    for (const h of hexes) this.adj.set(key(h.q, h.r), DIRS.map(([dq, dr]) => this.get(h.q + dq, h.r + dr))
      .filter((n): n is Hex => !!n && !walls.some((w) => segCross(h.wx, h.wy, n.wx, n.wy, w))));
  }
  get(q: number, r: number) { return this.byKey.get(key(q, r)); }
  neighbors(h: Hex) { return (this.adj.get(key(h.q, h.r)) || []).filter((n) => !n.b); }
  nearestWorld(wx: number, wy: number) {
    let best = this.hexes[0], bd = Infinity;
    for (const h of this.hexes) { const d = (h.wx - wx) ** 2 + (h.wy - wy) ** 2; if (d < bd && !h.b) { bd = d; best = h; } }
    return best;
  }
  /** hex bajo un punto de pantalla (px nativos) */
  pick(x: number, y: number): Hex | undefined {
    for (const h of this.hexes) if (pointInPoly(x, y, h.poly)) return h;
    return undefined;
  }
  path(from: Hex, to: Hex, occupied: Set<string> = new Set()): Hex[] {
    if (to.b) return [];
    const open = new Map<string, Hex>([[key(from.q, from.r), from]]);
    const g = new Map<string, number>([[key(from.q, from.r), 0]]);
    const came = new Map<string, Hex>();
    const f = (h: Hex) => (g.get(key(h.q, h.r)) ?? Infinity) + hexDist(h, to);
    while (open.size) {
      let cur: Hex | undefined; let cf = Infinity;
      for (const h of open.values()) { const v = f(h); if (v < cf) { cf = v; cur = h; } }
      if (!cur) break;
      const ck = key(cur.q, cur.r);
      if (cur === to) {
        const out = [cur]; let k = ck;
        while (came.has(k)) { const p = came.get(k)!; out.unshift(p); k = key(p.q, p.r); }
        return out;
      }
      open.delete(ck);
      for (const n of this.neighbors(cur)) {
        const nk = key(n.q, n.r);
        if (occupied.has(nk) && n !== to) continue;
        const ng = (g.get(ck) ?? 0) + 1;
        if (ng < (g.get(nk) ?? Infinity)) { came.set(nk, cur); g.set(nk, ng); open.set(nk, n); }
      }
    }
    return [];
  }
}

export const WALL_MARGIN = 0.42, BLOCK_MARGIN = 0.3;
export function segDist(px: number, py: number, w: number[]) {
  const [x0, y0, x1, y1] = w; const dx = x1 - x0, dy = y1 - y0; const L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L)); return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}
export function segCross(ax: number, ay: number, bx: number, by: number, w: number[]) {
  const [cx, cy, dx, dy] = w;
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

function pointInPoly(x: number, y: number, p: [number, number][]) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** fila del sprite (0-7) según la dirección de movimiento en el mundo */
export function facing(dx: number, dy: number) {
  const a = Math.atan2(dx, -dy); // rot=0 mira hacia -Y
  return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
}
