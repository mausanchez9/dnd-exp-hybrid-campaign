// Tablero: fondo + sprites recortados ordenados por profundidad, actores, niebla, cámara.
import { Assets, Container, Graphics, Rectangle, Sprite, Texture, AlphaFilter, BlurFilter } from 'pixi.js';
import { HexMap, type Hex, key, facing } from './hex';
import { sfx } from './sfx';

export interface SpriteRec { id: string; kind: 'occ' | 'door'; img: string; x: number; y: number; w: number; h: number; aabb: number[] }
export interface DoorDef { rect: number[]; wall: boolean; locked?: string; label?: string; hack?: number }
export interface MapData {
  id: string; name: string; width: number; height: number; bg: string; proj: number[][];
  hexes: Hex[]; sprites: SpriteRec[]; walls: number[][]; doors: Record<string, DoorDef>;
  exits: { door: string; to: string; at: number[]; spawn: number[]; label: string }[];
  containers: { id: string; label: string; rect: number[]; loot: string; needsDoor?: string }[];
  spawns: Record<string, number[] | number[][]>; labels: { text: string; w: number[] }[];
  enemies: { id: string; kind: string; w: number[] }[]; board: { at: number[]; rect: number[]; label: string } | null;
  bounds: number[]; block: number[][];
  npcs?: { id: string; w: number[]; dir: number; dialog: string }[];
  terminals?: { id: string; label: string; rect: number[] }[];
  /** calor del patio: quema sin traje de vacío */
  heat?: boolean;
}
export interface AnimDef { img: string; frames: number; fps: number; loop: boolean }
export interface SpriteDef { fw: number; fh: number; ax: number; ay: number; anims: Record<string, AnimDef> }

const base = import.meta.env.BASE_URL;
export async function loadMap(id: string): Promise<{ data: MapData; tex: Record<string, Texture> }> {
  const data: MapData = await (await fetch(`${base}maps/${id}/map.json`)).json();
  data.hexes.forEach((h) => (h.b = false));
  const urls = [data.bg, ...data.sprites.map((s) => s.img)];
  const tex: Record<string, Texture> = {};
  await Promise.all(urls.map(async (u) => { const t = await Assets.load(`${base}maps/${id}/${u}`); t.source.scaleMode = 'nearest'; tex[u] = t; }));
  return { data, tex };
}
export async function loadSprite(kind: string): Promise<{ def: SpriteDef; frames: Record<string, Texture[][]> }> {
  const def: SpriteDef = await (await fetch(`${base}sprites/${kind}.json`)).json();
  const frames: Record<string, Texture[][]> = {};
  for (const [name, a] of Object.entries(def.anims)) {
    const t = await Assets.load(`${base}sprites/${a.img}`); t.source.scaleMode = 'nearest';
    const rows = Math.round(t.height / def.fh);
    frames[name] = [];
    for (let d = 0; d < rows; d++) { frames[name].push([]);
      for (let f = 0; f < a.frames; f++) frames[name][d].push(new Texture({ source: t.source, frame: new Rectangle(f * def.fw, d * def.fh, def.fw, def.fh) })); }
  }
  return { def, frames };
}

// ------------------------------------------------------------------ actor (jugador o enemigo)
export class Actor {
  view = new Container(); spr: Sprite; shadow: Graphics; label = document.createElement('div');
  hex: Hex; dir = 0; anim = 'walk'; animT = 0; moving = false; visible = true; dead = false;
  private path: Hex[] = []; private t0 = 0; private from?: Hex; onStep?: (h: Hex) => void; onArrive?: () => void;
  stepMs = 330;
  kind = '';
  constructor(public id: string, public sp: { def: SpriteDef; frames: Record<string, Texture[][]> }, hex: Hex, name: string, cls: string, public flying = false) {
    this.hex = hex;
    this.spr = new Sprite(sp.frames.walk[0][0]); this.spr.anchor.set(sp.def.ax / sp.def.fw, sp.def.ay / sp.def.fh);
    this.shadow = new Graphics().ellipse(0, 0, flying ? 6 : 9, flying ? 3 : 4).fill({ color: 0x000000, alpha: 0.45 });
    this.view.addChild(this.shadow, this.spr);
    this.label.className = 'name ' + cls; this.label.textContent = name;
    document.getElementById('labels')!.appendChild(this.label);
    this.place(hex.x, hex.y);
  }
  get wx() { return this.hex.wx; } get wy() { return this.hex.wy; }
  place(x: number, y: number) { this.view.position.set(Math.round(x), Math.round(y)); }
  /** casillas que faltan del camino actual */
  get remaining() { return this.path.length; }
  walk(path: Hex[]) { if (path.length < 2 || this.dead) return; this.path = path.slice(1); this.from = path[0]; this.t0 = performance.now(); this.moving = true; this.anim = 'walk'; }
  stop() { this.path = []; this.moving = false; if (this.from) { this.hex = this.from; this.place(this.hex.x, this.hex.y); } }
  /** la muerte es un estado: mientras dead sea true ninguna otra animación la reemplaza */
  setAnim(a: string) { if (this.dead && a !== 'death') return; if (this.sp.frames[a]) { this.anim = a; this.animT = performance.now(); } }
  setDead(d: boolean, instant = false) {
    if (d === this.dead) return; this.dead = d;
    if (d) { this.path = []; this.moving = false; this.anim = 'death'; this.animT = instant ? performance.now() - 10000 : performance.now(); if (!instant && this.view.visible) sfx('death'); }
    else { this.anim = 'walk'; this.spr.rotation = 0; this.spr.y = 0; this.spr.x = 0; this.spr.tint = 0xffffff; this.fx?.clear(); }
  }
  tick(now: number) {
    if (this.path.length && this.from) {
      const to = this.path[0]; const k = Math.min(1, (now - this.t0) / this.stepMs);
      this.dir = facing(to.wx - this.from.wx, to.wy - this.from.wy);
      this.place(this.from.x + (to.x - this.from.x) * k, this.from.y + (to.y - this.from.y) * k);
      if (k >= 1) {
        this.from = to; this.hex = to; this.path.shift(); this.t0 = now; this.onStep?.(to);
        if (!this.path.length) { this.moving = false; this.onArrive?.(); }
      }
    }
    // el dron no usa los cuadros de muerte de la hoja: cae con su propia animación (droneDeath)
    const useIdle = ((this.anim === 'walk' && !this.moving) || (this.flying && this.dead)) && this.sp.frames.idle;
    const fr = useIdle ? this.sp.frames.idle : (this.sp.frames[this.anim] ?? this.sp.frames.walk); const a = useIdle ? this.sp.def.anims.idle : this.sp.def.anims[this.anim];
    const dir = Math.min(this.dir, fr.length - 1);
    let f = 0;
    if (useIdle) f = 0; else if (this.anim === 'walk') f = this.moving ? Math.floor(now / 80) % a.frames : 0;
    else { const n = Math.floor((now - this.animT) / (1000 / a.fps)); f = a.loop ? n % a.frames : Math.min(n, a.frames - 1);
      if (!a.loop && n >= a.frames + 4 && this.anim !== 'death') this.anim = 'walk'; }
    this.spr.texture = fr[dir][f];
    if (this.flying && this.dead) this.droneDeath(now);
    else if (this.flying) { this.spr.y = Math.round(Math.sin(now / 300) * 2); this.spr.rotation = 0; this.spr.tint = 0xffffff; this.fx?.clear(); }
  }
  /** muerte del dron: chispazo, cae girando, rebota y queda humeando */
  private fx?: Graphics;
  private droneDeath(now: number) {
    const t = now - this.animT; if (!this.fx) { this.fx = new Graphics(); this.view.addChild(this.fx); }
    const g = this.fx; if (g.destroyed) return; g.clear();
    const fall = 14; // px hasta el piso
    if (t < 350) { // chispazo y temblor
      this.spr.x = Math.round(Math.sin(t / 15) * 2); this.spr.tint = Math.floor(t / 60) % 2 ? 0xffffff : 0xff9a6a;
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + t / 40; const r = 6 + (t / 350) * 16; g.moveTo(Math.cos(a) * 4, -22 + Math.sin(a) * 4).lineTo(Math.cos(a) * r, -22 + Math.sin(a) * r).stroke({ color: 0xffdb73, alpha: 1 - t / 350, width: 1 }); }
      g.circle(0, -22, 8 * (1 - t / 350)).fill({ color: 0xffffff, alpha: 0.8 * (1 - t / 350) });
    } else if (t < 900) { // cae girando
      const k = (t - 350) / 550; this.spr.x = 0; this.spr.y = Math.round(fall * k * k); this.spr.rotation = 0.25 * k; this.spr.tint = 0xb0a8a0;
    } else if (t < 1150) { // rebote
      const k = (t - 900) / 250; this.spr.y = Math.round(fall - Math.sin(k * Math.PI) * 4); this.spr.rotation = 0.25 + 0.05 * k;
    } else { this.spr.y = fall; this.spr.rotation = 0.3; this.spr.tint = 0x6e6a66; }
    // humo que sube del casco caído
    if (t > 900) for (let i = 0; i < 3; i++) { const p = ((now / 1400) + i / 3) % 1; g.circle(Math.sin(p * 6 + i) * 3, fall - 22 - p * 22, 2 + p * 4).fill({ color: 0x9a9590, alpha: 0.35 * (1 - p) }); }
  }
  destroy() { this.view.destroy({ children: true }); this.label.remove(); }
}

// ------------------------------------------------------------------ tablero
export class Board {
  root = new Container(); bg: Sprite; layer = new Container(); fogG = new Container(); fogDark = new Graphics(); fogDim = new Graphics(); overlay = new Graphics(); top = new Container();
  map: HexMap; sprites: { rec: SpriteRec; s: Sprite }[] = []; actors = new Map<string, Actor>();
  camX = 0; camY = 0; follow = true; viewW = 640; viewH = 310;
  doorOpen: Record<string, boolean> = {};
  visible = new Set<string>(); explored: Set<string>; fogOn = true;
  constructor(public data: MapData, tex: Record<string, Texture>) {
    this.bg = new Sprite(tex[data.bg]);
    this.map = new HexMap(data.hexes, data.walls, data.block);
    this.root.addChild(this.bg, this.overlay, this.layer, this.fogG, this.top);
    this.fogG.addChild(this.fogDim, this.fogDark);
    this.fogDark.filters = [new BlurFilter({ strength: 3, quality: 2 }), new AlphaFilter({ alpha: 0.94 })];
    this.fogDim.filters = [new BlurFilter({ strength: 3, quality: 2 }), new AlphaFilter({ alpha: 0.55 })];
    for (const rec of data.sprites as SpriteRec[]) {
      const s = new Sprite(tex[rec.img]); s.position.set(rec.x, rec.y); this.layer.addChild(s); this.sprites.push({ rec, s });
    }
    this.explored = new Set(JSON.parse(localStorage.getItem('nox-explored-' + data.id) || '[]'));
  }
  // ---------------- puertas
  setDoors(state: Record<string, { open: boolean }> | undefined) {
    for (const id of Object.keys(this.data.doors)) this.doorOpen[id] = !!state?.[id]?.open;
    for (const { rec, s } of this.sprites) if (rec.kind === 'door') s.visible = !this.doorOpen[rec.id.slice(5)];
    for (const h of this.data.hexes) h.b = !!h.solid || (!!h.door && !this.doorOpen[h.door]);
  }
  // ---------------- línea de visión (segmentos en coordenadas del mundo)
  sightSegs(): number[][] {
    const segs = [...this.data.walls];
    for (const [id, d] of Object.entries(this.data.doors)) if (d.wall && !this.doorOpen[id]) {
      const [x0, y0, x1, y1] = d.rect; segs.push((x1 - x0) > (y1 - y0) ? [x0, (y0 + y1) / 2, x1, (y0 + y1) / 2] : [(x0 + x1) / 2, y0, (x0 + x1) / 2, y1]);
    }
    return segs;
  }
  los(ax: number, ay: number, bx: number, by: number, segs = this.sightSegs()) {
    for (const [x0, y0, x1, y1] of segs) if (segX(ax, ay, bx, by, x0, y0, x1, y1)) return false;
    return true;
  }
  computeFog(fromHexes: Hex[], range = 16) {
    this.visible.clear(); const segs = this.sightSegs();
    for (const h of this.data.hexes) for (const f of fromHexes) {
      const d = Math.hypot(h.wx - f.wx, h.wy - f.wy);
      if (d <= range * 0.95 && this.los(f.wx, f.wy, h.wx, h.wy, segs)) { this.visible.add(key(h.q, h.r)); break; }
    }
    let ch = false; for (const k of this.visible) if (!this.explored.has(k)) { this.explored.add(k); ch = true; }
    if (ch) localStorage.setItem('nox-explored-' + this.data.id, JSON.stringify([...this.explored]));
    this.drawFog();
  }
  private fogSig = '';
  drawFog() {
    // solo se redibuja si cambió lo visible (antes en cada actualización del mundo)
    const sig = this.fogOn ? [...this.visible].sort().join(';') + '|' + this.explored.size : 'off';
    if (sig === this.fogSig) return; this.fogSig = sig;
    this.fogDark.clear(); this.fogDim.clear(); if (!this.fogOn) return;
    for (const h of this.data.hexes) {
      const k = key(h.q, h.r); if (this.visible.has(k)) continue;
      const big = grow(h.poly, 1.08); const up = big.map(([x, y]) => [x, y]);
      (this.explored.has(k) ? this.fogDim : this.fogDark).poly(up.flat()).fill({ color: 0x030405, alpha: 1 });
    }
  }
  isVisible(h: Hex) { return !this.fogOn || this.visible.has(key(h.q, h.r)); }
  // ---------------- orden por profundidad
  sort() {
    type N = { o: Container; box: number[]; r: { x: number; y: number; width: number; height: number } };
    const nodes: N[] = [];
    // los límites en pantalla se calculan una vez por cuadro (antes, una vez por cada par: n² llamadas a getBounds)
    for (const { rec, s } of this.sprites) if (s.visible) nodes.push({ o: s, box: rec.aabb, r: s.getBounds() });
    for (const a of this.actors.values()) {
      const p = this.screenToWorldApprox(a.view.x, a.view.y);
      nodes.push({ o: a.view, box: [p[0] - 0.25, p[1] - 0.25, 0, p[0] + 0.25, p[1] + 0.25, 1.8], r: a.view.getBounds() });
    }
    // A delante de B si A está al este o al sur de B (cámara desde el sureste)
    const front = (A: number[], B: number[]) => {
      if (A[0] >= B[3] - 0.02) return true; if (B[0] >= A[3] - 0.02) return false;
      if (A[4] <= B[1] + 0.02) return true; if (B[4] <= A[1] + 0.02) return false;
      return (A[0] + A[3]) / 2 - (A[1] + A[4]) / 2 > (B[0] + B[3]) / 2 - (B[1] + B[4]) / 2;
    };
    const n = nodes.length, behind: number[][] = nodes.map(() => []);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j && overlapScreen(nodes[i], nodes[j]) && front(nodes[i].box, nodes[j].box)) behind[i].push(j);
    const state = new Uint8Array(n); const order: number[] = [];
    const visit = (i: number) => { if (state[i] === 2) return; if (state[i] === 1) return; state[i] = 1; for (const j of behind[i]) visit(j); state[i] = 2; order.push(i); };
    for (let i = 0; i < n; i++) visit(i);
    order.forEach((i, z) => (nodes[i].o.zIndex = z)); this.layer.sortableChildren = true; this.layer.sortChildren();
    function overlapScreen(a: N, b: N) {
      const A = a.r, B = b.r;
      return A.x < B.x + B.width && B.x < A.x + A.width && A.y < B.y + B.height && B.y < A.y + A.height;
    }
  }
  /** inversa aproximada de la proyección en el piso (z=0) */
  screenToWorldApprox(sx: number, sy: number): [number, number] {
    const [[a, b, , c], [d, e, , f]] = this.data.proj; const det = a * e - b * d;
    const x = ((sx - c) * e - b * (sy - f)) / det, y = (a * (sy - f) - d * (sx - c)) / det; return [x, y];
  }
  project(wx: number, wy: number, wz = 0): [number, number] {
    const [[a, b, c, d], [e, f, g, h]] = this.data.proj; return [a * wx + b * wy + c * wz + d, e * wx + f * wy + g * wz + h];
  }
  // ---------------- cámara
  centerOn(x: number, y: number, smooth = true) {
    const tx = clamp(x - this.viewW / 2, 0, Math.max(0, this.data.width - this.viewW));
    const ty = clamp(y - this.viewH / 2, 0, Math.max(0, this.data.height - this.viewH));
    if (smooth) { this.camX += (tx - this.camX) * 0.12; this.camY += (ty - this.camY) * 0.12; } else { this.camX = tx; this.camY = ty; }
    this.root.position.set(-Math.round(this.camX), -Math.round(this.camY));
  }
  pan(dx: number, dy: number) { this.follow = false; this.camX = clamp(this.camX + dx, 0, Math.max(0, this.data.width - this.viewW)); this.camY = clamp(this.camY + dy, 0, Math.max(0, this.data.height - this.viewH)); this.root.position.set(-Math.round(this.camX), -Math.round(this.camY)); }
  pick(sx: number, sy: number) { return this.map.pick(sx + this.camX, sy + this.camY); }
  // ---------------- consultas de interacción
  adjacentTo(rect: number[], margin = 0.9) {
    return this.data.hexes.filter((h) => !h.b && h.wx >= rect[0] - margin && h.wx <= rect[2] + margin && h.wy >= rect[1] - margin && h.wy <= rect[3] + margin
      && !(h.wx > rect[0] && h.wx < rect[2] && h.wy > rect[1] && h.wy < rect[3]));
  }
  /** ¿el punto de pantalla (px del mapa) cae sobre el volumen [rect × altura]? Para hacer clic en cajas y casilleros, no solo en su piso */
  boxHit(rect: number[], hgt: number, px: number, py: number) {
    const pts: [number, number][] = [];
    for (const wx of [rect[0], rect[2]]) for (const wy of [rect[1], rect[3]]) for (const wz of [0, hgt]) pts.push(this.project(wx, wy, wz));
    return inHull(hull(pts), px, py);
  }
  /** casilla (aunque sea sólida) más cercana al centro de un rectángulo del mundo */
  hexNearRect(rect: number[]) { const cx = (rect[0] + rect[2]) / 2, cy = (rect[1] + rect[3]) / 2; let best = this.map.hexes[0], bd = Infinity;
    for (const h of this.map.hexes) { const d = (h.wx - cx) ** 2 + (h.wy - cy) ** 2; if (d < bd) { bd = d; best = h; } } return best; }
  rectAt(wx: number, wy: number, rects: number[][], m = 0.5) { return rects.findIndex((r) => wx >= r[0] - m && wx <= r[2] + m && wy >= r[1] - m && wy <= r[3] + m); }
  coverBetween(ax: number, ay: number, bx: number, by: number) {
    // media cobertura si un obstáculo bajo está en la línea cerca del objetivo
    for (const r of this.data.block) {
      const near = Math.hypot(clamp(bx, r[0], r[2]) - bx, clamp(by, r[1], r[3]) - by) < 1.3;
      if (near && segRect(ax, ay, bx, by, r)) return 2;
    }
    return 0;
  }
  destroy() { for (const a of this.actors.values()) a.destroy(); this.root.destroy({ children: true }); }
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** envolvente convexa (cadena monótona), en sentido antihorario */
function hull(p: [number, number][]) {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of s.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function inHull(h: [number, number][], x: number, y: number) {
  for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false; }
  return h.length > 2;
}
function grow(p: number[][], k: number) { const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length; return p.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]); }
function segX(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
function segRect(ax: number, ay: number, bx: number, by: number, r: number[]) {
  const [x0, y0, x1, y1] = r;
  return segX(ax, ay, bx, by, x0, y0, x1, y0) || segX(ax, ay, bx, by, x1, y0, x1, y1) || segX(ax, ay, bx, by, x1, y1, x0, y1) || segX(ax, ay, bx, by, x0, y1, x0, y0);
}
