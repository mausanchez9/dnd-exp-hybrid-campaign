// Modo libre · la MLR-7 como hogar: estaciones de la cubierta inferior, crafteo, desarme, simulador y tablero de encargos.
// Estado del grupo en world.free: { power, known, jobs, tasks, sim, upgrades }.
import type { Game } from './game';
import { ITEMS, mkItem, type ItemInst } from './data';
import { findItem, removeItem, autoPlace, packSize, activeWeapon, CONT_W, CONT_H } from './inventory';
import * as UI from './panels';
import { sfx } from './sfx';

export const MATS = ['scrap', 'circuit', 'chems', 'filament', 'cloth'] as const;
export type Station = 'print' | 'med' | 'armor';
export interface Recipe { id: string; name: string; station: Station; mats: Record<string, number>; min: number; dc: number; known?: boolean;
  out?: string; ammo?: boolean; mod?: string; modOn?: 'weapon' | 'armor'; desc: string }
export const RECIPES: Recipe[] = [
  { id: 'ammo', name: 'AMMUNITION', station: 'print', mats: { scrap: 1, chems: 1 }, min: 2, dc: 10, known: true, ammo: true, desc: '10 rounds for the gun in your hands (9mm if none).' },
  { id: 'medkit', name: 'FIELD MEDKIT', station: 'med', mats: { chems: 2, cloth: 1 }, min: 3, dc: 11, known: true, out: 'medkit', desc: 'Heals 2d4+2 and stops bleeding.' },
  { id: 'thermwrap', name: 'THERMAL WRAP', station: 'med', mats: { cloth: 2, chems: 1 }, min: 2, dc: 10, known: true, out: 'thermwrap', desc: 'Warms you up outside.' },
  { id: 'lockpick', name: 'LOCKPICK', station: 'print', mats: { scrap: 1, filament: 1 }, min: 1, dc: 10, known: true, out: 'lockpick', desc: '+2 to mechanical locks.' },
  { id: 'plate', name: 'ARMOR PLATE', station: 'armor', mats: { scrap: 3 }, min: 5, dc: 11, known: true, mod: 'plate', modOn: 'armor', desc: '+1 DR on the armor you wear.' },
  { id: 'hackkit', name: 'HACKING KIT', station: 'print', mats: { circuit: 2, filament: 1 }, min: 4, dc: 12, out: 'bypass', desc: '+2 to force electronic locks.' },
  { id: 'nailgun', name: 'NAIL GUN', station: 'print', mats: { scrap: 2, circuit: 1, filament: 2 }, min: 10, dc: 13, out: 'nailgun', desc: 'Cheap ranged weapon. Loads nail strips.' },
  { id: 'emp', name: 'EMP GRENADE', station: 'print', mats: { circuit: 2, chems: 1 }, min: 6, dc: 13, out: 'emp', desc: 'Hits drones and machines hard.' },
  { id: 'stim', name: 'STIMULANT', station: 'med', mats: { chems: 3 }, min: 5, dc: 12, out: 'adrenal', desc: 'Heals 1d6 and gives AP.' },
  { id: 'liner', name: 'THERMAL LINER', station: 'armor', mats: { cloth: 2, circuit: 1 }, min: 8, dc: 12, mod: 'liner', modOn: 'armor', desc: '+50% time out in the cold.' },
  { id: 'o2tank', name: 'O2 TANK', station: 'armor', mats: { scrap: 2, circuit: 1 }, min: 8, dc: 12, mod: 'o2tank', modOn: 'armor', desc: 'More air outside.' },
  { id: 'pockets', name: 'CARGO POCKETS', station: 'armor', mats: { cloth: 2 }, min: 4, dc: 10, mod: 'pockets', modOn: 'armor', desc: '+5 kg carry.' },
  { id: 'sight', name: 'WEAPON SIGHT', station: 'armor', mats: { scrap: 1, circuit: 1 }, min: 6, dc: 12, mod: 'sight', modOn: 'weapon', desc: '+1 to hit with the weapon in your hands.' },
  { id: 'extmag', name: 'EXTENDED MAG', station: 'armor', mats: { scrap: 2 }, min: 6, dc: 12, mod: 'extmag', modOn: 'weapon', desc: '+50% magazine.' },
  { id: 'silencer', name: 'SUPPRESSOR', station: 'armor', mats: { scrap: 1, filament: 1 }, min: 6, dc: 12, mod: 'silencer', modOn: 'weapon', desc: 'Your shots do not alert other drones.' },
];
export const MOD_NAME: Record<string, string> = { plate: 'PLATE', liner: 'LINER', o2tank: 'O2 TANK', pockets: 'POCKETS', sight: 'SIGHT', extmag: 'EXT. MAG', silencer: 'SUPPRESSOR' };
const ST_NAME: Record<string, string> = { print: '3D PRINTER', med: 'MEDBAY', armor: 'ARMOR BENCH', repair: 'REPAIR TABLE', sim: 'SIMULATOR', board: 'TASK BOARD', bunk: 'BUNKS' };

export interface Task { id: string; src: 'ship' | 'tec'; title: string; text: string; reward: string; bp?: string; needs?: 'surface' | 'tec' }
export const TASKS: Task[] = [
  { id: 'power', src: 'ship', title: 'RESTORE POWER', text: 'Find a power cell in the landing zone outside (bridge deck → airlock) and install it at this board.', reward: 'Workstations online' },
  { id: 'print', src: 'ship', title: 'FIRST PRINT', text: 'Make ammunition at the 3D printer.', reward: 'Blueprint: WEAPON SIGHT', bp: 'sight' },
  { id: 'sim', src: 'ship', title: 'CALIBRATE THE SIMULATOR', text: 'Win a fight in the simulator.', reward: 'Blueprint: EMP GRENADE', bp: 'emp' },
  { id: 'walk', src: 'ship', title: 'CHECK THE OUTER ANTENNA', text: 'Walk out to the antenna and back before your air runs out.', reward: 'Blueprint: THERMAL LINER', bp: 'liner', needs: 'surface' },
  { id: 'antenna', src: 'ship', title: 'REPAIR THE SHIP ANTENNA', text: '3 ELECTRONICS at the repair table.', reward: 'COMMS +1 in chases' },
  { id: 'hull', src: 'ship', title: 'PATCH THE HULL', text: 'Repair the hull at the repair table, if the chase damaged it.', reward: 'Hull at 100%' },
  { id: 'tec_store', src: 'tec', title: 'INVENTORY SHIFT', text: 'Open the dormitory storeroom.', reward: '20 SCRIP', needs: 'tec' },
  { id: 'tec_audit', src: 'tec', title: 'AUDIT', text: "Get into the foreman's terminal.", reward: '30 SCRIP', needs: 'tec' },
  { id: 'tec_pest', src: 'tec', title: 'PEST CONTROL', text: 'Destroy and dismantle a drone.', reward: '40 SCRIP', needs: 'tec' },
  { id: 'scope', src: 'tec', title: 'FIX THE TELESCOPE', text: 'Bring parts to the observatory.', reward: 'Star charts', needs: 'tec' },
  { id: 'tec_double', src: 'tec', title: 'DOUBLE SHIFT', text: 'Two levers in the mine, pulled together.', reward: 'Deep mine access', needs: 'tec' },
  { id: 'tec_depot', src: 'tec', title: 'CLEAR THE EXPLOSIVES DEPOT', text: 'Something big lives in there.', reward: '100 SCRIP + hull armor', needs: 'tec' },
];
const SIMS: Record<string, { name: string; foes: [string, number, number][] }> = {
  guards: { name: 'TWO GUARDS', foes: [['holo_guard', 6.4, 1.6], ['holo_guard', 7.2, -0.8]] },
  drone: { name: 'DRONE + GUARD', foes: [['holo_drone', 6.8, 1.2], ['holo_guard', 7.2, -1.0]] },
  sgt: { name: 'THE SERGEANT', foes: [['holo_brann', 7.0, 0.4]] },
};

/** velocidad del reloj de fabricación (las pruebas lo aceleran con localStorage 'nox-craft-speed') */
const speed = () => { try { return Math.max(1, +(localStorage.getItem('nox-craft-speed') || 1)); } catch { return 1; } };
const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const matName = (m: string) => ITEMS[m].name.split(' ')[0];

export class Home {
  private simSnap: { hp: number; bleed: number; zones: Record<string, unknown>; dead: boolean } | null = null;
  private simEnding = false;
  constructor(private g: Game) { setInterval(() => this.tick(), 500); }
  get f() { return this.g.world.free || {}; }
  simActive() { return !!this.simSnap || (!!this.f.sim?.active && this.g.board?.data.id === 'mlr7d'); }
  task(id: string) { return TASKS.find((t) => t.id === id); }
  recipe(id: string) { return RECIPES.find((r) => r.id === id); }
  known(id: string) { return !!RECIPES.find((r) => r.id === id)?.known || !!this.f.known?.[id]; }
  powered() { return !!this.f.power; }
  done(t: string) { return !!this.f.tasks?.[t]; }

  // ---------------------------------------------------------------- materiales en el inventario personal
  /** en la nave, las estaciones también usan los materiales del almacén (no hace falta cargarlos en los bolsillos) */
  private stored(id: string): ItemInst[] {
    if (!(MATS as readonly string[]).includes(id) || !this.g.board?.data.id.startsWith('mlr7')) return [];
    return ((this.g.world.containers?.ship_storage?.items || []) as ItemInst[]).filter((i) => i.id === id);
  }
  count(id: string) { const inv = this.g.save.inv; return [...inv.pockets, ...inv.pack, ...this.stored(id)].filter((i) => i.id === id).reduce((s, i) => s + (i.qty ?? 1), 0); }
  take(id: string, n: number) {
    const inv = this.g.save.inv;
    for (const it of [...inv.pockets, ...inv.pack].filter((i) => i.id === id)) {
      if (n <= 0) break; const q = it.qty ?? 1; const t = Math.min(q, n); n -= t;
      if (q - t <= 0) removeItem(inv, it.uid); else it.qty = q - t;
    }
    if (n > 0 && this.stored(id).length) {
      const want = n;
      this.g.net.transact('containers/ship_storage', (cur) => {
        if (!cur) return undefined; let left = want; const items: ItemInst[] = [];
        for (const it of (cur.items || []) as ItemInst[]) {
          if (left > 0 && it.id === id) { const q = it.qty ?? 1; const t = Math.min(q, left); left -= t; if (q - t > 0) items.push({ ...it, qty: q - t }); }
          else items.push(it);
        }
        return { ...cur, items, opened: true };
      });
    }
  }
  /** mete un objeto en el inventario; si no cabe, va al almacén de la nave */
  give(it: ItemInst) {
    const inv = this.g.save.inv; const d = ITEMS[it.id];
    if (d.stack) for (const o of [...inv.pockets, ...inv.pack]) if (o.id === it.id && (o.qty ?? 0) < d.stack) {
      const t = Math.min(d.stack - (o.qty ?? 0), it.qty ?? 1); o.qty = (o.qty ?? 0) + t; it.qty = (it.qty ?? 1) - t; if (!it.qty) return 'you';
    }
    if (autoPlace(inv.pockets, 4, 2, it) || (packSize(inv)[0] > 0 && autoPlace(inv.pack, ...packSize(inv), it))) return 'you';
    this.g.net.transact('containers/ship_storage', (cur) => { const items: ItemInst[] = (cur?.items || []).slice(); if (!autoPlace(items, CONT_W, CONT_H, it)) return undefined; return { items, opened: true }; });
    return 'storage';
  }
  giveMat(id: string, n: number) { while (n > 0) { const st = ITEMS[id].stack || 1; const q = Math.min(st, n); n -= q; this.give(mkItem(id, { qty: q })); } }
  helpers() {
    const me = this.g.hexOf(this.g.myId()); if (!me) return 0;
    return Object.values(this.g.players).filter((p) => {
      if (p.dm || p.uid === this.g.net.uid || p.map !== this.g.board?.data.id || p.dead) return false;
      const h = this.g.board!.map.get(p.q, p.r); return !!h && Math.hypot(h.wx - me.wx, h.wy - me.wy) < 3.2; }).length;
  }

  // ---------------------------------------------------------------- terminales
  station(id: string) {
    const g = this.g; if (!g.free()) return g.localLog('> The lower deck is dark. (Free mode only)');
    if (id === 'board') return this.board();
    if (id === 'bunk') return this.bunk();
    if (id === 'med' && g.rescue.carrying) return UI.confirm(g, 'MEDBAY', `Put ${g.rescue.bodies[g.rescue.carrying]?.name || 'them'} in the pod and try to revive?\n(a MEDKIT guarantees it; if not, MEDICINE 12)`, () => g.rescue.revive());
    if (!this.powered()) { sfx('locked'); return g.localLog(`> ${ST_NAME[id]}: NO POWER. Check the TASK BOARD.`); }
    if (id === 'repair') return this.repair();
    if (id === 'sim') return this.simPanel();
    return this.craftPanel(id as Station);
  }

  // ---------------------------------------------------------------- crafteo
  craftPanel(st: Station) {

    UI.panel(ST_NAME[st], 420, 250, '', (el) => {
      const job = this.f.jobs?.[st]; const now = Date.now();
      const jobRow = job ? (now >= job.done
        ? `<p>READY: <b>${UI.esc(RECIPES.find((r) => r.id === job.rid)!.name)}</b> (made by ${UI.esc(job.name)}) <button class="key col">COLLECT</button></p>`
        : `<p>WORKING: <b>${UI.esc(RECIPES.find((r) => r.id === job.rid)!.name)}</b> · ${fmt(job.done - now)} left · by ${UI.esc(job.name)}</p>`) : '<p class="dim">Idle. Pick a recipe.</p>';
      const help = this.helpers();
      const rows = RECIPES.filter((r) => r.station === st).map((r) => {
        if (!this.known(r.id)) return `<div class="rc dim"><b>??? </b><small>Find a BLUEPRINT to learn this recipe.</small></div>`;
        const mats = Object.entries(r.mats).map(([m, n]) => `<span class="${this.count(m) >= n ? '' : 'miss'}">${n} ${matName(m)}</span>`).join(' · ');
        const ok = Object.entries(r.mats).every(([m, n]) => this.count(m) >= n) && !job;
        return `<div class="rc"><div><b>${r.name}</b> <small class="dim">${r.min} min · DC ${r.dc}</small><br><small>${UI.esc(r.desc)}</small><br><small>${mats}</small></div><button class="key mk" data-r="${r.id}"${ok ? '' : ' disabled'}>MAKE</button></div>`;
      }).join('');
      el.querySelector('.scr')!.innerHTML = `${jobRow}${help ? `<p class="dim">+${2} from a helper at the station.</p>` : ''}<div class="rcl">${rows}</div>`;
      el.querySelector('.col')?.addEventListener('click', () => this.collect(st));
      el.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => this.craft(RECIPES.find((r) => r.id === (b as HTMLElement).dataset.r)!)));
    });
  }
  craft(r: Recipe) {
    const g = this.g; if (this.f.jobs?.[r.station]) return g.localLog('> The station is busy.');
    if (!Object.entries(r.mats).every(([m, n]) => this.count(m) >= n)) return g.localLog('> Not enough materials.');
    let target: ItemInst | null = null;
    if (r.mod) {
      target = r.modOn === 'armor' ? g.save.inv.slots.armor || null : activeWeapon(g.save.inv);
      if (!target) return g.localLog(`> Wear the ${r.modOn === 'armor' ? 'armor' : 'weapon'} you want to upgrade.`);
      if (target.mods?.includes(r.mod)) return g.localLog(`> It already has a ${MOD_NAME[r.mod]}.`);
      if (r.modOn === 'weapon' && ITEMS[target.id].weapon?.skill !== 'FIREARMS') return g.localLog('> That only fits a firearm.');
    }
    const help = this.helpers() ? 2 : 0;
    const ok = g.skillRoll(r.station === 'med' ? 'MEDICINE' : 'ENGINEERING', r.dc, `starts ${r.name}`, false, help); const crit = g.lastRoll === 20;
    if (!ok) {
      for (const [m, n] of Object.entries(r.mats)) this.take(m, Math.ceil(n / 2));
      g.persist(); g.inv.refresh(); sfx('locked'); g.journal(`failed to make ${r.name} (half the materials lost)`);
      g.localLog('> It goes wrong. Half the materials are ruined.'); UI.refreshOpen(g); return;
    }
    for (const [m, n] of Object.entries(r.mats)) this.take(m, n);
    g.persist(); g.inv.refresh(); sfx('open');
    g.net.setWorld(`free/jobs/${r.station}`, { by: g.net.uid, name: g.sheet.name, rid: r.id, done: Date.now() + (r.min * 60000) / speed(), crit, target: target?.uid || null });
    g.journal(`started ${r.name} at the ${ST_NAME[r.station]}`);
    if (r.id === 'ammo') this.complete('print');
    UI.refreshOpen(g);
  }
  async collect(st: Station) {
    const g = this.g; const job = this.f.jobs?.[st]; if (!job || Date.now() < job.done) return;
    const r = RECIPES.find((x) => x.id === job.rid)!;
    if (r.mod && job.by !== g.net.uid) return g.localLog(`> Only ${job.name} can fit this ${r.name}.`);
    let got: any = null; const ok = await g.net.transact(`free/jobs/${st}`, (cur) => { if (!cur || cur.rid !== job.rid || cur.done !== job.done) return undefined; got = cur; return null; });
    if (!ok || !got) return;
    if (r.mod) {
      const it = findItem(g.save.inv, (i) => i.uid === got.target);
      if (!it) { g.localLog('> The item you were upgrading is gone. The part goes to storage as scrap.'); this.giveMat('scrap', 1); }
      else { it.mods = [...(it.mods || []), r.mod]; g.localLog(`> ${ITEMS[it.id].name}: ${MOD_NAME[r.mod]} installed${got.crit ? '. Flawless work.' : '.'}`); }
    } else {
      let it: ItemInst;
      if (r.ammo) { const w = activeWeapon(g.save.inv); const am = (w && ITEMS[w.id].weapon?.ammo) || 'ammo9'; it = mkItem(am, { qty: got.crit ? 20 : 10 }); }
      else { it = mkItem(r.out!); if (got.crit && it.uses) it.uses += 1; }
      const where = this.give(it); g.localLog(`> ${ITEMS[it.id].name}${it.qty ? ' x' + it.qty : ''} ${where === 'you' ? 'in your pockets' : 'sent to SHIP STORAGE (no room on you)'}${got.crit ? ' · flawless batch' : ''}.`);
    }
    g.net.log(`> ${g.sheet.name} collects ${r.name}.`); g.journal(`made ${r.name}`); sfx('pickup');
    g.persist(); g.updateHud(); g.inv.refresh(); UI.refreshOpen(g);
  }

  // ---------------------------------------------------------------- mesa de reparación: desarmar y la nave
  yieldOf(it: ItemInst): Record<string, number> | null {
    const d = ITEMS[it.id]; if (!d || (MATS as readonly string[]).includes(it.id) || d.type === 'key' || ['scrip', 'blueprint', 'powercell'].includes(it.id)) return null;
    if (d.weapon) return d.weapon.skill === 'FIREARMS' ? { scrap: 2, circuit: 1 } : { scrap: 2 };
    if (d.type === 'armor') return { scrap: 2, cloth: 1 }; if (d.type === 'bag') return { cloth: 2 };
    if (d.type === 'med') return { chems: 1 }; if (d.type === 'grenade') return { chems: 1, scrap: 1 };
    if (d.type === 'tool') return { scrap: 1, circuit: 1 }; if (d.type === 'ammo') return { scrap: 1 };
    return { scrap: 1 };
  }
  repair() {
    const g = this.g;
    UI.panel('REPAIR TABLE', 420, 250, '', (el) => {
      const inv = g.save.inv; const list = [...inv.pockets, ...inv.pack].filter((i) => this.yieldOf(i));
      const out = g.world.outcome; const dmg = out && out.hull < out.max;
      const rows = list.map((i) => `<div class="rc"><div><b>${ITEMS[i.id].name}</b>${i.qty ? ` x${i.qty}` : ''}<br><small>→ ${Object.entries(this.yieldOf(i)!).map(([m, n]) => `${n} ${matName(m)}`).join(' · ')}</small></div><button class="key ds" data-u="${i.uid}">SCRAP</button></div>`).join('');
      el.querySelector('.scr')!.innerHTML = `<h4>SHIP</h4>
        <p>HULL ${out ? `${out.hull}/${out.max}` : '—'} ${dmg ? '<button class="key hl">PATCH (2 SCRAP, 1 ELECTRONICS · ENG 12)</button>' : '<small class="dim">no damage</small>'}</p>
        <p>ANTENNA ${this.done('antenna') ? '<b>REPAIRED</b>' : `<button class="key an"${this.count('circuit') >= 3 ? '' : ' disabled'}>REPAIR (3 ELECTRONICS)</button>`}</p>
        <h4>DISMANTLE <small class="dim">(what you carry; the item is destroyed)</small></h4><div class="rcl">${rows || '<p class="dim">Nothing to scrap in your pockets or pack.</p>'}</div>`;
      el.querySelector('.hl')?.addEventListener('click', () => this.patchHull());
      el.querySelector('.an')?.addEventListener('click', () => { if (this.count('circuit') < 3) return; this.take('circuit', 3); g.persist(); g.inv.refresh(); g.net.setWorld('free/upgrades/comms', 1); this.complete('antenna'); UI.refreshOpen(g); });
      el.querySelectorAll('[data-u]').forEach((b) => b.addEventListener('click', () => this.dismantle((b as HTMLElement).dataset.u!)));
    });
  }
  dismantle(uid: string) {
    const g = this.g; const it = findItem(g.save.inv, (i) => i.uid === uid); if (!it) return; const y = this.yieldOf(it); if (!y) return;
    removeItem(g.save.inv, uid); for (const [m, n] of Object.entries(y)) this.giveMat(m, n);
    g.localLog(`> ${ITEMS[it.id].name} → ${Object.entries(y).map(([m, n]) => `${n} ${matName(m)}`).join(', ')}.`); g.journal(`scrapped ${ITEMS[it.id].name}`); sfx('pickup');
    g.persist(); g.updateHud(); g.inv.refresh(); UI.refreshOpen(g);
  }
  patchHull() {
    const g = this.g; const out = g.world.outcome; if (!out || out.hull >= out.max) return;
    if (this.count('scrap') < 2 || this.count('circuit') < 1) return g.localLog('> You need 2 SCRAP and 1 ELECTRONICS.');
    this.take('scrap', 2); this.take('circuit', 1); g.persist(); g.inv.refresh();
    if (g.skillRoll('ENGINEERING', 12, 'patches the hull', false, this.helpers() ? 2 : 0)) {
      const hull = Math.min(out.max, out.hull + 5); g.net.setWorld('outcome/hull', hull); g.journal(`patched the hull (${hull}/${out.max})`);
      if (hull >= out.max) { g.net.setWorld('outcome/damaged', false); this.complete('hull'); }
    } else g.localLog('> The patch does not hold. Materials wasted.');
    UI.refreshOpen(g);
  }

  // ---------------------------------------------------------------- literas
  bunk() {
    const g = this.g; const b = g.save.body; const now = Date.now(); const next = (g.save.restAt || 0) + 30 * 60000 / speed();
    if (b.hp >= b.maxhp && !b.bleed) return g.localLog('> You lie down for a moment. You feel fine.');
    if (now < next) return g.localLog(`> Too wired to sleep. Try again in ${fmt(next - now)}.`);
    b.hp = b.maxhp; b.bleed = 0; g.save.restAt = now; g.persist(); g.updateHud(); g.net.log(`> ${g.sheet.name} sleeps it off in a bunk (full health).`); sfx('heal');
  }

  // ---------------------------------------------------------------- tablero de encargos
  available(t: Task) {
    if (this.done(t.id)) return false; if (t.needs === 'tec' && !this.f.tec) return false;
    if (t.id === 'hull' && !(this.g.world.outcome && this.g.world.outcome.hull < this.g.world.outcome.max)) return false;
    const first = TASKS.slice(0, 4);
    const i = first.findIndex((x) => x.id === t.id); if (i >= 0) return first.slice(0, i).every((x) => this.done(x.id));
    return t.src === 'tec' || first.every((x) => this.done(x.id));
  }
  board() {

    UI.panel('TASK BOARD', 430, 260, '', (el) => {
      const row = (t: Task) => {
        const d = this.f.tasks?.[t.id]; const av = this.available(t);
        const st = d ? `<b class="ok">DONE · ${UI.esc(d.name)}</b>` : av ? '<b>OPEN</b>' : t.needs === 'tec' ? '<small class="dim">TEC terminal</small>' : '<small class="dim">locked</small>';
        const extra = t.id === 'power' && !d && av ? (this.count('powercell') ? ' <button class="key pw">INSTALL CELL</button>' : '') : '';
        return `<div class="rc${d ? ' dim' : ''}"><div><b>${t.title}</b> ${st}${extra}<br><small>${UI.esc(t.text)}</small><br><small class="dim">REWARD: ${UI.esc(t.reward)}</small></div></div>`;
      };
      el.querySelector('.scr')!.innerHTML = `<h4>MLR-7 · MAINTENANCE QUEUE</h4><div class="rcl">${TASKS.filter((t) => t.src === 'ship').map(row).join('')}</div>
        <h4>TEC · WORK ORDERS ${this.f.tec ? '' : '<small class="dim">(register at the TEC terminal in Shackleton Row)</small>'}</h4><div class="rcl">${TASKS.filter((t) => t.src === 'tec').map(row).join('')}</div>`;
      el.querySelector('.pw')?.addEventListener('click', () => this.installPower());
    });
  }
  installPower() {
    const g = this.g; const it = findItem(g.save.inv, (i) => i.id === 'powercell'); if (!it) return;
    removeItem(g.save.inv, it.uid); g.persist(); g.inv.refresh(); g.net.setWorld('free/power', true); sfx('launch');
    g.net.log('> The lower deck hums awake. Printer, medbay, benches and simulator: ONLINE.'); this.complete('power'); UI.refreshOpen(g);
  }
  /** completa un encargo una sola vez (transacción) y entrega el premio a quien lo hizo */
  async complete(id: string) {
    const g = this.g; const t = TASKS.find((x) => x.id === id)!; if (!g.free() || this.done(id)) return;
    const ok = await g.net.transact(`free/tasks/${id}`, (cur) => (cur ? undefined : { name: g.sheet.name, uid: g.net.uid, t: Date.now() }));
    if (!ok) return;
    if (t.bp) { const where = this.give(mkItem('blueprint', { bp: t.bp })); g.localLog(`> BLUEPRINT (${RECIPES.find((r) => r.id === t.bp)!.name}) ${where === 'you' ? 'added to your pockets' : 'sent to SHIP STORAGE'}. Use it to learn it.`); g.persist(); g.inv.refresh(); }
    if (t.src === 'tec') g.erebus.payScrip(id);
    g.net.log(`> TASK COMPLETE: ${t.title} (${g.sheet.name}).`); g.journal(`completed task: ${t.title}`);
    UI.banner('TASK COMPLETE', `${t.title} · ${t.reward}`, 'cyan', 4000); sfx('beep');
  }
  /** usar un plano: toda la tripulación aprende la receta */
  learn(it: ItemInst) {
    const g = this.g; const r = RECIPES.find((x) => x.id === it.bp); if (!r) return;
    removeItem(g.save.inv, it.uid); g.persist(); g.inv.refresh();
    if (this.known(r.id)) return g.localLog(`> The crew already knows ${r.name}.`);
    g.net.setWorld(`free/known/${r.id}`, true); g.net.log(`> ${g.sheet.name} studies a blueprint: the crew can now make ${r.name} at the ${ST_NAME[r.station]}.`); g.journal(`learned ${r.name}`);
  }

  // ---------------------------------------------------------------- simulador
  simPanel() {
    const sim = this.f.sim;
    UI.panel('SIMULATOR', 330, 170, '', (el) => {
      el.querySelector('.scr')!.innerHTML = sim?.active ? '<p>A simulation is running. Win it or go down trying.</p>'
        : `<p>Fight holograms. Damage is not real: when it ends, everyone is restored.</p>${Object.entries(SIMS).map(([k, s]) => `<div class="row"><button class="key sm" data-s="${k}">${s.name}</button></div>`).join('')}`;
      el.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => { UI.closeAll(); this.startSim((b as HTMLElement).dataset.s!); }));
    });
  }
  async startSim(k: string) {
    const g = this.g; const b = g.board!; if (b.data.id !== 'mlr7d' || g.combat()) return;
    const ok = await g.net.transact('free/sim', (cur) => (cur?.active ? undefined : { active: true, at: Date.now(), by: g.sheet.name, kind: k }));
    if (!ok) return;
    const occ = g.occupied(); let i = 0;
    for (const [kind, x, y] of SIMS[k].foes) {
      i++; let h = b.map.nearestWorld(x, y); if (occ.has(`${h.q},${h.r}`)) h = b.map.hexes.filter((q) => !q.solid && !occ.has(`${q.q},${q.r}`)).sort((p, q) => Math.hypot(p.wx - x, p.wy - y) - Math.hypot(q.wx - x, q.wy - y))[0];
      const d = (await import('./data')).ENEMIES[kind];
      g.net.setWorld(`enemies/holo${i}`, { id: `holo${i}`, kind, map: 'mlr7d', q: h.q, r: h.r, dir: 4, hp: d.hp, maxhp: d.hp, zones: {}, bleed: 0, dead: false, ammo: d.weapon.mag });
    }
    g.net.log(`> SIMULATOR: ${SIMS[k].name}. The deck flickers and fills with ghosts.`); g.journal(`started a simulation (${SIMS[k].name})`); sfx('zap');
    setTimeout(() => g.startCombat('SIMULATION START'), 400);
  }
  tick() {
    const g = this.g; if (!g.board || g.loading || !g.free()) return;
    const sim = this.f.sim; const here = g.board.data.id === 'mlr7d';
    // al empezar: cada recluso en la cubierta guarda su estado para restaurarlo al final
    if (sim?.active && here && !this.simSnap && !g.dm) { const b = g.save.body; this.simSnap = { hp: b.hp, bleed: b.bleed, zones: JSON.parse(JSON.stringify(b.zones || {})), dead: !!b.dead }; }
    // fin: el combate del simulador terminó (alguien lo cierra una sola vez)
    if (sim?.active && here && !g.combatIn('mlr7d') && Date.now() - sim.at > 3000 && !this.simEnding) {
      this.simEnding = true;
      const holos = Object.values(g.world.enemies || {}).filter((e) => e.id.startsWith('holo'));
      const won = holos.length > 0 && holos.every((e) => e.dead);
      g.net.transact('free/sim', (cur) => (cur?.active ? { active: false, at: cur.at, won, ended: Date.now() } : undefined)).then((ok) => {
        this.simEnding = false; if (!ok) return;
        for (const e of holos) g.net.setWorld(`enemies/${e.id}`, null);
        g.net.log(won ? '> SIMULATION COMPLETE. The holograms fizzle out.' : '> SIMULATION OVER. Everyone wakes up on the deck floor.');
        if (won) this.complete('sim');
      });
    }
    // restaurar a quien participó
    if (this.simSnap && !sim?.active) {
      const b = g.save.body; Object.assign(b, { hp: this.simSnap.hp, bleed: this.simSnap.bleed, zones: this.simSnap.zones, dead: this.simSnap.dead }); this.simSnap = null;
      g.board.actors.get(g.myId())?.setDead(b.dead, true); g.persist(); g.updateHud(); g.localLog('> The simulation ends. Your wounds were never real.');
    }
    if (UI.isOpen('3D PRINTER') || UI.isOpen('MEDBAY') || UI.isOpen('ARMOR BENCH')) UI.refreshOpen(g);
  }
}
