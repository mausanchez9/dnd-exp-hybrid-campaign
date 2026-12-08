// Núcleo del juego: mapas, jugadores, interacción, combate.
import { Application, Container, Graphics, Rectangle, Text } from 'pixi.js';
import { Board, loadMap, loadSprite, Actor, type MapData } from './board';
import { type Hex, key, hexDist, facing } from './hex';
import type { Net, PlayerState, World, EnemyState, CombatState, LogEntry, DmgEvent, DmCmd } from './net';
import { BG_ITEMS, bgKey, ITEMS, LOOT, ENEMIES, FISTS, ZONES, LOOKS, enemyTag, mkItem, rollDice, bon, type Sheet, type ItemInst, type Zone } from './data';
import { type Inv, createInvUI, type InvUI, magOf, activeWeapon, attackBonus, hitChance, armorDR, findItem, removeItem, carryMax, weight, autoPlace, packSize, fits } from './inventory';
import { Hud } from './hudui';
import * as UI from './panels';
import { Trading } from './trade';
import { Ship } from './ship';
import * as NPC from './npc';
import { Atmos } from './atmos';
import { Home } from './home';
import { Erebus } from './erebus';
import { Rescue } from './rescue';
import { sfx, ambient } from './sfx';

const W = 640, SCENE_H = 310;
type SpriteSet = Awaited<ReturnType<typeof loadSprite>>;
interface Save { bgItems?: string; look?: string; sheet: Sheet; inv: Inv; body: { hp: number; maxhp: number; zones: Partial<Record<Zone, number>>; bleed: number; dead: boolean; stun?: boolean; cold?: number }; map: string; q?: number; r?: number; aboard?: boolean; restAt?: number }

export class Game {
  app!: Application; board?: Board; hud = new Hud(); inv!: InvUI; trading!: Trading; ship!: Ship; home!: Home; erebus!: Erebus; rescue!: Rescue;
  sprites: Record<string, SpriteSet> = {};
  me!: PlayerState; save!: Save; players: Record<string, PlayerState> = {}; world: World;
  hover?: Hex; preview: Hex[] = []; tracer = new Graphics(); loading = false; lastDice = 0; lastFx = 0; aiBusy = false; lastRoll = 0;
  throwing: ItemInst | null = null; private wasFight = false; pending: (() => void) | null = null; private lastTurnKey = ''; private teamKey = ''; private seenDmg = new Set<string>();
  fogDM = false; secret = false; logs: LogEntry[] = []; private journalMap = ''; private freeShown = false; private lastMode: string | null | undefined;
  /** DM: unidad enemiga seleccionada ('e:guard1'); clic derecho la mueve o ataca con ella */
  sel?: string; private selTurnKey = '';
  constructor(public net: Net, public dm: boolean, public name: string, sheet: Sheet) {
    this.world = net.world();
    const k = 'nox-save-' + name; const s = localStorage.getItem(k);
    this.save = s ? JSON.parse(s) : { sheet, inv: { pockets: [], pack: [], slots: {} }, body: { hp: sheet.hp, maxhp: sheet.hp, zones: {}, bleed: 0, dead: false }, map: 'blockc' };
    if (sheet.imported) { this.save.sheet = sheet; this.save.body.maxhp = sheet.hp; this.save.body.hp = Math.min(this.save.body.hp, sheet.hp); }
  }
  get sheet() { return this.save.sheet; }
  /** modo libre en Erebus (entre la sesión 0 y la 1): sin DM, cada uno entra cuando quiere */
  free() { return this.world.mode === 'free'; }
  /** mapas del modo libre (se suman la superficie de Erebus y sus edificios en la fase 3) */
  static FREE_MAPS = ['mlr7', 'mlr7d', 'erebus_town', 'er_dorm', 'er_cantina', 'er_foreman', 'er_clinic', 'erebus_mine', 'er_mine_in', 'er_depot', 'erebus_hill', 'er_observatory'];
  /** registro para el DM: qué hace cada jugador (el DM no se anota a sí mismo) */
  journal(text: string) { if (!this.dm) this.net.journal({ name: this.sheet.name, map: this.board?.data.id || this.save.map, text }); }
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
      commitContainer: (id, removed, added, moved) => { let took: string[] = []; return this.net.transact(`containers/${id}`, (cur) => {
        const items: ItemInst[] = (cur?.items || []).slice(); took = items.filter((i) => removed.includes(i.uid)).map((i) => ITEMS[i.id]?.name || i.id);
        if (removed.some((u) => !items.some((i) => i.uid === u))) return undefined;   // ya no está: lo tomó otro
        const mv = moved.filter((m) => items.some((i) => i.uid === m.uid));   // movidos que siguen en la caja
        const keep = items.filter((i) => !removed.includes(i.uid) && !mv.some((a) => a.uid === i.uid));
        for (const a of [...mv, ...added]) { if (fits(keep, 8, 6, a, a.x, a.y)) keep.push(a); else if (!autoPlace(keep, 8, 6, a)) return undefined; }
        return { items: keep, opened: true };
      }).then((ok) => { if (ok && removed.length) this.rescue.tag(removed, id); if (ok && took.length) this.journal(`took ${took.join(', ')} from ${this.board?.data.containers.find((c) => c.id === id)?.label || id}`); return ok; }); },
      useItem: (it) => this.useItem(it), inCombat: () => !!this.combatHere(), spendAP: (n) => this.spendAP(n), canSpend: (n) => this.canSpend(n), enemyDef: () => 12,
    });
    this.me = { uid: this.net.uid, name: this.sheet.name, dm: this.dm, map: this.save.map, q: 0, r: 0, dir: 2, moving: false, t: Date.now(),
      ...this.save.body, def: this.sheet.def, ini: this.sheet.ini, ap: 5 + bon(this.sheet.attrs.AGI), weapon: '', atk: 0, aboard: !!this.save.aboard, look: this.save.look || 'inmate' };
    if (this.save.look && this.save.look !== 'inmate') await this.loadLook(this.save.look);
    this.net.onLog((l) => this.onLog(l));
    // se espera el primer estado del mundo (Firebase tarda): hay que saber si estamos en la prisión o en el modo libre
    await new Promise<void>((res) => { let done = false; const fin = () => { if (!done) { done = true; res(); } };
      this.net.onWorld((w) => { this.onWorld(w); fin(); }); setTimeout(fin, 5000); });
    this.net.onPlayers((p) => this.onPlayers(p));
    if (!this.dm && this.free() && !Game.FREE_MAPS.includes(this.save.map)) { this.save.map = 'mlr7d'; this.save.q = undefined; this.save.r = undefined; this.save.aboard = false; this.persist(); }
    await this.enterMap(this.save.map, this.save.q !== undefined ? [this.save.q, this.save.r!] : undefined);
    this.net.log(`> ${this.sheet.name}${this.dm ? ' [DM]' : ''} connected.`);
    this.trading = new Trading(this); this.ship = new Ship(this); this.home = new Home(this); this.erebus = new Erebus(this); this.rescue = new Rescue(this);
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
    this.atmos = new Atmos(); this.atmos.attach(b);
    // letreros sobre cada salida: a dónde lleva esa puerta
    for (const ex of data.exits) {
      const [x, y] = b.project(ex.at[0], ex.at[1], 2.9); const sign = new Text({ text: ex.label || ex.to.toUpperCase(), style: { fontFamily: 'Silkscreen', fontSize: 7, fill: 0x6fe09a, stroke: { color: 0x000000, width: 3 }, letterSpacing: 1 } });
      sign.anchor.set(0.5); sign.position.set(Math.round(x), Math.round(y)); sign.alpha = 0.85; b.top.addChild(sign);
    }
    // y sobre cada terminal o punto de habilidad (caja de fusibles, consola, sombra del muro...), un letrero ámbar
    for (const t of data.terminals || []) {
      if (t.id.startsWith('st_')) continue;
      const [x, y] = b.project((t.rect[0] + t.rect[2]) / 2, (t.rect[1] + t.rect[3]) / 2, 1.9);
      const sign = new Text({ text: '◆ ' + t.label, style: { fontFamily: 'Silkscreen', fontSize: 7, fill: 0xffb21e, stroke: { color: 0x000000, width: 3 } } });
      sign.anchor.set(0.5); sign.position.set(Math.round(x), Math.round(y)); sign.alpha = 0.8; b.top.addChild(sign);
    }
    b.fogOn = !this.dm; b.setDoors(this.world.doors[id]);
    this.ensureEnemies(data); this.ensureNpcs(data);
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
    this.syncPlayers(); this.syncEnemies(); this.syncNpcs();
    this.refreshFog(); b.centerOn(h.x, h.y, false);
    ambient(id, !!this.combatIn(id), this.world.ship?.phase === 'chase' && id === 'mlr7');
    if (this.free() && id.startsWith('mlr7')) this.rescue?.safeAboard();
    if (this.journalMap !== id) { this.journalMap = id; this.journal(`entered ${data.name.replace(/\s*\/\/\s*/, ' · ')}`); }
    if (this.free() && id === 'mlr7d' && !this.dm && !this.freeShown) { this.freeShown = true; setTimeout(() => UI.banner('ORBIT · EREBUS', 'Free time. Explore, scavenge and learn the ship at your own pace.', 'cyan', 6000), 900); }
    if (!this.dm) { let seen = false; try { seen = !!localStorage.getItem('nox-tips'); localStorage.setItem('nox-tips', '1'); } catch { /* */ }
      if (!seen) setTimeout(() => UI.banner('HOW TO PLAY', 'Click the floor to walk · click doors, boxes and people to use them · I inventory · MAP to see where everyone is', 'cyan', 9000), 2500); }
    if (id === 'blockc' && !this.dm && !findItem(this.save.inv, (it) => !!ITEMS[it.id]?.weapon)) setTimeout(() => this.localLog('> You are unarmed. Something is hidden under your mattress: click your BUNK.'), 1500);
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
  atmos = new Atmos();
  /** segundos que la mesa espera al DM antes de que la máquina mueva al enemigo */
  static DM_IDLE = 20;
  /** casillas a las que un enemigo te ve y empieza el combate */
  static SIGHT = 11; private dmIdle = { key: '', t: 0, ap: 0 };
  private partyT = 0;
  /** después de un Sigilo exitoso, los enemigos no te ven por un rato */
  hiddenUntil = 0;
  private talkSeen = Date.now(); private heatSteps = 0;
  flag(k: string) { return !!this.world.flags?.[k]; }
  /** llevar a mi recluso a la casilla libre más cercana a un punto (atajos) */
  /** pone mi personaje en una casilla exacta (cuando alguien carga mi cuerpo) */
  teleportHex(q: number, r: number) { const b = this.board!; const h = b.map.get(q, r); if (!h) return; const a = b.actors.get(this.myId())!; a.stop(); a.hex = h; a.place(h.x, h.y); this.me.q = q; this.me.r = r; this.save.q = q; this.save.r = r; this.publish(); }
  teleportNear(wx: number, wy: number) {
    const b = this.board!; const occ = this.occupied(this.myId());
    const h = b.map.hexes.filter((x) => !x.b && !occ.has(key(x.q, x.r))).sort((p, q) => Math.hypot(p.wx - wx, p.wy - wy) - Math.hypot(q.wx - wx, q.wy - wy))[0]; if (!h) return;
    const a = b.actors.get(this.myId())!; a.stop(); a.hex = h; a.place(h.x, h.y); this.preview = []; this.onMyStep(h);
  }
  /** NPCs del mapa: se crean una vez en el mundo compartido */
  ensureNpcs(data: MapData) {
    for (const n of data.npcs || []) if (!this.world.npcs?.[n.id]) {
      const h = this.board!.map.nearestWorld(n.w[0], n.w[1]); this.net.setWorld(`npcs/${n.id}`, { id: n.id, map: data.id, q: h.q, r: h.r, dir: n.dir });
    }
  }
  syncNpcs() {
    const b = this.board!; if (!b) return;
    for (const n of Object.values(this.world.npcs || {})) {
      const id = 'n:' + n.id;
      if (n.map !== b.data.id || n.gone) { this.removeActor(id); continue; }
      const h = b.map.get(n.q, n.r); if (!h) continue;
      const look = this.sprites['npc-' + n.id] ? 'npc-' + n.id : 'inmate'; if (look === 'inmate') this.loadNpcLook(n.id);
      const a = this.addActor(id, look, h, NPC.DIALOGS[n.id]?.name || n.id.toUpperCase(), 'npc'); a.dir = n.dir;
    }
    for (const id of [...b.actors.keys()]) if (id.startsWith('n:') && (!this.world.npcs?.[id.slice(2)] || this.world.npcs[id.slice(2)].gone || this.world.npcs[id.slice(2)].map !== b.data.id)) this.removeActor(id);
  }
  private npcLoading = new Set<string>();
  async loadNpcLook(id: string) {
    const k = 'npc-' + id; if (this.sprites[k] || this.npcLoading.has(k)) return; this.npcLoading.add(k);
    try { this.sprites[k] = await loadSprite(k); this.syncNpcs(); } catch { /* sin hoja propia: usa la de recluso */ }
  }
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
    const occ = this.occupied(mover);
    // los reclusos pasan a través de otros reclusos (no se estorban), pero no pueden terminar encima de nadie
    const block = mover.startsWith('p:') ? this.occupied(mover, true) : occ;
    const p = this.board!.map.path(from, to, block);
    while (p.length > 1 && occ.has(key(p[p.length - 1].q, p[p.length - 1].r))) p.pop();
    return p;
  }
  occupied(except?: string, enemiesOnly = false) {
    const s = new Set<string>(); const b = this.board; if (!b) return s;
    // posición compartida, no la de la animación: un personaje que todavía camina en pantalla ya ocupa su destino
    for (const [id, a] of b.actors) if (id !== except && !this.isDead(id) && !(id === this.myId() && this.dm) && !(enemiesOnly && id.startsWith('p:'))) { const h = this.hexOf(id) || a.hex; s.add(key(h.q, h.r)); }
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
    if (this.lastMode !== undefined && (w.mode || null) !== this.lastMode && w.mode === 'free' && !this.dm && !Game.FREE_MAPS.includes(b.data.id)) {
      this.lastMode = w.mode; this.save.aboard = false; this.persist(); this.enterMap('mlr7d'); return;
    }
    this.lastMode = w.mode || null;
    // sonidos: puertas que cambian y el combate que empieza en mi mapa
    const ds = w.doors[b.data.id] || {}; if (Object.keys(b.data.doors).some((id) => !!ds[id]?.open !== !!b.doorOpen[id])) sfx('door');
    const fight = !!this.combatIn(b.data.id);
    if (fight && !this.wasFight) { sfx('alarm'); UI.banner('COMBAT', 'Everyone acts at once. 75 seconds.', 'red'); }
    if (!fight && this.wasFight) { const why = ((w as any).combatEnd?.[b.data.id]?.msg || '> The fighting stops.').replace(/^> /, ''); UI.banner('COMBAT OVER', why, 'cyan'); sfx('beep'); }
    this.wasFight = fight;
    ambient(b.data.id, fight, w.ship?.phase === 'chase' && (b.data.id === 'mlr7' || !!this.save.aboard));
    b.setDoors(w.doors[b.data.id]); this.syncEnemies(); this.syncNpcs(); this.refreshFog();
    // el DM habla con un retrato
    if (w.talk && w.talk.t > this.talkSeen && (!w.talk.map || w.talk.map === b.data.id) && !this.dm) { this.talkSeen = w.talk.t; NPC.showNarration(this, w.talk); }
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
    // los Ecos: alertas camufladas como errores del sistema (solo las ve el jugador elegido)
    if (w.echoes?.uid === this.net.uid) for (const [k, m] of Object.entries(w.echoes.alerts || {})) {
      if (this.seenDmg.has(k)) continue; this.seenDmg.add(k); this.net.setWorld(`echoes/alerts/${k}`, null); UI.sysAlert(m.text);
    }
    UI.echoWidget(this);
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
      const a = this.addActor(id, d.sprite, h, (this.dm ? `${enemyTag(e.id)} · ${d.name}` : d.name) + (e.surrendered ? ' · SURRENDERED' : ''), 'enemy');
      if (a.hex !== h && !a.moving) { const p = b.map.path(a.hex, h); if (p.length > 1 && p.length < 40) a.walk(p); else { a.hex = h; a.place(h.x, h.y); } }
      if (!a.moving) a.dir = e.dir;
      a.setDead(!!e.dead, a.animT === 0);
      if (d.holo) { a.view.tint = 0x7fffee; a.view.alpha = e.dead ? 0 : 0.72; }
      if (d.tint) a.view.tint = d.tint; if (d.scale) a.view.scale.set(d.scale);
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
      const vis = a.id === this.myId() || a.id.startsWith('p:') || a.id.startsWith('n:') || b.isVisible(a.hex) || this.dm;   // los NPCs no se esconden en la niebla
      a.view.visible = vis; a.label.style.display = vis && !this.isDead(a.id) ? '' : 'none'; a.label.classList.toggle('sel', a.id === this.sel);
      a.label.style.left = `${Math.round(a.view.x - b.camX)}px`; a.label.style.top = `${Math.round(a.view.y - b.camY) - 64}px`;
    }
    b.sort(); this.updateTeamClock(); if (!this.dm && now - this.partyT > 500) { this.partyT = now; UI.party(this); }
    const cb = this.combatIn(b.data.id); this.atmos.alarm = b.data.id === 'blockc' && (!!this.world.sealed?.blockc?.west || (!!cb && cb.map === 'blockc' && cb.round >= 4));
    this.atmos.tick(now);
    const mine = b.actors.get(this.myId());
    if (mine && b.follow) b.centerOn(mine.view.x, mine.view.y);
    this.drawOverlay();
  }
  private clockEl?: HTMLElement; private clockTxt = '';
  /** franja arriba del tablero: fase de equipo con su reloj, o el enemigo que actúa */
  updateTeamClock() {
    if (!this.clockEl) { this.clockEl = document.createElement('div'); this.clockEl.id = 'teamclock'; document.getElementById('stage')!.appendChild(this.clockEl); }
    const c = this.combat(); let t = '', cls = '';
    if (c && c.map === this.board?.data.id) {
      if (c.phase === 'team') {
        const left = Math.max(0, Math.ceil(((c.deadline || 0) - Date.now()) / 1000)); const n = Object.keys(c.pap || {}).length; const d = Object.keys(c.done || {}).filter((k) => c.done![k]).length;
        t = `ROUND ${c.round} · TEAM PHASE · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · ${d}/${n} READY${this.myTurn() ? ` · YOU: ${this.apOf(this.myId())} AP` : ''}`; cls = left <= 15 ? 'team hurry' : 'team';
      } else {
        t = `ROUND ${c.round} · ENEMY PHASE · ${this.entityName(c.order[c.turn] || '')}`; cls = 'enemy';
        // si el DM no mueve a su enemigo en 20 s, la máquina lo hace (antes la mesa se quedaba esperando)
        const cur = c.order[c.turn] || ''; const key = `${c.round}:${c.turn}`;
        if (this.dm && !c.ai && cur.startsWith('e:')) {
          if (this.dmIdle.key !== key) this.dmIdle = { key, t: Date.now(), ap: c.ap };
          if (c.ap !== this.dmIdle.ap) this.dmIdle.t = Date.now(), this.dmIdle.ap = c.ap;
          const left = Math.ceil((this.dmIdle.t + Game.DM_IDLE * 1000 - Date.now()) / 1000);
          t += left > 0 ? ` · AUTO IN ${left}` : ' · AUTO';
          if (left <= 0 && !this.aiBusy && !this.isDead(cur)) { this.aiBusy = true; this.dmIdle.t = Date.now() + 1e9; this.enemyAI(cur).finally(() => (this.aiBusy = false)); }
        }
      }
      if (c.map === 'blockc' && c.round >= 4 && c.round <= 6) { t += ` · LOCKDOWN IN ${7 - c.round}`; cls += ' hurry'; }
      if (c.map === 'blockc' && this.world.sealed?.blockc?.west) t += ' · WEST DOOR SEALED';
    }
    const k = t + cls; if (k === this.clockTxt) return; this.clockTxt = k;
    this.clockEl.textContent = t; this.clockEl.className = t ? cls : 'hidden';
  }
  drawOverlay() {
    const b = this.board!, g = b.overlay; g.clear(); const mine = b.actors.get(this.myId()); const c = this.combat();
    const here = !!c && c.map === b.data.id;
    if (here) {
      // casillas alcanzables con los AP restantes (solo en mi turno)
      if (this.myTurn() && mine && !mine.moving) {
        const reach = this.reachable(mine.hex, Math.floor(this.apOf(this.myId()) / this.moveCost()));
        for (const h of reach) g.poly(h.poly.flat()).fill({ color: 0x43b7c7, alpha: 0.07 }).stroke({ color: 0x43b7c7, alpha: 0.25, width: 1 });
      }
      // marca del turno actual
      if (c!.phase === 'team') { for (const a of b.actors.values()) if (this.canAct(a.id)) g.poly(a.hex.poly.flat()).stroke({ color: 0xffdb73, alpha: 0.9, width: 1 }); }
      else { const cur = b.actors.get(c!.order[c!.turn]); if (cur) g.poly(cur.hex.poly.flat()).stroke({ color: 0xff5847, alpha: 0.9, width: 1 }); }
    }
    // DM: unidad seleccionada (pulso ámbar), su alcance y su ruta
    const su = this.dm && this.sel ? b.actors.get(this.sel) : undefined;
    if (su && !this.isDead(su.id)) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 160);
      g.poly(su.hex.poly.flat()).fill({ color: 0xffdb73, alpha: 0.12 + 0.2 * pulse }).stroke({ color: 0xffdb73, alpha: 0.65 + 0.35 * pulse, width: 2 });
      const unitTurn = here && this.curId(c!) === su.id;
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
      const lim = here && this.myTurn() ? Math.floor(this.apOf(this.myId()) / this.moveCost()) : here && !this.dm ? 0 : 99;
      this.preview.slice(1).forEach((h, i) => g.poly(h.poly.flat()).fill({ color: i < lim ? 0x43b7c7 : 0xff5847, alpha: 0.18 }).stroke({ color: i < lim ? 0x8fd3dc : 0xff5847, alpha: 0.55, width: 1 }));
    }
    // granada: casillas que alcanza la explosión (rojo si no se puede lanzar ahí)
    if (this.throwing && mine) {
      // alcance del lanzamiento: casillas a las que se puede tirar
      const from = this.hexOf(this.myId())!; const R = ITEMS[this.throwing.id].grenade?.range || 6;
      for (const h of b.map.hexes) if (!h.b && hexDist(from, h) <= R && b.isVisible(h) && b.los(from.wx, from.wy, h.wx, h.wy)) g.poly(h.poly.flat()).fill({ color: 0xff9a3a, alpha: 0.07 }).stroke({ color: 0xff9a3a, alpha: 0.22, width: 1 });
    }
    if (this.throwing && this.hover && mine) {
      const from = this.hexOf(this.myId())!; const ok = hexDist(from, this.hover) <= (ITEMS[this.throwing.id].grenade?.range || 6) && b.los(from.wx, from.wy, this.hover.wx, this.hover.wy);
      for (const h of b.map.hexes) if (hexDist(h, this.hover) <= 1 && b.los(this.hover.wx, this.hover.wy, h.wx, h.wy)) g.poly(h.poly.flat()).fill({ color: ok ? 0xff7a0d : 0xff5847, alpha: ok ? 0.28 : 0.12 }).stroke({ color: ok ? 0xffb15a : 0xff5847, alpha: 0.7, width: 1 });
    }
    // terminales: contorno que late cuando estás cerca
    const myh = this.hexOf(this.myId());
    for (const t of b.data.terminals || []) if (myh && Math.hypot(myh.wx - (t.rect[0] + t.rect[2]) / 2, myh.wy - (t.rect[1] + t.rect[3]) / 2) < 6) {
      const pts: number[] = []; for (const [wx, wy, wz] of [[t.rect[0], t.rect[1], 0], [t.rect[2], t.rect[1], 0], [t.rect[2], t.rect[3], 0], [t.rect[0], t.rect[3], 0]]) pts.push(...b.project(wx, wy, wz));
      g.poly(pts).stroke({ color: 0xffb21e, alpha: 0.3 + 0.4 * (0.5 + 0.5 * Math.sin(performance.now() / 300)), width: 1 });
    }
    // salidas y puertas: casillas resaltadas para que se vea a dónde ir
    const slow = 0.5 + 0.5 * Math.sin(performance.now() / 400);
    // baliza: el cuerpo de un recluso caído late en rojo
    if (this.free()) for (const bd of Object.values(this.rescue?.bodies || {})) if (bd.map === b.data.id) { const h = b.map.get(bd.q, bd.r); if (h) g.poly(h.poly.flat()).fill({ color: 0xff3a2a, alpha: 0.15 + 0.2 * slow }).stroke({ color: 0xff5847, alpha: 0.9, width: 1 }); }
    for (const ex of b.data.exits) for (const h of b.map.hexes) if (Math.hypot(h.wx - ex.at[0], h.wy - ex.at[1]) < 0.65 && (b.isVisible(h) || this.dm))
      g.poly(h.poly.flat()).fill({ color: (!ex.door || b.doorOpen[ex.door]) ? 0x3cd17a : 0xff7a2a, alpha: 0.12 + 0.12 * slow }).stroke({ color: (!ex.door || b.doorOpen[ex.door]) ? 0x6fe09a : 0xffa04a, alpha: 0.75, width: 1 });
    for (const h of b.map.hexes) if (h.door && !b.doorOpen[h.door] && (b.isVisible(h) || this.dm) && !b.data.exits.some((ex) => Math.hypot(h.wx - ex.at[0], h.wy - ex.at[1]) < 0.65))
      g.poly(h.poly.flat()).stroke({ color: 0xffa04a, alpha: 0.25 + 0.35 * slow, width: 1 });
    // zonas marcadas por el dron (parpadean)
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 120);
    for (const [mid, m] of Object.entries(this.world.marks || {})) if (m && m.map === b.data.id && !this.isDead('e:' + mid)) for (const [q, r] of m.hexes) {
      const h = b.map.get(q, r); if (h) g.poly(h.poly.flat()).fill({ color: 0xff2a1a, alpha: 0.18 + 0.22 * pulse }).stroke({ color: 0xff5847, alpha: 0.9, width: 1 });
    }
    // DM: el enemigo al que le toca (rojo, late) y el que tiene seleccionado (amarillo)
    if (this.dm) {
      const c = this.combat(); const cur = c && c.phase !== 'team' && c.map === b.data.id ? c.order[c.turn] : '';
      if (cur && cur.startsWith('e:')) { const h = this.hexOf(cur); if (h) { g.poly(h.poly.flat()).fill({ color: 0xff3b2a, alpha: 0.15 + 0.25 * pulse }).stroke({ color: 0xff5847, alpha: 1, width: 2 }); } }
      if (this.sel && this.sel !== cur) { const h = this.hexOf(this.sel); if (h) g.poly(h.poly.flat()).fill({ color: 0xffdb73, alpha: 0.18 }).stroke({ color: 0xffdb73, alpha: 0.95, width: 2 }); }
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
      if ((e.key === 'x' || e.key === 'X') && this.rescue?.carrying) this.rescue.putDown();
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
    for (const t of b.data.terminals || []) if (b.boxHit(t.rect, 1.6, px, py)) return b.hexNearRect(t.rect);   // los terminales no se mueven: se pueden clicar aunque estén en la niebla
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
    // recluso caído (modo libre): cargarlo o buscar en su bolsa
    const fallen = this.free() ? this.actorAt(h, (a) => (a.id.startsWith('b:') || (a.id.startsWith('p:') && a.id !== this.myId() && this.isDead(a.id))) && !!this.rescue.bodyAt(a.id)) : undefined;
    if (fallen && !this.dm && !this.save.body.dead) return this.interactWhenAdjacent(h, [h.wx - 0.4, h.wy - 0.4, h.wx + 0.4, h.wy + 0.4], () => this.rescue.bodyPanel(fallen.id.slice(2)));
    const mate = this.actorAt(h, (a) => a.id.startsWith('p:') && a.id !== this.myId() && !this.isDead(a.id));
    if (mate && !this.dm) return this.trading.request(mate.id.slice(2));
    if (inCombatHere && !this.myTurn() && !this.dm) return this.localLog('> Not your turn.');
    // NPC: hablar
    const npc = this.actorAt(h, (a) => a.id.startsWith('n:'));
    if (npc && !this.dm) return this.interactWhenAdjacent(h, [h.wx - 1.8, h.wy - 1.8, h.wx + 1.8, h.wy + 1.8], () => NPC.talkTo(this, npc.id.slice(2)));   // se puede hablar a través de las rejas
    // guardia rendido: se puede hablar con él
    const sur = [...b.actors.values()].find((a) => a.id.startsWith('e:') && a.hex === h && this.world.enemies[a.id.slice(2)]?.surrendered && !this.world.enemies[a.id.slice(2)]?.dead);
    if (sur && !this.dm && NPC.DIALOGS[sur.id === 'e:guard2' ? 'novato' : '']) return this.interactWhenAdjacent(h, [h.wx - 0.4, h.wy - 0.4, h.wx + 0.4, h.wy + 0.4], () => NPC.talkTo(this, 'novato'));
    // terminales y puntos de habilidad
    // el terminal más cercano (antes ganaba el primero de la lista: clic en COMMS tomaba NAV)
    const dRect = (r: number[]) => Math.hypot(Math.max(r[0] - h.wx, 0, h.wx - r[2]), Math.max(r[1] - h.wy, 0, h.wy - r[3]));
    const tl = (b.data.terminals || []).map((t, i) => [dRect(t.rect), i]).filter(([d]) => d <= 1.3).sort((x, y) => x[0] - y[0]); const ti = tl.length ? tl[0][1] : -1;
    if (ti >= 0 && !this.dm) { const t = b.data.terminals![ti]; return this.interactWhenAdjacent(h, t.rect, () => NPC.useTerminal(this, t.id)); }
    // cadáver (botín)
    const corpse = [...b.actors.values()].find((a) => a.id.startsWith('e:') && a.hex === h && this.isDead(a.id));
    if (corpse) return this.interactWhenAdjacent(h, [h.wx - 0.3, h.wy - 0.3, h.wx + 0.3, h.wy + 0.3], () => { this.erebus.opened('body_' + corpse.id.slice(2)); this.openContainer('body_' + corpse.id.slice(2), 'BODY: ' + ENEMIES[this.world.enemies[corpse.id.slice(2)].kind].name, LOOT[ENEMIES[this.world.enemies[corpse.id.slice(2)].kind].loot]); });
    // puerta
    if (h.door && (!b.doorOpen[h.door] || shift)) { const d = b.data.doors[h.door]; return this.interactWhenAdjacent(h, d.rect, () => this.useDoor(h.door!)); }
    // contenedor
    const ci = b.rectAt(h.wx, h.wy, b.data.containers.map((c) => c.rect), 0.7);
    if (ci >= 0) { const cdef = b.data.containers[ci];
      if (cdef.needsDoor && !b.doorOpen[cdef.needsDoor] && !this.dm) return this.localLog(`> Behind the ${b.data.doors[cdef.needsDoor]?.label || 'door'}. Open it first.`);
      return this.interactWhenAdjacent(h, cdef.rect, () => this.erebus.unlock(cdef as any, () => { this.openContainer(cdef.id, cdef.label, LOOT[cdef.loot === 'shipcargo' && this.free() ? 'shipcargo_free' : cdef.loot]); this.erebus.opened(cdef.id); })); }
    // abordar la nave
    if (b.data.board && b.rectAt(h.wx, h.wy, [b.data.board.rect], 0.4) >= 0) return this.interactWhenAdjacent(h, b.data.board.rect, () => this.ship.boardClicked());
    if (h.b) return;
    this.moveTo(h);
  }
  moveTo(h: Hex) {
    const b = this.board!, mine = b.actors.get(this.myId())!; if (mine.moving) return;
    let p = this.pathFor(mine.hex, h, this.myId()); if (p.length < 2) return;
    const c = this.combat();
    if (c && c.map === b.data.id && !this.dm) { const steps = Math.floor(this.apOf(this.myId()) / this.moveCost()); if (steps <= 0) return this.localLog('> No AP left. End your turn.'); p = p.slice(0, steps + 1); }
    if (weight(this.save.inv) > carryMax(this.sheet, this.save.inv) * 2) return this.localLog('> Overloaded. You cannot move.');
    // fuera de combate se camina más rápido (cruzar el pasillo tardaba 11 s)
    const over = weight(this.save.inv) > carryMax(this.sheet, this.save.inv); mine.stepMs = over || this.rescue?.carrying ? 520 : c && c.map === b.data.id ? 330 : 210;
    mine.walk(p); this.me.moving = true;
  }
  onMyStep(h: Hex) {
    this.save.q = h.q; this.save.r = h.r; Object.assign(this.me, { q: h.q, r: h.r, dir: this.board!.actors.get(this.myId())!.dir });
    const c = this.combat(); if (c && c.map === this.board!.data.id && this.myTurn()) this.spendAP(this.moveCost(), true);
    // el patio quema: fuera de combate, 1 de daño cada 6 pasos sin traje de vacío
    if (this.board!.data.heat && !c && this.save.inv.slots.armor?.id !== 'suit' && !this.dm && !this.save.body.dead && ++this.heatSteps % 6 === 0) {
      this.save.body.hp -= 1; this.net.log(`> The red sun blisters ${this.sheet.name}'s skin (-1).`); if (this.save.body.hp <= 0) this.die(); this.updateHud();
    }
    this.publish(); this.refreshFog();
    // un enemigo que te ve empieza el combate (antes el DM tenía que acordarse de pulsar START COMBAT)
    if (!c && !this.dm && !this.save.body.dead && Date.now() > this.hiddenUntil) {
      const bb = this.board!; const spotter = Object.values(this.world.enemies || {}).find((e) => e.map === bb.data.id && !e.dead && !e.surrendered && (() => {
        const eh = bb.map.get(e.q, e.r); return !!eh && hexDist(eh, h) <= Game.SIGHT && bb.los(eh.wx, eh.wy, h.wx, h.wy); })());
      if (spotter) { this.board!.actors.get(this.myId())?.stop(); this.startCombat(`> ${ENEMIES[spotter.kind].name} spots ${this.sheet.name}!`); return; }
    }
    // salidas
    // solo se cruza una salida si es el final del camino (antes, pasar por delante de una puerta abierta te sacaba del mapa)
    const b = this.board!; const last = (b.actors.get(this.myId())?.remaining ?? 0) === 0;
    for (const ex of b.data.exits) if (last && Math.hypot(h.wx - ex.at[0], h.wy - ex.at[1]) < 0.65 && (!ex.door || b.doorOpen[ex.door])) {
      if (c && c.map === b.data.id) {
        if (c.map !== 'blockc' && !this.free()) { this.localLog('> You cannot leave during combat.'); return; }
        // escapar del bloque C (o huir en el modo libre): sales del combate
        const me = this.myId();
        this.net.setWorld(`combats/${c.map}/order`, c.order.filter((x) => x !== me)); this.net.setWorld(`combats/${c.map}/pap/${me}`, null); this.net.setWorld(`combats/${c.map}/done/${me}`, null);
        this.net.setWorld(`combats/${c.map}/escaped`, [...(c.escaped || []), this.sheet.name]); this.net.setWorld(`combats/${c.map}/fled/${this.net.uid}`, true);
        this.net.log(c.map === 'blockc' ? `> ${this.sheet.name} breaks out of cell block C!` : `> ${this.sheet.name} runs for it: ${ex.label || ex.to.toUpperCase()}.`);
      }
      this.board!.actors.get(this.myId())!.stop();
      if (this.free() && b.data.id === 'mlr7' && ex.to === 'hangar') { this.enterMap('erebus_town', undefined, [8.2, -8.2]); return; }
      if (this.free() && !this.dm && !Game.FREE_MAPS.includes(ex.to)) { this.localLog(`> The way to ${ex.label || ex.to.toUpperCase()} is snowed in. (Coming soon)`); return; }
      if (b.data.id === 'mlr7' && this.save.aboard) { const sh = this.world.ship; if (sh && sh.phase !== 'dock') { this.localLog('> The airlock is sealed in flight.'); return; } this.ship.disembark(); return; }
      this.enterMap(ex.to, undefined, ex.spawn); return;
    }
  }
  onMyArrive() { this.me.moving = false; this.publish(); const f = this.pending; this.pending = null; if (f) f(); }
  interactWhenAdjacent(h: Hex, rect: number[], fn: () => void) {
    const b = this.board!, mine = b.actors.get(this.myId())!;
    const near = (x: Hex) => x.wx >= rect[0] - 1.0 && x.wx <= rect[2] + 1.0 && x.wy >= rect[1] - 1.0 && x.wy <= rect[3] + 1.0;
    if (near(mine.hex)) return fn();
    if (this.combatHere() && !this.myTurn()) return;
    const cands = b.adjacentTo(rect, 1.0).filter((x) => !this.occupied(this.myId()).has(key(x.q, x.r)));
    let best: Hex[] = []; for (const c of cands) { const p = b.map.path(mine.hex, c, this.occupied(this.myId())); if (p.length > 1 && (!best.length || p.length < best.length)) best = p; }
    if (!best.length) return this.localLog('> Cannot reach it.');
    void h; this.pending = fn; this.moveTo(best[best.length - 1]);
  }

  // ================================================================ puertas y contenedores
  useDoor(id: string) {
    const b = this.board!; const d = b.data.doors[id]; const open = !!b.doorOpen[id];
    if (!open && this.world.sealed?.[b.data.id]?.[id] && !this.dm) {
      if (this.combatHere()) return this.localLog('> Sealed by the lockdown. Survive first: then you can try to cut the seal.');
      // fuera de combate: cortar el sello con ingeniería (o esperar al DM / la consola de control)
      return UI.confirm(this, 'LOCKDOWN SEAL', 'The door is sealed by the lockdown.\nCut through the seal? (ENGINEERING 13, a few loud minutes)', () => {
        if (this.skillRoll('ENGINEERING', 13, 'cuts through the lockdown seal')) { this.net.setWorld(`sealed/${b.data.id}/${id}`, null); this.net.setWorld(`doors/${b.data.id}/${id}`, { open: true }); this.net.log('> The seal gives way with a shriek of metal.'); }
        else this.net.log('> The cutter sparks and dies. Someone else can try.');
      });
    }
    if (!open && d.locked && !this.unlocked(id) && !this.dm) {
      if (this.dm) return this.setDoor(id, true, `> DM unlocks ${d.label || 'the door'}.`);
      if (d.locked === 'dm') return this.localLog(`> ${d.label || 'Door'} is locked from the control room.`);
      if (d.locked === 'never') { sfx('locked'); return this.localLog(`> ${d.label || 'Door'}. Welded shut. Something hums behind it.`); }
      const card = findItem(this.save.inv, (it) => it.id === d.locked);
      if (card) return this.setDoor(id, true, `> ${this.sheet.name} swipes the ${ITEMS[card.id].name}.`);
      if (d.hack) return UI.confirm(this, `${d.label || 'DOOR'} // LOCKED`, `Needs ${ITEMS[d.locked!]?.name || 'clearance'}.\nTry HACKING? (DC ${d.hack})`, () => {
        const r = this.skillRoll('HACKING', d.hack!, `hacks ${d.label}`); if (r) this.setDoor(id, true, '');
      });
      sfx('locked'); return this.localLog(`> ${d.label || 'Door'} is locked.`);
    }
    if (this.combat() && !this.dm && !this.spendAP(2)) return;
    this.setDoor(id, !open, `> ${this.sheet.name} ${open ? 'closes' : 'opens'} ${d.label || 'the door'}.`);
  }
  openMenu() { UI.menu(this); }
  /** DM: pasa al modo libre. Archiva la sesión 0 (el último salto se queda), limpia la prisión y todos despiertan en la MLR-7 */
  startFreeMode() {
    if (!this.dm) return; const w = this.world;
    this.net.setWorld('archive/s0', { t: Date.now(), outcome: w.outcome ?? null, flags: w.flags ?? null, npcs: w.npcs ?? null });
    for (const k of ['doors', 'containers', 'enemies']) this.net.setWorld(k, {});
    for (const k of ['free', 'combats', 'combatEnd', 'spawned', 'unlocked', 'dmg', 'fx', 'challenge', 'ship', 'trades', 'marks', 'sealed', 'flags', 'npcs', 'talk', 'dmcmd', 'whisper']) this.net.setWorld(k, null);
    // el almacén de la nave ya tiene los repuestos: las estaciones los usan aunque nadie lo haya abierto
    { const list: ItemInst[] = []; for (const [iid, extra] of LOOT.shipstart || []) autoPlace(list, 8, 6, mkItem(iid, extra)); this.net.setWorld('containers/ship_storage', { items: list, opened: true }); }
    this.net.setWorld('mode', 'free'); this.net.log('> FREE MODE: the MLR-7 holds orbit over Erebus.');
    setTimeout(() => this.enterMap('mlr7d'), 300);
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
    sfx('open');
    let c = this.world.containers?.[id];
    if (this.save.body.dead) return;
    if (!c) {
      // se crea una sola vez aunque dos reclusos lo abran a la vez (antes cada uno creaba el suyo y el botín se duplicaba)
      const list: ItemInst[] = []; for (const [iid, extra] of loot || []) autoPlace(list, 8, 6, mkItem(iid, extra));
      this.net.transact(`containers/${id}`, (cur) => (cur ? undefined : { items: list, opened: true })).then(() => {
        const now = this.world.containers?.[id]; if (now) this.inv.open({ id, label, items: JSON.parse(JSON.stringify(now.items || [])) });
      });
      return;
    }
    const items = JSON.parse(JSON.stringify(c.items || [])) as ItemInst[];
    this.inv.open({ id, label, items });
  }
  toggleInv() { if (this.inv.isOpen()) this.inv.close(); else { UI.closeAll(); this.inv.open(); } this.updateHud(); }

  // ================================================================ objetos
  useItem(it: ItemInst, quick = false) {
    const d = ITEMS[it.id]; const body = this.save.body; if (body.dead) return;
    if (!findItem(this.save.inv, (x) => x.uid === it.uid)) return;   // no se usa lo que está en un contenedor (duplicaba objetos)
    if ((d.weapon || d.type === 'armor' || d.type === 'bag') && this.combat() && !this.spendAP(2)) return;
    if (it.id === 'blueprint') return this.home.learn(it);
    if (d.type === 'med') {
      if (this.combat() && !this.spendAP(quick ? 2 : 4)) return;
      const heal = rollDice(d.heal || '0').total; body.hp = Math.min(body.maxhp, body.hp + heal);
      if (d.stopsBleed) body.bleed = 0;
      if (it.id === 'thermwrap') body.cold = Math.min(100, (body.cold ?? 100) + 30);
      it.uses = (it.uses ?? 1) - 1; if (it.uses <= 0) removeItem(this.save.inv, it.uid);
      this.net.log(`> ${this.sheet.name} uses ${d.name}${heal ? ` (+${heal} HP)` : ''}${d.stopsBleed ? ', bleeding stopped' : ''}.`);
      this.persist(); this.updateHud(); this.inv.refresh(); return;
    }
    if (d.type === 'grenade') {
      const cost = d.grenade!.ap; if (this.combatHere() && !this.canSpend(cost)) return this.localLog(`> Throwing needs ${cost} AP${this.myTurn() ? ` (you have ${this.apOf(this.myId())})` : ', on your turn'}.`);
      this.throwing = it; this.localLog(`> ${d.name}: click a hex inside the orange area (${cost} AP). ESC cancels.`); this.inv.close(); UI.closeAll(); return;
    }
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
    const w = activeWeapon(this.save.inv); if (!w) return; const d = ITEMS[w.id].weapon!; if (!d.mag || !d.ammo) return; const mag = magOf(w);
    if ((w.ammo ?? 0) >= mag) return this.localLog('> Already loaded.');
    const box = findItem(this.save.inv, (it) => it.id === d.ammo && (it.qty || 0) > 0); if (!box) return this.localLog(`> No ${ITEMS[d.ammo].name}.`);
    if (this.combat() && !this.spendAP(2)) return;
    const need = mag - (w.ammo ?? 0); const take = Math.min(need, box.qty || 0); w.ammo = (w.ammo ?? 0) + take; box.qty! -= take;
    if (!box.qty) removeItem(this.save.inv, box.uid);
    this.net.log(`> ${this.sheet.name} reloads the ${ITEMS[w.id].name}.`); this.persist(); this.updateHud(); this.inv.refresh();
  }

  // ================================================================ combate
  /** combate del mapa donde estoy (cada mapa tiene el suyo: el 7 dic dejó de haber uno solo para toda la prisión) */
  /** el combate de mi mapa. En el modo libre los mapas son grandes: si no estoy en la pelea, para mí no hay combate (sigo explorando) */
  combat(): CombatState | null { const c = this.combatAny(); if (c && this.free() && !this.dm && !c.order.includes(this.myId())) return null; return c; }
  combatAny(): CombatState | null { const id = this.board?.data.id ?? this.save.map; const c = this.world.combats?.[id]; return c && c.active ? c : null; }
  combatIn(map: string) { const c = this.world.combats?.[map]; return c && c.active ? c : null; }
  /** quién tiene el turno: 'TEAM' en la fase de equipo, o el id del enemigo */
  curId(c: CombatState) { return c.phase === 'team' ? 'TEAM' : c.order[c.turn] || ''; }
  /** ¿puede actuar esta unidad ahora? */
  canAct(id: string) {
    const c = this.combat(); if (!c) return false;
    if (c.phase === 'team') return id.startsWith('p:') && c.pap?.[id] !== undefined && !c.done?.[id] && !this.isDead(id);
    return c.order[c.turn] === id;
  }
  apOf(id: string) { const c = this.combat(); if (!c) return 0; return c.phase === 'team' ? (c.pap?.[id] ?? 0) : c.order[c.turn] === id ? c.ap : 0; }
  setApOf(id: string, v: number) { const c = this.combat(); if (c?.phase === 'team' && id.startsWith('p:')) this.net.setWorld(`combats/${c.map}/pap/${id}`, Math.max(0, v)); else this.setAP(v); }
  myTurn() { return this.canAct(this.myId()) && !this.save.body.dead; }
  moveCost() { const z = this.save.body.zones; const leg = (zz: Zone) => (z[zz] || 0) >= this.save.body.maxhp * 0.5; return (leg('lleg') || leg('rleg') || weight(this.save.inv) > carryMax(this.sheet, this.save.inv)) ? 2 : 1; }
  spendAP(n: number, silent = false) {
    const c = this.combatHere(); if (!c) return true;
    if (this.dm && this.curId(c).startsWith('e:')) { if (c.ap < n) return false; this.setAP(c.ap - n); return true; }
    if (!this.myTurn()) { if (!silent) this.localLog('> Not your turn.'); return false; }
    const ap = this.apOf(this.myId());
    if (ap < n) { if (!silent) this.localLog(`> Needs ${n} AP (you have ${ap}).`); return false; }
    this.setApOf(this.myId(), ap - n); this.updateHud(); return true;
  }
  // ================================================================ DM: herramientas de mesa
  /** una orden del DM para el jugador uid (la aplica el cliente de ese jugador, que es dueño de su ficha) */
  dmSend(uid: string, c: Omit<DmCmd, 't'>) { this.net.setWorld(`dmcmd/${uid}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, { ...c, t: Date.now() }); }
  whisperTo(uid: string, text: string) { if (text.trim()) this.net.setWorld(`whisper/${uid}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, { text: text.trim().slice(0, 300), t: Date.now() }); }
  applyDmCmd(c: DmCmd) {
    const b = this.save.body; const name = this.sheet.name;
    if (c.kind === 'heal' && !b.dead) {
      const n = c.n ?? 5; b.hp = Math.min(b.maxhp, b.hp + n); if (n > 0) sfx('heal');
      this.net.log(n < 0 ? `> ${name} takes ${-n} damage${c.from ? ` (${c.from})` : ''}.` : `> ${c.from || 'The DM'} patches up ${name} (+${n} HP).`);
      if (b.hp <= 0) this.die();
    }
    if (c.kind === 'full' && !b.dead) { b.hp = b.maxhp; b.bleed = 0; b.zones = {}; b.stun = false; this.net.log(`> ${name} is fully restored.`); }
    if (c.kind === 'revive') { b.dead = false; b.hp = Math.max(b.hp, Math.ceil(b.maxhp / 2)); b.bleed = 0; b.stun = false; b.zones = {}; this.board?.actors.get(this.myId())?.setDead(false); this.net.log(`> ${name} is back on their feet.`); this.rescue?.revived(); this.persist(); this.updateHud(); }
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
  /** el combate solo cuenta si es en mi mapa (antes un combate en otra sala trababa a todos: «Not your turn») */
  combatHere() { const c = this.combat(); return c && c.map === this.board?.data.id ? c : null; }
  canSpend(n: number) { if (this.save.body.dead) return false; const c = this.combatHere(); return !c || (this.myTurn() && this.apOf(this.myId()) >= n); }
  /** AP del turno actual. setWorld ya actualiza el mundo local al instante: no se vuelve a restar aquí (antes se restaba dos veces) */
  setAP(v: number) { const c = this.combat(); if (c) this.net.setWorld(`combats/${c.map}/ap`, Math.max(0, v)); }
  isDead(id: string) {
    if (id.startsWith('e:')) { const e = this.world.enemies?.[id.slice(2)]; return !!e?.dead || !!e?.surrendered; }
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
  static TEAM_SECONDS = 75;
  /** empieza un combate. Por defecto actúan primero los reclusos (fase de equipo); enemiesFirst si los sorprenden */
  startCombat(reason: string, enemiesFirst = false, seeds?: string[]) {
    const b = this.board!; if (this.combat()) return;
    // modo libre: ya hay una pelea en otra parte del mapa y me alcanzó: me sumo a ella
    const other = this.combatAny(); if (other) {
      if (this.dm) return; const me = this.myId();
      const loose = Object.values(this.world.enemies || {}).filter((e) => e.map === b.data.id && !e.dead && !other.order.includes('e:' + e.id)).map((e) => 'e:' + e.id);
      this.addToFight(other, this.erebus.nearFoes([me, ...loose], [me])); this.net.log(`> ${this.sheet.name} joins the fight.`); return;
    }
    const ids = [this.myId(), ...Object.values(this.players).filter((p) => p.map === b.data.id && !p.dead && !p.dm && p.uid !== this.net.uid).map((p) => 'p:' + p.uid),
      ...Object.values(this.world.enemies || {}).filter((e) => e.map === b.data.id && !e.dead).map((e) => 'e:' + e.id)].filter((id) => !(id === this.myId() && this.dm));
    // la iniciativa solo ordena a los enemigos entre sí; los reclusos actúan juntos
    if (this.free()) ids.splice(0, ids.length, ...this.erebus.nearFoes(ids, seeds));
    const rolls = ids.map((id) => ({ id, v: rollDice('1d20').total + this.entity(id).ini })).sort((a, b) => b.v - a.v);
    const order = rolls.map((r) => r.id);
    this.net.log(`> COMBAT! ${reason}`); if (this.free()) this.journal(`combat: ${reason.replace(/^> /, '')}`);
    let c: CombatState = { active: true, map: b.data.id, round: 1, order, turn: 0, ap: 0, defBonus: {} };
    c.ai = this.free() || !Object.values(this.players).some((p) => p.dm && p.map === b.data.id);   // sin DM en el mapa, los enemigos se mueven solos
    c = enemiesFirst ? this.firstEnemyTurn({ ...c, phase: 'enemy', turn: -1 }) : this.teamPhase(c);
    this.net.setWorld(`combats/${c.map}`, c);
  }
  /** fase de equipo: cada recluso vivo recibe sus AP y 75 s */
  teamPhase(c: CombatState): CombatState {
    const pap: Record<string, number> = {}; const defBonus = { ...c.defBonus };
    for (const id of c.order) if (id.startsWith('p:') && !this.isDead(id)) { pap[id] = this.entity(id).ap; defBonus[id] = 0; }
    this.net.log(`> TEAM PHASE · round ${c.round}: all inmates act, in any order (${Game.TEAM_SECONDS} s).`);
    return { ...c, phase: 'team', turn: -1, ap: 0, pap, done: {}, defBonus, deadline: Date.now() + Game.TEAM_SECONDS * 1000 };
  }
  /** ¿terminaron todos los reclusos de la fase? (muertos y desconectados cuentan como listos) */
  teamFinished(c: CombatState) {
    return Object.keys(c.pap || {}).every((id) => c.done?.[id] || this.isDead(id) || (id !== this.myId() && !this.players[id.slice(2)]));
  }
  /** pasa a la fase enemiga: quien no terminó se cubre (+2 DEF) */
  enemyPhase(c: CombatState): CombatState {
    const defBonus = { ...c.defBonus }; const slow: string[] = [];
    for (const id of Object.keys(c.pap || {})) if (!c.done?.[id] && !this.isDead(id)) { defBonus[id] = Math.max(defBonus[id] || 0, 2); slow.push(this.entity(id).name); }
    if (slow.length) this.net.log(`> Time! ${slow.join(', ')} take${slow.length > 1 ? '' : 's'} cover (+2 DEF).`);
    return this.firstEnemyTurn({ ...c, defBonus, phase: 'enemy', turn: -1 });
  }
  /** desde c.turn, el siguiente enemigo vivo; si no queda ninguno, nueva ronda (fase de equipo) */
  firstEnemyTurn(c: CombatState): CombatState {
    for (let t = c.turn + 1; t < c.order.length; t++) {
      const id = c.order[t]; if (!id.startsWith('e:') || this.isDead(id)) continue;
      const e = this.world.enemies[id.slice(2)]; let ap = this.entity(id).ap; const defBonus = { ...c.defBonus, [id]: 0 };
      if (e?.stun) { ap = 0; this.net.log(`> ${this.entity(id).name} is stunned and loses the turn.`); this.net.setWorld(`enemies/${e.id}/stun`, false); }
      if (e && e.bleed && !e.dead) {
        const hp = e.hp - e.bleed; const dead = hp <= 0;
        this.net.setWorld(`enemies/${e.id}`, { ...e, hp: Math.max(0, hp), dead, stun: false });
        this.net.log(`> ${ENEMIES[e.kind].name} bleeds (-${e.bleed})${dead ? ' and goes down.' : '.'}`);
        if (dead) continue;
      }
      return { ...c, phase: 'enemy', turn: t, ap, defBonus };
    }
    // ronda nueva. Refuerzos: el sargento llega en la ronda 4 si el combate sigue en el bloque C
    const round = c.round + 1; this.net.log(`> Round ${round}.`);
    let nc: CombatState = { ...c, round };
    if (round >= 4 && !c.brann && c.map === 'blockc' && this.board?.data.id === 'blockc') nc = this.spawnBrann(nc);
    // bloqueo del bloque C: alarma en la ronda 4, la puerta oeste se sella al empezar la 7
    if (c.map === 'blockc' && round === 4) this.net.log('> ALARM: "LOCKDOWN IN THREE MINUTES." The west door will seal at the end of round 6. GET OUT.');
    if (c.map === 'blockc' && round === 7 && !this.world.sealed?.blockc?.west) {
      this.net.setWorld('doors/blockc/west', { open: false }); this.net.setWorld('sealed/blockc/west', true);
      this.net.log('> The west door slams shut and seals. Whoever is still in cell block C is trapped.');
    }
    return this.teamPhase(nc);
  }
  endCombat(msg = '> Combat over.', map = this.combat()?.map) { if (!map) return; this.net.setWorld(`combatEnd/${map}`, { msg, t: Date.now() }); this.net.setWorld(`combats/${map}`, null); this.net.log(msg); }
  /** termina mi parte de la fase de equipo, o el turno del enemigo actual */
  endTurn() {
    const c = this.combat(); if (!c) return;
    if (c.phase === 'team') {
      const id = this.myId(); if (!this.canAct(id)) return;
      const nc: CombatState = { ...c, done: { ...c.done, [id]: true }, defBonus: { ...c.defBonus, [id]: Math.floor(this.apOf(id) / 2) } };
      if (this.teamFinished(nc)) return this.putCombat(this.enemyPhase(nc));
      this.net.setWorld(`combats/${c.map}/done/${id}`, true); this.net.setWorld(`combats/${c.map}/defBonus/${id}`, nc.defBonus[id]);
      const left = Object.keys(c.pap || {}).filter((x) => !nc.done![x] && !this.isDead(x)).length;
      this.localLog(`> You are done. Waiting for ${left} inmate${left === 1 ? '' : 's'}.`); return;
    }
    this.putCombat(this.firstEnemyTurn(c));
  }
  /** DM o reloj: cierra la fase de equipo */
  forceTeamEnd() { const c = this.combat(); if (c?.phase === 'team') this.putCombat(this.enemyPhase(c)); }
  /** guarda el combate entero en su mapa */
  putCombat(c: CombatState) { this.net.setWorld(`combats/${c.map}`, c); }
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
  joinFight(c: CombatState) {
    const me = this.myId(); if (c.order.includes(me) || this.dm) return;
    this.addToFight(c, [me]); this.net.log(`> ${this.sheet.name} joins the fight.`);
  }
  addToFight(c: CombatState, ids: string[]) {
    const add = ids.filter((id) => !c.order.includes(id)); if (!add.length) return;
    this.net.setWorld(`combats/${c.map}/order`, [...c.order, ...add]);
    if (c.phase === 'team') for (const id of add) if (id.startsWith('p:')) this.net.setWorld(`combats/${c.map}/pap/${id}`, this.entity(id).ap);
  }
  combatWatch() {
    const c = this.combatAny(); const b = this.board; if (!c || !b) { this.aiBusy = false; return; }
    const cur = this.curId(c); const key2 = `${c.round}:${c.phase}:${c.turn}`;
    if (c.phase === 'team' && c.pap?.[this.myId()] !== undefined && this.lastTurnKey !== key2) {
      this.lastTurnKey = key2;
      if (this.save.body.bleed) { this.save.body.hp -= this.save.body.bleed; this.net.log(`> ${this.sheet.name} bleeds (-${this.save.body.bleed}).`); if (this.save.body.hp <= 0) this.die(); this.persist(); }
      if (b.data.heat && this.save.inv.slots.armor?.id !== 'suit') { this.save.body.hp -= 1; this.net.log(`> The red sun burns ${this.sheet.name} (-1).`); if (this.save.body.hp <= 0) this.die(); this.persist(); this.updateHud(); }
      if (this.save.body.dead) return this.endTurn();
      if (this.save.body.stun) { this.save.body.stun = false; this.persist(); this.net.log(`> ${this.sheet.name} is stunned and loses the round.`); return this.endTurn(); }
      this.localLog(`> TEAM PHASE. You have ${this.apOf(this.myId())} AP. END TURN when you are done.`); sfx('turn');
    }
    if (c.map !== b.data.id) return;   // el control de enemigos solo corre en el tablero del combate
    // reclusos que llegan al mapa con el combate empezado entran al final del orden
    if (this.controllerOfEnemies()) {
      // en el modo libre solo los que están cerca de la pelea (los mapas son grandes)
      const near = (uid: string) => { if (!this.free()) return true; const h = this.hexOf('p:' + uid); return !!h && c.order.some((id) => { const o = id !== 'p:' + uid && this.hexOf(id); return !!o && hexDist(o, h) <= 10; }); };
      const late = Object.values(this.players).filter((p) => p.map === c.map && !p.dm && !p.dead && !p.aboard && !c.order.includes('p:' + p.uid) && !c.fled?.[p.uid] && near(p.uid)).map((p) => 'p:' + p.uid);
      if (late.length) {
        this.net.setWorld(`combats/${c.map}/order`, [...c.order, ...late]);
        if (c.phase === 'team') for (const id of late) this.net.setWorld(`combats/${c.map}/pap/${id}`, this.entity(id).ap);
        this.net.log(`> ${late.map((id) => this.entity(id).name).join(', ')} join${late.length > 1 ? '' : 's'} the fight.`);
      }
      // reloj de la fase de equipo, y reclusos desconectados
      if (c.phase === 'team' && this.teamKey !== key2 && ((c.deadline && Date.now() > c.deadline) || this.teamFinished(c))) { this.teamKey = key2; return this.forceTeamEnd(); }
    }
    // fin: sin enemigos vivos en el combate
    const alive = c.order.filter((id) => id.startsWith('e:') && !this.isDead(id));
    const playersAlive = c.order.filter((id) => id.startsWith('p:') && !this.isDead(id));
    const controller = this.controllerOfEnemies();
    if (controller && (!alive.length || !playersAlive.length)) return this.endCombat(!alive.length ? '> Combat over. The block falls silent.' : c.escaped?.length ? (c.map === 'blockc' ? `> The inmates are out of cell block C (${c.escaped.join(', ')}).` : `> The drones lose track of ${c.escaped.join(', ')}.`) : '> All inmates are down.');
    if (this.dm && cur.startsWith('e:') && this.selTurnKey !== key2) { this.selTurnKey = key2; if (!this.isDead(cur)) this.selectUnit(cur, true); }
    if (cur.startsWith('e:') && controller && !this.aiBusy) {
      if (this.isDead(cur)) return this.endTurn();
      const auto = !!ENEMIES[this.world.enemies[cur.slice(2)]?.kind]?.telegraph;
      if (c.ai || !this.dm || auto) { this.aiBusy = true; (auto ? this.droneAI(cur) : this.enemyAI(cur)).finally(() => (this.aiBusy = false)); }
    }

  }
  controllerOfEnemies() {
    // el DM controla a los enemigos si está en el mapa del combate; si no, el jugador de ese mapa con el uid menor
    // (antes bastaba con que el DM estuviera conectado en otro mapa: su cliente movía a los enemigos sobre el tablero equivocado)
    const c = this.combatAny(); const map = c?.map; if (!map) return false;
    const dmHere = Object.values(this.players).find((p) => p.dm && p.map === map); if (dmHere) return dmHere.uid === this.net.uid;
    const uids = Object.keys(this.players).filter((u) => this.players[u].map === map && !this.players[u].dm).sort();
    const inFight = uids.filter((u) => c!.order.includes('p:' + u)); return (inFight[0] ?? uids[0]) === this.net.uid;
  }
  async enemyAI(id: string) {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const b = this.board!; await sleep(500);
    for (let guard = 0; guard < 8; guard++) {
      const c = this.combat(); if (!c || c.phase === 'team' || c.order[c.turn] !== id) return;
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
  /** dron: dispara a la zona que marcó en su turno anterior y marca una nueva (cono de 3 casillas hacia su objetivo) */
  async droneAI(id: string) {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const b = this.board!; await sleep(500);
    let c = this.combat(); if (!c || c.phase === 'team' || c.order[c.turn] !== id) return;
    const eid = id.slice(2); const d = ENEMIES[this.world.enemies[eid].kind];
    const players = () => Object.values(this.players).concat(this.dm ? [] : [this.me]).filter((p) => p.map === b.data.id && !p.dead && !p.dm)
      .map((p) => ({ id: 'p:' + p.uid, h: b.map.get(p.q, p.r)! })).filter((t) => t.h);
    const mark = this.world.marks?.[eid];
    if (mark && mark.map === b.data.id) {
      const hit = new Set(mark.hexes.map(([q, r]) => key(q, r)));
      const victims = [...new Map(players().filter((t) => hit.has(key(t.h.q, t.h.r))).map((t) => [t.id, t])).values()];
      this.net.setWorld(`marks/${eid}`, null);
      if (!victims.length) this.net.log(`> ${d.name} sweeps the marked zone: nobody there.`);
      for (const v of victims.slice(0, 2)) { this.net.setWorld(`combats/${c.map}/ap`, d.weapon.ap); await sleep(50); this.resolveAttack(id, v.id, null); await sleep(800); }
      this.net.setWorld(`combats/${c.map}/ap`, d.ap - d.weapon.ap);
    }
    // acercarse al objetivo más cercano y marcar
    c = this.combat(); if (!c) return; let e = this.world.enemies[eid]; let me = b.map.get(e.q, e.r)!;
    const ts = [...new Map(players().map((t) => [t.id, t])).values()].sort((a, b2) => hexDist(me, a.h) - hexDist(me, b2.h));
    if (ts.length) {
      const t = ts[0];
      if (hexDist(me, t.h) > d.weapon.range) {
        const p = b.map.path(me, t.h, this.occupied(id)); const steps = Math.min(c.ap, Math.max(0, p.length - 1 - d.weapon.range));
        if (steps > 0) { const dest = p[steps]; this.net.setWorld(`enemies/${eid}`, { ...e, q: dest.q, r: dest.r, dir: facing(dest.wx - me.wx, dest.wy - me.wy) }); await sleep(steps * 300 + 200); }
        e = this.world.enemies[eid]; me = b.map.get(e.q, e.r)!;
      }
      if (hexDist(me, t.h) <= d.weapon.range + 1 && b.los(me.wx, me.wy, t.h.wx, t.h.wy)) {
        const near = b.map.neighbors(t.h).filter((n) => !n.solid).sort((x, y) => hexDist(me, x) - hexDist(me, y)).slice(0, 2);
        this.net.setWorld(`marks/${eid}`, { map: b.data.id, hexes: [[t.h.q, t.h.r], ...near.map((n) => [n.q, n.r])] });
        this.net.log(`> ${d.name} locks on: a red zone flashes on the floor. It fires there next turn.`);
      }
    }
    await sleep(400); this.endTurn();
  }
  /** convencer a un guardia de rendirse: Persuasión 12 (10 si el dron cayó o está malherido), 3 AP, un intento por ronda */
  talkDown(targetId: string) {
    const c = this.combat(); const e = this.world.enemies[targetId.slice(2)]; if (!c || !e || this.isDead(targetId)) return;
    if (c.talked?.[targetId] === c.round) return this.localLog('> Someone already tried to talk to them this round.');
    if (!this.spendAP(3)) return;
    this.net.setWorld(`combats/${c.map}/talked/${targetId}`, c.round);
    const droneDown = Object.values(this.world.enemies).some((x) => x.kind === 'drone' && x.map === e.map && x.dead);
    const dc = droneDown || e.hp <= e.maxhp / 2 ? 10 : 12; const name = ENEMIES[e.kind].name;
    const ok = this.skillRoll('PERSUASION', dc, `talks to ${name}`);
    if (!ok) return this.net.log(`> ${name}: "Shut up and get on the floor!"`);
    this.net.setWorld(`enemies/${e.id}`, { ...e, surrendered: true });
    this.net.log(`> ${name} lowers the weapon: "Okay... okay. I don't want to die here either." He hands over his keycard.`);
    const card = mkItem('key_armory'); const inv = this.save.inv;
    if (autoPlace(inv.pockets, 4, 2, card) || (packSize(inv)[0] > 0 && autoPlace(inv.pack, ...packSize(inv), card))) { this.persist(); this.inv.refresh(); this.localLog('> You got the ARMORY KEYCARD.'); }
  }
  // ================================================================ DM: control de unidades
  dmTurn() { const c = this.combat(); return this.dm && !!c && c.map === this.board?.data.id && this.curId(c).startsWith('e:'); }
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
    if (c && c.map === b.data.id && this.curId(c) !== this.sel) return this.localLog(c.phase === 'team' ? '> Inmates are acting (team phase). Wait for the enemy phase.' : `> It is ${this.entityName(c.order[c.turn])}'s turn, not ${this.entityName(this.sel)}'s.`);
    const victim = this.actorAt(h, (a) => a.id.startsWith('p:') && a.id !== this.myId() && !this.isDead(a.id));
    if (victim) return this.aimAt(victim.id, this.sel);
    if (h.b) return this.localLog('> Blocked.');
    this.dmMoveEnemy(this.sel, h);
  }
  dmMoveEnemy(id: string, h: Hex) {
    const b = this.board!, c = this.combat(); const e = this.world.enemies[id.slice(2)]; if (!e || e.dead) return;
    const from = b.map.get(e.q, e.r); if (!from) return;
    const inCombat = !!c && c.map === b.data.id;
    if (inCombat && this.curId(c!) !== id) return this.localLog(c!.phase === 'team' ? '> Inmates are acting (team phase).' : `> It is ${this.entityName(c!.order[c!.turn])}'s turn, not ${this.entityName(id)}'s.`);
    let p = this.pathFor(from, h, id); if (p.length < 2) return this.localLog('> No path.');
    if (inCombat) { if (c!.ap <= 0) return this.localLog('> No AP left. SPACE ends the turn.'); p = p.slice(0, c!.ap + 1); }
    const dest = p[p.length - 1], prev = p[p.length - 2];
    this.net.setWorld(`enemies/${e.id}`, { ...e, q: dest.q, r: dest.r, dir: facing(dest.wx - prev.wx, dest.wy - prev.wy) });
    if (inCombat) this.setAP(c!.ap - (p.length - 1));
  }
  aimAt(targetId: string, attacker = this.myId()) {
    const c = this.combat(); const b = this.board!;
    if (!c) { this.startCombat(`${this.entityName(attacker)} attacks!`); setTimeout(() => this.localLog('> Combat started. Click the target again to attack.'), 50); return; }
    if (!this.canAct(attacker)) return this.localLog(attacker === this.myId() ? (c.done?.[attacker] ? '> You already ended your part of this round.' : '> Not your turn.') : `> It is not ${this.entityName(attacker)}'s turn.`);
    if (this.throwing) { const th = this.hexOf(targetId); if (th) this.throwGrenade(th); return; }
    const A = this.entity(attacker), T = this.entity(targetId);
    const ah = this.hexOf(attacker), th = this.hexOf(targetId); if (!ah || !th) return;
    const dist = hexDist(ah, th);
    const canTalk = attacker === this.myId() && targetId.startsWith('e:') && !!ENEMIES[this.world.enemies[targetId.slice(2)]?.kind]?.talk;
    if (dist > A.weapon.range) {
      if (canTalk && dist <= 6 && b.los(ah.wx, ah.wy, th.wx, th.wy)) return UI.confirm(this, `${T.name} // OUT OF REACH`, `Too far to hit (${dist}/${A.weapon.range} hex).\nTry to TALK DOWN instead? (PERSUASION 12, 3 AP)`, () => this.talkDown(targetId));
      return this.localLog(`> Out of range (${dist}/${A.weapon.range} hex).`);
    }
    if (!b.los(ah.wx, ah.wy, th.wx, th.wy)) return this.localLog('> No line of sight.');
    const cover = A.weapon.skill === 'MELEE' ? 0 : b.coverBetween(ah.wx, ah.wy, th.wx, th.wy);
    const base = A.atk - this.limbPenalty(attacker);
    const talkable = attacker === this.myId() && targetId.startsWith('e:') && !!ENEMIES[this.world.enemies[targetId.slice(2)]?.kind]?.talk;
    UI.aim(this, { target: T.name, def: T.def, cover, cost: A.weapon.ap, chance: (m: number) => hitChance(base + m, T.def + cover),
      talk: talkable ? () => this.talkDown(targetId) : undefined },
      (zone) => this.resolveAttack(attacker, targetId, zone));
  }
  limbPenalty(id: string) {
    if (!id.startsWith('p:')) return 0; const body = id === this.myId() ? this.save.body : this.players[id.slice(2)]; if (!body) return 0;
    return ((body.zones?.rarm || 0) >= body.maxhp * 0.5 || (body.zones?.larm || 0) >= body.maxhp * 0.5) ? 4 : 0;
  }
  resolveAttack(attacker: string, targetId: string, zone: Zone | null) {
    const b = this.board!; const A = this.entity(attacker), T = this.entity(targetId);
    const cost = A.weapon.ap + (zone ? 1 : 0);
    const c = this.combat(); if (!c || !this.canAct(attacker) || this.isDead(targetId)) return;
    const apNow = this.apOf(attacker);
    if (apNow < cost) return this.localLog(`> Needs ${cost} AP.`);
    // se vuelve a validar al disparar (entre abrir el panel y hacer clic pudo cambiar algo)
    const ah = this.hexOf(attacker), th = this.hexOf(targetId); if (!ah || !th) return;
    if (hexDist(ah, th) > A.weapon.range || !b.los(ah.wx, ah.wy, th.wx, th.wy)) return this.localLog('> No clear shot anymore.');
    // munición
    if (attacker === this.myId() && A.weapon.mag) {
      const w = activeWeapon(this.save.inv)!; if (!w.ammo) return this.localLog(magOf(w) && findItem(this.save.inv, (it) => it.id === ITEMS[w.id].weapon!.ammo) ? '> *click* Out of ammo. Reload (R, 2 AP).' : '> *click* No ammo left. Unequip the gun to fight with FISTS, or run for an exit.'); w.ammo--; this.persist();
    }
    if (attacker.startsWith('e:') && A.weapon.mag) { const e = this.world.enemies[attacker.slice(2)]; if (e.ammo <= 0) { this.net.setWorld(`enemies/${e.id}/ammo`, A.weapon.mag); this.setApOf(attacker, apNow - 2); this.net.log(`> ${A.name} reloads.`); return; } this.net.setWorld(`enemies/${e.id}/ammo`, e.ammo - 1); }
    this.setApOf(attacker, apNow - cost);
    const cover = A.weapon.skill === 'MELEE' ? 0 : b.coverBetween(ah.wx, ah.wy, th.wx, th.wy);
    const zmod = zone ? ZONES.find((z) => z.id === zone)!.mod : 0;
    const d20 = rollDice('1d20').total; const mod = A.atk - this.limbPenalty(attacker) + zmod + (attacker === this.myId() ? this.takeBoost() : 0); const vs = T.def + cover;
    const hit = d20 === 20 || (d20 !== 1 && d20 + mod >= vs);
    const z: Zone = zone || (['head', 'torso', 'torso', 'torso', 'torso', 'larm', 'rarm', 'lleg', 'lleg', 'rleg'] as Zone[])[rollDice('1d10').total - 1];
    const secret = attacker.startsWith('e:') && this.secret;
    // tipo de efecto según el arma (láser, descarga eléctrica, balas, cuerpo a cuerpo)
    const wid = attacker === this.myId() ? activeWeapon(this.save.inv)?.id || '' : attacker.startsWith('e:') ? this.world.enemies[attacker.slice(2)]?.kind : '';
    const wkind = A.weapon.skill === 'MELEE' ? 'melee' : wid === 'laser' ? 'laser' : wid === 'arc' || wid === 'drone' ? 'zap' : 'shot';
    const fxKey = Date.now(); let fxDmg = 0;
    const sendFx = () => this.net.setWorld('fx', { t: fxKey, from: [ah.q, ah.r], to: [th.q, th.r], kind: wkind, map: b.data.id, hit, attacker, target: targetId, dmg: fxDmg, crit: d20 === 20 });
    let text = `> ${A.name} → ${T.name}${zone ? ' (' + z.toUpperCase() + ')' : ''}: `;
    if (!hit) { text += d20 === 1 ? 'FUMBLE! ' : 'MISS.'; if (d20 === 1) this.setApOf(attacker, 0); }
    else {
      let dmg = rollDice(A.weapon.dmg).total; if (d20 === 20) dmg *= 2; if (z === 'head') dmg = Math.floor(dmg * 1.5);
      dmg = Math.max(1, dmg - (T.dr[z] || 0));
      const bleed = d20 === 20 || dmg >= Math.ceil((this.maxhpOf(targetId)) / 3) ? 1 : 0;
      const stun = !!A.weapon.stun && d20 >= A.weapon.stun;
      text += `${d20 === 20 ? 'CRITICAL! ' : 'HIT '}${z.toUpperCase()} for ${dmg}${bleed ? ', BLEEDING' : ''}${stun ? ', STUNNED' : ''}.`;
      fxDmg = dmg; sendFx();
      this.applyHit(targetId, { dmg, zone: z, bleed, stun, from: A.name, t: Date.now() });
    }
    if (!hit) sendFx();
    this.erebus.noise(attacker);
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
  die() { const body = this.save.body; body.hp = 0; body.dead = true; this.board?.actors.get(this.myId())?.setDead(true); if (this.free() && !this.dm) { this.rescue?.onDeath(); return; } this.net.log(`> ${this.sheet.name} IS DEAD.`); this.journal('died'); }
  throwGrenade(h: Hex) {
    const it = this.throwing; if (!it) return; const gd = ITEMS[it.id].grenade!;
    const b = this.board!, from = this.hexOf(this.myId())!;
    // fuera de alcance: se sigue apuntando (antes se cancelaba sin avisar bien)
    if (hexDist(from, h) > gd.range) return this.localLog(`> Too far to throw (${hexDist(from, h)}/${gd.range}).`);
    if (!b.los(from.wx, from.wy, h.wx, h.wy)) return this.localLog('> No line of sight for the throw.');
    if (!findItem(this.save.inv, (x) => x.uid === it.uid)) { this.throwing = null; return; }
    this.throwing = null;
    if (!this.combat()) this.startCombat(`${this.sheet.name} throws a grenade!`);
    if (this.combat() && !this.spendAP(gd.ap)) return this.localLog(`> Not enough AP to throw (${gd.ap}).`);
    removeItem(this.save.inv, it.uid); this.persist(); this.inv.refresh();
    this.net.setWorld('fx', { t: Date.now(), from: [from.q, from.r], to: [h.q, h.r], kind: 'boom', map: b.data.id, hit: true });
    // la onda no atraviesa muros y el fantasma del DM no cuenta
    const isDM = (id: string) => id.startsWith('p:') && (id === this.myId() ? this.dm : !!this.players[id.slice(2)]?.dm);
    const victims = [...b.actors.keys()].filter((id) => { const vh = this.hexOf(id); return vh && hexDist(vh, h) <= 1 && !this.isDead(id) && !isDM(id) && b.los(h.wx, h.wy, vh.wx, vh.wy); });
    const emp = it.id === 'emp'; const dmg = rollDice(gd.dmg).total;
    this.net.log({ text: `> BOOM! ${ITEMS[it.id].name}: ${dmg} damage to ${victims.length} target(s).`, dice: { d: dmg, mod: 0, who: emp ? 'EMP' : 'GRENADE', crit: 'hit' } });
    for (const v of victims) {
      const machine = v.startsWith('e:') && !!ENEMIES[this.world.enemies[v.slice(2)]?.kind]?.flying;
      const n = emp && machine ? rollDice('3d6').total : dmg; if (n !== dmg) this.net.log(`> The EMP fries ${this.entityName(v)} (${n}).`);
      this.applyHit(v, { dmg: n, zone: 'torso', bleed: emp ? 0 : 1, stun: emp, from: emp ? 'EMP' : 'GRENADE', t: Date.now() });
    }
  }
  /** texto que sube y se desvanece sobre el mapa */
  floatText(x: number, y: number, text: string, color: number) {
    const b = this.board; if (!b) return;
    const t = new Text({ text, style: { fontFamily: 'VT323', fontSize: 16, fill: color, stroke: { color: 0x000000, width: 3 } } }); t.anchor.set(0.5); t.position.set(x, y); b.top.addChild(t);
    const t0 = performance.now(); const step = () => { if (t.destroyed) return; const k = (performance.now() - t0) / 900; t.y = y - k * 22; t.alpha = 1 - k * k; if (k < 1) requestAnimationFrame(step); else t.destroy(); }; step();
  }
  /** sacudida de cámara (explosiones, impactos fuertes) */
  shake(px: number) {
    const el = document.getElementById('game'); if (!el) return; let n = 0;
    const id = setInterval(() => { el.style.transform = n++ > 7 ? '' : `translate(${(Math.random() - 0.5) * px}px, ${(Math.random() - 0.5) * px}px)`; if (n > 8) clearInterval(id); }, 30);
  }
  showFx(fx: any) {
    const b = this.board!; const from = b.map.get(fx.from[0], fx.from[1]), to = b.map.get(fx.to[0], fx.to[1]); if (!from || !to) return;
    const att = [...b.actors.values()].find((a) => a.id === fx.attacker); if (att) { att.dir = facing(to.wx - from.wx, to.wy - from.wy); att.setAnim('shoot'); }
    // efectos: fogonazo en el arma, trazador según el arma, chispas o sangre en el blanco, número de daño que sube
    const g = new Graphics(); b.top.addChild(g); let t = 0;
    const sx = from.x, sy = from.y - 34, ex = to.x + (fx.hit ? 0 : (Math.random() - 0.5) * 30), ey = to.y - 30 + (fx.hit ? 0 : (Math.random() - 0.5) * 16);
    const sparks = Array.from({ length: fx.kind === 'boom' ? 18 : 8 }, () => ({ a: Math.random() * Math.PI * 2, v: 0.8 + Math.random() * 2.2 }));
    const blood = fx.hit && String(fx.target || '').startsWith('p:') || (fx.hit && String(fx.target || '').startsWith('e:') && !ENEMIES[this.world.enemies[String(fx.target).slice(2)]?.kind]?.flying);
    const draw = () => { if (g.destroyed) return; g.clear(); t++; const k = t / 14;   // cambió el mapa: el tablero (y este dibujo) ya no existen
      if (fx.kind !== 'boom' && fx.kind !== 'melee' && t < 4) g.star(sx, sy, 5, 7 - t, 2).fill({ color: fx.kind === 'laser' ? 0x8fe8ff : 0xffe7a0, alpha: 1 - t / 4 });
      if (fx.kind === 'shot' && t < 7) for (let i = 0; i < (fx.crit ? 3 : 1); i++) { const o = i * 3; g.moveTo(sx + o, sy).lineTo(ex + o, ey).stroke({ color: 0xffdb73, alpha: 1 - t / 7, width: 1 }); }
      if (fx.kind === 'laser' && t < 9) { g.moveTo(sx, sy).lineTo(ex, ey).stroke({ color: 0x43e0ff, alpha: 0.35 * (1 - t / 9), width: 5 }); g.moveTo(sx, sy).lineTo(ex, ey).stroke({ color: 0xe6fbff, alpha: 1 - t / 9, width: 1.5 }); }
      if (fx.kind === 'zap' && t < 9) { g.moveTo(sx, sy); for (let i = 1; i <= 7; i++) { const f = i / 7; g.lineTo(sx + (ex - sx) * f + (i < 7 ? (Math.random() - 0.5) * 12 : 0), sy + (ey - sy) * f + (i < 7 ? (Math.random() - 0.5) * 12 : 0)); } g.stroke({ color: 0xb9f2ff, alpha: 1 - t / 9, width: 1.5 }); }
      if (fx.kind === 'boom') { g.circle(to.x, to.y - 6, 6 + t * 3).fill({ color: 0xffdb73, alpha: Math.max(0, 0.8 - t / 6) }); g.circle(to.x, to.y - 6, 4 + t * 4).fill({ color: 0xff7a0d, alpha: Math.max(0, 0.6 * (1 - t / 14)) });
        g.circle(to.x, to.y - 10 - t * 1.5, 8 + t * 2).fill({ color: 0x3a3634, alpha: Math.max(0, 0.4 * (1 - t / 20)) }); }
      if (fx.hit || fx.kind === 'boom') for (const p of sparks) { const r = 2 + p.v * t * 1.6; const yy = (fx.kind === 'boom' ? to.y - 6 : ey) + Math.sin(p.a) * r * 0.6 + t * t * 0.12;
        g.rect((fx.kind === 'boom' ? to.x : ex) + Math.cos(p.a) * r, yy, 1.5, 1.5).fill({ color: fx.kind === 'boom' ? 0xffb21e : blood ? 0xa3221a : 0xffe7a0, alpha: Math.max(0, 1 - k) }); }
      if (t < 20) requestAnimationFrame(draw); else g.destroy(); };
    draw();
    if (fx.kind === 'boom') this.shake(6);
    // número de daño (o MISS) que sube sobre el blanco
    if (fx.kind !== 'boom') this.floatText(to.x, to.y - 58, fx.hit ? `-${fx.dmg || ''}` + (fx.crit ? '!' : '') : 'MISS', fx.hit ? (fx.crit ? 0xffdb73 : 0xff5847) : 0x8fd3dc);
    sfx(fx.kind === 'boom' ? 'boom' : fx.kind === 'melee' ? 'melee' : fx.kind === 'laser' ? 'laser' : fx.kind === 'zap' ? 'zap' : 'shot'); if (fx.kind !== 'boom') setTimeout(() => sfx(fx.hit ? 'hit' : 'miss'), 140);
    const tgt = [...b.actors.values()].find((a) => a.id === fx.target); if (tgt && fx.hit && !this.isDead(tgt.id)) setTimeout(() => tgt.setAnim('hit'), 150);
  }

  // ================================================================ tiradas de habilidad
  // ================================================================ los Ecos (el jugador no ve ese nombre en ningún lado)
  /** +3 a la próxima tirada si el jugador de los Ecos lo pidió; se consume */
  takeBoost() { const e = this.world.echoes; if (e?.uid !== this.net.uid || !e.boost) return 0; this.net.setWorld('echoes/boost', null); return 3; }
  /** gastar resonancia: amplify = +3 a la próxima tirada · interfere = falla un sistema de la nave en la persecución */
  spendSignal(kind: 'amplify' | 'interfere') {
    const e = this.world.echoes; if (e?.uid !== this.net.uid || !(e.res! > 0)) return;
    if (kind === 'interfere') { if (this.world.ship?.phase !== 'chase') return; this.ship.breakSystem(true); }
    else { if (e.boost) return; this.net.setWorld('echoes/boost', true); }
    this.net.setWorld('echoes/res', e.res! - 1);
  }
  echoSend(text: string) { const t = text.trim(); if (!t || !this.world.echoes) return; this.net.setWorld(`echoes/alerts/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, { text: t.slice(0, 200), t: Date.now() }); }

  skillRoll(skill: string, dc: number | null, what: string, secret = false, extra = 0) {
    const sk = (UI.SKILL_ATTR as any)[skill]; const mod = bon(this.sheet.attrs[sk as keyof Sheet['attrs']]) + (this.sheet.skills[skill] || 0) + extra + this.takeBoost();
    const d = rollDice('1d20').total; this.lastRoll = d; const ok = dc === null ? null : d === 20 || (d !== 1 && d + mod >= dc);
    this.net.log({ text: `> ${this.sheet.name} ${what}: d20 ${d} +${mod} = ${d + mod}${dc !== null ? ` vs ${dc} → ${ok ? 'SUCCESS' : 'FAIL'}` : ''}`, secret,
      dice: { d, mod, vs: dc ?? undefined, who: this.sheet.name, crit: d === 20 ? 'crit' : d === 1 ? 'fumble' : ok === false ? 'miss' : 'hit' } });
    return ok;
  }

  // ================================================================ barra y bitácora
  updateHud() {
    const c = this.combat(); const w = activeWeapon(this.save.inv); const d = w ? ITEMS[w.id] : null;
    const here = c && this.board && c.map === this.board.data.id;
    this.hud.set({ ap: here ? (this.myTurn() ? this.apOf(this.myId()) : 0) : 0, apMax: 5 + bon(this.sheet.attrs.AGI), hp: this.save.body.hp, def: this.sheet.def, combat: !!here,
      myTurn: this.myTurn(), inv: this.inv?.isOpen?.() ?? false,
      weapon: d ? { icon: d.icon, name: d.name, mode: d.weapon!.skill === 'MELEE' ? `SWING ${d.weapon!.ap}AP` : `SINGLE ${d.weapon!.ap}AP`, ammo: d.weapon!.mag ? `${w!.ammo ?? 0}/${d.weapon!.mag}` : '' } : null });
  }
  localLog(t: string) {
    // el mismo aviso repetido seguido no llena el registro («Not your turn» ×5)
    const last = this.logs[this.logs.length - 1]; if (last && (last as any).local && last.text === t && Date.now() - last.t < 4000) return;
    this.logs = [...this.logs, { text: t, t: Date.now(), local: true } as LogEntry].slice(-60); this.renderLog();
  }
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
    btn(220, 55, 262, 87, 'MENU', () => this.openMenu());
    btn(486, 15, 519, 47, 'SKILLS', () => UI.skills(this));
    btn(523, 15, 556, 47, 'MAP', () => UI.mapPanel(this));
    btn(486, 53, 519, 85, 'CHARACTER', () => UI.charPanel(this));
    btn(523, 53, 556, 85, 'STATION', () => UI.message(this, 'STATION', 'Your ship station unlocks when the crew boards the MLR-7.'));
    btn(274, 12, 410, 70, 'WEAPON: click to reload (R)', () => this.reload());
    btn(575, 17, 625, 83, 'END TURN (SPACE) / COMBAT', () => {
      if (this.myTurn()) return this.endTurn();
      const c = this.combat();
      if (this.dm && c && this.curId(c).startsWith('e:')) return this.endTurn();
      if (this.dm && c && c.phase === 'team') return UI.confirm(this, 'END TEAM PHASE', 'Inmates who have not finished take cover (+2 DEF). Go to the enemy phase?', () => this.forceTeamEnd());
      if (this.dm && !c) return this.startCombat('The DM calls it.');
      if (!c) this.localLog('> No combat. Attack an enemy to start one.');
    });
  }
}
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
