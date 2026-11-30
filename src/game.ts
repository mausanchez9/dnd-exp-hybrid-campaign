// Núcleo del juego: mapas, jugadores, interacción, combate.
import { Application, Container, Graphics, Rectangle } from 'pixi.js';
import { Board, loadMap, loadSprite, Actor, type MapData } from './board';
import { type Hex, key, hexDist, facing } from './hex';
import type { Net, PlayerState, World, EnemyState, CombatState, LogEntry } from './net';
import { ITEMS, LOOT, ENEMIES, ZONES, mkItem, rollDice, bon, type Sheet, type ItemInst, type Zone } from './data';
import { type Inv, createInvUI, type InvUI, activeWeapon, attackBonus, hitChance, armorDR, findItem, removeItem, carryMax, weight, autoPlace, packSize } from './inventory';
import { Hud } from './hudui';
import * as UI from './panels';

const W = 640, SCENE_H = 310;
type SpriteSet = Awaited<ReturnType<typeof loadSprite>>;
interface Save { sheet: Sheet; inv: Inv; body: { hp: number; maxhp: number; zones: Partial<Record<Zone, number>>; bleed: number; dead: boolean; stun?: boolean }; map: string; q?: number; r?: number }

export class Game {
  app!: Application; board?: Board; hud = new Hud(); inv!: InvUI;
  sprites: Record<string, SpriteSet> = {};
  me!: PlayerState; save!: Save; players: Record<string, PlayerState> = {}; world: World;
  hover?: Hex; preview: Hex[] = []; tracer = new Graphics(); loading = false; lastDice = 0; lastFx = 0; lastDmg = 0; aiBusy = false;
  fogDM = false; secret = false; logs: LogEntry[] = [];
  constructor(public net: Net, public dm: boolean, public name: string, sheet: Sheet) {
    this.world = net.world();
    const k = 'nox-save-' + name; const s = localStorage.getItem(k);
    this.save = s ? JSON.parse(s) : { sheet, inv: { pockets: [], pack: [], slots: {} }, body: { hp: sheet.hp, maxhp: sheet.hp, zones: {}, bleed: 0, dead: false }, map: 'blockc' };
    if (sheet.imported) { this.save.sheet = sheet; this.save.body.maxhp = sheet.hp; this.save.body.hp = Math.min(this.save.body.hp, sheet.hp); }
  }
  get sheet() { return this.save.sheet; }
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
      saveContainer: (id, items) => this.net.setWorld(`containers/${id}`, { items }), log: (t) => this.localLog(t),
      useItem: (it) => this.useItem(it), inCombat: () => !!this.combat(), spendAP: (n) => this.spendAP(n), enemyDef: () => 12,
    });
    this.me = { uid: this.net.uid, name: this.sheet.name, dm: this.dm, map: this.save.map, q: 0, r: 0, dir: 2, moving: false, t: Date.now(),
      ...this.save.body, def: this.sheet.def, ini: this.sheet.ini, ap: 5 + bon(this.sheet.attrs.AGI), weapon: '', atk: 0 };
    this.net.onLog((l) => this.onLog(l));
    this.net.onWorld((w) => this.onWorld(w));
    this.net.onPlayers((p) => this.onPlayers(p));
    await this.enterMap(this.save.map, this.save.q !== undefined ? [this.save.q, this.save.r!] : undefined);
    this.net.log(`> ${this.sheet.name}${this.dm ? ' [DM]' : ''} connected.`);
    this.bindInput(); this.bindButtons();
    this.app.ticker.add(() => this.tick());
    setInterval(() => this.combatWatch(), 400);
  }

  // ================================================================ mapas
  async enterMap(id: string, at?: [number, number], spawnW?: number[]) {
    this.loading = true; this.inv.close(); UI.closeAll(); this.hover = undefined; this.preview = []; UI.tooltip(this, undefined, 0, 0);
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
    const mine = this.addActor(this.myId(), 'inmate', h, `${this.sheet.name}`, 'me');
    mine.onStep = (hx) => this.onMyStep(hx);
    mine.onArrive = () => this.onMyArrive();
    if (this.save.body.dead) mine.setAnim('death');
    if (this.dm) { mine.view.alpha = 0.35; mine.label.textContent = 'DM'; }
    this.syncPlayers(); this.syncEnemies();
    this.refreshFog(); b.centerOn(h.x, h.y, false);
    this.persist(); this.loading = false; this.updateHud();
    this.localLog(`> ${data.name}`);
  }
  addActor(id: string, kind: string, h: Hex, name: string, cls: string) {
    const b = this.board!; let a = b.actors.get(id);
    if (a) return a;
    a = new Actor(id, this.sprites[kind], h, name, cls, kind === 'drone'); b.actors.set(id, a); b.layer.addChild(a.view); return a;
  }
  removeActor(id: string) { const a = this.board?.actors.get(id); if (a) { a.destroy(); this.board!.actors.delete(id); } }
  ensureEnemies(data: MapData) {
    for (const e of data.enemies) if (!this.world.enemies[e.id] && !(this.world as any).spawned?.[e.id]) {
      const h = this.board!.map.nearestWorld(e.w[0], e.w[1]); const d = ENEMIES[e.kind];
      const st: EnemyState = { id: e.id, kind: e.kind, map: data.id, q: h.q, r: h.r, dir: 6, hp: d.hp, maxhp: d.hp, zones: {}, bleed: 0, dead: false, ammo: d.weapon.mag };
      this.net.setWorld(`enemies/${e.id}`, st); this.net.setWorld(`spawned/${e.id}`, true);
    }
  }
  occupied(except?: string) {
    const s = new Set<string>(); const b = this.board; if (!b) return s;
    for (const [id, a] of b.actors) if (id !== except && !this.isDead(id) && !(id === this.myId() && this.dm)) s.add(key(a.hex.q, a.hex.r));
    return s;
  }

  // ================================================================ sincronización
  onPlayers(p: Record<string, PlayerState>) { this.players = p; this.syncPlayers(); UI.refreshOpen(this); }
  syncPlayers() {
    const b = this.board; if (!b || this.loading) return;
    for (const [uid, st] of Object.entries(this.players)) {
      if (uid === this.net.uid) continue; const id = 'p:' + uid;
      if (st.map !== b.data.id || st.dm) { this.removeActor(id); continue; }
      const h = b.map.get(st.q, st.r); if (!h) continue;
      const a = this.addActor(id, 'inmate', h, st.name + (st.dm ? ' [DM]' : ''), st.dm ? 'dm' : '');
      if (a.hex !== h && !a.moving) { const p = b.map.path(a.hex, h); if (p.length > 1 && p.length < 12) a.walk(p); else { a.hex = h; a.place(h.x, h.y); } }
      if (!a.moving) a.dir = st.dir;
      if (st.dead && a.anim !== 'death') a.setAnim('death');
    }
    for (const id of [...b.actors.keys()]) if (id.startsWith('p:') && id !== this.myId() && (!this.players[id.slice(2)] || this.players[id.slice(2)].map !== b.data.id)) this.removeActor(id);
  }
  onWorld(w: World) {
    this.world = w; const b = this.board; if (!b || this.loading) return;
    b.setDoors(w.doors[b.data.id]); this.syncEnemies(); this.refreshFog();
    // daño recibido
    const ev = ((w as any).dmg?.[this.net.uid] || []) as any[];
    const fresh = ev.filter((e) => e.t > this.lastDmg);
    if (fresh.length) { for (const e of fresh) this.takeHit(e); this.lastDmg = Math.max(...fresh.map((e) => e.t)); this.net.setWorld(`dmg/${this.net.uid}`, null); }
    // efectos (disparos)
    if (w.fx && w.fx.t > this.lastFx && w.fx.map === b.data.id) { this.lastFx = w.fx.t; this.showFx(w.fx); }
    this.updateHud(); UI.refreshOpen(this);
  }
  syncEnemies() {
    const b = this.board!; if (!b) return;
    for (const e of Object.values(this.world.enemies || {})) {
      const id = 'e:' + e.id;
      if (e.map !== b.data.id) { this.removeActor(id); continue; }
      const h = b.map.get(e.q, e.r); if (!h) continue;
      const d = ENEMIES[e.kind];
      const a = this.addActor(id, d.sprite, h, d.name, 'enemy');
      if (a.hex !== h && !a.moving) { const p = b.map.path(a.hex, h); if (p.length > 1 && p.length < 16) a.walk(p); else { a.hex = h; a.place(h.x, h.y); } }
      if (!a.moving) a.dir = e.dir;
      if (e.dead && a.anim !== 'death') a.setAnim('death');
    }
    for (const id of [...b.actors.keys()]) if (id.startsWith('e:') && !this.world.enemies?.[id.slice(2)]) this.removeActor(id);
  }
  publish() {
    const w = activeWeapon(this.save.inv);
    Object.assign(this.me, this.save.body, { name: this.sheet.name, def: this.sheet.def + (this.combat()?.defBonus?.[this.myId()] || 0), ini: this.sheet.ini,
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
      a.view.visible = vis; a.label.style.display = vis && !this.isDead(a.id) ? '' : 'none';
      a.label.style.left = `${Math.round(a.view.x - b.camX)}px`; a.label.style.top = `${Math.round(a.view.y - b.camY) - 64}px`;
    }
    b.sort();
    const mine = b.actors.get(this.myId());
    if (mine && b.follow) b.centerOn(mine.view.x, mine.view.y);
    this.drawOverlay();
  }
  drawOverlay() {
    const b = this.board!, g = b.overlay; g.clear(); const mine = b.actors.get(this.myId()); const c = this.combat();
    if (c && c.map === b.data.id) {
      // casillas alcanzables con los AP restantes (solo en mi turno)
      if (this.myTurn() && mine && !mine.moving) {
        const reach = this.reachable(mine.hex, Math.floor(c.ap / this.moveCost()));
        for (const h of reach) g.poly(h.poly.flat()).fill({ color: 0x43b7c7, alpha: 0.07 }).stroke({ color: 0x43b7c7, alpha: 0.25, width: 1 });
      }
      // marca del turno actual
      const cur = b.actors.get(c.order[c.turn]); if (cur) g.poly(cur.hex.poly.flat()).stroke({ color: c.order[c.turn].startsWith('e:') ? 0xff5847 : 0xffdb73, alpha: 0.9, width: 1 });
    }
    if (mine && !mine.moving && this.hover) {
      if (!this.preview.length || this.preview[0] !== mine.hex) this.preview = this.hover.b ? [] : b.map.path(mine.hex, this.hover, this.occupied(this.myId()));
      const lim = c && this.myTurn() ? Math.floor(c.ap / this.moveCost()) : 99;
      this.preview.slice(1).forEach((h, i) => g.poly(h.poly.flat()).fill({ color: i < lim ? 0x43b7c7 : 0xff5847, alpha: 0.18 }).stroke({ color: i < lim ? 0x8fd3dc : 0xff5847, alpha: 0.55, width: 1 }));
    }
    if (this.hover) g.poly(this.hover.poly.flat()).stroke({ color: this.hover.b ? 0xff5847 : 0xffdb73, alpha: 0.9, width: 1 });
    if (mine) g.poly(mine.hex.poly.flat()).stroke({ color: 0x8fd3dc, alpha: 0.6, width: 1 });
  }
  reachable(from: Hex, steps: number) {
    const b = this.board!; const seen = new Map<string, number>([[key(from.q, from.r), 0]]); const q: Hex[] = [from]; const out: Hex[] = []; const occ = this.occupied(this.myId());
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
    st.on('pointermove', (e) => { const p = e.global; this.hover = p.y < SCENE_H ? this.board?.pick(p.x, p.y) : undefined; this.preview = []; UI.tooltip(this, this.hover, p.x, p.y); });
    st.on('pointerleave', () => { this.hover = undefined; UI.tooltip(this, undefined, 0, 0); });
    st.on('pointertap', (e) => { if (e.button === 0) this.click(e.shiftKey); });
    const keys = new Set<string>();
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
      keys.add(e.key);
      if (e.key === 'i' || e.key === 'I') this.toggleInv();
      if (e.key === 'c' || e.key === 'C') { this.board!.follow = true; }
      if (e.key === 'Escape') { this.inv.close(); UI.closeAll(); }
      if (e.key === ' ' && this.myTurn()) { e.preventDefault(); this.endTurn(); }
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
  click(shift = false) {
    const b = this.board, h = this.hover; if (!b || !h || this.loading) return;
    const mine = b.actors.get(this.myId()); if (!mine || this.save.body.dead) return;
    const c = this.combat(); const inCombatHere = c && c.map === b.data.id;
    // ¿un enemigo?
    const target = [...b.actors.values()].find((a) => a.id.startsWith('e:') && a.hex === h && !this.isDead(a.id) && (b.isVisible(h) || this.dm));
    if (target) { if (this.dm && inCombatHere && c!.order[c!.turn] === target.id) return; if (!(this.dm && inCombatHere)) return this.aimAt(target.id); }
    if (this.dm && inCombatHere && c!.order[c!.turn].startsWith('e:')) {
      const victim = [...b.actors.values()].find((a) => a.id.startsWith('p:') && a.id !== this.myId() && a.hex === h && !this.isDead(a.id));
      if (victim) return this.aimAt(victim.id);
    }
    if (inCombatHere && !this.myTurn()) {
      // el DM mueve al enemigo activo
      if (this.dm && c!.order[c!.turn].startsWith('e:')) return this.dmMoveEnemy(c!.order[c!.turn], h);
      return this.localLog('> Not your turn.');
    }
    // cadáver (botín)
    const corpse = [...b.actors.values()].find((a) => a.id.startsWith('e:') && a.hex === h && this.isDead(a.id));
    if (corpse) return this.interactWhenAdjacent(h, [h.wx - 0.3, h.wy - 0.3, h.wx + 0.3, h.wy + 0.3], () => this.openContainer('body_' + corpse.id.slice(2), 'BODY: ' + ENEMIES[this.world.enemies[corpse.id.slice(2)].kind].name, LOOT[ENEMIES[this.world.enemies[corpse.id.slice(2)].kind].loot]));
    // puerta
    if (h.door && (!b.doorOpen[h.door] || shift)) { const d = b.data.doors[h.door]; return this.interactWhenAdjacent(h, d.rect, () => this.useDoor(h.door!)); }
    // contenedor
    const ci = b.rectAt(h.wx, h.wy, b.data.containers.map((c) => c.rect), 0.7);
    if (ci >= 0) { const cdef = b.data.containers[ci]; return this.interactWhenAdjacent(h, cdef.rect, () => this.openContainer(cdef.id, cdef.label, LOOT[cdef.loot])); }
    // abordar la nave
    if (b.data.board && b.rectAt(h.wx, h.wy, [b.data.board.rect], 0.4) >= 0) return this.interactWhenAdjacent(h, b.data.board.rect, () => UI.message(this, 'MLR-7 // BOARDING', 'The airlock cycles. The ship consoles come online.\n\n(Session 0 continues on the five consoles: NAV, HELM, GUN, COMMS, ENG.)'));
    if (h.b) return;
    this.moveTo(h);
  }
  moveTo(h: Hex) {
    const b = this.board!, mine = b.actors.get(this.myId())!; if (mine.moving) return;
    let p = b.map.path(mine.hex, h, this.occupied(this.myId())); if (p.length < 2) return;
    const c = this.combat();
    if (c && c.map === b.data.id) { const steps = Math.floor(c.ap / this.moveCost()); if (steps <= 0) return this.localLog('> No AP left. End your turn.'); p = p.slice(0, steps + 1); }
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
  onMyArrive() { this.me.moving = false; this.publish(); const f = (this as any).pending; (this as any).pending = null; if (f) f(); }
  interactWhenAdjacent(h: Hex, rect: number[], fn: () => void) {
    const b = this.board!, mine = b.actors.get(this.myId())!;
    const near = (x: Hex) => x.wx >= rect[0] - 1.0 && x.wx <= rect[2] + 1.0 && x.wy >= rect[1] - 1.0 && x.wy <= rect[3] + 1.0;
    if (near(mine.hex)) return fn();
    if (this.combat() && !this.myTurn()) return;
    const cands = b.adjacentTo(rect, 1.0).filter((x) => !this.occupied(this.myId()).has(key(x.q, x.r)));
    let best: Hex[] = []; for (const c of cands) { const p = b.map.path(mine.hex, c, this.occupied(this.myId())); if (p.length > 1 && (!best.length || p.length < best.length)) best = p; }
    if (!best.length) return this.localLog('> Cannot reach it.');
    void h; (this as any).pending = fn; this.moveTo(best[best.length - 1]);
  }

  // ================================================================ puertas y contenedores
  useDoor(id: string) {
    const b = this.board!; const d = b.data.doors[id]; const open = !!b.doorOpen[id];
    if (!open && d.locked && !this.unlocked(id)) {
      if (this.dm) return this.setDoor(id, true, `> DM unlocks ${d.label || 'the door'}.`);
      if (d.locked === 'dm') return this.localLog(`> ${d.label || 'Door'} is locked from the control room.`);
      const card = findItem(this.save.inv, (it) => it.id === d.locked);
      if (card) return this.setDoor(id, true, `> ${this.sheet.name} swipes the ${ITEMS[card.id].name}.`);
      if (d.hack) return UI.confirm(this, `${d.label || 'DOOR'} // LOCKED`, `Needs ${ITEMS[d.locked!]?.name || 'clearance'}.\nTry HACKING? (DC ${d.hack})`, () => {
        const r = this.skillRoll('HACKING', d.hack!, `hacks ${d.label}`); if (r) this.setDoor(id, true, '');
      });
      return this.localLog(`> ${d.label || 'Door'} is locked.`);
    }
    if (this.combat() && !this.spendAP(2)) return;
    this.setDoor(id, !open, `> ${this.sheet.name} ${open ? 'closes' : 'opens'} ${d.label || 'the door'}.`);
  }
  unlocked(id: string) { return !!(this.world as any).unlocked?.[this.board!.data.id + '/' + id]; }
  setDoor(id: string, open: boolean, msg: string) {
    const occ = this.board!.data.hexes.some((h) => h.door === id && this.occupied().has(key(h.q, h.r)));
    if (!open && occ) return this.localLog('> Something is in the way.');
    if (open) this.net.setWorld(`unlocked/${this.board!.data.id}/${id}`, true);
    this.net.setWorld(`doors/${this.board!.data.id}/${id}`, { open }); if (msg) this.net.log(msg);
  }
  openContainer(id: string, label: string, loot: [string, Partial<ItemInst>?][] | undefined) {
    let c = this.world.containers?.[id];
    if (!c) { c = { items: [] }; const list: ItemInst[] = []; for (const [iid, extra] of loot || []) autoPlace(list, 8, 6, mkItem(iid, extra)); c.items = list; this.net.setWorld(`containers/${id}`, c); }
    const items = JSON.parse(JSON.stringify(c.items || [])) as ItemInst[];
    this.inv.open({ id, label, items });
  }
  toggleInv() { if (this.inv.isOpen()) this.inv.close(); else { UI.closeAll(); this.inv.open(); } this.updateHud(); }

  // ================================================================ objetos
  useItem(it: ItemInst, quick = false) {
    const d = ITEMS[it.id]; const body = this.save.body;
    if (d.type === 'med') {
      if (this.combat() && !this.spendAP(quick ? 2 : 4)) return;
      const heal = rollDice(d.heal || '0').total; body.hp = Math.min(body.maxhp, body.hp + heal);
      if (d.stopsBleed) body.bleed = 0;
      it.uses = (it.uses ?? 1) - 1; if (it.uses <= 0) removeItem(this.save.inv, it.uid);
      this.net.log(`> ${this.sheet.name} uses ${d.name}${heal ? ` (+${heal} HP)` : ''}${d.stopsBleed ? ', bleeding stopped' : ''}.`);
      this.persist(); this.updateHud(); this.inv.refresh(); return;
    }
    if (d.type === 'grenade') { (this as any).throwing = it; this.localLog('> Click a hex to throw the grenade (4 AP).'); this.inv.close(); return; }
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
    this.net.setWorld('combat/ap', c.ap - n); this.world.combat!.ap = c.ap - n; this.updateHud(); return true;
  }
  isDead(id: string) {
    if (id.startsWith('e:')) return !!this.world.enemies?.[id.slice(2)]?.dead;
    if (id === this.myId()) return this.save.body.dead;
    return !!this.players[id.slice(2)]?.dead;
  }
  entity(id: string) {
    if (id.startsWith('e:')) { const e = this.world.enemies[id.slice(2)]; const d = ENEMIES[e.kind];
      return { name: d.name, def: d.def + (this.combat()?.defBonus?.[id] || 0), atk: d.atk, weapon: d.weapon, ap: d.ap, ini: d.ini, hp: e.hp, dr: {} as Record<string, number> }; }
    const p = id === this.myId() ? this.me : this.players[id.slice(2)];
    const w = p?.weapon ? ITEMS[p.weapon].weapon! : { dmg: '1d3', ap: 3, range: 1, mag: 0, skill: 'MELEE' as const };
    return { name: p?.name || '?', def: (p?.def || 10), atk: p?.atk || 0, weapon: w, ap: p?.ap || 5, ini: p?.ini || 0, hp: p?.hp || 0, dr: ((p as any)?.dr || {}) as Record<string, number> };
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
    (c as any).ai = !Object.values(this.players).some((p) => p.dm);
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
    const nc: CombatState = { ...c, turn, round, ap, defBonus };
    // refuerzos: el sargento llega en la ronda 4
    if (round >= 4 && !c.brann && c.map === 'blockc') { nc.brann = true; this.spawnBrann(); }
    this.net.setWorld('combat', nc);
    if (round !== c.round) this.net.log(`> Round ${round}.`);
  }
  spawnBrann() {
    const b = this.board!; const h = b.map.nearestWorld(-9.0, 0.0);
    this.net.setWorld('doors/blockc/west', { open: true });
    const d = ENEMIES.brann;
    const st: EnemyState = { id: 'brann', kind: 'brann', map: 'blockc', q: h.q, r: h.r, dir: 2, hp: d.hp, maxhp: d.hp, zones: {}, bleed: 0, dead: false, ammo: 20 };
    this.net.setWorld('enemies/brann', st);
    const c = this.world.combat!; this.net.setWorld('combat/order', [...c.order, 'e:brann']);
    this.net.log('> The west door slams open. SGT. BRANN: "Down on the floor! NOW!"');
  }
  /** vigila el combate: sangrado al empezar mi turno, IA de enemigos, fin del combate */
  combatWatch() {
    const c = this.combat(); const b = this.board; if (!c || !b) { this.aiBusy = false; return; }
    const cur = c.order[c.turn]; const key2 = `${c.round}:${c.turn}`;
    if (cur === this.myId() && (this as any).lastTurnKey !== key2) {
      (this as any).lastTurnKey = key2;
      if (this.save.body.bleed) { this.save.body.hp -= this.save.body.bleed; this.net.log(`> ${this.sheet.name} bleeds (-${this.save.body.bleed}).`); if (this.save.body.hp <= 0) this.die(); this.persist(); }
      if (this.save.body.dead) return this.endTurn();
      if (this.save.body.stun) { this.save.body.stun = false; this.persist(); return this.endTurn(); }
      this.localLog(`> YOUR TURN. ${c.ap} AP.`);
    }
    // fin: sin enemigos vivos en el combate
    const alive = c.order.filter((id) => id.startsWith('e:') && !this.isDead(id));
    const playersAlive = c.order.filter((id) => id.startsWith('p:') && !this.isDead(id));
    const controller = this.controllerOfEnemies();
    if (controller && (!alive.length || !playersAlive.length)) return this.endCombat(alive.length ? '> All inmates are down.' : '> Combat over. The block falls silent.');
    if (cur.startsWith('e:') && controller && !this.aiBusy) {
      if (this.isDead(cur)) return this.endTurn();
      if ((c as any).ai || !this.dm) { this.aiBusy = true; this.enemyAI(cur).finally(() => (this.aiBusy = false)); }
    }
    // jugador desconectado: se salta su turno
    if (cur.startsWith('p:') && cur !== this.myId() && controller && !this.players[cur.slice(2)]) this.endTurn();
  }
  controllerOfEnemies() {
    // el DM controla a los enemigos; sin DM, el jugador conectado con el uid menor
    const dmOn = Object.values(this.players).find((p) => p.dm); if (dmOn) return dmOn.uid === this.net.uid;
    const uids = Object.keys(this.players).filter((u) => this.players[u].map === this.combat()?.map).sort(); return uids[0] === this.net.uid;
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
      this.net.setWorld('combat/ap', c.ap - steps); this.world.combat!.ap = c.ap - steps;
      await sleep(steps * 340 + 200);
    }
    this.endTurn();
  }
  dmMoveEnemy(id: string, h: Hex) {
    const b = this.board!, c = this.combat()!; const e = this.world.enemies[id.slice(2)]; const from = b.map.get(e.q, e.r)!;
    let p = b.map.path(from, h, this.occupied(id)); if (p.length < 2) return; p = p.slice(0, c.ap + 1);
    const dest = p[p.length - 1]; this.net.setWorld(`enemies/${e.id}`, { ...e, q: dest.q, r: dest.r, dir: facing(dest.wx - from.wx, dest.wy - from.wy) });
    this.net.setWorld('combat/ap', c.ap - (p.length - 1));
  }
  aimAt(targetId: string) {
    const c = this.combat(); const b = this.board!;
    if (!c) { if (this.dm) return; this.startCombat(`${this.sheet.name} attacks!`); setTimeout(() => this.localLog('> Combat started. Wait for your turn.'), 50); return; }
    const attacker = this.dm && c.order[c.turn].startsWith('e:') ? c.order[c.turn] : this.myId();
    if (attacker === this.myId() && !this.myTurn()) return this.localLog('> Not your turn.');
    const g = (this as any).throwing as ItemInst | undefined; if (g) return this.throwGrenade(b.actors.get(targetId)!.hex);
    const A = this.entity(attacker), T = this.entity(targetId);
    const ah = b.actors.get(attacker)!.hex, th = b.actors.get(targetId)!.hex;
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
    return ((body.zones.rarm || 0) >= body.maxhp * 0.5 || (body.zones.larm || 0) >= body.maxhp * 0.5) ? 4 : 0;
  }
  resolveAttack(attacker: string, targetId: string, zone: Zone | null) {
    const b = this.board!; const A = this.entity(attacker), T = this.entity(targetId);
    const cost = A.weapon.ap + (zone ? 1 : 0);
    const c = this.combat(); if (!c || c.ap < cost) return this.localLog(`> Needs ${cost} AP.`);
    // munición
    if (attacker === this.myId() && A.weapon.mag) {
      const w = activeWeapon(this.save.inv)!; if (!w.ammo) return this.localLog('> *click* Out of ammo. Reload (R, 2 AP).'); w.ammo--; this.persist();
    }
    if (attacker.startsWith('e:') && A.weapon.mag) { const e = this.world.enemies[attacker.slice(2)]; if (e.ammo <= 0) { this.net.setWorld(`enemies/${e.id}/ammo`, A.weapon.mag); this.net.setWorld('combat/ap', c.ap - 2); this.net.log(`> ${A.name} reloads.`); return; } this.net.setWorld(`enemies/${e.id}/ammo`, e.ammo - 1); }
    this.net.setWorld('combat/ap', c.ap - cost); this.world.combat!.ap = c.ap - cost;
    const ah = b.actors.get(attacker)!.hex, th = b.actors.get(targetId)!.hex;
    const cover = A.weapon.skill === 'MELEE' ? 0 : b.coverBetween(ah.wx, ah.wy, th.wx, th.wy);
    const zmod = zone ? ZONES.find((z) => z.id === zone)!.mod : 0;
    const d20 = rollDice('1d20').total; const mod = A.atk - this.limbPenalty(attacker) + zmod; const vs = T.def + cover;
    const hit = d20 === 20 || (d20 !== 1 && d20 + mod >= vs);
    const z: Zone = zone || (['head', 'torso', 'torso', 'torso', 'torso', 'larm', 'rarm', 'lleg', 'lleg', 'rleg'] as Zone[])[rollDice('1d10').total - 1];
    const secret = attacker.startsWith('e:') && this.secret;
    this.net.setWorld('fx', { t: Date.now(), from: [ah.q, ah.r], to: [th.q, th.r], kind: A.weapon.skill === 'MELEE' ? 'melee' : 'shot', map: b.data.id, hit, attacker, target: targetId });
    let text = `> ${A.name} → ${T.name}${zone ? ' (' + z.toUpperCase() + ')' : ''}: `;
    if (!hit) { text += d20 === 1 ? 'FUMBLE! ' : 'MISS.'; if (d20 === 1) this.net.setWorld('combat/ap', 0); }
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
  applyHit(targetId: string, ev: { dmg: number; zone: Zone; bleed: number; stun: boolean; from: string; t: number }) {
    if (targetId.startsWith('e:')) {
      const e = { ...this.world.enemies[targetId.slice(2)] }; e.hp -= ev.dmg; e.zones = { ...e.zones, [ev.zone]: (e.zones[ev.zone] || 0) + ev.dmg };
      if (ev.bleed) e.bleed = 1; if (ev.stun) e.stun = true;
      if (e.hp <= 0) { e.dead = true; e.hp = 0; this.net.log(`> ${ENEMIES[e.kind].name} goes down.`); }
      this.net.setWorld(`enemies/${e.id}`, e); return;
    }
    if (targetId === this.myId()) return this.takeHit(ev);
    const prev = ((this.world as any).dmg?.[targetId.slice(2)] || []) as any[];
    this.net.setWorld(`dmg/${targetId.slice(2)}`, [...prev, ev]);
  }
  takeHit(ev: { dmg: number; zone: Zone; bleed: number; stun: boolean }) {
    const body = this.save.body; if (body.dead) return;
    body.hp -= ev.dmg; body.zones[ev.zone] = (body.zones[ev.zone] || 0) + ev.dmg;
    if (ev.bleed) body.bleed = 1; if (ev.stun) body.stun = true;
    const mine = this.board?.actors.get(this.myId()); mine?.setAnim('hit');
    if (body.hp <= 0) this.die();
    this.persist(); this.updateHud(); this.inv.refresh();
  }
  die() { const body = this.save.body; body.hp = 0; body.dead = true; this.board?.actors.get(this.myId())?.setAnim('death'); this.net.log(`> ${this.sheet.name} IS DEAD.`); }
  throwGrenade(h: Hex) {
    const it = (this as any).throwing as ItemInst; (this as any).throwing = null;
    const b = this.board!, mine = b.actors.get(this.myId())!;
    if (hexDist(mine.hex, h) > 6) return this.localLog('> Too far to throw.');
    if (!this.combat()) this.startCombat(`${this.sheet.name} throws a grenade!`);
    if (this.combat() && !this.spendAP(4)) return;
    removeItem(this.save.inv, it.uid); this.persist();
    this.net.setWorld('fx', { t: Date.now(), from: [mine.hex.q, mine.hex.r], to: [h.q, h.r], kind: 'boom', map: b.data.id, hit: true });
    const victims = [...b.actors.values()].filter((a) => hexDist(a.hex, h) <= 1 && !this.isDead(a.id));
    const dmg = rollDice('2d6').total; this.net.log({ text: `> BOOM! Grenade: ${dmg} damage to ${victims.length} target(s).`, dice: { d: dmg, mod: 0, who: 'GRENADE', crit: 'hit' } });
    for (const v of victims) this.applyHit(v.id, { dmg, zone: 'torso', bleed: 1, stun: false, from: 'GRENADE', t: Date.now() + Math.random() });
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
  localLog(t: string) { this.logs = [...this.logs, { text: t, t: Date.now(), local: true } as any].slice(-60); this.renderLog(); }
  onLog(l: LogEntry[]) {
    const fresh = l.filter((e) => e.t > this.lastDice && e.dice && (!e.secret || this.dm));
    if (fresh.length && this.lastDice) UI.dice(fresh[fresh.length - 1].dice!);
    if (l.length) this.lastDice = Math.max(this.lastDice, ...l.map((e) => e.t || 0));
    const locals = this.logs.filter((e: any) => e.local);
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
