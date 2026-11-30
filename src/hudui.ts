// Barra inferior dinámica: focos de AP, contadores, anillo de combate, ventana del arma, bitácora.
import { Assets, Container, Rectangle, Sprite, Texture } from 'pixi.js';
const base = import.meta.env.BASE_URL;
export interface HudState { ap: number; apMax: number; hp: number; def: number; combat: boolean; myTurn: boolean; weapon?: { icon: string; name: string; mode: string; ammo: string } | null; inv: boolean }
export class Hud {
  root = new Container(); lamps: Sprite[] = []; ring!: Sprite; led!: Sprite; digits: Texture[] = []; drums: Sprite[] = []; wicon = new Sprite();
  cfg: any; wtext = document.createElement('div'); private iconCache: Record<string, Texture> = {};
  async init(y: number) {
    this.cfg = await (await fetch(`${base}ui/hud.json`)).json();
    const [b, on, dg] = await Promise.all([Assets.load(`${base}ui/hud_base.png`), Assets.load(`${base}ui/hud_on.png`), Assets.load(`${base}ui/hud_digits.png`)]);
    for (const t of [b, on, dg]) t.source.scaleMode = 'nearest';
    this.root.y = y; this.root.addChild(new Sprite(b));
    const sub = (x: number, y: number, w: number, h: number) => new Texture({ source: on.source, frame: new Rectangle(x, y, w, h) });
    for (const [x, yy] of this.cfg.lamps) { const s = new Sprite(sub(x - 7, yy - 7, 14, 14)); s.position.set(x - 7, yy - 7); this.lamps.push(s); this.root.addChild(s); }
    const [rx, ry] = this.cfg.ring; this.ring = new Sprite(sub(rx - 21, ry - 21, 42, 42)); this.ring.position.set(rx - 21, ry - 21); this.root.addChild(this.ring);
    this.led = new Sprite(sub(221, 16, 8, 8)); this.led.position.set(221, 16); this.root.addChild(this.led);
    for (let n = 0; n < 10; n++) this.digits.push(new Texture({ source: dg.source, frame: new Rectangle(13 * n, 0, 13, 16) }));
    for (const d of this.cfg.drums) { const s = new Sprite(this.digits[0]); s.position.set(d.x, d.y); this.drums.push(s); this.root.addChild(s); }
    const [wx0, wy0] = this.cfg.win; this.wicon.position.set(wx0 + 8, wy0 + 6); this.root.addChild(this.wicon);
    this.wtext.id = 'wtext'; document.getElementById('stage')!.appendChild(this.wtext);
    Object.assign(this.wtext.style, { left: wx0 + 6 + 'px', top: y + wy0 + 2 + 'px', width: this.cfg.win[2] - wx0 - 12 + 'px', height: this.cfg.win[3] - wy0 - 4 + 'px' });
  }
  async set(s: HudState) {
    this.lamps.forEach((l, i) => (l.visible = s.combat && i < Math.min(8, s.ap)));
    this.ring.visible = s.combat; this.led.visible = s.inv;
    const vals = { HP: String(Math.max(0, s.hp)).padStart(3, '0').slice(-3), DEF: String(s.def).padStart(3, '0').slice(-3) } as Record<string, string>;
    this.cfg.drums.forEach((d: any, i: number) => (this.drums[i].texture = this.digits[+vals[d.lab][d.k]]));
    if (s.weapon) {
      if (!this.iconCache[s.weapon.icon]) { const t = await Assets.load(`${base}icons/${s.weapon.icon}.png`); this.iconCache[s.weapon.icon] = t; }
      const t = this.iconCache[s.weapon.icon]; const bw = this.cfg.win[2] - this.cfg.win[0] - 16, bh = this.cfg.win[3] - this.cfg.win[1] - 24;
      const k = Math.min(bw / t.width, bh / t.height); this.wicon.texture = t; this.wicon.scale.set(k);
      this.wicon.x = this.cfg.win[0] + 8 + (bw - t.width * k) / 2; this.wicon.visible = true;
      this.wtext.innerHTML = `<span class="ammo">${s.weapon.ammo}</span><span class="wn">${s.weapon.name}</span><span class="wm">${s.weapon.mode}</span>`;
    } else { this.wicon.visible = false; this.wtext.innerHTML = '<span class="wn">FISTS</span><span class="wm">PUNCH 3AP</span>'; }
    document.getElementById('stage')!.classList.toggle('myturn', s.myTurn);
  }
}
