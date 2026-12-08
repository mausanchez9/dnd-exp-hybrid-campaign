// Ambiente visual por lugar: polvo en el aire, luces que titilan, vapor, chispas, calor del patio y la luz roja del bloqueo.
// Todo se dibuja en una capa de Pixi sobre el mapa; es barato (unas decenas de partículas).
import { Graphics } from 'pixi.js';
import type { Board } from './board';

type P = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; kind: 'mote' | 'steam' | 'spark' | 'heat' | 'dust' };
interface Cfg {
  motes?: { n: number; color: number; up?: number };   // polvo flotando (n por mapa)
  flicker?: number;                                   // fuerza del parpadeo de la luz (0..1)
  haze?: { color: number; alpha: number };            // velo de color sobre todo el mapa
  steam?: number[][];                                  // puntos [x, y, z] que echan vapor
  sparks?: number[][];                                 // puntos que chisporrotean
  heat?: boolean; dust?: boolean;                      // patio: aire que reverbera y polvo que vuela
}
const CFG: Record<string, Cfg> = {
  blockc: { motes: { n: 26, color: 0xb9b199 }, flicker: 0.05 },
  corridor: { motes: { n: 20, color: 0xb9b199 }, flicker: 0.12, steam: [[-6.5, 3.6, 0.2], [9.5, 3.6, 2.4]], sparks: [[-10, 3.7, 2.6]] },
  infirmary: { motes: { n: 14, color: 0xd5eef2 }, flicker: 0.02 },
  mess: { motes: { n: 18, color: 0xb9b199 }, steam: [[-2.0, 4.6, 1.0], [-4.5, 4.4, 1.0]] },
  control: { motes: { n: 10, color: 0x8fd3dc }, flicker: 0.04, haze: { color: 0x0b3a44, alpha: 0.06 } },
  guard: { motes: { n: 18, color: 0xb9b199 }, flicker: 0.04 },
  yard: { motes: { n: 30, color: 0xffd9a0, up: 0.25 }, haze: { color: 0xff5a1a, alpha: 0.07 }, heat: true, dust: true },
  hangar: { motes: { n: 45, color: 0xe8d8b8 }, flicker: 0.03 },
  mlr7: { motes: { n: 8, color: 0x8fd3dc }, flicker: 0.03 },
};

export class Atmos {
  g = new Graphics(); wash = new Graphics(); parts: P[] = []; private board?: Board; private cfg: Cfg = {}; private flick = 0; private last = 0;
  /** bloqueo del bloque C: luz roja que late */
  alarm = false;
  attach(b: Board) {
    this.board = b; this.cfg = CFG[b.data.id] || {}; this.parts = [];
    b.top.addChildAt(this.g, 0); b.root.addChild(this.wash);
    const [x0, y0, x1, y1] = b.data.bounds;
    for (let i = 0; i < (this.cfg.motes?.n || 0); i++) this.parts.push(this.mote(x0 + Math.random() * (x1 - x0), y0 + Math.random() * (y1 - y0)));
  }
  private mote(x: number, y: number): P {
    return { x, y, z: 0.3 + Math.random() * 2.4, vx: (Math.random() - 0.5) * 0.08, vy: (Math.random() - 0.5) * 0.08, vz: (this.cfg.motes?.up || 0) + (Math.random() - 0.6) * 0.04, life: Math.random() * 8, max: 6 + Math.random() * 8, kind: 'mote' };
  }
  tick(now: number) {
    const b = this.board; if (!b) return; const dt = Math.min(0.1, (now - (this.last || now)) / 1000); this.last = now;
    const c = this.cfg; const [x0, y0, x1, y1] = b.data.bounds;
    // nuevas partículas: vapor, chispas, polvo del patio, calor
    for (const s of c.steam || []) if (Math.random() < dt * 5) this.parts.push({ x: s[0] + (Math.random() - 0.5) * 0.2, y: s[1], z: s[2], vx: (Math.random() - 0.5) * 0.1, vy: -0.05, vz: 0.5 + Math.random() * 0.3, life: 0, max: 2.4, kind: 'steam' });
    for (const s of c.sparks || []) if (Math.random() < dt * 0.6) for (let i = 0; i < 6; i++) this.parts.push({ x: s[0], y: s[1], z: s[2], vx: (Math.random() - 0.5) * 1.6, vy: -Math.random() * 1.2, vz: Math.random() * 1.2, life: 0, max: 0.5 + Math.random() * 0.4, kind: 'spark' });
    if (c.dust && Math.random() < dt * 6) this.parts.push({ x: x0, y: y0 + Math.random() * (y1 - y0), z: Math.random() * 0.8, vx: 2 + Math.random() * 2, vy: 0.3, vz: 0, life: 0, max: (x1 - x0) / 3, kind: 'dust' });
    if (c.heat && Math.random() < dt * 8) this.parts.push({ x: x0 + Math.random() * (x1 - x0), y: y0 + Math.random() * (y1 - y0), z: 0, vx: 0, vy: 0, vz: 0.6, life: 0, max: 1.6, kind: 'heat' });
    const g = this.g; if (g.destroyed || this.wash.destroyed) return; g.clear();
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i]; p.life += dt;
      if (p.kind === 'spark') p.vz -= 4 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(0, p.z + p.vz * dt);
      if (p.life > p.max) { if (p.kind === 'mote') { Object.assign(p, this.mote(x0 + Math.random() * (x1 - x0), y0 + Math.random() * (y1 - y0)), { life: 0 }); } else { this.parts.splice(i, 1); continue; } }
      const [sx, sy] = b.project(p.x, p.y, p.z); const k = p.life / p.max; const fade = Math.sin(Math.PI * Math.min(1, k));
      if (p.kind === 'mote') g.rect(sx, sy, 1, 1).fill({ color: c.motes!.color, alpha: 0.35 * fade });
      else if (p.kind === 'steam') g.circle(sx, sy, 2 + k * 9).fill({ color: 0xd8dcdc, alpha: 0.16 * (1 - k) });
      else if (p.kind === 'spark') g.rect(sx, sy, 1.5, 1.5).fill({ color: 0xffe7a0, alpha: 1 - k });
      else if (p.kind === 'dust') g.rect(sx, sy, 2, 1).fill({ color: 0xd9a066, alpha: 0.4 * fade });
      else if (p.kind === 'heat') g.rect(sx - 3, sy, 6, 1).fill({ color: 0xffb070, alpha: 0.12 * fade });
    }
    // parpadeo de la luz (tubos fluorescentes viejos) + velo de color + alarma roja
    const w = this.wash; w.clear(); const W = b.data.width, H = b.data.height;
    if (c.flicker) { if (Math.random() < dt * 0.8) this.flick = c.flicker * (0.5 + Math.random()); this.flick *= Math.pow(0.02, dt); if (this.flick > 0.005) w.rect(0, 0, W, H).fill({ color: 0x000000, alpha: this.flick }); }
    if (c.haze) w.rect(0, 0, W, H).fill({ color: c.haze.color, alpha: c.haze.alpha * (0.8 + 0.2 * Math.sin(now / 900)) });
    if (this.alarm) w.rect(0, 0, W, H).fill({ color: 0xff1a0a, alpha: 0.05 + 0.07 * (0.5 + 0.5 * Math.sin(now / 260)) });
  }
}
