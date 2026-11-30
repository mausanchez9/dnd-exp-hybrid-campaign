// Sesión 0, escenas 2 a 4: desafío del hangar, puente de la MLR-7 con sus 5 consolas, persecución de la FN CUSTODIA y el salto.
// Reglas: 03-sesiones/sesion-0.md y 02-reglas/03-nave-y-minijuegos.md (orden de ronda: ING → COMMS → PILOTO → ARTILLERO → NAV → ENEMIGO).
import type { Game } from './game';
import type { Challenge, ShipState, Station } from './net';
import { bon, rollDice, type Attr } from './data';
import { SKILL_ATTR } from './panels';
import { sfx } from './sfx';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const BASE = import.meta.env.BASE_URL;

export const TASKS = [
  { id: 'hatch', name: 'FORCE THE HATCH', skills: ['HACKING', 'ENGINEERING'], dc: 15 },
  { id: 'reactor', name: 'START THE REACTOR', skills: ['ENGINEERING'], dc: 15 },
  { id: 'clamps', name: 'RELEASE THE CLAMPS', skills: ['ATHLETICS', 'PILOTING'], dc: 13 },
  { id: 'suits', name: 'FIND THE VACUUM SUITS', skills: ['SURVIVAL'], dc: 10 },
];
export const STATIONS: { id: Station; name: string; file: string; skill: string }[] = [
  { id: 'eng', name: 'ENGINEERING', file: 'mlr7-eng', skill: 'ENGINEERING' },
  { id: 'comms', name: 'COMMS', file: 'mlr7-comms', skill: 'HACKING' },
  { id: 'helm', name: 'HELM', file: 'mlr7-helm', skill: 'PILOTING' },
  { id: 'gun', name: 'GUNNERY', file: 'mlr7-gun', skill: 'GUNNERY' },
  { id: 'nav', name: 'NAV', file: 'mlr7-nav', skill: 'SCIENCE' },
];
const STEPS: (Station | 'enemy')[] = ['eng', 'comms', 'helm', 'gun', 'nav', 'enemy'];
const MLR = { hull: 30, shields: 6, def: 12 }, FOE = { hull: 40, shields: 8, def: 13, atk: 5, missile: 6 };
export const JUMP_CHARGES = 4;
export const BRIDGE_ART = 'bridge_a_room.png';

const noMods = () => ({ def: 0, jam: 0, scan: 0, S: 0, E: 0, W: 0, gun: 0, dbl: false });
export const newShip = (adv = 0): ShipState => ({
  phase: 'dock', round: 0, step: 0, charges: 0, adv,
  mlr: { hull: MLR.hull, max: MLR.hull, shields: MLR.shields }, foe: { hull: FOE.hull, max: FOE.hull, shields: FOE.shields },
  mods: noMods(), stations: {}, res: {},
  cfg: { corr: 0, sec: 0, dest: '', dist: '', echo: '', glitch: true },
});

export class Ship {
  private bridge: HTMLElement; private chal: HTMLElement; private fx: HTMLElement; private frame?: HTMLElement;
  private view = false; private sig = ''; private csig = ''; private seen = '';
  constructor(private g: Game) {
    const stage = document.getElementById('stage')!;
    this.bridge = mk('bridge', stage); this.chal = mk('challenge', stage); this.fx = mk('jumpfx', stage);
    // fondo del puente: propuesta A (isométrica). Las otras: bridge_b_cockpit.png, bridge_c_schematic.png
    // capas: estrellas (fondo) · la Custodia · la sala con ventanales transparentes · paneles
    this.bridge.style.backgroundImage = `url(${BASE}ui/bridge_a_stars.png)`;
    this.bridge.addEventListener('click', (e) => this.onBridgeClick(e.target as HTMLElement));
    this.chal.addEventListener('click', (e) => this.onChalClick(e.target as HTMLElement));
    for (const el of [this.bridge, this.chal]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
    addEventListener('message', (e) => this.onConsoleMessage(e.data));
  }
  get s(): ShipState { return this.g.world.ship || newShip(); }
  private set(path: string, v: unknown) { this.g.net.setWorld(`ship/${path}`, v); }
  private ensure() { if (!this.g.world.ship) this.g.net.setWorld('ship', newShip(this.g.world.challenge?.fail || 0)); }
  private me() { return this.g.net.uid; }
  private bonus(skill: string) { const a = SKILL_ATTR[skill] as Attr; return bon(this.g.sheet.attrs[a]) + (this.g.sheet.skills[skill] || 0); }

  /** al volver a cargar la página: si estaba a bordo, vuelve al puente */
  restore() { if (this.g.save.aboard) this.toggleBridge(true); this.update(); }

  // ================================================================ escena 2: desafío del hangar
  boardClicked() {
    const c = this.g.world.challenge;
    if (c?.done) return this.embark();
    if (!c?.active) this.challengeReset(true);
    this.csig = ''; this.update();
  }
  challengeReset(start: boolean) {
    const c: Challenge | null = start ? { active: true, succ: 0, fail: 0, done: false, tasks: {} } : null;
    this.g.net.setWorld('challenge', c); this.csig = '';
    if (start) { this.g.net.log('> HANGAR BAY: the MLR-7 sits locked in its clamps. 3 successes before 3 failures.'); sfx('alarm'); }
  }
  private attempt(id: string) {
    const c = this.g.world.challenge; const t = TASKS.find((x) => x.id === id); if (!c || !c.active || c.done || !t || c.tasks?.[id]) return;
    const skill = t.skills.slice().sort((a, b) => this.bonus(b) - this.bonus(a))[0];
    const ok = this.g.skillRoll(skill, t.dc, `tries to ${t.name.toLowerCase()}`);
    const succ = c.succ + (ok ? 1 : 0), fail = c.fail + (ok ? 0 : 1), done = succ >= 3 || fail >= 3;
    if (ok) this.g.net.setWorld(`challenge/tasks/${id}`, true);
    this.g.net.setWorld('challenge/succ', succ); this.g.net.setWorld('challenge/fail', fail);
    this.g.net.setWorld('challenge/last', `${this.g.sheet.name}: ${t.name} ${ok ? 'OK' : 'FAILED'}`);
    if (done) {
      this.g.net.setWorld('challenge/done', true);
      if (this.g.world.ship) this.set('adv', fail); else this.g.net.setWorld('ship', newShip(fail));
      this.g.net.log(succ >= 3 ? `> The MLR-7 breaks free of its clamps. The frigate gains ${fail} round${fail === 1 ? '' : 's'} on you.` : `> Too slow. You force your way aboard, but the frigate gains ${fail} rounds on you.`);
    }
  }
  private renderChallenge() {
    const c = this.g.world.challenge; const here = this.g.board?.data.id === 'hangar' && !this.view && !this.g.save.body.dead;
    if (!c?.active || !here || (this.g.dm && !c)) { this.chal.className = 'hidden'; this.csig = ''; return; }
    const sig = JSON.stringify(c) + this.g.sheet.name; if (sig === this.csig) return; this.csig = sig;
    const dots = (n: number, cls: string) => [0, 1, 2].map((i) => `<i class="${i < n ? cls : ''}"></i>`).join('');
    const rows = TASKS.map((t) => {
      const best = t.skills.slice().sort((a, b) => this.bonus(b) - this.bonus(a))[0]; const done = !!c.tasks?.[t.id];
      return `<button class="task${done ? ' done' : ''}" data-t="${t.id}"${done || c.done || this.g.dm ? ' disabled' : ''}><span>${t.name}</span><small>${t.skills.join(' / ')} · DC ${t.dc}</small><b>${done ? '✓' : `+${this.bonus(best)}`}</b></button>`;
    }).join('');
    this.chal.className = '';
    this.chal.innerHTML = `<div class="plate">HANGAR BAY // MLR-7 LAUNCH PREP<span class="x">×</span></div><div class="scr">
      <div class="track"><span>SUCCESS</span>${dots(c.succ, 'ok')}<span>FAILURE</span>${dots(c.fail, 'bad')}</div>
      ${rows}<p class="dim">${esc(c.last || 'Each failure gives the frigate a head start.')}</p>
      ${c.done ? `<div class="row"><button class="key embark">BOARD THE MLR-7</button></div>` : ''}</div>`;
  }
  private onChalClick(el: HTMLElement) {
    if (el.closest('.x')) { this.chal.className = 'hidden'; this.csig = 'closed'; return; }
    const t = el.closest('[data-t]') as HTMLElement | null; if (t) return this.attempt(t.dataset.t!);
    if (el.closest('.embark')) this.embark();
  }

  // ================================================================ a bordo
  embark() { this.g.save.aboard = true; this.g.me.aboard = true; this.g.persist(); this.ensure(); this.toggleBridge(true); this.g.net.log(`> ${this.g.sheet.name} climbs aboard the MLR-7.`); }
  disembark() {
    const st = this.s.stations || {}; for (const k of Object.keys(st) as Station[]) if (st[k] === this.me()) this.set(`stations/${k}`, null);
    this.g.save.aboard = false; this.g.me.aboard = false; this.g.persist(); this.toggleBridge(false);
  }
  toggleBridge(on: boolean) { this.view = on; this.sig = ''; this.csig = ''; this.update(); }

  update() { this.renderChallenge(); this.renderBridge(); this.renderJump(); this.autoEnemy(); }
  /** sin DM conectado, la fragata dispara sola (lo hace el recluso a bordo con el uid menor) */
  private autoKey = '';
  private autoEnemy() {
    const s = this.s; if (s.phase !== 'chase' || STEPS[s.step] !== 'enemy') return;
    const ps = Object.values(this.g.players); if (ps.some((p) => p.dm)) return;
    const aboard = ps.filter((p) => p.aboard).map((p) => p.uid).sort(); if (aboard[0] !== this.me()) return;
    const k = `${s.round}`; if (this.autoKey === k) return; this.autoKey = k;
    setTimeout(() => { const n = this.s; if (n.phase === 'chase' && STEPS[n.step] === 'enemy' && n.round === s.round) this.enemyFire(); }, 1200);
  }

  private renderBridge() {
    if (!this.view) { this.bridge.className = 'hidden'; return; }
    const s = this.s, g = this.g; const step = STEPS[s.step] || 'eng'; const chase = s.phase === 'chase';
    const sig = JSON.stringify([s, Object.values(g.players).map((p) => [p.uid, p.name, p.aboard])]); if (sig === this.sig) return; this.sig = sig;
    const name = (uid?: string) => (uid ? g.players[uid]?.name || '—' : '');
    const bar = (v: number, m: number, cls = '') => `<em class="${cls}"><u style="width:${Math.max(0, Math.round((100 * v) / m))}%"></u></em>`;
    const cards = STATIONS.map((st) => {
      const occ = s.stations?.[st.id]; const mine = occ === this.me(); const active = chase && step === st.id; const canAct = active && (mine || (g.dm && !occ));
      const jumpNav = st.id === 'nav' && s.phase === 'jump' && (mine || (g.dm && !occ));
      let btn = '';
      if (canAct) {
        btn = `<button class="key con" data-st="${st.id}">CONSOLE</button>`;
        btn += st.id === 'comms' ? `<button class="key roll" data-r="jam">JAM</button><button class="key roll" data-r="scan">SCAN</button>`
          : st.id === 'eng' ? `<button class="key roll" data-r="split">2/2/2</button>` : `<button class="key roll" data-r="${st.id}">ROLL</button>`;
      } else if (jumpNav) btn = `<button class="key con big" data-st="nav">PLOT THE JUMP</button>`;
      else if (!occ && !g.dm && g.save.aboard) btn = `<button class="key take" data-st="${st.id}">TAKE</button>`;
      else if (mine && !chase) btn = `<button class="key con" data-st="${st.id}">TEST</button><button class="key leave" data-st="${st.id}">LEAVE</button>`;
      return `<div class="st${active ? ' on' : ''}${mine ? ' mine' : ''}"><h5>${st.name}</h5><b>${esc(name(occ)) || '<span class="dim">EMPTY</span>'}</b>
        <small>${esc(s.res?.[st.id] || (active ? 'YOUR MOVE' : ''))}</small><div class="btns">${btn}</div></div>`;
    }).join('');
    const charges = Array.from({ length: JUMP_CHARGES }, (_, i) => `<i class="${i < s.charges ? 'on' : ''}"></i>`).join('');
    const stepName = s.phase === 'dock' ? 'DOCKED' : s.phase === 'chase' ? `ROUND ${s.round} · ${step === 'enemy' ? 'FN CUSTODIA FIRES' : STATIONS.find((x) => x.id === step)!.name}` : s.phase === 'jump' ? 'JUMP DRIVE CHARGED · NAV PLOTS THE JUMP' : 'JUMP';
    const dm = g.dm ? `<div class="dmrow">
      ${s.phase === 'dock' ? '<button class="key start">START CHASE</button>' : ''}
      ${chase ? `<button class="key next">NEXT STEP</button>${step === 'enemy' ? '<button class="key fire">ENEMY FIRE</button>' : ''}` : ''}
      <button class="key hull" data-d="-1">HULL −</button><button class="key hull" data-d="1">HULL +</button><button class="key d6">+1d6 HULL DMG</button>
      ${s.phase === 'jump' ? '<button class="key force">FORCE JUMP</button>' : ''}
      <button class="key cfg">SETTINGS</button><button class="key reset">RESET SHIP</button><button class="key close">CLOSE</button></div>`
      : `<div class="dmrow">${s.phase === 'dock' && g.save.aboard ? '<button class="key off">DISEMBARK</button>' : ''}</div>`;
    this.bridge.className = '';
    // la fragata por el ventanal: aparece en la persecución y se acerca con cada ronda (y con su ventaja)
    const near = s.phase === 'dock' ? 0 : Math.min(1.0, 0.42 + 0.1 * (Math.max(1, s.round) + (s.adv || 0)));
    const foeImg = s.phase === 'dock' ? '' : `<img class="custodia${chase && step === 'enemy' ? ' firing' : ''}${s.phase !== 'chase' ? ' far' : ''}" src="${BASE}ui/custodia.png" style="--k:${near.toFixed(2)}">`;
    this.bridge.innerHTML = `<div class="scene">${foeImg}<img class="room" src="${BASE}ui/${BRIDGE_ART}"></div><div class="plate">MLR-7 // BRIDGE<span>${stepName}</span></div>
      <div class="status">
        <div class="scr ship"><h5>MLR-7</h5><p>HULL ${s.mlr.hull}/${s.mlr.max}${s.damaged ? ' <b class="bad">BREACHED</b>' : ''}</p>${bar(s.mlr.hull, s.mlr.max)}<p class="dim">SHIELDS ${s.mlr.shields}/${MLR.shields} · DEF ${MLR.def}${s.mods.def + s.mods.E ? ` +${s.mods.def + s.mods.E}` : ''}</p></div>
        <div class="scr jumpc"><h5>JUMP DRIVE</h5><div class="charges">${charges}</div><p class="dim">${s.charges}/${JUMP_CHARGES} CHARGES${s.adv ? ` · HEAD START ${s.adv}` : ''}</p></div>
        <div class="scr foe"><h5>FN CUSTODIA</h5>${s.phase === 'dock' ? '<p class="dim">NO CONTACT</p>' : `<p>HULL ${s.foe.hull}/${s.foe.max}</p>${bar(s.foe.hull, s.foe.max, 'red')}<p class="dim">SHIELDS ${s.foe.shields}/${FOE.shields} · DEF ${FOE.def}</p>`}</div>
      </div>
      <div class="stations">${cards}</div>${dm}`;
  }
  private onBridgeClick(el: HTMLElement) {
    const s = this.s, d = (k: string) => (el.closest(`[data-${k}]`) as HTMLElement | null)?.dataset[k];
    if (el.closest('.take')) { const st = d('st') as Station; if (!s.stations?.[st]) this.set(`stations/${st}`, this.me()); return; }
    if (el.closest('.leave')) return this.set(`stations/${d('st')}`, null);
    if (el.closest('.con')) return this.openConsole(d('st') as Station);
    if (el.closest('.roll')) return this.rollInstead(d('r')!);
    if (el.closest('.off')) return this.disembark();
    if (!this.g.dm) return;
    if (el.closest('.start')) return this.startChase();
    if (el.closest('.next')) return this.advance();
    if (el.closest('.fire')) return this.enemyFire();
    if (el.closest('.hull')) return this.set('mlr/hull', Math.max(0, Math.min(s.mlr.max, s.mlr.hull + +d('d')!)));
    if (el.closest('.d6')) { const n = rollDice('1d6').total; this.damage(n, `The hull buckles (${n}).`); return; }
    if (el.closest('.force')) return this.set('phase', 'jumping'), this.set('t', Date.now());
    if (el.closest('.cfg')) return this.settings();
    if (el.closest('.reset')) { this.g.net.setWorld('ship', newShip(this.g.world.challenge?.fail || 0)); this.g.net.log('> The DM resets the MLR-7.'); return; }
    if (el.closest('.close')) this.toggleBridge(false);
  }

  // ================================================================ escena 3: persecución
  startChase() {
    this.ensure(); const s = this.s;
    this.g.net.setWorld('ship', { ...s, phase: 'chase', round: 1, step: 0, mods: noMods(), res: {} });
    this.g.net.log('> CONTACT: FN CUSTODIA on intercept course. All stations!');
    for (let i = 0; i < s.adv; i++) this.volley(false, `head start ${i + 1}/${s.adv}`);
  }
  /** pasa al siguiente puesto; tras el enemigo empieza otra ronda */
  advance() {
    const s = this.s; if (s.phase !== 'chase') return;
    if (STEPS[s.step] === 'enemy' || s.step >= STEPS.length - 1) {
      this.g.net.setWorld('ship', { ...this.s, round: s.round + 1, step: 0, mods: noMods(), res: {} }); this.g.net.log(`> Round ${s.round + 1}.`);
    } else this.set('step', s.step + 1);
  }
  private result(st: Station, text: string) { this.set(`res/${st}`, text); }
  /** tiradas sin consola (si alguien no puede jugarla, tira el dado normal) */
  rollInstead(kind: string) {
    const s = this.s, m = { ...s.mods };
    if (kind === 'split') { m.S = 2; m.E = 2; m.W = 2; this.set('mods', m); this.recharge(2); this.result('eng', 'SHIELDS +2 · ENGINES +2 · WEAPONS +2'); return this.advance(); }
    if (kind === 'jam' || kind === 'scan') {
      const ok = this.g.skillRoll('HACKING', 14, kind === 'jam' ? 'jams the frigate' : 'scans for a weak point');
      if (ok) { if (kind === 'jam') m.jam = 2; else m.scan = 2; this.set('mods', m); }
      this.result('comms', ok ? (kind === 'jam' ? 'JAM −2' : 'SCAN +2') : 'NO EFFECT'); return this.advance();
    }
    if (kind === 'helm') {
      const r = this.roll('PILOTING', 0, 13, 'evades'); m.def = r.d === 20 ? 4 : r.ok ? 2 : 0; this.set('mods', m);
      this.result('helm', `DEF +${m.def}`); return this.advance();
    }
    if (kind === 'gun') return this.fire(0, false);
    if (kind === 'nav') return this.charge();
  }
  /** d20 + habilidad + modificador contra una dificultad, con dado en pantalla */
  private roll(skill: string, mod: number, vs: number, what: string) {
    const d = rollDice('1d20').total, b = this.bonus(skill) + mod, ok = d === 20 || (d !== 1 && d + b >= vs);
    this.g.net.log({ text: `> ${this.g.sheet.name} ${what}: d20 ${d} ${b >= 0 ? '+' : ''}${b} = ${d + b} vs ${vs} → ${ok ? 'SUCCESS' : 'FAIL'}`, dice: { d, mod: b, vs, who: this.g.sheet.name, crit: d === 20 ? 'crit' : d === 1 ? 'fumble' : ok ? 'hit' : 'miss' } });
    return { d, ok };
  }
  private fire(consoleMod: number, dbl: boolean) {
    const s = this.s; const r = this.roll('GUNNERY', s.mods.W + consoleMod + s.mods.scan, FOE.def, 'fires the mining cannon');
    if (r.ok) {
      const raw = rollDice('2d6').total * (dbl || r.d === 20 ? 2 : 1); const sh0 = s.foe.shields, h0 = s.foe.hull; const { sh, hull } = absorb(raw, sh0, h0);
      this.set('foe/shields', sh); this.set('foe/hull', hull); this.result('gun', `HIT · ${raw} DMG`);
      this.g.net.log(`> The FN CUSTODIA takes ${raw}: shields ${sh0}→${sh}, hull ${h0}→${hull}.`);
    } else this.result('gun', 'MISS');
    this.advance();
  }
  private charge() {
    const s = this.s; const r = this.roll('SCIENCE', 0, 13, 'charges the jump drive');
    const c = Math.min(JUMP_CHARGES, s.charges + (r.ok ? 1 : 0)); this.set('charges', c); this.result('nav', r.ok ? `CHARGE ${c}/${JUMP_CHARGES}` : 'NO CHARGE');
    if (c >= JUMP_CHARGES) { this.set('phase', 'jump'); this.g.net.log('> JUMP DRIVE CHARGED. Navigator: plot the jump!'); return; }
    this.advance();
  }
  /** turno de la fragata: cañones cada ronda; misiles cada 2 rondas */
  enemyFire() {
    const s = this.s; if (s.phase !== 'chase') return;
    this.volley(false, 'cannons'); if (s.round % 2 === 0) this.volley(true, 'missiles');
    this.advance();
  }
  private volley(missile: boolean, what: string) {
    const s = this.s; const d = rollDice('1d20').total; const atk = (missile ? FOE.missile : FOE.atk) - s.mods.jam; const def = MLR.def + s.mods.def + s.mods.E;
    const hit = d === 20 || (d !== 1 && d + atk >= def);
    this.g.net.log({ text: `> FN CUSTODIA ${what}: d20 ${d} +${atk} = ${d + atk} vs ${def} → ${hit ? 'HIT' : 'MISS'}`, dice: { d, mod: atk, vs: def, who: 'FN CUSTODIA', crit: d === 20 ? 'crit' : d === 1 ? 'fumble' : hit ? 'hit' : 'miss' } });
    if (!hit) return;
    const raw = rollDice(missile ? '3d6' : '2d6').total * (d === 20 ? 2 : 1); const sh0 = s.mlr.shields, h0 = s.mlr.hull; const { sh, hull } = absorb(raw, sh0, h0);
    this.set('mlr/shields', sh); this.damage(h0 - hull, `${missile ? 'Missile' : 'Cannon'} impact (${raw}): shields ${sh0}→${sh}${hull < h0 ? `, hull ${h0}→${hull}` : ''}.`);
  }
  /** la energía a escudos recarga la reserva (sin pasar del máximo) */
  private recharge(n: number) { const s = this.s; if (!n) return; const sh0 = s.mlr.shields, sh = Math.min(MLR.shields, sh0 + n); if (sh !== sh0) { this.set('mlr/shields', sh); this.g.net.log(`> Shields recharge: ${sh0}→${sh}.`); } }
  private damage(n: number, msg: string) {
    const s = this.s; const dmg0 = !!s.damaged; const hull = Math.max(0, s.mlr.hull - n); this.set('mlr/hull', hull); this.g.net.log(`> ${msg}`);
    if (hull <= 0 && !dmg0) { this.set('damaged', true); this.g.net.log('> HULL BREACH. The MLR-7 limps on — it will start the next session damaged.'); }
  }

  // ================================================================ consolas
  /** abre la consola de la estación a pantalla completa; antes le pasa los ajustes del DM */
  openConsole(st: Station) {
    const cfg = this.s.cfg; const key = `mlr7-${st}`;
    try {
      const cur = JSON.parse(localStorage.getItem(key) || '{}');
      if (cfg.corr) cur.fcorr = String(cfg.corr); else delete cur.fcorr;
      if (cfg.sec) cur.fsec = String(cfg.sec);
      if (st === 'nav') { if (cfg.dest) cur.fdest = cfg.dest; if (cfg.dist) cur.fdist = cfg.dist; if (cfg.echo) cur.fecos = cfg.echo; cur.glitch = cfg.glitch; }
      localStorage.setItem(key, JSON.stringify(cur));
    } catch { /* sin almacenamiento: la consola usa sus valores */ }
    this.closeConsole();
    const f = document.createElement('div'); f.id = 'console';
    f.innerHTML = `<button class="key back">◂ BACK TO BRIDGE</button><iframe src="${BASE}consoles/${STATIONS.find((x) => x.id === st)!.file}.html" title="${st}"></iframe>`;
    f.dataset.st = st; f.querySelector('.back')!.addEventListener('click', () => this.closeConsole());
    document.body.appendChild(f); this.frame = f;
  }
  closeConsole() { this.frame?.remove(); this.frame = undefined; }
  /** la consola avisa su resultado (parche en public/consoles: postMessage al terminar) */
  private onConsoleMessage(m: { nox?: string; title?: string; desc?: string } | null) {
    if (!m || typeof m !== 'object' || !m.nox) return;
    const st = this.frame?.dataset.st as Station | undefined; if (!st) return;
    const s = this.s;
    if (m.nox === 'jump') { if (s.phase === 'jump') { this.set('phase', 'jumping'); this.set('t', Date.now()); } return; }
    if (m.nox !== 'console' || s.phase !== 'chase' || STEPS[s.step] !== st) return;   // fuera de su paso: solo práctica
    const occ = s.stations?.[st]; if (occ && occ !== this.me()) return; if (!occ && !this.g.dm) return;
    const t = (m.title || '').toUpperCase(), d = m.desc || ''; const mods = { ...s.mods };
    if (st === 'eng') {
      const r = d.match(/SHIELDS \+(\d+) · ENGINES \+(\d+) · WEAPONS \+(\d+)/); if (r) { mods.S = +r[1]; mods.E = +r[2]; mods.W = +r[3]; }
      this.set('mods', mods); this.recharge(mods.S); this.result('eng', r ? `S+${mods.S} E+${mods.E} W+${mods.W}` : t); this.advance();
    } else if (st === 'comms') {
      const v = t.startsWith('CRITICAL') ? 4 : t.includes('LOCKED') ? 2 : 0;
      if (t.includes('JAM')) mods.jam = v; else mods.scan = v; this.set('mods', mods);
      this.result('comms', v ? `${t.includes('JAM') ? 'JAM −' : 'SCAN +'}${v}` : 'NO EFFECT'); this.advance();
    } else if (st === 'helm') {
      mods.def = t.startsWith('FLAWLESS') ? 4 : t.startsWith('CLEAN') ? 2 : 0; this.set('mods', mods);
      this.result('helm', `DEF +${mods.def}${t.startsWith('HULL STRUCK') ? ' · STRUCK' : ''}`);
      if (t.startsWith('HULL STRUCK')) this.g.net.log('> The helm took a beating. DM: +1d6 hull damage if you wish.');
      this.advance();
    } else if (st === 'gun') {
      const mod = t.startsWith('CRITICAL') ? 4 : t.startsWith('DIRECT') ? 2 : t.startsWith('MISS') ? -2 : 0;
      this.fire(mod, t.startsWith('CRITICAL'));
    } else if (st === 'nav') this.charge();
    this.closeConsole();
  }
  private settings() {
    const c = this.s.cfg; const el = document.createElement('div'); el.className = 'hw shipcfg';
    el.innerHTML = `<div class="plate">CONSOLE SETTINGS</div><div class="scr">
      <label>CORRUPTION <select class="corr">${[0, 1, 2, 3].map((n) => `<option${n === c.corr ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>ROUND SECONDS <input class="sec" value="${c.sec || ''}" placeholder="console default"></label>
      <label>NAV DESTINATION <input class="dest" value="${esc(c.dest)}" placeholder="console default"></label>
      <label>NAV DISTANCE <input class="dist" value="${esc(c.dist)}" placeholder="console default"></label>
      <label>ECHOES MESSAGE <input class="echo" value="${esc(c.echo)}" placeholder="console default"></label>
      <label><input type="checkbox" class="gl"${c.glitch ? ' checked' : ''}> JUMP GLITCH</label>
      <div class="row"><button class="key ok">SAVE</button><button class="key no">CANCEL</button></div></div>`;
    document.getElementById('panels')!.appendChild(el);
    const v = (k: string) => (el.querySelector('.' + k) as HTMLInputElement).value.trim();
    el.querySelector('.ok')!.addEventListener('click', () => {
      this.set('cfg', { corr: +v('corr'), sec: +v('sec') || 0, dest: v('dest'), dist: v('dist'), echo: v('echo'), glitch: (el.querySelector('.gl') as HTMLInputElement).checked }); el.remove();
    });
    el.querySelector('.no')!.addEventListener('click', () => el.remove());
  }

  // ================================================================ escena 4: el salto (lo ven todos los que van a bordo)
  private renderJump() {
    const s = this.s; const show = (this.g.save.aboard || this.view) && (s.phase === 'jumping' || s.phase === 'cryo');
    if (!show) { this.fx.className = 'hidden'; this.seen = ''; return; }
    const key = `${s.phase}:${s.t}`; if (key === this.seen) return; this.seen = key;
    const glitch = s.cfg.glitch; const since = Date.now() - (s.t || Date.now());
    const cryo = () => { if (this.fx.className !== 'cryo') sfx('cryo'); this.fx.className = 'cryo'; this.fx.innerHTML = glitch ? '<b>CRYOSLEEP ENGAGED</b><small>ELAPSED TIME: ERR</small>' : `<b>JUMP COMPLETE</b><small>ARRIVAL: ${esc((s.cfg.dest || 'DESTINATION').toUpperCase())}</small>`; };
    if (s.phase === 'cryo' || since > 6000) { cryo(); return; }
    this.fx.className = 'warp'; this.fx.innerHTML = '<b>JUMP DRIVE ENGAGED</b>'; sfx('warp');
    if (glitch) setTimeout(() => { if (this.fx.className === 'warp') { this.fx.className = 'warp tear'; this.fx.innerHTML = '<b>● NAV FAULT</b>'; sfx('glitch'); } }, Math.max(0, 1900 - since));
    setTimeout(() => { cryo(); if (this.g.dm) this.set('phase', 'cryo'); }, Math.max(0, 5600 - since));
  }
}

function mk(id: string, parent: HTMLElement) { const el = document.createElement('div'); el.id = id; el.className = 'hidden'; parent.appendChild(el); return el; }

/** los escudos son una reserva: absorben el daño hasta agotarse y el resto va al casco (decisión del DM, 30 nov) */
export function absorb(dmg: number, shields: number, hull: number) { const a = Math.min(shields, dmg); return { sh: shields - a, hull: Math.max(0, hull - (dmg - a)) }; }
