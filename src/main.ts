import './style.css';
import { Application, Assets, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { HexMap, type Hex, key, facing } from './hex';
import { createNet, type Net, type PlayerState } from './net';
import { LOCAL_MODE } from './config';

const W = 640, SCENE_H = 310, H = 410;
const STEP_MS = 330;           // tiempo por hex al caminar
const base = import.meta.env.BASE_URL;

// ---------------------------------------------------------------- escala entera
function fit() {
  const s = Math.max(1, Math.floor(Math.min(innerWidth / W, innerHeight / H)));
  document.getElementById('stage')!.style.setProperty('--s', String(s));
}
addEventListener('resize', fit); fit();

interface SpriteDef { img: string; fw: number; fh: number; ax: number; ay: number; frames: number; dirs: number }
interface MapDef { id: string; name: string; bg: string; width: number; height: number; hexes: Hex[]; spawn: [number, number] }

class Token {
  view = new Container();
  spr: Sprite;
  label = document.createElement('div');
  hex: Hex; dir = 0; frame = 0;
  private path: Hex[] = []; private t0 = 0; private from?: Hex;
  constructor(public st: PlayerState, public frames: Texture[][], public def: SpriteDef, map: HexMap, public isMe: boolean) {
    this.hex = map.get(st.q, st.r) ?? map.hexes[0];
    this.spr = new Sprite(frames[0][0]); this.spr.anchor.set(def.ax / def.fw, def.ay / def.fh);
    const sh = new Graphics().ellipse(0, 0, 9, 4).fill({ color: 0x000000, alpha: 0.45 });
    this.view.addChild(sh, this.spr);
    this.label.className = 'name' + (isMe ? ' me' : '') + (st.dm ? ' dm' : '');
    this.label.textContent = isMe ? `${st.name} (YOU)` : st.name;
    document.getElementById('labels')!.appendChild(this.label);
    this.place(this.hex.x, this.hex.y);
  }
  place(x: number, y: number) { this.view.position.set(Math.round(x), Math.round(y)); this.view.zIndex = y;
    this.label.style.left = `${Math.round(x)}px`; this.label.style.top = `${Math.round(y) - 62}px`; }
  walk(path: Hex[]) { if (path.length < 2) return; this.path = path.slice(1); this.from = path[0]; this.t0 = performance.now(); }
  get moving() { return this.path.length > 0; }
  tick(now: number, onStep?: (h: Hex) => void) {
    if (this.path.length && this.from) {
      const to = this.path[0]; const k = Math.min(1, (now - this.t0) / STEP_MS);
      this.dir = facing(to.wx - this.from.wx, to.wy - this.from.wy);
      this.place(this.from.x + (to.x - this.from.x) * k, this.from.y + (to.y - this.from.y) * k);
      this.frame = Math.floor(now / 80) % this.def.frames;
      if (k >= 1) { this.from = to; this.hex = to; this.path.shift(); this.t0 = now; onStep?.(to); }
    } else this.frame = 0;
    this.spr.texture = this.frames[this.dir][this.frame];
  }
  destroy() { this.view.destroy({ children: true }); this.label.remove(); }
}

async function main() {
  const app = new Application();
  await app.init({ width: W, height: H, background: 0x050607, antialias: false, roundPixels: true, resolution: 1 });
  document.getElementById('game')!.appendChild(app.canvas);

  const mapDef: MapDef = await (await fetch(base + 'assets/map_blockc.json')).json();
  const sDef: SpriteDef = await (await fetch(base + 'assets/sprite_inmate.json')).json();
  const [bgT, hudT, sheetT] = await Promise.all([
    Assets.load(base + mapDef.bg), Assets.load(base + 'assets/hud_base.png'), Assets.load(base + sDef.img)]);
  for (const t of [bgT, hudT, sheetT]) t.source.scaleMode = 'nearest';
  const frames: Texture[][] = [];
  for (let d = 0; d < sDef.dirs; d++) { frames.push([]);
    for (let f = 0; f < sDef.frames; f++)
      frames[d].push(new Texture({ source: sheetT.source, frame: new Rectangle(f * sDef.fw, d * sDef.fh, sDef.fw, sDef.fh) })); }

  const map = new HexMap(mapDef.hexes);
  const world = new Container(); app.stage.addChild(world);
  world.addChild(new Sprite(bgT));
  const overlay = new Graphics(); world.addChild(overlay);
  const actors = new Container(); actors.sortableChildren = true; world.addChild(actors);
  const hud = new Sprite(hudT); hud.y = SCENE_H; app.stage.addChild(hud);

  // ---------------------------------------------------------------- acceso
  const net: Net = await createNet();
  const me = await login(net);
  const spawn = map.nearestWorld(mapDef.spawn[0] + (Math.random() - 0.5) * 2, mapDef.spawn[1] + (Math.random() - 0.5) * 3);
  const myState: PlayerState = { uid: net.uid, name: me.name, dm: me.dm, q: spawn.q, r: spawn.r, dir: 2, moving: false, t: Date.now() };
  net.update(myState);
  net.log(`> ${me.name}${me.dm ? ' [DM]' : ''} connected.`);

  // ---------------------------------------------------------------- bitácora
  const logEl = document.getElementById('log')!;
  let status = '';
  function setStatus(s: string) { status = s; renderLog(lastLogs); }
  let lastLogs: { text: string }[] = [];
  function renderLog(entries: { text: string }[]) {
    lastLogs = entries;
    const lines = [...entries.slice(-5).map((e) => e.text), status].filter(Boolean).slice(-6);
    logEl.innerHTML = lines.map((l, i) => `<div class="${i < lines.length - 1 ? 'old' : ''}">${esc(l)}</div>`).join('');
  }
  net.onLog(renderLog);

  // ---------------------------------------------------------------- jugadores
  const tokens = new Map<string, Token>();
  let lastNames = '';
  net.onPlayers((players) => {
    for (const [uid, st] of Object.entries(players)) {
      let tk = tokens.get(uid);
      if (!tk) { tk = new Token(st, frames, sDef, map, uid === net.uid); tokens.set(uid, tk); actors.addChild(tk.view); }
      if (uid !== net.uid) tk.st = st;             // los remotos caminan hacia su hex en el bucle
    }
    for (const [uid, tk] of tokens) if (!players[uid]) { tk.destroy(); tokens.delete(uid); }
    const names = Object.values(players).map((p) => p.name + (p.dm ? '*' : '')).sort().join(', ');
    if (names !== lastNames) { lastNames = names; setStatus(`ONLINE ${Object.keys(players).length}: ${names}`); }
  });

  // ---------------------------------------------------------------- botones de la barra (zonas clicables)
  const hs = document.getElementById('hotspots')!;
  const btn = (x0: number, y0: number, x1: number, y1: number, label: string) => {
    const d = document.createElement('div'); Object.assign(d.style, { left: x0 + 'px', top: SCENE_H + y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
    d.title = label; d.onclick = () => net.log(`> ${label}: not wired yet (phase 2).`); hs.appendChild(d);
  };
  btn(220, 15, 262, 47, 'INV'); btn(220, 55, 262, 87, 'MENU');
  [['SKILLS', 486, 15], ['MAP', 523, 15], ['CHAR', 486, 53], ['STATION', 523, 53]].forEach(([l, x, y]) => btn(+x, +y, +x + 33, +y + 32, String(l)));

  // ---------------------------------------------------------------- input: clic para caminar
  let hover: Hex | undefined; let preview: Hex[] = [];
  app.stage.eventMode = 'static'; app.stage.hitArea = new Rectangle(0, 0, W, SCENE_H);
  app.stage.on('pointermove', (e) => {
    const p = e.getLocalPosition(world); hover = p.y < SCENE_H ? map.pick(p.x, p.y) : undefined;
    const mine = tokens.get(net.uid);
    preview = hover && mine && !hover.b ? map.path(mine.hex, hover, occupied()) : [];
  });
  app.stage.on('pointertap', () => {
    const mine = tokens.get(net.uid);
    if (!hover || !mine || hover.b || mine.moving) return;
    const p = map.path(mine.hex, hover, occupied());
    if (p.length > 1) { mine.walk(p); Object.assign(myState, { moving: true }); }
  });
  function occupied() { const s = new Set<string>(); for (const [uid, t] of tokens) if (uid !== net.uid) s.add(key(t.hex.q, t.hex.r)); return s; }

  // ---------------------------------------------------------------- bucle
  app.ticker.add(() => {
    const now = performance.now();
    for (const [uid, tk] of tokens) if (uid !== net.uid && !tk.moving) {
      const tgt = map.get(tk.st.q, tk.st.r);
      if (tgt && tgt !== tk.hex) { const p = map.path(tk.hex, tgt); if (p.length > 1) tk.walk(p); else tk.hex = tgt; }
      else if (!tk.st.moving) tk.dir = tk.st.dir;
    }
    for (const [uid, tk] of tokens) tk.tick(now, uid === net.uid ? (h) => {
      Object.assign(myState, { q: h.q, r: h.r, dir: tk.dir, moving: tk.moving, t: Date.now() }); net.update(myState);
    } : undefined);
    overlay.clear();
    const mine = tokens.get(net.uid);
    if (mine && !mine.moving) {
      if (hover && (!preview.length || preview[0] !== mine.hex)) preview = hover.b ? [] : map.path(mine.hex, hover, occupied());
      for (const h of preview.slice(1)) overlay.poly(h.poly.flat()).fill({ color: 0x43b7c7, alpha: 0.18 }).stroke({ color: 0x8fd3dc, alpha: 0.55, width: 1 });
    }
    if (hover) overlay.poly(hover.poly.flat()).stroke({ color: hover.b ? 0xff5847 : 0xffdb73, alpha: 0.9, width: 1 });
  });
}

// ---------------------------------------------------------------- pantalla de acceso
function login(net: Net): Promise<{ name: string; dm: boolean }> {
  const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
  const box = document.getElementById('login')!; box.classList.remove('hidden');
  $('f-mode').textContent = LOCAL_MODE ? 'LOCAL TEST MODE · CODE: NOX · DM PASS: dm' : 'ONLINE';
  $('f-name').value = localStorage.getItem('nox-name') || '';
  $('f-code').value = localStorage.getItem('nox-code') || '';
  $('f-isdm').onchange = () => document.getElementById('dm-pass')!.classList.toggle('hidden', !$('f-isdm').checked);
  return new Promise((res) => {
    const go = async () => {
      const name = $('f-name').value.trim().toUpperCase(); const code = $('f-code').value.trim();
      if (!name) { $('f-msg').textContent = 'CALLSIGN REQUIRED'; return; }
      $('f-msg').textContent = 'CONNECTING...';
      const r = await net.join(name, code, $('f-isdm').checked ? $('f-pass').value : undefined);
      if (!r.ok) { $('f-msg').textContent = r.error || 'ERROR'; return; }
      localStorage.setItem('nox-name', name); localStorage.setItem('nox-code', code);
      box.classList.add('hidden'); res({ name, dm: r.dm });
    };
    $('f-go').onclick = go;
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
}
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));

main();
