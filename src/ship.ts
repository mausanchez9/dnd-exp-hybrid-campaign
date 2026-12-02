// Sesión 0, escenas 2 a 4: desafío del hangar, puente de la MLR-7 con sus 5 consolas, persecución de la FN CUSTODIA y el salto.
// Reglas: 03-sesiones/sesion-0.md y 02-reglas/03-nave-y-minijuegos.md. Cada ronda: todas las estaciones planean a la vez (60 s),
// luego se resuelve en cascada: ING/COMMS/TIMÓN → ARTILLERÍA → NAV → la fragata.
import type { Game } from './game';
import type { Challenge, PlanEntry, ShipState, Station } from './net';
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
/** carga del hangar: caben 2 de 3 */
export const CARGO: Record<string, { name: string; desc: string }> = {
  fuel: { name: 'FUEL CELLS', desc: 'Jump drive starts with 1 charge' },
  plates: { name: 'ARMOR PLATES', desc: 'Hull +10' },
  ammo: { name: 'CANNON AMMO', desc: 'Mining cannon +3 damage' },
};
/** antes del salto hay que purgar 2 de estos 4 sistemas */
export const PURGE: Record<string, string> = { food: 'FOOD & WATER', weapon: 'MINING CANNON', navmem: 'NAV MEMORY', cryo2: 'SECONDARY CRYO' };
export const DESTS: Record<string, string> = { proxima: 'PROXIMA CENTAURI', barnard: "BARNARD'S STAR", signal: 'UNKNOWN SIGNAL' };
const ROUTES: Record<string, { name: string; desc: string }> = {
  debris: { name: 'DEBRIS', desc: 'DC 15 · DEF +4 · cannons −2 · fail: 1d6 hull' },
  rad: { name: 'RADIATION', desc: 'DC 13 · no missile lock · shields −2' },
  void: { name: 'CLEAN VOID', desc: 'no evasion · +1 jump charge' },
};
export const STATIONS: { id: Station; name: string; file: string; skill: string }[] = [
  { id: 'eng', name: 'ENGINEERING', file: 'mlr7-eng', skill: 'ENGINEERING' },
  { id: 'comms', name: 'COMMS', file: 'mlr7-comms', skill: 'HACKING' },
  { id: 'helm', name: 'HELM', file: 'mlr7-helm', skill: 'PILOTING' },
  { id: 'gun', name: 'GUNNERY', file: 'mlr7-gun', skill: 'GUNNERY' },
  { id: 'nav', name: 'NAV', file: 'mlr7-nav', skill: 'SCIENCE' },
];
const MLR = { hull: 30, shields: 6, def: 12 }, FOE = { hull: 40, shields: 8, def: 13, atk: 5, missile: 6 };
export const JUMP_CHARGES = 4;
export const CHASE_SECONDS = 60;
export const BRIDGE_ART = 'bridge_a_room.png';

const noMods = () => ({ def: 0, jam: 0, scan: 0, S: 0, E: 0, W: 0, gun: 0, dbl: false });
export const newShip = (adv = 0): ShipState => ({
  phase: 'dock', round: 0, step: 0, charges: 0, adv,
  mlr: { hull: MLR.hull, max: MLR.hull, shields: MLR.shields }, foe: { hull: FOE.hull, max: FOE.hull, shields: FOE.shields },
  mods: noMods(), stations: {}, res: {},
  cfg: { corr: 0, sec: 0, dest: '', dist: '', echo: '', glitch: true },
});
const fmt = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

export class Ship {
  private bridge: HTMLElement; private chal: HTMLElement; private fx: HTMLElement; private frame?: HTMLElement;
  private view = false; private sig = ''; private csig = ''; private seen = ''; private resolving = '';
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
    this.fx.addEventListener('click', (e) => {
      const t = e.target as HTMLElement; if (!this.g.dm) return;
      if (t.closest('.wake')) { this.fx.className = 'hidden'; this.seen = `${this.s.phase}:${this.s.t}`; this.toggleBridge(false); }
      if (t.closest('.rs')) { this.g.net.setWorld('ship', newShip()); this.g.net.setWorld('challenge', null); this.g.net.log('> The DM resets the MLR-7.'); this.toggleBridge(false); }
    });
    this.fx.addEventListener('pointerdown', (e) => e.stopPropagation());
    setInterval(() => this.clock(), 500);
  }
  get s(): ShipState { return this.g.world.ship || newShip(); }
  private set(path: string, v: unknown) { this.g.net.setWorld(`ship/${path}`, v); }
  private ensure() { const c = this.g.world.challenge; if (!this.g.world.ship) this.g.net.setWorld('ship', newShip((c?.fail || 0) + (c?.careful || 0))); }
  private me() { return this.g.net.uid; }
  private bonus(skill: string) { const a = SKILL_ATTR[skill] as Attr; return bon(this.g.sheet.attrs[a]) + (this.g.sheet.skills[skill] || 0); }

  /** al volver a cargar la página: si estaba a bordo, vuelve al puente */
  restore() { if (this.g.save.aboard && this.g.board?.data.id !== 'mlr7') this.toggleBridge(true); this.update(); }

  // ================================================================ escena 2: desafío del hangar
  boardClicked() {
    const c = this.g.world.challenge;
    if (c?.done) return this.embark();
    if (!c?.active) this.challengeReset(true);
    this.csig = ''; this.update();
  }
  challengeReset(start: boolean) {
    const c: Challenge | null = start ? { active: true, succ: 0, fail: 0, done: false, tasks: {}, careful: 0, cargo: [] } : null;
    this.g.net.setWorld('challenge', c); this.csig = '';
    if (start) { this.g.net.log('> HANGAR BAY: the MLR-7 sits locked in its clamps. 3 successes before 3 failures. The bay is venting air.'); sfx('alarm'); }
  }
  /** careful: +2 a la tirada pero la fragata gana una ronda. Sin trajes de vacío, las demás tareas van a −2 */
  attempt(id: string, careful = false) {
    const c = this.g.world.challenge; const t = TASKS.find((x) => x.id === id); if (!c || !c.active || c.done || !t || c.tasks?.[id]) return;
    const skill = t.skills.slice().sort((a, b) => this.bonus(b) - this.bonus(a))[0];
    const vac = id !== 'suits' && !c.tasks?.suits ? -1 : 0;
    const ok = this.g.skillRoll(skill, t.dc, `${careful ? 'carefully ' : ''}tries to ${t.name.toLowerCase()}${vac ? ' (no suit: −1)' : ''}`, false, (careful ? 2 : 0) + vac);
    const succ = c.succ + (ok ? 1 : 0), fail = c.fail + (ok ? 0 : 1), done = succ >= 3 || fail >= 3, careful2 = (c.careful || 0) + (careful ? 1 : 0);
    if (ok) this.g.net.setWorld(`challenge/tasks/${id}`, true);
    this.g.net.setWorld('challenge/succ', succ); this.g.net.setWorld('challenge/fail', fail); this.g.net.setWorld('challenge/careful', careful2);
    this.g.net.setWorld('challenge/last', `${this.g.sheet.name}: ${t.name} ${ok ? 'OK' : 'FAILED'}${careful ? ' (CAREFUL)' : ''}`);
    if (done) {
      const adv = fail + careful2;
      this.g.net.setWorld('challenge/done', true);
      if (this.g.world.ship) this.set('adv', adv); else this.g.net.setWorld('ship', newShip(adv));
      this.g.net.log(succ >= 3 ? `> The MLR-7 breaks free of its clamps. The frigate gains ${adv} round${adv === 1 ? '' : 's'} on you.` : `> Too slow. You force your way aboard, but the frigate gains ${adv} rounds on you.`);
    }
  }
  toggleCargo(id: string) {
    const c = this.g.world.challenge; if (!c?.active) return; const cur = c.cargo || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 2 ? cur : [...cur, id];
    if (next !== cur) { this.g.net.setWorld('challenge/cargo', next); if (next.length > cur.length) this.g.net.log(`> ${this.g.sheet.name} hauls the ${CARGO[id].name} toward the MLR-7.`); }
  }
  /** DM: abrir el ala B. La tripulación ayuda en la persecución, pero la fragata gana una ronda */
  openWingB() {
    const c = this.g.world.challenge; if (!c || c.crew) return;
    this.g.net.setWorld('challenge/crew', true); this.g.net.setWorld('challenge/careful', (c.careful || 0) + 1);
    if (this.g.world.ship) this.set('adv', (this.s.adv || 0) + 1);
    this.g.net.log('> WING B OPENS. A dozen prisoners pour into the hangar. They will crew the MLR-7 with you, but the delay costs a round.');
  }
  private renderChallenge() {
    const c = this.g.world.challenge; const here = this.g.board?.data.id === 'hangar' && !this.view && !this.g.save.body.dead;
    if (!c?.active || !here || (this.g.dm && !c)) { this.chal.className = 'hidden'; this.csig = ''; return; }
    const sig = JSON.stringify(c) + this.g.sheet.name; if (sig === this.csig) return; this.csig = sig;
    const dots = (n: number, cls: string) => [0, 1, 2].map((i) => `<i class="${i < n ? cls : ''}"></i>`).join('');
    const rows = TASKS.map((t) => {
      const best = t.skills.slice().sort((a, b) => this.bonus(b) - this.bonus(a))[0]; const done = !!c.tasks?.[t.id];
      const vac = t.id !== 'suits' && !c.tasks?.suits ? -1 : 0; const b = this.bonus(best) + vac; const off = done || c.done || this.g.dm;
      const sg = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
      return `<div class="task${done ? ' done' : ''}"><span>${t.name}</span><small>${t.skills.join(' / ')} · DC ${t.dc}${vac ? ' · NO SUIT −1' : ''}</small>
        ${done ? '<b>✓</b>' : `<div class="tb"><button data-t="${t.id}"${off ? ' disabled' : ''}>FAST ${sg(b)}</button><button data-t="${t.id}" data-c="1"${off ? ' disabled' : ''}>CAREFUL ${sg(b + 2)}</button></div>`}</div>`;
    }).join('');
    const cargo = Object.entries(CARGO).map(([id, k]) => `<button class="cg${c.cargo?.includes(id) ? ' on' : ''}" data-cg="${id}"${c.done && !this.g.dm ? '' : ''}><span>${k.name}</span><small>${k.desc}</small></button>`).join('');
    this.chal.className = '';
    this.chal.innerHTML = `<div class="plate">HANGAR BAY // MLR-7 LAUNCH PREP<span class="x">×</span></div><div class="scr">
      <div class="track"><span>SUCCESS</span>${dots(c.succ, 'ok')}<span>FAILURE</span>${dots(c.fail, 'bad')}</div>
      ${rows}<p class="dim">CAREFUL: +2, but the frigate gains a round.</p>
      <h6>CARGO · ROOM FOR 2 (${(c.cargo || []).length}/2)</h6><div class="cargo">${cargo}</div>
      <p class="dim">${esc(c.last || 'Each failure gives the frigate a head start.')}${c.crew ? ' · WING B CREW ABOARD' : ''}</p>
      ${this.g.world.flags?.wingb_open ? '<p class="dim">WING B IS OPEN (CONTROL ROOM): THEIR CREW IS COMING, NO DELAY.</p>' : this.g.dm && !c.crew ? '<div class="row"><button class="key wingb">OPEN WING B</button></div>' : ''}
      ${c.done ? `<div class="row"><button class="key embark">BOARD THE MLR-7</button></div>` : ''}</div>`;
  }
  private onChalClick(el: HTMLElement) {
    if (el.closest('.x')) { this.chal.className = 'hidden'; this.csig = 'closed'; return; }
    const t = el.closest('[data-t]') as HTMLElement | null; if (t) return this.attempt(t.dataset.t!, !!t.dataset.c);
    const cg = el.closest('[data-cg]') as HTMLElement | null; if (cg) return this.toggleCargo(cg.dataset.cg!);
    if (el.closest('.wingb')) return this.openWingB();
    if (el.closest('.embark')) this.embark();
  }

  // ================================================================ a bordo
  /** subir a bordo: se entra al interior de la nave (se recorre a pie; cada estación es una consola) */
  embark() {
    this.g.save.aboard = true; this.g.me.aboard = true; this.g.persist(); this.ensure(); this.g.net.log(`> ${this.g.sheet.name} climbs aboard the MLR-7.`);
    this.chal.className = 'hidden'; if (this.g.board?.data.id !== 'mlr7') this.g.enterMap('mlr7');
  }
  /** clic en una consola del interior: tomar esa estación y abrir el puente */
  stationTerminal(st: Station) {
    const s = this.s; const occ = s.stations?.[st];
    if (!this.g.dm) {
      if (!this.g.save.aboard) { this.g.save.aboard = true; this.g.me.aboard = true; this.g.persist(); }
      if (occ && occ !== this.me()) return this.g.localLog(`> ${STATIONS.find((x) => x.id === st)!.name} is taken.`);
      if (!occ) { this.set(`stations/${st}`, this.me()); this.g.net.log(`> ${this.g.sheet.name} takes ${STATIONS.find((x) => x.id === st)!.name}.`); }
    }
    this.toggleBridge(true);
  }
  disembark() {
    const st = this.s.stations || {}; for (const k of Object.keys(st) as Station[]) if (st[k] === this.me()) this.set(`stations/${k}`, null);
    this.g.save.aboard = false; this.g.me.aboard = false; this.g.persist(); this.toggleBridge(false);
    if (this.g.board?.data.id === 'mlr7') this.g.enterMap('hangar', undefined, [2.2, -5.2]);
  }
  toggleBridge(on: boolean) { this.view = on; this.sig = ''; this.csig = ''; this.update(); }

  private lastPhase = '';
  update() {
    const ph = this.g.world.ship?.phase || '';
    if (this.lastPhase === 'dock' && ph === 'chase') this.launchFx();
    this.lastPhase = ph;
    this.renderChallenge(); this.renderBridge(); this.renderJump(); this.clock();
  }
  /** despegue: la MLR-7 se suelta del hangar, sacude, enciende motores y sale por el techo abierto */
  async launchFx() {
    if (document.getElementById('launchfx')) return;
    const el = document.createElement('div'); el.id = 'launchfx'; document.getElementById('stage')!.appendChild(el);
    let ship = { x: 300, y: 120, w: 240, h: 160 }; let bgw = 924, bgh = 618;
    try { const m = await (await fetch(`${BASE}maps/hangar/map.json`)).json(); const sp = m.sprites.find((x: any) => x.id === 'occ:ship'); if (sp) ship = sp; bgw = m.width; bgh = m.height; } catch { /* */ }
    const cx = ship.x + ship.w / 2, cy = ship.y + ship.h / 2; const ox = Math.round(320 - cx), oy = Math.round(155 - cy);
    el.innerHTML = `<div class="lf-world" style="left:${ox}px;top:${oy}px;width:${bgw}px;height:${bgh}px">
        <img class="lf-bg" src="${BASE}maps/hangar/bg.png"><div class="lf-glow" style="left:${cx - 60}px;top:${ship.y + ship.h - 40}px"></div>
        <img class="lf-ship" src="${BASE}maps/hangar/sprites/occ_ship.png" style="left:${ship.x}px;top:${ship.y}px"></div>
      <div class="lf-txt"><b>MLR-7 // LAUNCH</b><small>CLAMPS RELEASED · MAIN ENGINES 100%</small></div><div class="lf-flash"></div>`;
    sfx('alarm'); setTimeout(() => sfx('launch'), 700);
    setTimeout(() => el.classList.add('fly'), 1100);
    setTimeout(() => el.classList.add('out'), 3600);
    setTimeout(() => el.remove(), 4600);
  }

  /** quién resuelve las rondas: el DM, o sin DM el recluso a bordo con el uid menor */
  private controller() {
    const ps = Object.values(this.g.players); if (this.g.dm) return true; if (ps.some((p) => p.dm)) return false;
    const aboard = ps.filter((p) => p.aboard).map((p) => p.uid).concat(this.g.save.aboard ? [this.me()] : []).sort(); return aboard[0] === this.me();
  }
  /** estaciones que todavía deben planear: ocupadas y en línea, o vacías si el DM está jugándolas no cuenta */
  private pending(s = this.s) {
    return STATIONS.filter((st) => { const occ = s.stations?.[st.id]; return occ && !s.broken?.[st.id] && !s.plan?.[st.id] && (occ === this.me() || this.g.players[occ]); }).map((st) => st.id);
  }
  /** reloj de la fase de planeación: franja en la placa y resolución automática */
  private clock() {
    this.consoleWatch();
    const s = this.s; if (s.phase !== 'chase') return;
    const left = (s.deadline || 0) - Date.now(); const pend = this.pending(s);
    const span = this.bridge.querySelector('.plate span') as HTMLElement | null;
    if (span && this.view) { const occ = STATIONS.filter((st) => s.stations?.[st.id] && !s.broken?.[st.id]).length;
      span.textContent = `ROUND ${s.round} · PLANNING · ${fmt(left)} · ${occ - pend.length}/${occ} READY`; span.classList.toggle('hurry', left < 15000); }
    if (!this.controller()) return;
    const anyOcc = STATIONS.some((st) => s.stations?.[st.id]);
    if ((anyOcc && !pend.length) || left <= 0) this.resolve();
  }
  private renderBridge() {
    if (!this.view) { this.bridge.className = 'hidden'; return; }
    const s = this.s, g = this.g; const chase = s.phase === 'chase';
    const sig = JSON.stringify([s, Object.values(g.players).map((p) => [p.uid, p.name, p.aboard])]); if (sig === this.sig) return; this.sig = sig;
    const name = (uid?: string) => (uid ? (uid === this.me() ? g.sheet.name : g.players[uid]?.name) || '—' : '');
    const bar = (v: number, m: number, cls = '') => `<em class="${cls}"><u style="width:${Math.max(0, Math.round((100 * v) / m))}%"></u></em>`;
    const cards = STATIONS.map((st) => {
      const occ = s.stations?.[st.id]; const mine = occ === this.me(); const broken = !!s.broken?.[st.id]; const planned = s.plan?.[st.id];
      const canAct = chase && !planned && !broken && (mine || (g.dm && !occ));
      const jumpNav = st.id === 'nav' && s.phase === 'jump' && (mine || (g.dm && !occ));
      let btn = '';
      if (canAct) {
        if (st.id === 'eng') {
          btn = `<button class="key con" data-st="eng">CONSOLE</button><button class="key roll" data-r="split">2/2/2</button>`;
          for (const k of Object.keys(s.broken || {}) as Station[]) if (s.broken![k]) btn += `<button class="key roll" data-r="fix-${k}">FIX ${STATIONS.find((x) => x.id === k)!.name.slice(0, 4)}</button>`;
        } else if (st.id === 'comms') btn = `<button class="key con" data-st="comms">CONSOLE</button><button class="key roll" data-r="jam">JAM</button><button class="key roll" data-r="scan">SCAN</button><button class="key roll" data-r="spoof">SPOOF</button>`;
        else if (st.id === 'helm' && !s.route) btn = Object.entries(ROUTES).map(([k, r]) => `<button class="key route" data-rt="${k}" title="${r.desc}">${r.name}</button>`).join('');
        else btn = `<button class="key con" data-st="${st.id}">CONSOLE</button><button class="key roll" data-r="${st.id}">ROLL</button>`;
      } else if (jumpNav) btn = `<button class="key con big plot" data-st="nav"${(s.purge || []).length === 2 && s.jump?.dest ? '' : ' disabled'}>PLOT THE JUMP</button>`;
      else if (!occ && !g.dm && g.save.aboard) btn = `<button class="key take" data-st="${st.id}">TAKE</button>`;
      else if (mine && !chase) btn = `<button class="key con" data-st="${st.id}">TEST</button><button class="key leave" data-st="${st.id}">LEAVE</button>`;
      const info = broken ? '<span class="bad">OFFLINE · ENG CAN FIX</span>' : esc(planned?.text || (canAct ? (st.id === 'helm' && s.route ? `ROUTE: ${ROUTES[s.route].name}` : 'YOUR MOVE') : chase && occ ? 'PLANNING...' : s.res?.[st.id] || ''));
      return `<div class="st${canAct ? ' on' : ''}${mine ? ' mine' : ''}${broken ? ' broken' : ''}${planned ? ' ready' : ''}"><h5>${st.name}${planned ? ' ✓' : ''}</h5><b>${esc(name(occ)) || '<span class="dim">EMPTY</span>'}</b>
        <small>${info}</small><div class="btns">${btn}</div></div>`;
    }).join('');
    const charges = Array.from({ length: JUMP_CHARGES }, (_, i) => `<i class="${i < s.charges ? 'on' : ''}"></i>`).join('');
    const stepName = s.phase === 'dock' ? 'DOCKED' : chase ? `ROUND ${s.round} · PLANNING` : s.phase === 'jump' ? 'JUMP DRIVE CHARGED · PURGE 2 SYSTEMS · NAV PLOTS THE JUMP' : 'JUMP';
    const missiles = s.round % 2 === 0; const nomiss = s.nomiss || s.route === 'rad';
    const intent = chase ? `<p class="intent">NEXT: CANNONS${missiles ? (nomiss ? ' · <s>MISSILES</s> NO LOCK' : ' + <b class="bad">MISSILES</b>') : ''}</p>` : '';
    const jumpPanel = s.phase === 'jump' ? `<div class="scr jumpsel"><h5>PURGE 2 SYSTEMS (${(s.purge || []).length}/2) — THE DRIVE CAN'T CARRY THE MASS</h5><div class="opts">${Object.entries(PURGE).map(([k, n]) =>
      `<button class="key pg${s.purge?.includes(k) ? ' on' : ''}" data-pg="${k}">${n}</button>`).join('')}</div>
      <h5>DESTINATION ${s.jump?.dest ? `· ${DESTS[s.jump.dest]}` : '· NAV CHOOSES'}</h5><div class="opts">${Object.entries(DESTS).map(([k, n]) =>
      `<button class="key ds${s.jump?.dest === k ? ' on' : ''}" data-ds="${k}"${s.stations?.nav === this.me() || (g.dm && !s.stations?.nav) ? '' : ' disabled'}>${n}</button>`).join('')}</div></div>` : '';
    const dm = g.dm ? `<div class="dmrow">
      ${s.phase === 'dock' ? '<button class="key start">START CHASE</button>' : ''}
      ${chase ? '<button class="key next">RESOLVE ROUND NOW</button>' : ''}
      <button class="key hull" data-d="-1">HULL −</button><button class="key hull" data-d="1">HULL +</button><button class="key d6">+1d6 HULL DMG</button>
      ${s.phase === 'jump' ? '<button class="key force">FORCE JUMP</button>' : ''}
      <button class="key cfg">SETTINGS</button><button class="key reset">RESET SHIP</button><button class="key close">CLOSE</button></div>`
      : `<div class="dmrow"><button class="key close">◂ WALK THE SHIP</button>${s.phase === 'dock' && g.save.aboard ? '<button class="key off">DISEMBARK</button>' : ''}</div>`;
    this.bridge.className = '';
    // la fragata por el ventanal: aparece en la persecución y se acerca con cada ronda (y con su ventaja); se sacude al recibir un impacto
    const near = s.phase === 'dock' ? 0 : Math.min(1.0, 0.42 + 0.1 * (Math.max(1, s.round) + (s.adv || 0)));
    const hit = s.hitT && Date.now() - s.hitT < 1500;
    const foeImg = s.phase === 'dock' || s.foe.hull <= 0 ? '' : `<img class="custodia${hit ? ' hit' : ''}${s.phase !== 'chase' ? ' far' : ''}" src="${BASE}ui/custodia.png" style="--k:${near.toFixed(2)}">`;
    const cargo = (s.cargo || []).map((k) => ({ fuel: 'FUEL', plates: 'ARMOR', ammo: 'AMMO' } as Record<string, string>)[k]).filter(Boolean).join(' · ');
    const pax = this.passengers();
    const statusHtml = `<div class="status">
        <div class="scr ship"><h5>MLR-7</h5><p>HULL ${s.mlr.hull}/${s.mlr.max}${s.damaged ? ' <b class="bad">BREACHED</b>' : ''}</p>${bar(s.mlr.hull, s.mlr.max)}<p class="dim">SHIELDS ${s.mlr.shields}/${MLR.shields} · DEF ${MLR.def}${s.mods.def + s.mods.E ? ` +${s.mods.def + s.mods.E}` : ''}</p><p class="dim" title="${esc(pax.join(', '))}">${[cargo, s.crew ? 'WING B' : '', pax.length ? `+${pax.length} ABOARD` : ''].filter(Boolean).join(' · ')}</p></div>
        <div class="scr jumpc"><h5>JUMP DRIVE</h5><div class="charges">${charges}</div><p class="dim">${s.charges}/${JUMP_CHARGES} CHARGES${s.adv ? ` · HEAD START ${s.adv}` : ''}</p></div>
        <div class="scr foe"><h5>FN CUSTODIA</h5>${s.phase === 'dock' ? '<p class="dim">NO CONTACT</p>' : `<p>HULL ${s.foe.hull}/${s.foe.max}</p>${bar(s.foe.hull, s.foe.max, 'red')}<p class="dim">SHIELDS ${s.foe.shields}/${FOE.shields} · DEF ${FOE.def}</p>${intent}`}</div>
      ${this.schematic(s)}</div>`;
    this.bridge.innerHTML = `<div class="scene">${foeImg}<img class="room" src="${BASE}ui/${BRIDGE_ART}"></div><div class="plate">MLR-7 // BRIDGE<span>${stepName}</span></div>
      ${s.phase === 'jump' ? '' : statusHtml}${jumpPanel}
      <div class="stations">${cards}</div>${dm}`;
    this.clock();
  }
  private onBridgeClick(el: HTMLElement) {
    const s = this.s, d = (k: string) => (el.closest(`[data-${k}]`) as HTMLElement | null)?.dataset[k];
    if ((el as HTMLButtonElement).disabled) return;
    if (el.closest('.take')) { const st = d('st') as Station; if (!s.stations?.[st]) this.set(`stations/${st}`, this.me()); return; }
    if (el.closest('.leave')) return this.set(`stations/${d('st')}`, null);
    if (el.closest('.plot')) return this.plotJump();
    if (el.closest('.con')) return this.openConsole(d('st') as Station);
    if (el.closest('.roll')) return this.rollInstead(d('r')!);
    if (el.closest('.route')) return this.pickRoute(d('rt') as 'debris' | 'rad' | 'void');
    if (el.closest('.pg')) return this.togglePurge(d('pg')!);
    if (el.closest('.ds')) return this.set('jump', { ...(s.jump || {}), dest: d('ds')! });
    if (el.closest('.off')) return this.disembark();
    if (el.closest('.close') && !this.g.dm) return this.toggleBridge(false);
    if (!this.g.dm) return;
    if (el.closest('.start')) return this.startChase();
    if (el.closest('.next')) return this.resolve(true);
    if (el.closest('.hull')) return this.set('mlr/hull', Math.max(0, Math.min(s.mlr.max, s.mlr.hull + +d('d')!)));
    if (el.closest('.d6')) { const n = rollDice('1d6').total; this.damage(n, `The hull buckles (${n}).`); return; }
    if (el.closest('.force')) return this.jumpNow(this.s.jump?.dest || 'proxima', 'clean', 0);
    if (el.closest('.cfg')) return this.settings();
    if (el.closest('.reset')) { this.g.net.setWorld('ship', newShip((this.g.world.challenge?.fail || 0) + (this.g.world.challenge?.careful || 0))); this.g.net.log('> The DM resets the MLR-7.'); return; }
    if (el.closest('.close')) this.toggleBridge(false);
  }

  // ================================================================ escena 3: persecución (rondas simultáneas)
  startChase() {
    this.ensure(); const s = this.s; const c = this.g.world.challenge;
    const cargo = c?.cargo || []; const crew = !!c?.crew || !!this.g.world.flags?.wingb_open; const max = MLR.hull + (cargo.includes('plates') ? 10 : 0);
    this.g.net.setWorld('ship', { ...s, phase: 'chase', round: 1, step: 0, mods: noMods(), res: {}, plan: {}, cargo, crew, broken: {}, breaks: 0, spoofs: 0,
      charges: cargo.includes('fuel') ? 1 : 0, mlr: { hull: max, max, shields: MLR.shields }, deadline: Date.now() + CHASE_SECONDS * 1000 });
    this.g.net.log(`> CONTACT: FN CUSTODIA on intercept course. All stations: you have ${CHASE_SECONDS} seconds per round. Plan together.`);
    // ventaja de la fragata: como mucho 3 andanadas antes de empezar (con más, la nave llegaba deshecha a la ronda 1)
    const adv = Math.min(3, s.adv || 0); for (let i = 0; i < adv; i++) this.volley(false, `head start ${i + 1}/${adv}`);
  }
  private plan(st: Station, e: Omit<PlanEntry, 'by'>) { this.set(`plan/${st}`, { by: this.me(), ...e }); }
  private canPlan(st: Station) { const s = this.s; const occ = s.stations?.[st]; return s.phase === 'chase' && !s.plan?.[st] && !s.broken?.[st] && (occ === this.me() || (this.g.dm && !occ)); }
  pickRoute(r: 'debris' | 'rad' | 'void') {
    if (!this.canPlan('helm')) return;
    this.set('route', r);
    if (r === 'void') { this.set('mods/def', 0); this.plan('helm', { text: 'CLEAN VOID · DEF +0 · +1 CHARGE' }); }
    else this.g.net.log(`> HELM sets course through the ${ROUTES[r].name}.`);
  }
  /** tiradas sin consola (si alguien no puede jugarla, tira el dado normal) */
  rollInstead(kind: string) {
    const s = this.s, m = { ...s.mods };
    if (kind === 'split') { if (!this.canPlan('eng')) return; m.S = 2; m.E = 2; m.W = 2; this.set('mods', m); this.recharge(2); return this.plan('eng', { text: 'SHIELDS +2 · ENGINES +2 · WEAPONS +2' }); }
    if (kind.startsWith('fix-')) {
      if (!this.canPlan('eng')) return; const st = kind.slice(4) as Station;
      const ok = this.g.skillRoll('ENGINEERING', 13, `repairs ${STATIONS.find((x) => x.id === st)!.name}`);
      if (ok) { this.set(`broken/${st}`, null); this.g.net.log(`> ${STATIONS.find((x) => x.id === st)!.name} back online.`); }
      return this.plan('eng', { text: ok ? `REPAIRED ${st.toUpperCase()}` : 'REPAIR FAILED' });
    }
    if (kind === 'jam' || kind === 'scan') {
      if (!this.canPlan('comms')) return;
      const ok = this.g.skillRoll('HACKING', 14, kind === 'jam' ? 'jams the frigate' : 'scans for a weak point');
      if (ok) { if (kind === 'jam') m.jam = 2; else m.scan = 2; this.set('mods', m); }
      return this.plan('comms', { text: ok ? (kind === 'jam' ? 'JAM −2' : 'SCAN +2') : 'NO EFFECT' });
    }
    if (kind === 'spoof') {
      if (!this.canPlan('comms')) return; const dc = 15 + 2 * (s.spoofs || 0);
      const sk = this.bonus('PERSUASION') >= this.bonus('HACKING') ? 'PERSUASION' : 'HACKING';
      const ok = this.g.skillRoll(sk, dc, 'spoofs a Custodia command code');
      this.set('spoofs', (s.spoofs || 0) + 1); if (ok) this.set('nomiss', true);
      if (ok) this.g.net.log('> COMMS: "Custodia, this is Terra Penal control, hold fire." Their missile lock drops.');
      return this.plan('comms', { text: ok ? 'SPOOFED · NO MISSILES' : 'SPOOF FAILED' });
    }
    if (kind === 'helm') {
      if (!this.canPlan('helm') || !s.route) return; const dc = s.route === 'debris' ? 15 : 13;
      const r = this.roll('PILOTING', 0, dc, `flies through the ${ROUTES[s.route].name.toLowerCase()}`);
      m.def = !r.ok ? 0 : s.route === 'debris' ? 4 : r.d === 20 ? 4 : 2; this.set('mods', m);
      return this.plan('helm', { text: `${ROUTES[s.route].name} · DEF +${m.def}`, ok: r.ok });
    }
    if (kind === 'gun') { if (!this.canPlan('gun')) return; return this.aimGun(0, false); }
    if (kind === 'nav') { if (!this.canPlan('nav')) return; return this.chargeRoll(); }
  }
  /** d20 + habilidad + modificador contra una dificultad, con dado en pantalla */
  private roll(skill: string, mod: number, vs: number, what: string) {
    const d = rollDice('1d20').total, b = this.bonus(skill) + mod + this.g.takeBoost(), ok = d === 20 || (d !== 1 && d + b >= vs);
    this.g.net.log({ text: `> ${this.g.sheet.name} ${what}: d20 ${d} ${b >= 0 ? '+' : ''}${b} = ${d + b} vs ${vs} → ${ok ? 'SUCCESS' : 'FAIL'}`, dice: { d, mod: b, vs, who: this.g.sheet.name, crit: d === 20 ? 'crit' : d === 1 ? 'fumble' : ok ? 'hit' : 'miss' } });
    return { d, ok };
  }
  /** el artillero apunta durante la planeación: el disparo sale en la resolución, con la energía y el escaneo de esa ronda */
  private aimGun(consoleMod: number, dbl: boolean) {
    const d = rollDice('1d20').total; const b = this.bonus('GUNNERY') + consoleMod + this.g.takeBoost();
    this.plan('gun', { text: `LOCKED ON · d20 ${d}`, d, b, dbl });
  }
  private chargeRoll() {
    const r = this.roll('SCIENCE', 0, 13, 'charges the jump drive');
    this.plan('nav', { text: r.ok ? 'CHARGE READY' : 'NO CHARGE', ok: r.ok });
  }
  /** resolución en cascada: ING/COMMS/TIMÓN ya aplicaron sus modificadores → ARTILLERÍA → NAV → la fragata → siguiente ronda */
  resolve(force = false) {
    const s = this.s; if (s.phase !== 'chase') return; const key = `${s.round}`;
    if (this.resolving === key && !force) return; this.resolving = key;
    const p = s.plan || {}; this.g.net.log(`> ROUND ${s.round} RESOLVES.`);
    // artillería
    const gp = p.gun;
    if (gp && gp.d !== undefined && !s.broken?.gun) {
      const b = (gp.b || 0) + s.mods.W + s.mods.scan; const ok = gp.d === 20 || (gp.d !== 1 && gp.d + b >= FOE.def);
      this.g.net.log({ text: `> MINING CANNON: d20 ${gp.d} +${b} = ${gp.d + b} vs ${FOE.def} → ${ok ? 'HIT' : 'MISS'}`, dice: { d: gp.d, mod: b, vs: FOE.def, who: 'MLR-7', crit: gp.d === 20 ? 'crit' : gp.d === 1 ? 'fumble' : ok ? 'hit' : 'miss' } });
      if (ok) {
        const raw = rollDice('2d6').total * (gp.dbl || gp.d === 20 ? 2 : 1) + (s.cargo?.includes('ammo') ? 3 : 0); const sh0 = s.foe.shields, h0 = s.foe.hull; const { sh, hull } = absorb(raw, sh0, h0);
        this.set('foe/shields', sh); this.set('foe/hull', hull); this.set('hitT', Date.now()); sfx('hit');
        this.g.net.log(`> The FN CUSTODIA takes ${raw}: shields ${sh0}→${sh}, hull ${h0}→${hull}.${hull < h0 ? ' Debris sprays from her flank.' : ''}`);
      }
    }
    // la Custodia destrozada deja de perseguirlos: se puede saltar ya
    if (this.s.foe.hull <= 0) {
      this.set('charges', JUMP_CHARGES); this.set('phase', 'jump'); this.set('plan', {});
      this.g.net.log('> The FN CUSTODIA breaks apart in a silent bloom of fire. Nothing between you and the jump. Purge 2 systems and plot it.'); sfx('boom'); return;
    }
    // navegación
    let charges = s.charges + (p.nav?.ok && !s.broken?.nav ? 1 : 0) + (s.route === 'void' ? 1 : 0);
    charges = Math.min(JUMP_CHARGES, charges); if (charges !== s.charges) { this.set('charges', charges); this.g.net.log(`> JUMP DRIVE: ${charges}/${JUMP_CHARGES} charges.`); }
    // ruta: radiación quema escudos; escombros pueden golpear
    if (s.route === 'rad') { const sh = Math.max(0, this.s.mlr.shields - 2); this.set('mlr/shields', sh); this.g.net.log('> Radiation strips the shields (−2).'); }
    if (s.route === 'debris' && p.helm && !p.helm.ok) { const n = rollDice('1d6').total; this.damage(n, `Debris tears into the hull (${n}).`); }
    if (charges >= JUMP_CHARGES) {
      this.set('phase', 'jump'); this.set('plan', {}); this.g.net.log('> JUMP DRIVE CHARGED. Purge 2 systems to cut mass, and Navigator: plot the jump!'); return;
    }
    // la fragata
    this.enemyFire();
    // la tripulación del ala B repara entre rondas
    const n = this.s;
    if (n.crew) {
      const br = (Object.keys(n.broken || {}) as Station[]).find((k) => n.broken![k]);
      if (br) { this.set(`broken/${br}`, null); this.g.net.log(`> Wing B crew gets ${STATIONS.find((x) => x.id === br)!.name} back online.`); }
      else if (n.mlr.hull < n.mlr.max && n.mlr.hull > 0) { this.set('mlr/hull', Math.min(n.mlr.max, n.mlr.hull + 2)); this.g.net.log('> Wing B crew patches the hull (+2).'); }
    }
    const after = this.s;
    this.g.net.setWorld('ship', { ...after, round: s.round + 1, step: 0, mods: noMods(), res: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v!.text])), plan: {}, route: null, nomiss: null,
      deadline: Date.now() + CHASE_SECONDS * 1000 });
    this.g.net.log(`> Round ${s.round + 1}. ${CHASE_SECONDS} seconds.${(s.round + 1) % 2 === 0 ? ' The Custodia is arming missiles.' : ''}`);
    sfx('beep');
  }
  /** la fragata: cañones cada ronda; misiles en las rondas pares (salvo engaño de COMMS o ruta de radiación) */
  enemyFire() {
    const s = this.s; if (s.phase !== 'chase') return;
    this.volley(false, 'cannons');
    if (s.round % 2 === 0) { if (s.nomiss || s.route === 'rad') this.g.net.log('> The Custodia\'s missiles can\'t get a lock.'); else this.volley(true, 'missiles'); }
  }
  private volley(missile: boolean, what: string) {
    const s = this.s; const d = rollDice('1d20').total; const atk = (missile ? FOE.missile : FOE.atk) - s.mods.jam - (!missile && s.route === 'debris' ? 2 : 0); const def = MLR.def + s.mods.def + s.mods.E;
    const hit = d === 20 || (d !== 1 && d + atk >= def);
    this.g.net.log({ text: `> FN CUSTODIA ${what}: d20 ${d} +${atk} = ${d + atk} vs ${def} → ${hit ? 'HIT' : 'MISS'}`, dice: { d, mod: atk, vs: def, who: 'FN CUSTODIA', crit: d === 20 ? 'crit' : d === 1 ? 'fumble' : hit ? 'hit' : 'miss' } });
    if (!hit) return;
    const raw = rollDice(missile ? '3d6' : '2d6').total * (d === 20 ? 2 : 1); const sh0 = s.mlr.shields, h0 = s.mlr.hull; const { sh, hull } = absorb(raw, sh0, h0);
    this.set('mlr/shields', sh); this.damage(h0 - hull, `${missile ? 'Missile' : 'Cannon'} impact (${raw}): shields ${sh0}→${sh}${hull < h0 ? `, hull ${h0}→${hull}` : ''}.`);
  }
  /** la energía a escudos recarga la reserva (sin pasar del máximo) */
  private recharge(n: number) { const s = this.s; if (!n) return; const sh0 = s.mlr.shields, sh = Math.min(MLR.shields, sh0 + n); if (sh !== sh0) { this.set('mlr/shields', sh); this.g.net.log(`> Shields recharge: ${sh0}→${sh}.`); } }
  /** daño al casco: al cruzar 20, 10 y 5 se apaga un sistema al azar hasta que ING lo repare */
  private damage(n: number, msg: string) {
    const s = this.s; const dmg0 = !!s.damaged; const hull = Math.max(0, s.mlr.hull - n); this.set('mlr/hull', hull); this.g.net.log(`> ${msg}`);
    const crossed = [20, 10, 5].filter((t) => hull <= t).length;
    for (let i = s.breaks || 0; i < crossed; i++) this.breakSystem();
    if (crossed > (s.breaks || 0)) this.set('breaks', crossed);
    if (hull <= 0 && !dmg0) { this.set('damaged', true); this.g.net.log('> HULL BREACH. The MLR-7 limps on — it will start the next session damaged.'); }
  }
  /** apaga un sistema al azar (por daño o por los Ecos: el mensaje no dice por qué) */
  breakSystem(silent = false) {
    const s = this.s; const ok = (['comms', 'helm', 'gun', 'nav'] as Station[]).filter((k) => !s.broken?.[k]); if (!ok.length) return;
    const st = ok[Math.floor(Math.random() * ok.length)]; this.set(`broken/${st}`, true); sfx('alarm');
    this.g.net.log(silent ? `> ERR 0x${(Math.random() * 0xffff | 0).toString(16).toUpperCase()}: ${STATIONS.find((x) => x.id === st)!.name} relay fault.` : `> SYSTEM FAILURE: ${STATIONS.find((x) => x.id === st)!.name} is offline. Engineering can fix it.`);
  }

  /** plano de la nave: cada estación en su cuarto, con quién está ahí */
  private schematic(s: ShipState) {
    const ini = (uid?: string) => { if (!uid) return ''; const n = uid === this.me() ? this.g.sheet.name : this.g.players[uid]?.name || '?'; return esc(n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2)); };
    const room = (st: Station, x: number, y: number, w: number, h: number, label: string) => {
      const occ = s.stations?.[st]; const br = s.broken?.[st];
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="${br ? 'br' : occ ? 'on' : ''}"/><text x="${x + 3}" y="${y + 8}">${label}</text>${occ ? `<circle cx="${x + w - 9}" cy="${y + h - 9}" r="7" class="who"/><text x="${x + w - 9}" y="${y + h - 6}" class="ini">${ini(occ)}</text>` : ''}`;
    };
    return `<div class="scr schem"><h5>MLR-7 LAYOUT</h5><svg viewBox="0 0 150 70" width="150" height="70">
      <path d="M4 10 L110 10 L146 35 L110 60 L4 60 Z" class="hull"/>
      ${room('eng', 6, 12, 34, 46, 'ENG')}${room('comms', 78, 12, 30, 22, 'COM')}${room('nav', 110, 14, 24, 18, 'NAV')}
      ${room('helm', 112, 34, 30, 14, 'HELM')}${room('gun', 78, 38, 30, 20, 'GUN')}
      <rect x="42" y="12" width="34" height="46" class="mid"/><text x="45" y="20">CRYO</text><text x="45" y="54">HOLD</text></svg></div>`;
  }
  /** NPCs que se unieron en la prisión */
  passengers() {
    const f = this.g.world.flags || {}; const out: string[] = [];
    if (f.doc_joins) out.push('DR. VOSS + PATIENT 0417'); if (f.cook_joins) out.push('ODELL'); if (f.tech_joins) out.push('PIM');
    if (f.iso_joins) out.push('INMATE 0001'); if (f.rookie_joins) out.push('PVT. RUIZ'); return out;
  }
  // ================================================================ escena 4: purga, destino y salto
  togglePurge(k: string) {
    const s = this.s; if (s.phase !== 'jump' || !this.g.save.aboard && !this.g.dm) return; const cur = s.purge || [];
    const next = cur.includes(k) ? cur.filter((x) => x !== k) : cur.length >= 2 ? cur : [...cur, k];
    if (next !== cur) { this.set('purge', next); if (next.length > cur.length) this.g.net.log(`> ${this.g.sheet.name} flags ${PURGE[k]} for purge.`); }
  }
  /** NAV traza el salto: CIENCIA 14. El resultado solo decide en qué estado llegan */
  plotJump() {
    const s = this.s; if (s.phase !== 'jump' || (s.purge || []).length !== 2 || !s.jump?.dest) return;
    const r = this.roll('SCIENCE', 0, 14, `plots the jump to ${DESTS[s.jump.dest]}`);
    this.jumpNow(s.jump.dest, r.d === 20 ? 'perfect' : r.ok ? 'clean' : r.d === 1 ? 'adrift' : 'rough', r.d);
  }
  private jumpNow(dest: string, state: string, d: number) {
    const s = this.s; const purge = s.purge || [];
    this.g.net.log(`> Purging ${purge.map((k) => PURGE[k]).join(' and ') || 'nothing'}. The MLR-7 sheds mass into the dark.`);
    this.set('jump', { dest, state, d });
    this.g.net.setWorld('outcome', { dest: DESTS[dest] || dest, state, purge, hull: s.mlr.hull, max: s.mlr.max, damaged: !!s.damaged, cargo: s.cargo || [], crew: !!s.crew, passengers: this.passengers(), t: Date.now() });
    this.set('phase', 'jumping'); this.set('t', Date.now());
  }

  // ================================================================ consolas
  /** abre la consola de la estación a pantalla completa; antes le pasa los ajustes del DM */
  openConsole(st: Station) {
    const cfg = this.s.cfg; const key = `mlr7-${st}`; const jd = this.s.jump?.dest ? DESTS[this.s.jump.dest] : '';
    try {
      const cur = JSON.parse(localStorage.getItem(key) || '{}');
      if (cfg.corr) cur.fcorr = String(cfg.corr); else delete cur.fcorr;
      if (cfg.sec) cur.fsec = String(cfg.sec);
      if (st === 'nav') { if (jd || cfg.dest) cur.fdest = jd || cfg.dest; if (cfg.dist) cur.fdist = cfg.dist; if (cfg.echo) cur.fecos = cfg.echo; cur.glitch = cfg.glitch; }
      localStorage.setItem(key, JSON.stringify(cur));
    } catch { /* sin almacenamiento: la consola usa sus valores */ }
    this.closeConsole();
    const f = document.createElement('div'); f.id = 'console';
    f.innerHTML = `<div class="cbar"><button class="key back">◂ BACK TO BRIDGE (ESC)</button><span class="ctime"></span></div><iframe src="${BASE}consoles/${STATIONS.find((x) => x.id === st)!.file}.html" title="${st}"></iframe>`;
    f.dataset.st = st; f.dataset.key = `${this.s.phase}:${this.s.round}`; f.querySelector('.back')!.addEventListener('click', () => this.closeConsole());
    // ESC dentro de la consola (el iframe es del mismo sitio)
    const ifr = f.querySelector('iframe')!; ifr.addEventListener('load', () => { try { ifr.contentWindow!.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeConsole(); }); } catch { /* */ } });
    document.body.appendChild(f); this.frame = f; this.clock();
  }
  closeConsole(msg?: string) { if (!this.frame) return; this.frame.remove(); this.frame = undefined; if (msg) this.g.localLog(msg); }
  /** si la ronda se resolvió mientras alguien jugaba su consola, vuelve al puente (antes se quedaba atorado ahí) */
  private consoleWatch() {
    const f = this.frame; if (!f) return; const s = this.s; const st = f.dataset.st as Station;
    const k = `${s.phase}:${s.round}`;
    if (f.dataset.key !== k && !(s.phase === 'jump' && st === 'nav')) return this.closeConsole('> The round resolved while you were at the console. Back to the bridge.');
    const t = f.querySelector('.ctime') as HTMLElement | null;
    if (t) t.textContent = s.phase === 'chase' ? `ROUND ${s.round} · ${fmt((s.deadline || 0) - Date.now())} LEFT${s.plan?.[st] ? ' · DONE ✓' : ''}` : s.phase === 'jump' ? 'PLOT THE JUMP' : 'PRACTICE';
  }
  /** la consola avisa su resultado (parche en public/consoles: postMessage al terminar) */
  private onConsoleMessage(m: { nox?: string; title?: string; desc?: string } | null) {
    if (!m || typeof m !== 'object' || !m.nox) return;
    const st = this.frame?.dataset.st as Station | undefined; if (!st) return;
    const s = this.s;
    if (m.nox === 'jump') { if (s.phase === 'jump') { this.closeConsole(); this.plotJump(); } return; }
    if (m.nox !== 'console') return;
    if (!this.canPlan(st)) { if (s.phase === 'chase') this.closeConsole(s.plan?.[st] ? '> Already sent this round.' : '> Too late for this round.'); return; }   // fuera de la planeación: solo práctica
    const t = (m.title || '').toUpperCase(), d = m.desc || ''; const mods = { ...s.mods };
    if (st === 'eng') {
      const r = d.match(/SHIELDS \+(\d+) · ENGINES \+(\d+) · WEAPONS \+(\d+)/); if (r) { mods.S = +r[1]; mods.E = +r[2]; mods.W = +r[3]; }
      this.set('mods', mods); this.recharge(mods.S); this.plan('eng', { text: r ? `S+${mods.S} E+${mods.E} W+${mods.W}` : t });
    } else if (st === 'comms') {
      const v = t.startsWith('CRITICAL') ? 4 : t.includes('LOCKED') ? 2 : 0;
      if (t.includes('JAM')) mods.jam = v; else mods.scan = v; this.set('mods', mods);
      this.plan('comms', { text: v ? `${t.includes('JAM') ? 'JAM −' : 'SCAN +'}${v}` : 'NO EFFECT' });
    } else if (st === 'helm') {
      if (!s.route) return;
      const v = t.startsWith('FLAWLESS') ? 4 : t.startsWith('CLEAN') ? 2 : 0; const ok = v > 0;
      mods.def = !ok ? 0 : s.route === 'debris' ? 4 : v; this.set('mods', mods);
      this.plan('helm', { text: `${ROUTES[s.route].name} · DEF +${mods.def}`, ok });
    } else if (st === 'gun') {
      const mod = t.startsWith('CRITICAL') ? 4 : t.startsWith('DIRECT') ? 2 : t.startsWith('MISS') ? -2 : 0;
      this.aimGun(mod, t.startsWith('CRITICAL'));
    } else if (st === 'nav') this.chargeRoll();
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
    const cryo = () => { if (this.fx.className !== 'cryo') sfx('cryo'); this.fx.className = 'cryo'; this.fx.innerHTML = glitch ? '<b>CRYOSLEEP ENGAGED</b><small>ELAPSED TIME: ERR</small>' : `<b>JUMP COMPLETE</b><small>ARRIVAL: ${esc((DESTS[s.jump?.dest || ''] || s.cfg.dest || 'DESTINATION').toUpperCase())}</small>`;
      // el DM puede salir de la pantalla de criosueño para reiniciar o seguir probando
      if (this.g.dm) this.fx.innerHTML += '<div class="dmwake"><button class="key wake">HIDE (DM)</button><button class="key rs">RESET SHIP</button></div>'; };
    if (s.phase === 'cryo' || since > 6000) { cryo(); return; }
    this.fx.className = 'warp'; this.fx.innerHTML = '<b>JUMP DRIVE ENGAGED</b>'; sfx('warp');
    if (glitch) setTimeout(() => { if (this.fx.className === 'warp') { this.fx.className = 'warp tear'; this.fx.innerHTML = '<b>● NAV FAULT</b>'; sfx('glitch'); } }, Math.max(0, 1900 - since));
    setTimeout(() => { cryo(); if (this.g.dm) this.set('phase', 'cryo'); }, Math.max(0, 5600 - since));
  }
}

function mk(id: string, parent: HTMLElement) { const el = document.createElement('div'); el.id = id; el.className = 'hidden'; parent.appendChild(el); return el; }

/** los escudos son una reserva: absorben el daño hasta agotarse y el resto va al casco (decisión del DM, 30 nov) */
export function absorb(dmg: number, shields: number, hull: number) { const a = Math.min(shields, dmg); return { sh: shields - a, hull: Math.max(0, hull - (dmg - a)) }; }
