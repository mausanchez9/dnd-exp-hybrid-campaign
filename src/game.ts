// Núcleo del juego: mapas, jugadores, interacción, combate.
import { Application, Container, Graphics, Rectangle } from 'pixi.js';
import { Board, loadMap, loadSprite, Actor, type MapData } from './board';
import { type Hex, key, hexDist, facing } from './hex';
import type { Net, PlayerState, World, EnemyState, CombatState, LogEntry, DmgEvent, DmCmd } from './net';
import { BG_ITEMS, bgKey, ITEMS, LOOT, ENEMIES, FISTS, ZONES, LOOKS, enemyTag, mkItem, rollDice, bon, type Sheet, type ItemInst, type Zone } from './data';
import { type Inv, createInvUI, type InvUI, activeWeapon, attackBonus, hitChance, armorDR, findItem, removeItem, carryMax, weight, autoPlace, packSize } from './inventory';
import { Hud } from './hudui';
import * as UI from './panels';
import { Trading } from './trade';
import { Ship } from './ship';
import { sfx } from './sfx';

const W = 640, SCENE_H = 310;
type SpriteSet = Awaited<ReturnType<typeof loadSprite>>;
interface Save { bgItems?: string; look?: string; sheet: Sheet; inv: Inv; body: { hp: number; maxhp: number; zones: Partial<Record<Zone, number>>; bleed: number; dead: boolean; stun?: boolean }; map: string; q?: number; r?: number; aboard?: boolean }

export class Game {
  app!: Application; board?: Board; hud = new Hud(); inv!: InvUI; trading!: Trading; ship!: Ship;
  sprites: Record<string, SpriteSet> = {};
  me!: PlayerState; save!: Save; players: Record<string, PlayerState> = {}; world: World;
  hover?: Hex; preview: Hex[] = []; tracer = new Graphics(); loading = false; lastDice = 0; lastFx = 0; aiBusy = false;
  throwing: ItemInst | null = null; private wasFight = false; pending: (() => void) | null = null; private lastTurnKey = ''; private seenDmg = new Set<string>();
  fogDM = false; secret = false; logs: LogEntry[] = [];
  /** DM: unidad enemiga seleccionada ('e:guard1'); clic derecho la mueve o ataca con ella */
  sel?: string; private selTurnKey = '';
  constructor(public net: Net, public dm: boolean, public name: string, sheet: Sheet) {
    this.world = net.world();
    const k = 'nox-save-' + name; const s = localStorage.getItem(k);
    this.save = s ? JSON.parse(s) : { sheet, inv: { pockets: [], pack: [], slots: {} }, body: { hp: sheet.hp, maxhp: sheet.hp, zones: {}, bleed: 0, dead: false }, map: 'blockc' };
    if (sheet.imported) { this.save.sheet = sheet; this.save.body.maxhp = sheet.hp; this.save.body.hp = Math.min(this.save.body.hp, sheet.hp); }
  }
  get sheet() { return this.save.sheet; }
  /** catálogo de objetos (pruebas y herramientas) */
  itemsCatalog() { return ITEMS; }
  /** objeto inicial del antecedente: una sola vez por antecedente importado */
  grantBackground() {
    const k = bgKey(this.sheet.background || ''); const list = BG_ITEMS[k]; if (!list || this.save.bgItems === k || this.dm) return;
    const names: string[] = [];
    for (const [id, extra] of list) { const it = mkItem(id, extra); if (autoPlace(this.save.inv.pockets, 4, 2, it) || (packSize(this.save.inv)[0] > 0 && autoPlace(this.save.inv.pack, ...packSize(this.save.inv), it))) names.push(ITEMS[id].name); }
    this.save.bgItems = k; this.persist(); if (names.length) this.localLog(`> From your past: ${names.join(', ')}.`);
  }
  persist() { localStorage.setItem('nox-save-' + this.name, JSON.stringify(this.save)); this.publish(); }
  myId() { return 'p:' + this.net.uid; }

  // ================================================================ arranque
  async start() {
    this.app = new Application();
    await this.app.init({ width: W, height: 410, background: 0x050607, antialias: false, roundPixels: true, resolution: 1 });
    document.getElementById('game')!.appendChild(this.app.canvas);
    for (const k of ['inmate', 'guard', 'brann', 'drone']) this.sprites[k] = await loadSprite(k);
    const world = new Container(); world.label = 'world'; this.app.stage.addChild(world);
    const mask = new Graphics().rect(0, 0, W, SCENE_H).fill(0xffffff); world.mask = mask; this.app.stage.addChild(mask);
    await this.hud.init(SCENE_H); this.app.stage.addChild(this.hud.root);
    const L = await (await fetch(`${import.meta.env.BASE_URL}ui/panel_inv.json`)).json();
    this.inv = createInvUI(document.getElementById('inv')!, L, {
      inv: () => this.save.inv, sheet: () => this.sheet, body: () => this.save.body, save: () => { this.persist(); this.updateHud(); },
      saveContainer: (id, items) => this.net.setWorld(`containers/${id}`, { items, opened: true }), log: (t) => this.localLog(t),
      useItem: (it) => this.useItem(it), inCombat: () => !!this.combat(), spendAP: (n) => this.spendAP(n), canSpend: (n) => this.canSpend(n), enemyDef: () => 12,
    });
    this.me = { uid: this.net.uid, name: this.sheet.name, dm: this.dm, map: this.save.map, q: 0, r: 0, dir: 2, moving: false, t: Date.now(),
      ...this.save.body, def: this.sheet.def, ini: this.sheet.ini, ap: 5 + bon(this.sheet.attrs.AGI), weapon: '', atk: 0, aboard: !!this.save.aboard, look: this.save.look || 'inmate' };
    if (this.save.look && this.save.look !== 'inmate') await this.loadLook(this.save.look);
    this.net.onLog((l) => this.onLog(l));
    this.net.onWorld((w) => this.onWorld(w));
    this.net.onPlayers((p) => this.onPlayers(p));
    await this.enterMap(this.save.map, this.save.q !== undefined ? [this.save.q, this.save.r!] : undefined);
    this.net.log(`> ${this.sheet.name}${this.dm ? ' [DM]' : ''} connected.`);
    this.trading = new Trading(this); this.ship = new Ship(this);
    document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.key, #hotspots div, .task, .unit, .zonebtn, .skill, .it.act, .st .key')) sfx('click'); }, true);
    this.bindInput(); this.bindButtons(); if (this.dm) UI.roster(this);
    this.ship.restore(); this.grantBackground();
    this.app.ticker.add(() => this.tick());
    setInterval(() => this.combatWatch(), 400);
  }

  // ================================================================ mapas
  async enterMap(id: string, at?: [number, number], spawnW?: number[]) {
    this.loading = true; this.inv.close(); UI.closeAll(); this.hover = undefined; this.preview = []; this.sel = undefined; UI.tooltip(this, undefined, 0, 0);
    const { data, tex } = await loadMap(id);
    const worldC = this.app.stage.getChildByLabel('world') as Container;
    if (this.board) { this.tracer.parent?.removeChild(this.tracer); worldC.removeChild(this.board.root); this.board.destroy(); }
    const b = new Board(data, tex); this.board = b; worldC.addChild(b.root); b.top.addChild(this.tracer);
    b.fogOn = !this.dm; b.setDoors(this.world.doors[id]);
    this.ensureEnemies(data);
    let h: Hex | undefined = at ? b.map.get(at[0], at[1]) : undefined;
    if (!h || h.b) {
      const cells = data.spawns.cells as number[][] | undefined;
      const hash = [...this.name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
      const sp = spawnW || (cells && !this.dm ? cells[hash % cells.length] : (data.spawns.default as number[]));
      const occ = this.occupied();
      h = b.map.hexes.filter((x) => !x.b && !occ.has(key(x.q, x.r))).sort((p, q) => Math.hypot(p.wx - sp[0], p.wy - sp[1]) - Math.hypot(q.wx - sp[0], q.wy - sp[1]))[0];
    }
    this.save.map = id; this.save.q = h.q; this.save.r = h.r;
    Object.assign(this.me, { map: id, q: h.q, r: h.r, moving: false });
    const mine = this.addActor(this.myId(), this.lookOf(this.save.look), h, `${this.sheet.name}`, 'me');
    mine.onStep = (hx) => this.onMyStep(hx);
    mine.onArrive = () => this.onMyArrive();
    mine.setDead(this.save.body.dead, true);
    if (this.dm) { mine.view.alpha = 0.35; mine.label.textContent = 'DM'; }
    this.syncPlayers(); this.syncEnemies();
    this.refreshFog(); b.centerOn(h.x, h.y, false);
    this.persist(); this.loading = false; this.updateHud();
    this.localLog(`> ${data.name}`); UI.refreshRoster(this);
  }
  addActor(id: string, kind: string, h: Hex, name: string, cls: string) {
    const b = this.board!; let a = b.actors.get(id);
    if (a && a.kind === kind) return a;
    if (a) { h = a.hex; this.removeActor(id); }   // cambió de aspecto: se vuelve a crear en el mismo lugar
    a = new Actor(id, this.sprites[kind], h, name, cls, kind === 'drone'); a.kind = kind; b.actors.set(id, a); b.layer.addChild(a.view); return a;
  }
  /** sprite del aspecto si ya cargó; si no, el estándar */
  lookOf(look?: string) { return look && this.sprites[look] ? look : 'inmate'; }
  private loadingLooks = new Set<string>();
  async loadLook(look: string) {
    if (this.sprites[look] || this.loadingLooks.has(look) || !LOOKS.some((l) => l.id === look)) return;
    this.loadingLooks.add(look);
    try { this.sprites[look] = await loadSprite(look); } catch { return; } finally { this.loadingLooks.delete(look); }
    this.syncPlayers(); if (this.save.look === look) this.remakeMe();
  }
  /** vuelve a crear mi personaje con el aspecto elegido, en el mismo lugar */
  private remakeMe() {
    const me = this.board?.actors.get(this.myId()); const k = this.lookOf(this.save.look); if (!me || me.kind === k) return;
    const m = this.addActor(this.myId(), k, me.hex, this.sheet.name, 'me'); m.onStep = (hx) => this.onMyStep(hx); m.onArrive = () => this.onMyArrive();
    m.setDead(this.save.body.dead, true); if (this.dm) { m.view.alpha = 0.35; m.label.textContent = 'DM'; }
  }
  /** el jugador elige su aspecto (hasta que lleguen los personajes definitivos) */
  async setLook(look: string) { this.save.look = look; this.me.look = look; this.persist(); await this.loadLook(look); this.remakeMe(); }
  removeActor(id: string) { const a = this.board?.actors.get(id); if (a) { a.destroy(); this.board!.actors.delete(id); } }
  ensureEnemies(data: MapData) {
    for (const e of data.enemies) if (!this.world.enemies[e.id] && !this.world.spawned?.[e.id]) {
      const h = this.board!.map.nearestWorld(e.w[0], e.w[1]); const d = ENEMIES[e.kind];
      const st: EnemyState = { id: e.id, kind: e.kind, map: data.id, q: h.q, r: h.r, dir: 6, hp: d.hp, maxhp: d.hp, zones: {}, bleed: 0, dead: false, ammo: d.weapon.mag };
      this.net.setWorld(`enemies/${e.id}`, st); this.net.setWorld(`spawned/${e.id}`, true);
    }
  }
  /** casilla según el estado compartido (no la de la animación, que va por detrás mientras camina) */
  hexOf(id: string): Hex | undefined {
    const b = this.board; if (!b) return undefined;
    if (id.startsWith('e:')) { const e = this.world.enemies?.[id.slice(2)]; return e ? b.map.get(e.q, e.r) : undefined; }
    if (id === this.myId()) return b.map.get(this.me.q, this.me.r);
    const p = this.players[id.slice(2)]; return p ? b.map.get(p.q, p.r) : undefined;
  }
  /** ruta que se detiene antes de una casilla ocupada: nadie termina encima de otro */
  pathFor(from: Hex, to: Hex, mover: string) {
    const occ = this.occupied(mover); const p = this.board!.map.path(from, to, occ);
    if (p.length > 1 && occ.has(key(to.q, to.r))) p.pop();
    return p;
  }
  occupied(except?: string) {
    const s = new Set<string>(); const b = this.board; if (!b) return s;
    // posición compartida, no la de la animación: un personaje que todavía camina en pantalla ya ocupa su destino
    for (const [id, a] of b.actors) if (id !== except && !this.isDead(id) && !(id === this.myId() && this.dm)) { const h = this.hexOf(id) || a.hex; s.add(key(h.q, h.r)); }
    return s;
  }

  // ================================================================ sincronización
  onPlayers(p: Record<string, PlayerState>) { this.players = p; this.syncPlayers(); UI.refreshOpen(this); this.trading?.update(); this.ship?.update(); }
  syncPlayers() {
    const b = this.board; if (!b || this.loading) return;
    for (const [uid, st] of Object.entries(this.players)) {
      if (uid === this.net.uid) continue; const id = 'p:' + uid;
      if (st.map !== b.data.id || st.dm || st.aboard) { this.removeActor(id); continue; }
      const h = b.map.get(st.q, st.r); if (!h) continue;
      if (st.look && !this.sprites[st.look]) void this.loadLook(st.look);
      const a = this.addActor(id, this.lookOf(st.look), h, st.name + (st.dm ? ' [DM]' : ''), st.dm ? 'dm' : '');
      if (a.hex !== h && !a.moving) { const p = b.map.path(a.hex, h); if (p.length > 1 && p.length < 12) a.walk(p); else { a.hex = h; a.place(h.x, h.y); } }
      if (!a.moving) a.dir = st.dir;
      a.setDead(!!st.dead, a.animT === 0);
    }
    for (const id of [...b.actors.keys()]) if (id.startsWith('p:') && id !== this.myId() && (!this.players[id.slice(2)] || this.players[id.slice(2)].map !== b.data.id)) this.removeActor(id);
  }
  onWorld(w: World) {
    this.world = w; const b = this.board; if (!b || this.loading) return;
    // sonidos: puertas que cambian y el combate que empieza en mi mapa
    const ds = w.doors[b.data.id] || {}; if (Object.keys(b.data.doors).some((id) => !!ds[id]?.open !== !!b.doorOpen[id])) sfx('door');
    const fight = !!(w.combat?.active && w.combat.map === b.data.id); if (fight && !this.wasFight) sfx('alarm'); this.wasFight = fight;
    b.setDoors(w.doors[b.data.id]); this.syncEnemies(); this.refreshFog();
    // daño recibido
    const box = w.dmg?.[this.net.uid];
    if (box) for (const [k, e] of Object.entries(box)) {
      if (this.seenDmg.has(k)) continue; this.seenDmg.add(k);   // setWorld vuelve a llamar a onWorld: sin esto se aplicaría dos veces
      this.net.setWorld(`dmg/${this.net.uid}/${k}`, null); this.takeHit(e);
    }
    const oc = this.inv.containerId(); if (oc) this.inv.syncContainer(w.containers?.[oc]?.items || []);
    for (const [k, c] of Object.entries(w.dmcmd?.[this.net.uid] || {})) {
      if (this.seenDmg.has(k)) continue; this.seenDmg.add(k); this.net.setWorld(`dmcmd/${this.net.uid}/${k}`, null); this.applyDmCmd(c);
    }
    for (const [k, m] of Object.entries(w.whisper?.[this.net.uid] || {})) {
      if (this.seenDmg.has(k)) continue; this.seenDmg.add(k); this.net.setWorld(`whisper/${this.net.uid}/${k}`, null); UI.whisper(m.text);
    }
    // efectos (disparos)
    if (w.fx && w.fx.t > this.lastFx && w.fx.map === b.data.id) { this.lastFx = w.fx.t; this.showFx(w.fx); }
    this.updateHud(); UI.refreshOpen(this); UI.refreshRoster(this); this.trading?.update(); this.ship?.update();
  }
  syncEnemies() {
    const b = this.board!; if (!b) return;
    for (const e of Object.values(this.world.enemies || {})) {
      const id = 'e:' + e.id;
      if (e.map !== b.data.id) { this.removeActor(id); continue; }
      const h = b.map.get(e.q, e.r); if (!h) continue;
      const d = ENEMIES[e.kind];
      const a = this.addActor(id, d.sprite, h, this.dm ? `${enemyTag(e.id)} · ${d.name}` : d.name, 'enemy');
      if (a.hex !== h && !a.moving) { const p = b.map.path(a.hex, h); if (p.length > 1 && p.length < 40) a.walk(p); else { a.hex = h; a.place(h.x, h.y); } }
      if (!a.moving) a.dir = e.dir;
      a.setDead(!!e.dead, a.animT === 0);
    }
    for (const id of [...b.actors.keys()]) if (id.startsWith('e:') && !this.world.enemies?.[id.slice(2)]) this.removeActor(id);
    if (this.sel && !b.actors.has(this.sel)) this.sel = undefined;
  }
  publish() {
    const w = activeWeapon(this.save.inv);
    Object.assign(this.me, this.save.body, { name: this.sheet.name, def: this.sheet.def, ini: this.sheet.ini,
      weapon: w ? w.id : '', atk: attackBonus(this.sheet, w), t: Date.now(),
      dr: Object.fromEntries(ZONES.map((z) => [z.id, armorDR(this.save.inv, z.id)])) });
    this.net.update(this.me);
  }

  // ================================================================ bucle
  tick() {
    const b = this.board; if (!b || this.loading) return;
    const now = performance.now();
    for (const a of b.actors.values()) {
      a.tick(now);
      const vis = a.id === this.myId() || a.id.startsWith('p:') || b.isVisible(a.hex) || this.dm;
      a.view.visible = vis; a.label.style.display = vis && !this.isDead(a.id) ? '' : 'none'; a.label.classList.toggle('sel', a.id === this.sel);
      a.label.style.left = `${Math.round(a.view.x - b.camX)}px`; a.label.style.top = `${Math.round(a.view.y - b.camY) - 64}px`;
    }
    b.sort();
    const mine = b.actors.get(this.myId());
    if (mine && b.follow) b.centerOn(mine.view.x, mine.view.y);
    this.drawOverlay();
  }
  drawOverlay() {
    const b = this.board!, g = b.overlay; g.clear(); const mine = b.actors.get(this.myId()); const c = this.combat();
    const here = !!c && c.map === b.data.id;
    if (here) {
      // casillas alcanzables con los AP restantes (solo en mi turno)
      if (this.myTurn() && mine && !mine.moving) {
        const reach = this.reachable(mine.hex, Math.floor(c!.ap / this.moveCost()));
        for (const h of reach) g.poly(h.poly.flat()).fill({ color: 0x43b7c7, alpha: 0.07 }).stroke({ color: 0x43b7c7, alpha: 0.25, width: 1 });
      }
      // marca del turno actual
      const cur = b.actors.get(c!.order[c!.turn]); if (cur) g.poly(cur.hex.poly.flat()).stroke({ color: c!.order[c!.turn].startsWith('e:') ? 0xff5847 : 0xffdb73, alpha: 0.9, width: 1 });
    }
    // DM: unidad seleccionada (pulso ámbar), su alcance y su ruta
    const su = this.dm && this.sel ? b.actors.get(this.sel) : undefined;
    if (su && !this.isDead(su.id)) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 160);
      g.poly(su.hex.poly.flat()).fill({ color: 0xffdb73, alpha: 0.12 + 0.2 * pulse }).stroke({ color: 0xffdb73, alpha: 0.65 + 0.35 * pulse, width: 2 });
      const unitTurn = here && c!.order[c!.turn] === su.id;
      if (unitTurn && !su.moving) for (const h of this.reachable(su.hex, c!.ap, su.id)) g.poly(h.poly.flat()).fill({ color: 0xff5847, alpha: 0.06 }).stroke({ color: 0xff5847, alpha: 0.22, width: 1 });
      const victim = this.hover && this.actorAt(this.hover, (a) => a.id.startsWith('p:') && a.id !== this.myId() && !this.isDead(a.id));
      if (victim) g.moveTo(su.view.x, su.view.y - 24).lineTo(victim.view.x, victim.view.y - 24).stroke({ color: 0xff5847, alpha: 0.8, width: 1 });
      else if (this.hover && !su.moving && !this.hover.b) {
        const k = `${su.id}:${key(su.hex.q, su.hex.r)}>${key(this.hover.q, this.hover.r)}`;
        if (this.unitPreviewKey !== k) { this.unitPreviewKey = k; this.unitPreview = this.pathFor(su.hex, this.hover, su.id); }
        const lim = here ? (unitTurn ? c!.ap : 0) : 99;
        this.unitPreview.slice(1).forEach((h, i) => g.poly(h.poly.flat()).fill({ color: i < lim ? 0xffdb73 : 0x5a5a5a, alpha: 0.16 }).stroke({ color: i < lim ? 0xffdb73 : 0x8a8a8a, alpha: 0.5, width: 1 }));
      }
    } else if (mine && !mine.moving && this.hover && !this.throwing) {
      if (!this.preview.length || this.preview[0] !== mine.hex) this.preview = this.hover.b ? [] : this.pathFor(mine.hex, this.hover, this.myId());
      const lim = here && this.myTurn() ? Math.floor(c!.ap / this.moveCost()) : here && !this.dm ? 0 : 99;
      this.preview.slice(1).forEach((h, i) => g.poly(h.poly.flat()).fill({ color: i < lim ? 0x43b7c7 : 0xff5847, alpha: 0.18 }).stroke({ color: i < lim ? 0x8fd3dc : 0xff5847, alpha: 0.55, width: 1 }));
    }
    // granada: casillas que alcanza la explosión (rojo si no se puede lanzar ahí)
    if (this.throwing && this.hover && mine) {
      const from = this.hexOf(this.myId())!; const ok = hexDist(from, this.hover) <= 6 && b.los(from.wx, from.wy, this.hover.wx, this.hover.wy);
      for (const h of b.map.hexes) if (hexDist(h, this.hover) <= 1 && b.los(this.hover.wx, this.hover.wy, h.wx, h.wy)) g.poly(h.poly.flat()).fill({ color: ok ? 0xff7a0d : 0xff5847, alpha: ok ? 0.28 : 0.12 }).stroke({ color: ok ? 0xffb15a : 0xff5847, alpha: 0.7, width: 1 });
    }
    if (this.hover) g.poly(this.hover.poly.flat()).stroke({ color: this.hover.b ? 0xff5847 : 0xffdb73, alpha: 0.9, width: 1 });
    if (mine) g.poly(mine.hex.poly.flat()).stroke({ color: 0x8fd3dc, alpha: 0.6, width: 1 });
  }
  private unitPreview: Hex[] = []; private unitPreviewKey = '';
  /** primer actor parado en la casilla h que cumpla la condición */
  actorAt(h: Hex, ok: (a: Actor) => boolean = () => true) { for (const a of this.board?.actors.values() || []) if (a.hex === h && ok(a)) return a; return undefined; }
  reachable(from: Hex, steps: number, except = this.myId()) {
    const b = this.board!; const seen = new Map<string, number>([[key(from.q, from.r), 0]]); const q: Hex[] = [from]; const out: Hex[] = []; const occ = this.occupied(except);
    while (q.length) { const h = q.shift()!; const d = seen.get(key(h.q, h.r))!; if (d >= steps) continue;
      for (const n of b.map.neighbors(h)) { const k = key(n.q, n.r); if (seen.has(k) || occ.has(k)) continue; seen.set(k, d + 1); q.push(n); out.push(n); } }
    return out;
  }
  refreshFog() {
    const b = this.board; if (!b) return; b.fogOn = !(this.dm && !this.fogDM);
    const mine = b.actors.get(this.myId()); if (!mine) return;
    b.computeFog([mine.hex]);
  }

  // ================================================================ entrada
  bindInput() {
    const st = this.app.stage; st.eventMode = 'static'; st.hitArea = new Rectangle(0, 0, W, SCENE_H);
    st.on('pointermove', (e) => { const p = e.global; this.hover = p.y < SCENE_H ? (this.throwing ? this.board?.pick(p.x, p.y) : this.pickAt(p.x, p.y)) : undefined; this.preview = []; UI.tooltip(this, this.hover, p.x, p.y); });
    st.on('pointerleave', () => { this.hover = undefined; UI.tooltip(this, undefined, 0, 0); });
    st.on('pointertap', (e) => { if (e.button === 0) this.click(e.shiftKey); });
    st.on('rightclick', () => { if (this.dm) this.dmCommand(); });
    this.app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    const keys = new Set<string>();
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
      keys.add(e.key);
      if (e.key === 'i' || e.key === 'I') this.toggleInv();
      if (e.key === 'c' || e.key === 'C') { this.board!.follow = true; }
      if (e.key === 'Escape') { this.inv.close(); UI.closeAll(); if (this.throwing) { this.throwing = null; this.localLog('> Throw cancelled.'); } }
      if (e.key === ' ' && (this.myTurn() || this.dmTurn())) { e.preventDefault(); this.endTurn(); }
      if (this.dm && (e.key === 'u' || e.key === 'U')) UI.toggleRoster();
      if (this.dm && e.key === 'Tab') { e.preventDefault(); this.cycleUnit(e.shiftKey ? -1 : 1); }
      if (['1', '2', '3', '4'].includes(e.key)) { const it = this.save.inv.slots[('q' + e.key) as 'q1']; if (it) this.useItem(it, true); }
      if (e.key === 'r' || e.key === 'R') { if (!this.inv.isOpen()) this.reload(); }
    });
    addEventListener('keyup', (e) => keys.delete(e.key));
    this.app.ticker.add(() => {
      const v = 6; const b = this.board; if (!b) return;
      if (keys.has('ArrowLeft') || keys.has('a')) b.pan(-v, 0); if (keys.has('ArrowRight') || keys.has('d')) b.pan(v, 0);
      if (keys.has('ArrowUp') || keys.has('w')) b.pan(0, -v); if (keys.has('ArrowDown') || keys.has('s')) b.pan(0, v);
    });
  }
  /** lo que hay bajo el cursor: primero el cuerpo de un personaje (no solo su casilla), luego el piso */
  pickAt(sx: number, sy: number): Hex | undefined {
    const b = this.board; if (!b) return undefined;
    let best: Actor | undefined;
    for (const a of b.actors.values()) {
      if (a.id === this.myId() || !a.view.visible) continue;
      // caja del cuerpo alrededor de los pies (el cuadro del sprite es mucho más grande que el personaje)
      const fx = a.view.x - b.camX, fy = a.view.y - b.camY; const top = a.flying ? -62 : (a.dead ? -14 : -58), bot = a.flying ? -18 : 2;
      const half = a.dead ? 22 : 11;
      const inside = sx >= fx - half && sx <= fx + half && sy >= fy + top && sy <= fy + bot;
      if (inside && (!best || a.view.zIndex > best.view.zIndex)) best = a;
    }
    const px = sx + b.camX, py = sy + b.camY;
    if (best && !best.id.startsWith('p:')) return best.hex;
    // puertas: toda la reja o la hoja en pantalla es clicable (antes solo la franja del piso; el DM no podía abrir celdas)
    // y ganan sobre un recluso parado detrás de la reja
    for (const [id, d] of Object.entries(b.data.doors)) if (!b.doorOpen[id] && b.boxHit(d.rect, 1.4, px, py)) {   // solo cerradas: abiertas no se dibujan
      const dh = b.map.hexes.filter((h) => h.door === id); if (!dh.length) continue;
      const cx = (d.rect[0] + d.rect[2]) / 2, cy = (d.rect[1] + d.rect[3]) / 2;
      return dh.sort((p, q) => Math.hypot(p.wx - cx, p.wy - cy) - Math.hypot(q.wx - cx, q.wy - cy))[0];
    }
    if (best) return best.hex;
    // contenedores: todo su volumen en pantalla es clicable (las casillas de debajo son sólidas)
    for (const ct of b.data.containers) if (b.boxHit(ct.rect, 1.3, px, py)) { const h = b.hexNearRect(ct.rect); if (b.isVisible(h) || this.dm) return h; }
    return b.pick(sx, sy);
  }
  click(shift = false) {
    const b = this.board, h = this.hover; if (!b || !h || this.loading) return;
    const mine = b.actors.get(this.myId()); if (!mine || this.save.body.dead) return;
    if (this.throwing) return this.throwGrenade(h);   // antes un clic en el piso caminaba en vez de lanzar
    const c = this.combat(); const inCombatHere = c && c.map === b.data.id;
    // ¿un enemigo?
    const target = this.actorAt(h, (a) => a.id.startsWith('e:') && !this.isDead(a.id) && (b.isVisible(h) || this.dm));
    // DM: clic izquierdo sobre un enemigo lo selecciona (el clic derecho le da órdenes)
    if (target) return this.dm ? this.selectUnit(target.id, false) : this.aimAt(target.id);
    // otro recluso: pedirle un trueque
    const mate = this.actorAt(h, (a) => a.id.startsWith('p:') && a.id !== this.myId() && !this.isDead(a.id));
    if (mate && !this.dm) return this.trading.request(mate.id.slice(2));
    if (inCombatHere && !this.myTurn() && !this.dm) return this.localLog('> Not your turn.');
    // cadáver (botín)
    const corpse = [...b.actors.values()].find((a) => a.id.startsWith('e:') && a.hex === h && this.isDead(a.id));
    if (corpse) return this.interactWhenAdjacent(h, [h.wx - 0.3, h.wy - 0.3, h.wx + 0.3, h.wy + 0.3], () => this.openContainer('body_' + corpse.id.slice(2), 'BODY: ' + ENEMIES[this.world.enemies[corpse.id.slice(2)].kind].name, LOOT[ENEMIES[this.world.enemies[corpse.id.slice(2)].kind].loot]));
    // puerta
    if (h.door && (!b.doorOpen[h.door] || shift)) { const d = b.data.doors[h.door]; return this.interactWhenAdjacent(h, d.rect, () => this.useDoor(h.door!)); }
    // contenedor
    const ci = b.rectAt(h.wx, h.wy, b.data.containers.map((c) => c.rect), 0.7);
    if (ci >= 0) { const cdef = b.data.containers[ci]; return this.interactWhenAdjacent(h, cdef.rect, () => this.openContainer(cdef.id, cdef.label, LOOT[cdef.loot])); }
    // abordar la nave
    if (b.data.board && b.rectAt(h.wx, h.wy, [b.data.board.rect], 0.4) >= 0) return this.interactWhenAdjacent(h, b.data.board.rect, () => this.ship.boardClicked());
    if (h.b) return;
    this.moveTo(h);
  }
  moveTo(h: Hex) {
    const b = this.board!, mine = b.actors.get(this.myId())!; if (mine.moving) return;
    let p = this.pathFor(mine.hex, h, this.myId()); if (p.length < 2) return;
    const c = this.combat();
    if (c && c.map === b.data.id && !this.dm) { const steps = Math.floor(c.ap / this.moveCost()); if (steps <= 0) return this.localLog('> No AP left. End your turn.'); p = p.slice(0, steps + 1); }
    if (weight(this.save.inv) > carryMax(this.sheet, this.save.inv) * 2) return this.localLog('> Overloaded. You cannot move.');
    mine.stepMs = weight(this.save.inv) > carryMax(this.sheet, this.save.inv) ? 520 : 330;
    mine.walk(p); this.me.moving = true;
  }
  onMyStep(h: Hex) {
    this.save.q = h.q; this.save.r = h.r; Object.assign(this.me, { q: h.q, r: h.r, dir: this.board!.actors.get(this.myId())!.dir });
    const c = this.combat(); if (c && c.map === this.board!.data.id && this.myTurn()) this.spendAP(this.moveCost(), true);
    this.publish(); this.refreshFog();
    // salidas
    const b = this.board!; for (const ex of b.data.exits) if (Math.hypot(h.wx - ex.at[0], h.wy - ex.at[1]) < 0.65 && b.doorOpen[ex.door]) {
      if (c && c.map === b.data.id) { this.localLog('> You cannot leave during combat.'); return; }
      this.board!.actors.get(this.myId())!.stop(); this.enterMap(ex.to, undefined, ex.spawn); return;
    }
  }
  onMyArrive() { this.me.moving = false; this.publish(); const f = this.pending; this.pending = null; if (f) f(); }
  interactWhenAdjacent(h: Hex, rect: number[], fn: () => void) {
    const b = this.board!, mine = b.actors.get(this.myId())!;
    const near = (x: Hex) => x.wx >= rect[0] - 1.0 && x.wx <= rect[2] + 1.0 && x.wy >= rect[1] - 1.0 && x.wy <= rect[3] + 1.0;
    if (near(mine.hex)) return fn();
    if (this.combat() && !this.myTurn()) return;
    const cands = b.adjacentTo(rect, 1.0).filter((x) => !this.occupied(this.myId()).has(key(x.q, x.r)));
    let best: Hex[] = []; for (const c of cands) { const p = b.map.path(mine.hex, c, this.occupied(this.myId())); if (p.length > 1 && (!best.length || p.length < best.length)) best = p; }
    if (!best.length) return this.localLog('> Cannot reach it.');
    void h; this.pending = fn; this.moveTo(best[best.length - 1]);
  }

  // ================================================================ puertas y contenedores
  useDoor(id: string) {
    const b = this.board!; const d = b.data.doors[id]; const open = !!b.doorOpen[id];
    if (!open && d.locked && !this.unlocked(id) && !this.dm) {
      if (this.dm) return this.setDoor(id, true, `> DM unlocks ${d.label || 'the door'}.`);
      if (d.locked === 'dm') return this.localLog(`> ${d.label || 'Door'} is locked from the control room.`);
      const card = findItem(this.save.inv, (it) => it.id === d.locked);
      if (card) return this.setDoor(id, true, `> ${this.sheet.name} swipes the ${ITEMS[card.id].name}.`);
      if (d.hack) return UI.confirm(this, `${d.label || 'DOOR'} // LOCKED`, `Needs ${ITEMS[d.locked!]?.name || 'clearance'}.\nTry HACKING? (DC ${d.hack})`, () => {
        const r = this.skillRoll('HACKING', d.hack!, `hacks ${d.label}`); if (r) this.setDoor(id, true, '');
      });
      return this.localLog(`> ${d.label || 'Door'} is locked.`);
    }
    if (this.combat() && !this.dm && !this.spendAP(2)) return;
    this.setDoor(id, !open, `> ${this.sheet.name} ${open ? 'closes' : 'opens'} ${d.label || 'the door'}.`);
  }
  /** DM: saltar a cualquier tablero sin pasar por las puertas */
  dmGoto(map: string) {
    if (!this.dm || this.board?.data.id === map) return;
    const c = this.combat(); if (c) this.localLog(`> Combat is still running in ${c.map.toUpperCase()}: enemies there play on their own until you come back.`);
    this.enterMap(map);
  }
  unlocked(id: string) { return !!this.world.unlocked?.[this.board!.data.id]?.[id]; }
  setDoor(id: string, open: boolean, msg: string) {
    const occ = this.board!.data.hexes.some((h) => h.door === id && this.occupied().has(key(h.q, h.r)));
    if (!open && occ) return this.localLog('> Something is in the way.');
    if (open) this.net.setWorld(`unlocked/${this.board!.data.id}/${id}`, true);
    this.net.setWorld(`doors/${this.board!.data.id}/${id}`, { open }); if (msg) this.net.log(msg);
  }
  openContainer(id: string, label: string, loot: [string, Partial<ItemInst>?][] | undefined) {
    let c = this.world.containers?.[id];
    if (this.save.body.dead) return;
    if (!c) { const list: ItemInst[] = []; for (const [iid, extra] of loot || []) autoPlace(list, 8, 6, mkItem(iid, extra)); c = { items: list, opened: true }; this.net.setWorld(`containers/${id}`, c); }
    const items = JSON.parse(JSON.stringify(c.items || [])) as ItemInst[];
    this.inv.open({ id, label, items });
  }
  toggleInv() { if (this.inv.isOpen()) this.inv.close(); else { UI.closeAll(); this.inv.open(); } this.updateHud(); }

  // ================================================================ objetos
  useItem(it: ItemInst, quick = false) {
    const d = ITEMS[it.id]; const body = this.save.body; if (body.dead) return;
    if ((d.weapon || d.type === 'armor' || d.type === 'bag') && this.combat() && !this.spendAP(2)) return;
    if (d.type === 'med') {
      if (this.combat() && !this.spendAP(quick ? 2 : 4)) return;
      const heal = rollDice(d.heal || '0').total; body.hp = Math.min(body.maxhp, body.hp + heal);
      if (d.stopsBleed) body.bleed = 0;
      it.uses = (it.uses ?? 1) - 1; if (it.uses <= 0) removeItem(this.save.inv, it.uid);
      this.net.log(`> ${this.sheet.name} uses ${d.name}${heal ? ` (+${heal} HP)` : ''}${d.stopsBleed ? ', bleeding stopped' : ''}.`);
      this.persist(); this.updateHud(); this.inv.refresh(); return;
    }
    if (d.type === 'grenade') { this.throwing = it; this.localLog('> Click a hex to throw the grenade (4 AP). ESC cancels.'); this.inv.close(); return; }
    if (d.weapon) { // equipar en la ranura que corresponda
      const inv = this.save.inv; const slot = d.weapon.skill === 'MELEE' ? 'melee' : (!inv.slots.primary ? 'primary' : d.weapon.two ? 'primary' : 'secondary');
      const prev = inv.slots[slot]; removeItem(inv, it.uid); inv.slots[slot] = it;
      if (prev) { if (!autoPlace(inv.pockets, 4, 2, prev) && !(packSize(inv)[0] && autoPlace(inv.pack, ...packSize(inv), prev))) { inv.slots[slot] = prev; autoPlace(inv.pockets, 4, 2, it); } }
      this.persist(); this.updateHud(); this.inv.refresh(); return;
    }
    if (d.type === 'armor' || d.type === 'bag') {
      const inv = this.save.inv; const slot = d.type === 'armor' ? 'armor' : 'back';
      if (slot === 'back' && inv.pack.length) return this.localLog('> Empty your backpack first.');
      const prev = inv.slots[slot]; removeItem(inv, it.uid); inv.slots[slot] = it;
      if (prev && !autoPlace(inv.pockets, 4, 2, prev) && !(packSize(inv)[0] && autoPlace(inv.pack, ...packSize(inv), prev))) { inv.slots[slot] = prev; autoPlace(inv.pockets, 4, 2, it); }
      this.persist(); this.updateHud(); this.inv.refresh();
    }
  }
  reload() {
    const w = activeWeapon(this.save.inv); if (!w) return; const d = ITEMS[w.id].weapon!; if (!d.mag || !d.ammo) return;
    if ((w.ammo ?? 0) >= d.mag) return this.localLog('> Already loaded.');
    const box = findItem(this.save.inv, (it) => it.id === d.ammo && (it.qty || 0) > 0); if (!box) return this.localLog(`> No ${ITEMS[d.ammo].name}.`);
    if (this.combat() && !this.spendAP(2)) return;
    const need = d.mag - (w.ammo ?? 0); const take = Math.min(need, box.qty || 0); w.ammo = (w.ammo ?? 0) + take; box.qty! -= take;
    if (!box.qty) removeItem(this.save.inv, box.uid);
    this.net.log(`> ${this.sheet.name} reloads the ${ITEMS[w.id].name}.`); this.persist(); this.updateHud(); this.inv.refresh();
  }

  // ================================================================ combate
  combat(): CombatState | null { const c = this.world.combat; return c && c.active ? c : null; }
  myTurn() { const c = this.combat(); return !!c && c.order[c.turn] === this.myId() && !this.save.body.dead; }
  moveCost() { const z = this.save.body.zones; const leg = (zz: Zone) => (z[zz] || 0) >= this.save.body.maxhp * 0.5; return (leg('lleg') || leg('rleg') || weight(this.save.inv) > carryMax(this.sheet, this.save.inv)) ? 2 : 1; }
  spendAP(n: number, silent = false) {
    const c = this.combat(); if (!c) return true;
    if (!this.myTurn() && !(this.dm && c.order[c.turn].startsWith('e:'))) { if (!silent) this.localLog('> Not your turn.'); return false; }
    if (c.ap < n) { if (!silent) this.localLog(`> Needs ${n} AP (you have ${c.ap}).`); return false; }
    this.setAP(c.ap - n); this.updateHud(); return true;
  }
  // ================================================================ DM: herramientas de mesa
  /** una orden del DM para el jugador uid (la aplica el cliente de ese jugador, que es dueño de su ficha) */
  dmSend(uid: string, c: Omit<DmCmd, 't'>) { this.net.setWorld(`dmcmd/${uid}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, { ...c, t: Date.now() }); }
  whisperTo(uid: string, text: string) { if (text.trim()) this.net.setWorld(`whisper/${uid}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, { text: text.trim().slice(0, 300), t: Date.now() }); }
  applyDmCmd(c: DmCmd) {
    const b = this.save.body; const name = this.sheet.name;
    if (c.kind === 'heal' && !b.dead) { b.hp = Math.min(b.maxhp, b.hp + (c.n || 5)); this.net.log(`> The DM patches up ${name} (+${c.n || 5} HP).`); }
    if (c.kind === 'full' && !b.dead) { b.hp = b.maxhp; b.bleed = 0; b.zones = {}; b.stun = false; this.net.log(`> ${name} is fully restored.`); }
    if (c.kind === 'revive') { b.dead = false; b.hp = Math.max(b.hp, Math.ceil(b.maxhp / 2)); b.bleed = 0; b.stun = false; b.zones = {}; this.board?.actors.get(this.myId())?.setDead(false); this.net.log(`> ${name} is back on their feet.`); }
    if (c.kind === 'give' && c.item && ITEMS[c.item]) {
      const d = ITEMS[c.item]; const it = mkItem(c.item, d.stack ? { qty: Math.max(1, Math.min(d.stack, c.n || d.stack)) } : {}); const inv = this.save.inv;
      const ok = autoPlace(inv.pockets, 4, 2, it) || (packSize(inv)[0] > 0 && autoPlace(inv.pack, ...packSize(inv), it));
      if (ok) this.net.log(`> ${name} receives ${d.name}${it.qty ? ` x${it.qty}` : ''}.`);
      else this.net.log(`> No room for ${d.name}: ${name}'s pockets and pack are full.`);
    }
    this.persist(); this.updateHud(); this.inv.refresh();
  }
  /** abre las 5 celdas del bloque C desde cualquier mapa */
  async openAllCells() {
    const data: MapData = this.board?.data.id === 'blockc' ? this.board.data : await (await fetch(`${import.meta.env.BASE_URL}maps/blockc/map.json`)).json();
    const ids = Object.keys(data.doors).filter((id) => /^c\d/.test(id));
    for (const id of ids) { this.net.setWorld(`unlocked/blockc/${id}`, true); this.net.setWorld(`doors/blockc/${id}`, { open: true }); }
    this.net.log('> Cell block C: all doors slide open.');
  }
  /** ¿puedo gastar n AP ahora? (fuera de combate siempre; los muertos nunca) */
  canSpend(n: number) { if (this.save.body.dead) return false; const c = this.combat(); return !c || (this.myTurn() && c.ap >= n); }
  /** AP del turno actual. setWorld ya actualiza el mundo local al instante: no se vuelve a restar aquí (antes se restaba dos veces) */
  setAP(v: number) { this.net.setWorld('combat/ap', Math.max(0, v)); }
  isDead(id: string) {
    if (id.startsWith('e:')) return !!this.world.enemies?.[id.slice(2)]?.dead;
    if (id === this.myId()) return this.save.body.dead;
    return !!this.players[id.slice(2)]?.dead;
  }
  entity(id: string) {
    if (id.startsWith('e:')) { const e = this.world.enemies[id.slice(2)]; const d = ENEMIES[e.kind];
      return { name: d.name, def: d.def + (this.combat()?.defBonus?.[id] || 0), atk: d.atk, weapon: d.weapon, ap: d.ap, ini: d.ini, hp: e.hp, dr: {} as Record<string, number> }; }
    const p = id === this.myId() ? this.me : this.players[id.slice(2)];
    const w = p?.weapon ? ITEMS[p.weapon].weapon! : FISTS;
    return { name: p?.name || '?', def: (p?.def || 10) + (this.combat()?.defBonus?.[id] || 0), atk: p?.atk || 0, weapon: w, ap: p?.ap || 5, ini: p?.ini || 0, hp: p?.hp || 0, dr: p?.dr || {} };
  }
  startCombat(reason: string) {
    const b = this.board!; if (this.combat()) return;
    const ids = [this.myId(), ...Object.values(this.players).filter((p) => p.map === b.data.id && !p.dead && !p.dm && p.uid !== this.net.uid).map((p) => 'p:' + p.uid),
      ...Object.values(this.world.enemies || {}).filter((e) => e.map === b.data.id && !e.dead).map((e) => 'e:' + e.id)].filter((id) => !(id === this.myId() && this.dm));
    const rolls = ids.map((id) => ({ id, v: rollDice('1d20').total + this.entity(id).ini }));
    rolls.sort((a, b) => b.v - a.v);
    const order = rolls.map((r) => r.id);
    this.net.log(`> COMBAT! ${reason}`);
    this.net.log(`> Initiative: ${rolls.map((r) => `${this.entity(r.id).name} ${r.v}`).join(', ')}`);
    const c: CombatState = { active: true, map: b.data.id, round: 1, order, turn: 0, ap: this.entity(order[0]).ap, defBonus: {} };
    c.ai = !Object.values(this.players).some((p) => p.dm && p.map === b.data.id);   // sin DM en el mapa, los enemigos se mueven solos
    this.net.setWorld('combat', c);
  }
  endCombat(msg = '> Combat over.') { this.net.setWorld('combat', null); this.net.log(msg); }
  endTurn() {
    const c = this.combat(); if (!c) return;
    const cur = c.order[c.turn]; const defBonus = { ...c.defBonus, [cur]: Math.floor(c.ap / 2) };
    let turn = c.turn, round = c.round;
    for (let i = 0; i < c.order.length; i++) { turn = (turn + 1) % c.order.length; if (turn === 0) round++; if (!this.isDead(c.order[turn])) break; }
    const next = c.order[turn]; let ap = this.entity(next).ap;
    const stun = next.startsWith('e:') ? this.world.enemies[next.slice(2)]?.stun : (next === this.myId() ? this.save.body.stun : this.players[next.slice(2)]?.stun);
    if (stun) { ap = 0; this.net.log(`> ${this.entity(next).name} is stunned and loses the turn.`); if (next.startsWith('e:')) this.net.setWorld(`enemies/${next.slice(2)}/stun`, false); }
    defBonus[next] = 0;
    if (next.startsWith('e:')) {
      const e = this.world.enemies[next.slice(2)];
      if (e && e.bleed && !e.dead) {
        const hp = e.hp - e.bleed; const dead = hp <= 0;
        this.net.setWorld(`enemies/${e.id}`, { ...e, hp: Math.max(0, hp), dead });
        this.net.log(`> ${ENEMIES[e.kind].name} bleeds (-${e.bleed})${dead ? ' and goes down.' : '.'}`);
      }
    }
    const nc: CombatState = { ...c, turn, round, ap, defBonus };
    // refuerzos: el sargento llega en la ronda 4 (si el combate sigue). Va dentro del mismo combate escrito:
    // antes spawnBrann() escribía el orden y esta línea lo pisaba, y Brann nunca tenía turno
    const final = round >= 4 && !c.brann && c.map === 'blockc' && this.board?.data.id === 'blockc' ? this.spawnBrann(nc) : nc;
    this.net.setWorld('combat', final);
    if (round !== c.round) this.net.log(`> Round ${round}.`);
  }
  /** el sargento entra por la puerta oeste; devuelve el combate con Brann al final del orden (quien llama lo escribe) */
  spawnBrann(c: CombatState): CombatState {
    const b = this.board!; const cur = this.world.enemies?.brann;
    const withBrann = { ...c, brann: true, order: [...c.order.filter((id) => id !== 'e:brann'), 'e:brann'] };
    if (cur && !cur.dead) return c.order.includes('e:brann') ? { ...c, brann: true } : withBrann;
    this.net.setWorld('doors/blockc/west', { open: true });
    const occ = this.occupied(); const h = b.map.hexes.filter((x) => !x.solid && !occ.has(key(x.q, x.r))).sort((p, q) => Math.hypot(p.wx + 9, p.wy) - Math.hypot(q.wx + 9, q.wy))[0];
    const d = ENEMIES.brann;
    const st: EnemyState = { id: 'brann', kind: 'brann', map: 'blockc', q: h.q, r: h.r, dir: 2, hp: d.hp, maxhp: d.hp, zones: {}, bleed: 0, dead: false, ammo: d.weapon.mag };
    this.net.setWorld('enemies/brann', st); this.net.setWorld('spawned/brann', true);
    this.net.log('> The west door slams open. SGT. BRANN: "Down on the floor! NOW!"');
    return withBrann;
  }
  /** vigila el combate: sangrado al empezar mi turno, IA de enemigos, fin del combate */
  combatWatch() {
    const c = this.combat(); const b = this.board; if (!c || !b) { this.aiBusy = false; return; }
    const cur = c.order[c.turn]; const key2 = `${c.round}:${c.turn}`;
    if (cur === this.myId() && this.lastTurnKey !== key2) {
      this.lastTurnKey = key2;
      if (this.save.body.bleed) { this.save.body.hp -= this.save.body.bleed; this.net.log(`> ${this.sheet.name} bleeds (-${this.save.body.bleed}).`); if (this.save.body.hp <= 0) this.die(); this.persist(); }
      if (this.save.body.dead) return this.endTurn();
      if (this.save.body.stun) { this.save.body.stun = false; this.persist(); return this.endTurn(); }
      this.localLog(`> YOUR TURN. ${c.ap} AP.`);
    }
    if (c.map !== b.data.id) return;   // el control de enemigos solo corre en el tablero del combate
    // reclusos que llegan al mapa con el combate empezado entran al final del orden
    if (this.controllerOfEnemies()) {
      const late = Object.values(this.players).filter((p) => p.map === c.map && !p.dm && !p.dead && !p.aboard && !c.order.includes('p:' + p.uid)).map((p) => 'p:' + p.uid);
      if (late.length) { this.net.setWorld('combat/order', [...c.order, ...late]); this.net.log(`> ${late.map((id) => this.entity(id).name).join(', ')} join${late.length > 1 ? '' : 's'} the fight.`); }
    }
    // fin: sin enemigos vivos en el combate
    const alive = c.order.filter((id) => id.startsWith('e:') && !this.isDead(id));
    const playersAlive = c.order.filter((id) => id.startsWith('p:') && !this.isDead(id));
    const controller = this.controllerOfEnemies();
    if (controller && (!alive.length || !playersAlive.length)) return this.endCombat(alive.length ? '> All inmates are down.' : '> Combat over. The block falls silent.');
    if (this.dm && cur.startsWith('e:') && this.selTurnKey !== key2) { this.selTurnKey = key2; if (!this.isDead(cur)) this.selectUnit(cur, true); }
    if (cur.startsWith('e:') && controller && !this.aiBusy) {
      if (this.isDead(cur)) return this.endTurn();
      if (c.ai || !this.dm) { this.aiBusy = true; this.enemyAI(cur).finally(() => (this.aiBusy = false)); }
    }
    // jugador desconectado: se salta su turno
    if (cur.startsWith('p:') && cur !== this.myId() && controller && !this.players[cur.slice(2)]) this.endTurn();
  }
  controllerOfEnemies() {
    // el DM controla a los enemigos si está en el mapa del combate; si no, el jugador de ese mapa con el uid menor
    // (antes bastaba con que el DM estuviera conectado en otro mapa: su cliente movía a los enemigos sobre el tablero equivocado)
    const map = this.combat()?.map; if (!map) return false;
    const dmHere = Object.values(this.players).find((p) => p.dm && p.map === map); if (dmHere) return dmHere.uid === this.net.uid;
    const uids = Object.keys(this.players).filter((u) => this.players[u].map === map && !this.players[u].dm).sort(); return uids[0] === this.net.uid;
  }
  async enemyAI(id: string) {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const b = this.board!; await sleep(500);
    for (let guard = 0; guard < 8; guard++) {
      const c = this.combat(); if (!c || c.order[c.turn] !== id) return;
      const e = this.world.enemies[id.slice(2)]; const d = ENEMIES[e.kind]; const me = b.map.get(e.q, e.r)!;
      const targets = Object.values(this.players).concat(this.dm ? [] : [this.me]).filter((p) => p.map === b.data.id && !p.dead && !p.dm)
        .map((p) => ({ id: 'p:' + p.uid, h: b.map.get(p.q, p.r)! })).filter((t) => t.h);
      const uniq = [...new Map(targets.map((t) => [t.id, t])).values()];
      if (!uniq.length) break;
      uniq.sort((a, b2) => hexDist(me, a.h) - hexDist(me, b2.h));
      const t = uniq.find((t) => hexDist(me, t.h) <= d.weapon.range && b.los(me.wx, me.wy, t.h.wx, t.h.wy)) || null;
      if (t && c.ap >= d.weapon.ap) { this.resolveAttack(id, t.id, null); await sleep(900); continue; }
      if (c.ap <= 0) break;
      const goal = uniq[0].h; const occ = this.occupied('e:' + e.id);
      const p = b.map.path(me, goal, occ); if (p.length <= 2) break;
      const steps = Math.min(c.ap - (hexDist(me, goal) <= d.weapon.range + c.ap ? d.weapon.ap : 0), p.length - 2);
      if (steps <= 0) break;
      const dest = p[steps]; this.net.setWorld(`enemies/${e.id}`, { ...e, q: dest.q, r: dest.r, dir: facing(dest.wx - me.wx, dest.wy - me.wy) });
      this.setAP(c.ap - steps);
      await sleep(steps * 340 + 200);
    }
    this.endTurn();
  }
  // ================================================================ DM: control de unidades
  dmTurn() { const c = this.combat(); return this.dm && !!c && c.map === this.board?.data.id && c.order[c.turn].startsWith('e:'); }
  entityName(id: string) { if (id.startsWith('e:')) { const e = this.world.enemies[id.slice(2)]; return e ? `${enemyTag(e.id)} ${ENEMIES[e.kind].name}` : id; } return this.entity(id).name; }
  /** unidades enemigas del mapa actual, en el orden del roster */
  units() { const b = this.board; return Object.values(this.world.enemies || {}).filter((e) => b && e.map === b.data.id).sort((p, q) => p.id.localeCompare(q.id, 'en', { numeric: true })).map((e) => 'e:' + e.id); }
  selectUnit(id: string | undefined, center = true) {
    this.sel = id; this.unitPreviewKey = ''; UI.refreshRoster(this);
    const a = id && this.board?.actors.get(id); if (a && center) { this.board!.follow = false; this.board!.centerOn(a.view.x, a.view.y, false); }
  }
  cycleUnit(d: number) { const u = this.units().filter((id) => !this.isDead(id)); if (!u.length) return; const i = this.sel ? u.indexOf(this.sel) : -1; this.selectUnit(u[(i + d + u.length) % u.length]); }
  /** clic derecho del DM: sobre otro enemigo lo selecciona; sobre un recluso ataca; sobre el piso mueve a la unidad seleccionada */
  dmCommand() {
    const b = this.board, h = this.hover; if (!b || !h || this.loading) return;
    const other = this.actorAt(h, (a) => a.id.startsWith('e:') && !this.isDead(a.id));
    if (other && other.id !== this.sel) return this.selectUnit(other.id, false);
    if (!this.sel || this.isDead(this.sel) || !b.actors.has(this.sel)) return this.localLog('> Select a unit first: left-click an enemy, TAB, or the UNITS list.');
    const c = this.combat();
    if (c && c.map === b.data.id && c.order[c.turn] !== this.sel) return this.localLog(`> It is ${this.entityName(c.order[c.turn])}'s turn, not ${this.entityName(this.sel)}'s.`);
    const victim = this.actorAt(h, (a) => a.id.startsWith('p:') && a.id !== this.myId() && !this.isDead(a.id));
    if (victim) return this.aimAt(victim.id, this.sel);
    if (h.b) return this.localLog('> Blocked.');
    this.dmMoveEnemy(this.sel, h);
  }
  dmMoveEnemy(id: string, h: Hex) {
    const b = this.board!, c = this.combat(); const e = this.world.enemies[id.slice(2)]; if (!e || e.dead) return;
    const from = b.map.get(e.q, e.r); if (!from) return;
    const inCombat = !!c && c.map === b.data.id;
    if (inCombat && c!.order[c!.turn] !== id) return this.localLog(`> It is ${this.entityName(c!.order[c!.turn])}'s turn, not ${this.entityName(id)}'s.`);
    let p = this.pathFor(from, h, id); if (p.length < 2) return this.localLog('> No path.');
    if (inCombat) { if (c!.ap <= 0) return this.localLog('> No AP left. SPACE ends the turn.'); p = p.slice(0, c!.ap + 1); }
    const dest = p[p.length - 1], prev = p[p.length - 2];
    this.net.setWorld(`enemies/${e.id}`, { ...e, q: dest.q, r: dest.r, dir: facing(dest.wx - prev.wx, dest.wy - prev.wy) });
    if (inCombat) this.setAP(c!.ap - (p.length - 1));
  }
  aimAt(targetId: string, attacker = this.myId()) {
    const c = this.combat(); const b = this.board!;
    if (!c) { this.startCombat(`${this.entityName(attacker)} attacks!`); setTimeout(() => this.localLog('> Combat started. Wait for the turn.'), 50); return; }
    if (c.order[c.turn] !== attacker) return this.localLog(attacker === this.myId() ? '> Not your turn.' : `> It is ${this.entityName(c.order[c.turn])}'s turn, not ${this.entityName(attacker)}'s.`);
    if (this.throwing) { const th = this.hexOf(targetId); if (th) this.throwGrenade(th); return; }
    const A = this.entity(attacker), T = this.entity(targetId);
    const ah = this.hexOf(attacker), th = this.hexOf(targetId); if (!ah || !th) return;
    const dist = hexDist(ah, th);
    if (dist > A.weapon.range) return this.localLog(`> Out of range (${dist}/${A.weapon.range} hex).`);
    if (!b.los(ah.wx, ah.wy, th.wx, th.wy)) return this.localLog('> No line of sight.');
    const cover = A.weapon.skill === 'MELEE' ? 0 : b.coverBetween(ah.wx, ah.wy, th.wx, th.wy);
    const base = A.atk - this.limbPenalty(attacker);
    UI.aim(this, { target: T.name, def: T.def, cover, cost: A.weapon.ap, chance: (m: number) => hitChance(base + m, T.def + cover) },
      (zone) => this.resolveAttack(attacker, targetId, zone));
  }
  limbPenalty(id: string) {
    if (!id.startsWith('p:')) return 0; const body = id === this.myId() ? this.save.body : this.players[id.slice(2)]; if (!body) return 0;
    return ((body.zones?.rarm || 0) >= body.maxhp * 0.5 || (body.zones?.larm || 0) >= body.maxhp * 0.5) ? 4 : 0;
  }
  resolveAttack(attacker: string, targetId: string, zone: Zone | null) {
    const b = this.board!; const A = this.entity(attacker), T = this.entity(targetId);
    const cost = A.weapon.ap + (zone ? 1 : 0);
    const c = this.combat(); if (!c || c.order[c.turn] !== attacker || this.isDead(targetId)) return;
    if (c.ap < cost) return this.localLog(`> Needs ${cost} AP.`);
    // se vuelve a validar al disparar (entre abrir el panel y hacer clic pudo cambiar algo)
    const ah = this.hexOf(attacker), th = this.hexOf(targetId); if (!ah || !th) return;
    if (hexDist(ah, th) > A.weapon.range || !b.los(ah.wx, ah.wy, th.wx, th.wy)) return this.localLog('> No clear shot anymore.');
    // munición
    if (attacker === this.myId() && A.weapon.mag) {
      const w = activeWeapon(this.save.inv)!; if (!w.ammo) return this.localLog('> *click* Out of ammo. Reload (R, 2 AP).'); w.ammo--; this.persist();
    }
    if (attacker.startsWith('e:') && A.weapon.mag) { const e = this.world.enemies[attacker.slice(2)]; if (e.ammo <= 0) { this.net.setWorld(`enemies/${e.id}/ammo`, A.weapon.mag); this.setAP(c.ap - 2); this.net.log(`> ${A.name} reloads.`); return; } this.net.setWorld(`enemies/${e.id}/ammo`, e.ammo - 1); }
    this.setAP(c.ap - cost);
    const cover = A.weapon.skill === 'MELEE' ? 0 : b.coverBetween(ah.wx, ah.wy, th.wx, th.wy);
    const zmod = zone ? ZONES.find((z) => z.id === zone)!.mod : 0;
    const d20 = rollDice('1d20').total; const mod = A.atk - this.limbPenalty(attacker) + zmod; const vs = T.def + cover;
    const hit = d20 === 20 || (d20 !== 1 && d20 + mod >= vs);
    const z: Zone = zone || (['head', 'torso', 'torso', 'torso', 'torso', 'larm', 'rarm', 'lleg', 'lleg', 'rleg'] as Zone[])[rollDice('1d10').total - 1];
    const secret = attacker.startsWith('e:') && this.secret;
    this.net.setWorld('fx', { t: Date.now(), from: [ah.q, ah.r], to: [th.q, th.r], kind: A.weapon.skill === 'MELEE' ? 'melee' : 'shot', map: b.data.id, hit, attacker, target: targetId });
    let text = `> ${A.name} → ${T.name}${zone ? ' (' + z.toUpperCase() + ')' : ''}: `;
    if (!hit) { text += d20 === 1 ? 'FUMBLE! ' : 'MISS.'; if (d20 === 1) this.setAP(0); }
    else {
      let dmg = rollDice(A.weapon.dmg).total; if (d20 === 20) dmg *= 2; if (z === 'head') dmg = Math.floor(dmg * 1.5);
      dmg = Math.max(1, dmg - (T.dr[z] || 0));
      const bleed = d20 === 20 || dmg >= Math.ceil((this.maxhpOf(targetId)) / 3) ? 1 : 0;
      const stun = !!A.weapon.stun && d20 >= A.weapon.stun;
      text += `${d20 === 20 ? 'CRITICAL! ' : 'HIT '}${z.toUpperCase()} for ${dmg}${bleed ? ', BLEEDING' : ''}${stun ? ', STUNNED' : ''}.`;
      this.applyHit(targetId, { dmg, zone: z, bleed, stun, from: A.name, t: Date.now() });
    }
    this.net.log({ text, secret, dice: { d: d20, mod, vs, who: A.name, crit: d20 === 20 ? 'crit' : d20 === 1 ? 'fumble' : hit ? 'hit' : 'miss' } });
  }
  maxhpOf(id: string) { return id.startsWith('e:') ? this.world.enemies[id.slice(2)].maxhp : id === this.myId() ? this.save.body.maxhp : this.players[id.slice(2)]?.maxhp || 10; }
  applyHit(targetId: string, ev: DmgEvent) {
    if (targetId.startsWith('e:')) {
      const e = { ...this.world.enemies[targetId.slice(2)] }; if (e.dead) return; e.hp -= ev.dmg; e.zones = { ...e.zones, [ev.zone]: (e.zones?.[ev.zone] || 0) + ev.dmg };
      if (ev.bleed) e.bleed = 1; if (ev.stun) e.stun = true;
      if (e.hp <= 0) { e.dead = true; e.hp = 0; this.net.log(`> ${ENEMIES[e.kind].name} goes down.`); }
      this.net.setWorld(`enemies/${e.id}`, e); return;
    }
    if (targetId === this.myId()) return this.takeHit(ev);
    this.net.setWorld(`dmg/${targetId.slice(2)}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, ev);
  }
  takeHit(ev: DmgEvent) {
    const body = this.save.body; if (body.dead) return;
    body.hp -= ev.dmg; body.zones[ev.zone] = (body.zones[ev.zone] || 0) + ev.dmg;
    if (ev.bleed) body.bleed = 1; if (ev.stun) body.stun = true;
    const mine = this.board?.actors.get(this.myId()); mine?.setAnim('hit');
    if (body.hp <= 0) this.die();
    this.persist(); this.updateHud(); this.inv.refresh();
  }
  die() { const body = this.save.body; body.hp = 0; body.dead = true; this.board?.actors.get(this.myId())?.setDead(true); this.net.log(`> ${this.sheet.name} IS DEAD.`); }
  throwGrenade(h: Hex) {
    const it = this.throwing; this.throwing = null; if (!it) return;
    const b = this.board!, from = this.hexOf(this.myId())!;
    if (hexDist(from, h) > 6) return this.localLog('> Too far to throw.');
    if (!b.los(from.wx, from.wy, h.wx, h.wy)) return this.localLog('> No line of sight for the throw.');
    if (!this.combat()) this.startCombat(`${this.sheet.name} throws a grenade!`);
    if (this.combat() && !this.spendAP(4)) return;
    removeItem(this.save.inv, it.uid); this.persist();
    this.net.setWorld('fx', { t: Date.now(), from: [from.q, from.r], to: [h.q, h.r], kind: 'boom', map: b.data.id, hit: true });
    // la onda no atraviesa muros y el fantasma del DM no cuenta
    const isDM = (id: string) => id.startsWith('p:') && (id === this.myId() ? this.dm : !!this.players[id.slice(2)]?.dm);
    const victims = [...b.actors.keys()].filter((id) => { const vh = this.hexOf(id); return vh && hexDist(vh, h) <= 1 && !this.isDead(id) && !isDM(id) && b.los(h.wx, h.wy, vh.wx, vh.wy); });
    const dmg = rollDice('2d6').total; this.net.log({ text: `> BOOM! Grenade: ${dmg} damage to ${victims.length} target(s).`, dice: { d: dmg, mod: 0, who: 'GRENADE', crit: 'hit' } });
    for (const v of victims) this.applyHit(v, { dmg, zone: 'torso', bleed: 1, stun: false, from: 'GRENADE', t: Date.now() });
  }
  showFx(fx: any) {
    const b = this.board!; const from = b.map.get(fx.from[0], fx.from[1]), to = b.map.get(fx.to[0], fx.to[1]); if (!from || !to) return;
    const att = [...b.actors.values()].find((a) => a.id === fx.attacker); if (att) { att.dir = facing(to.wx - from.wx, to.wy - from.wy); att.setAnim('shoot'); }
    const g = this.tracer; let t = 0;
    const draw = () => { g.clear(); t++;
      if (fx.kind === 'shot') g.moveTo(from.x, from.y - 34).lineTo(to.x, to.y - 30).stroke({ color: 0xffdb73, alpha: 1 - t / 8, width: 1 });
      if (fx.kind === 'boom') g.circle(to.x, to.y, 6 + t * 3).fill({ color: 0xff7a0d, alpha: 0.6 * (1 - t / 10) });
      if (fx.hit && fx.kind !== 'boom') g.circle(to.x, to.y - 30, 3).fill({ color: 0xff5847, alpha: 1 - t / 8 });
      if (t < 10) requestAnimationFrame(draw); else g.clear(); };
    draw();
    sfx(fx.kind === 'boom' ? 'boom' : fx.kind === 'melee' ? 'melee' : 'shot'); if (fx.kind !== 'boom') setTimeout(() => sfx(fx.hit ? 'hit' : 'miss'), 140);
    const tgt = [...b.actors.values()].find((a) => a.id === fx.target); if (tgt && fx.hit && !this.isDead(tgt.id)) setTimeout(() => tgt.setAnim('hit'), 150);
  }

  // ================================================================ tiradas de habilidad
  skillRoll(skill: string, dc: number | null, what: string, secret = false) {
    const sk = (UI.SKILL_ATTR as any)[skill]; const mod = bon(this.sheet.attrs[sk as keyof Sheet['attrs']]) + (this.sheet.skills[skill] || 0);
    const d = rollDice('1d20').total; const ok = dc === null ? null : d === 20 || (d !== 1 && d + mod >= dc);
    this.net.log({ text: `> ${this.sheet.name} ${what}: d20 ${d} +${mod} = ${d + mod}${dc !== null ? ` vs ${dc} → ${ok ? 'SUCCESS' : 'FAIL'}` : ''}`, secret,
      dice: { d, mod, vs: dc ?? undefined, who: this.sheet.name, crit: d === 20 ? 'crit' : d === 1 ? 'fumble' : ok === false ? 'miss' : 'hit' } });
    return ok;
  }

  // ================================================================ barra y bitácora
  updateHud() {
    const c = this.combat(); const w = activeWeapon(this.save.inv); const d = w ? ITEMS[w.id] : null;
    const here = c && this.board && c.map === this.board.data.id;
    this.hud.set({ ap: here ? (this.myTurn() ? c!.ap : 0) : 0, apMax: 5 + bon(this.sheet.attrs.AGI), hp: this.save.body.hp, def: this.sheet.def, combat: !!here,
      myTurn: this.myTurn(), inv: this.inv?.isOpen?.() ?? false,
      weapon: d ? { icon: d.icon, name: d.name, mode: d.weapon!.skill === 'MELEE' ? `SWING ${d.weapon!.ap}AP` : `SINGLE ${d.weapon!.ap}AP`, ammo: d.weapon!.mag ? `${w!.ammo ?? 0}/${d.weapon!.mag}` : '' } : null });
  }
  localLog(t: string) { this.logs = [...this.logs, { text: t, t: Date.now(), local: true } as LogEntry].slice(-60); this.renderLog(); }
  onLog(l: LogEntry[]) {
    const fresh = l.filter((e) => e.t > this.lastDice && e.dice && (!e.secret || this.dm));
    if (fresh.length && this.lastDice) UI.dice(fresh[fresh.length - 1].dice!);
    if (l.length) this.lastDice = Math.max(this.lastDice, ...l.map((e) => e.t || 0));
    const locals = this.logs.filter((e) => e.local);
    this.logs = [...l.map((e) => (e.secret && !this.dm ? { ...e, text: e.text.replace(/: d20.*$|: (HIT|MISS|CRIT|FUMBLE).*$/, ': [hidden roll]') } : e)), ...locals].sort((a, b) => (a.t || 0) - (b.t || 0)).slice(-60);
    this.renderLog();
  }
  renderLog() {
    const el = document.getElementById('log')!; const lines = this.logs.slice(-6).map((e) => e.text);
    el.innerHTML = lines.map((t, i) => `<div class="${i < lines.length - 1 ? 'old' : ''}">${esc(t)}</div>`).join('');
  }
  bindButtons() {
    const hs = document.getElementById('hotspots')!; hs.innerHTML = '';
    const btn = (x0: number, y0: number, x1: number, y1: number, label: string, fn: () => void) => {
      const d = document.createElement('div'); Object.assign(d.style, { left: x0 + 'px', top: SCENE_H + y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
      d.title = label; d.onclick = fn; hs.appendChild(d);
    };
    btn(220, 15, 262, 47, 'INVENTORY (I)', () => this.toggleInv());
    btn(220, 55, 262, 87, 'MENU', () => UI.menu(this));
    btn(486, 15, 519, 47, 'SKILLS', () => UI.skills(this));
    btn(523, 15, 556, 47, 'MAP', () => UI.mapPanel(this));
    btn(486, 53, 519, 85, 'CHARACTER', () => UI.charPanel(this));
    btn(523, 53, 556, 85, 'STATION', () => UI.message(this, 'STATION', 'Your ship station unlocks when the crew boards the MLR-7.'));
    btn(274, 12, 410, 70, 'WEAPON: click to reload (R)', () => this.reload());
    btn(575, 17, 625, 83, 'END TURN (SPACE) / COMBAT', () => {
      if (this.myTurn()) return this.endTurn();
      const c = this.combat();
      if (this.dm && c && c.order[c.turn].startsWith('e:')) return this.endTurn();
      if (this.dm && !c) return this.startCombat('The DM calls it.');
      if (!c) this.localLog('> No combat. Attack an enemy to start one.');
    });
  }
}
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
