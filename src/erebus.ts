// Modo libre · la superficie de Erebus: frío y oxígeno, patrullas de drones sin DM, cerraduras, terminal y máquina de la TEC, terminales con lore.
import type { Game } from './game';
import { ITEMS, ENEMIES, mkItem } from './data';
import { findItem, activeWeapon } from './inventory';
import { hexDist } from './hex';
import * as UI from './panels';
import { sfx } from './sfx';
import { LORE } from './lore';

/** mapas con clima: 'out' a la intemperie, 'shelter' techado sin calefacción, 'heated' con calefacción; la nave siempre recarga */
type Cold = 'out' | 'shelter' | 'heated' | 'ship';
const VEND: Record<string, { price: number; stock: number; extra?: Record<string, unknown> }> = {
  scrap: { price: 2, stock: 6 }, circuit: { price: 3, stock: 6 }, chems: { price: 2, stock: 6 }, filament: { price: 2, stock: 6 }, cloth: { price: 2, stock: 6 },
  medkit: { price: 12, stock: 2 }, nails: { price: 4, stock: 4 }, o2: { price: 8, stock: 2 }, thermwrap: { price: 5, stock: 3 },
  'blueprint:hackkit': { price: 25, stock: 1 }, 'blueprint:stim': { price: 25, stock: 1 },
};
/** planetas del sistema Endurance, de afuera hacia adentro (a = ángulo en el dibujo) */
const PLANETS = [
  { id: 'erebus', name: 'EREBUS', short: 'EREBUS', c: '#cfe3ea', r: 3, a: 2.2, info: 'Ice dwarf, eternal night. TEC concession: Shackleton Row. Orbital: Mercy Station.' },
  { id: 'tsiolkovsky', name: 'TEC-TSIOLKOVSKY c', short: 'TSIOLK.', c: '#c98a4a', r: 6, a: 4.1, info: 'Gas giant, violent storms. TEC refinery in orbit. Two moons: James Caird (faint signal) and Dudley Docker (ice, structures).' },
  { id: 'celeste', name: 'MARY CELESTE', short: 'CELESTE', c: '#8a8a8a', r: 2, a: 0.6, belt: true, info: 'Asteroid belt. Hundreds of hulls drifting in it. Drone traffic.' },
  { id: 'thalassa', name: 'THALASSA', short: 'THALASSA', c: '#3a6aa8', r: 4, a: 5.4, info: 'Methane ocean world. Large floating structures. Unknown biosignatures.' },
  { id: 'resolution', name: 'RESOLUTION', short: 'RESOL.', c: '#6aa86a', r: 4, a: 1.2, info: 'Half-terraformed. Domed cities, breathable valleys. Faint radio chatter.' },
  { id: 'vulcan', name: 'VULCAN', short: 'VULCAN', c: '#d8452a', r: 3, a: 3.3, info: 'Lava world hugging the star. Massive industrial heat signatures. Do not approach.' },
];
const SCRIP: Record<string, number> = { tec_store: 20, tec_audit: 30, tec_pest: 40, tec_depot: 100 };

export class Erebus {
  private coldT = 0; private lastRound = 0; private catSearched = false; private warned = 0; antennaSeen = false;
  constructor(private g: Game) { setInterval(() => this.tick(), 1000); setInterval(() => this.patrol(), 2500); }
  get f() { return this.g.world.free || {}; }
  climate(): Cold { const b = this.g.board; if (!b) return 'ship'; if (b.data.id.startsWith('mlr7')) return 'ship'; return ((b.data as any).cold as Cold) || 'ship'; }

  // ---------------------------------------------------------------- frío y oxígeno
  /** segundos de aire/calor que da el traje: sin traje dura poco, el forro y el tanque lo alargan */
  drain() {
    const ar = this.g.save.inv.slots.armor; const suit = ar?.id === 'suit'; let secs = suit ? 300 : 150;
    if (ar?.mods?.includes('liner')) secs *= 1.5; if (ar?.mods?.includes('o2tank')) secs *= 1.5;
    return 100 / secs;
  }
  tick() {
    const g = this.g; if (!g.board || g.loading || !g.free() || g.dm) return this.hud(false);
    const b = g.save.body; if (b.cold === undefined) b.cold = 100; const cl = this.climate(); const before = b.cold;
    // en combate el tiempo es por turnos: cada ronda cuenta como 6 s afuera (no los minutos reales de la pelea)
    const c = g.combat(); const rd = c ? c.round || 1 : 0; const step = c ? (rd !== this.lastRound ? 6 : 0) : 1; this.lastRound = rd;
    if (cl === 'out' && !b.dead && step) b.cold = Math.max(0, b.cold - this.drain() * step);
    else if (cl === 'shelter') b.cold = Math.min(100, b.cold + 1);   // bajo techo, fuera del viento: se recupera despacio
    else if (cl === 'heated') b.cold = Math.min(100, b.cold + 3);
    else if (cl === 'ship') b.cold = Math.min(100, b.cold + 5);
    if (cl === 'out' && b.cold <= 25 && this.warned < 1) { this.warned = 1; g.localLog('> AIR / WARMTH LOW. Get indoors or back to the ship.'); sfx('alarm'); }
    if (b.cold > 30) this.warned = 0;
    if (cl === 'out' && b.cold <= 0 && !b.dead && step && (this.coldT += step) % 6 < step) {
      b.hp -= 1; g.net.log(`> ${g.sheet.name} is freezing (-1).`); if (b.hp <= 0) { g.die(); g.journal('froze to death outside'); } g.updateHud();
    }
    if (Math.floor(before) !== Math.floor(b.cold)) { if (Math.floor(b.cold) % 5 === 0) g.persist(); }
    // encargo: revisar la antena exterior y volver
    if (this.antennaSeen && cl === 'ship') { this.antennaSeen = false; g.home.complete('walk'); }
    // el equipo de perforación destruido: orden DEPOT y blindaje para el casco
    if (g.world.enemies?.md_boss1?.dead && !this.f.tasks?.tec_depot && this.f.tec && g.board.data.id === 'er_depot') this.tecTask('tec_depot');
    this.hud(cl !== 'ship' || b.cold < 100);
  }
  hud(show: boolean) {
    let el = document.getElementById('coldbar');
    if (!show) { if (el) el.style.display = 'none'; return; }
    if (!el) { el = document.createElement('div'); el.id = 'coldbar'; document.getElementById('stage')!.appendChild(el); }
    const v = Math.round(this.g.save.body.cold ?? 100); const cl = this.climate();
    el.style.display = ''; el.className = v <= 25 ? 'low' : '';
    el.innerHTML = `<span>AIR / WARMTH</span><i><u style="width:${v}%"></u></i><b>${v}%</b><small>${cl === 'out' ? 'OUTSIDE' : cl === 'heated' ? 'HEATED' : cl === 'shelter' ? 'SHELTER' : 'SHIP'}</small>`;
  }

  // ---------------------------------------------------------------- patrullas de drones (sin DM)
  controller() {
    const g = this.g; const map = g.board?.data.id; if (!map) return false;
    const here = Object.values(g.players).filter((p) => p.map === map && !p.dead);
    const dm = here.find((p) => p.dm); if (dm) return dm.uid === g.net.uid;
    const u = here.filter((p) => !p.dm).map((p) => p.uid).sort(); return u[0] === g.net.uid;
  }
  patrol() {
    const g = this.g; const b = g.board; if (!b || g.loading || !g.free() || !this.controller()) return;
    const fight = g.combatAny();
    const routes = (b.data as any).patrols as Record<string, number[][]> | undefined; if (!routes) return;
    for (const [id, pts] of Object.entries(routes)) {
      const e = g.world.enemies?.[id]; if (!e || e.dead || e.map !== b.data.id || fight?.order.includes('e:' + id)) continue;
      const leg = ((e as any).leg || 0) % pts.length; const goal = b.map.nearestWorld(pts[leg][0], pts[leg][1]); const from = b.map.get(e.q, e.r); if (!from) continue;
      if (hexDist(from, goal) <= 1) { g.net.setWorld(`enemies/${id}/leg`, leg + 1); continue; }
      const p = g.pathFor(from, goal, 'e:' + id); if (p.length < 2) { g.net.setWorld(`enemies/${id}/leg`, leg + 1); continue; }
      const step = p[Math.min(2, p.length - 1)];
      g.net.setWorld(`enemies/${id}`, { ...e, q: step.q, r: step.r });
      // el dron ve a alguien: empieza el combate
      const seen = Object.values(g.players).find((pl) => pl.map === b.data.id && !pl.dm && !pl.dead && (() => { const h = b.map.get(pl.q, pl.r); return !!h && hexDist(h, step) <= 7 && b.los(step.wx, step.wy, h.wx, h.wy); })());
      if (seen && !(g.hiddenUntil > Date.now())) {
        const msg = `> ${ENEMIES[e.kind].name} detects ${seen.name}!`;
        if (fight) { g.addToFight(fight, ['e:' + id, ...(fight.order.includes('p:' + seen.uid) ? [] : ['p:' + seen.uid])]); g.net.log(msg); }
        else g.startCombat(msg, true, ['e:' + id, 'p:' + seen.uid]);
        return;
      }
    }
  }
  /** en el modo libre solo pelean los drones cercanos; un disparo sin silenciador atrae a los demás */
  /** modo libre: entran a la pelea solo los que están cerca, en cadena desde quien la empezó (10 casillas) */
  nearFoes(ids: string[], seeds?: string[]) {
    const g = this.g; const pos = new Map(ids.map((id) => [id, g.hexOf(id)] as const));
    const inn = new Set((seeds?.length ? seeds : [ids[0]]).filter((id) => ids.includes(id)));
    for (const id of ids) if (id.startsWith('e:holo')) inn.add(id);   // el simulador: todos los hologramas
    let grew = true;
    while (grew) { grew = false;
      for (const id of ids) { if (inn.has(id)) continue; const h = pos.get(id); if (!h) continue;
        // la cadena crece solo desde los reclusos: un dron cerca de otro dron no arrastra a nadie del otro lado del pueblo
        if ([...inn].some((o) => { const k = pos.get(o); return o.startsWith('p:') && !!k && hexDist(k, h) <= 10; })) { inn.add(id); grew = true; } } }
    return ids.filter((id) => inn.has(id));
  }
  noise(attacker: string) {
    const g = this.g; if (!g.free() || attacker !== g.myId()) return; const w = activeWeapon(g.save.inv); const d = w ? ITEMS[w.id].weapon : null;
    if (!d || d.skill !== 'FIREARMS' || w!.mods?.includes('silencer')) return;
    const c = g.combat(); const b = g.board!; const me = g.hexOf(g.myId()); if (!c || !me) return;
    const join = Object.values(g.world.enemies || {}).filter((e) => e.map === b.data.id && !e.dead && !c.order.includes('e:' + e.id) && (() => { const h = b.map.get(e.q, e.r); return !!h && hexDist(h, me) <= 10; })());
    if (!join.length) return;
    g.net.setWorld(`combats/${c.map}/order`, [...c.order, ...join.map((e) => 'e:' + e.id)]);
    g.net.log(`> The gunshot echoes. ${join.map((e) => ENEMIES[e.kind].name).join(', ')} ${join.length > 1 ? 'come' : 'comes'} to investigate.`);
  }

  // ---------------------------------------------------------------- cerraduras
  /** contenedor con cerradura: ganzúa (+2) o herramientas; Ingeniería contra su dificultad */
  unlock(cdef: { id: string; label: string; lock?: number }, open: () => void) {
    const g = this.g; const map = g.board!.data.id;
    if (!cdef.lock || g.world.unlocked?.[map]?.[cdef.id] || g.dm) return open();
    const pick = findItem(g.save.inv, (i) => i.id === 'lockpick' || i.id === 'crowbar');
    const ok = g.skillRoll('ENGINEERING', cdef.lock, `picks the lock of the ${cdef.label}`, false, pick ? 2 : 0);
    if (!ok) { sfx('locked'); return g.localLog(pick ? '> The lock holds. Try again.' : '> Locked. A LOCKPICK would help (+2).'); }
    g.net.setWorld(`unlocked/${map}/${cdef.id}`, true); g.journal(`picked the lock of the ${cdef.label}`); open();
  }
  opened(id: string) {
    if (id === 'dorm_store') this.tecTask('tec_store');
    if (id.startsWith('body_md_')) this.tecTask('tec_pest');
  }
  /** turno doble: las dos palancas de la galería, con menos de 8 s de diferencia */
  async lever(k: string) {
    const g = this.g; const other = k === 'a' ? 'b' : 'a'; const now = Date.now(); sfx('zap');
    if (this.f.tasks?.tec_double) return g.localLog('> The deep gallery gate is already open.');
    g.net.setWorld(`free/levers/${k}`, now); g.net.log(`> ${g.sheet.name} pulls LEVER ${k.toUpperCase()}.`);
    const o = this.f.levers?.[other] || 0;
    if (now - o < 8000) return this.doubleShift();
    g.localLog(`> The lever clunks... then springs back. LEVER ${other.toUpperCase()} must be pulled at the same time.`);
  }
  doubleShift() {
    const g = this.g; g.net.setWorld('unlocked/er_mine_in/deep', true); g.net.setWorld('doors/er_mine_in/deep', { open: true });
    g.net.log('> Both levers lock in. Somewhere below, a gate grinds open: THE DEEP GALLERY.'); sfx('launch'); this.tecTask('tec_double');
    if (!this.f.tec) g.localLog('> (Register at the TEC terminal to get paid for work orders.)');
  }
  // ---------------------------------------------------------------- observatorio
  telescope() {
    const g = this.g;
    if (!this.f.tasks?.scope) {
      return UI.panel('TELESCOPE', 320, 150, '', (el) => {
        const ok = g.home.count('circuit') >= 2 && g.home.count('scrap') >= 2;
        el.querySelector('.scr')!.innerHTML = `<p class="pre">OPTICS MISALIGNED · TRACKING MOTOR DEAD
Parts needed: 2 ELECTRONICS, 2 SCRAP
Then an ENGINEERING 13 check.</p><div class="row"><button class="key fx"${ok ? '' : ' disabled'}>REPAIR</button></div>`;
        el.querySelector('.fx')?.addEventListener('click', () => {
          if (g.home.count('circuit') < 2 || g.home.count('scrap') < 2) return;
          g.home.take('circuit', 2); g.home.take('scrap', 2); g.persist(); g.inv.refresh();
          if (g.skillRoll('ENGINEERING', 13, 'realigns the telescope', false, g.home.helpers() ? 2 : 0)) { g.net.log('> The big glass hums and swings to the sky. The telescope works.'); g.home.complete('scope'); UI.closeAll(); setTimeout(() => this.systemView(), 600); }
          else { g.localLog('> The motor grinds and stops. The parts are wasted.'); UI.refreshOpen(g); }
        });
      });
    }
    this.systemView();
  }
  charts() {
    const g = this.g;
    if (!this.f.tasks?.scope) return g.localLog('> The chart table is dark. The telescope feeds it: repair the telescope first.');
    if (!this.f.charts) { g.net.setWorld('free/charts', true); g.net.log('> STAR CHARTS downloaded to the MLR-7 navigation computer.'); g.journal('downloaded the star charts'); }
    if (!findItem(g.save.inv, (i) => i.id === 'starmap')) { g.home.give(mkItem('starmap')); g.persist(); g.inv.refresh(); g.localLog('> You take a STAR CHART slate (+2 to Science when plotting).'); }
    this.systemMap();
  }
  /** vista del sistema desde el observatorio: la estrella, Erebus y los planetas; el catálogo no reconoce la estrella */
  systemView() {
    const g = this.g; sfx('beep');
    UI.panel('TELESCOPE // LOCAL SYSTEM', 430, 250, '', (el) => {
      el.querySelector('.scr')!.innerHTML = `${this.orbits()}<div class="row"><button class="key cat">SEARCH CATALOG</button>${this.catSearched ? '<b style="color:#ff6a4a">NO MATCH — CATALOG CORRUPTED</b>' : ''}</div>`;
      el.querySelector('.cat')!.addEventListener('click', () => { sfx('locked'); this.catSearched = true; g.journal('searched the star catalog: no match'); UI.refreshOpen(g); });
    });
  }
  orbits(sel?: string) {
    const P = PLANETS; const cx = 200, cy = 92;
    const rings = P.map((p, i) => { const r = 18 + (P.length - 1 - i) * 13; const a = p.a;
      const x = cx + Math.cos(a) * r * 1.9, y = cy + Math.sin(a) * r * 0.8; const lock = p.id !== 'erebus' && !this.f.planets?.[p.id];
      return `<ellipse cx="${cx}" cy="${cy}" rx="${r * 1.9}" ry="${r * 0.8}" fill="none" stroke="#1f5a60" stroke-dasharray="${p.belt ? '1 3' : '0'}" stroke-width="${p.belt ? 3 : 0.6}"/>
        <circle cx="${x}" cy="${y}" r="${p.r}" fill="${p.c}" stroke="${sel === p.id ? '#fff' : '#000'}" stroke-width="0.6"/>
        <text x="${x}" y="${y - p.r - 3}" fill="${p.id === 'erebus' ? '#ffb21e' : '#8fd3dc'}" font-size="6.5" text-anchor="middle" font-family="Silkscreen">${p.name}${lock ? ' 🔒' : ''}</text>`; }).join('');
    return `<svg viewBox="0 0 400 185" style="width:100%;background:#020608;border:1px solid #1f6b76">${rings}
      <circle cx="${cx}" cy="${cy}" r="9" fill="#ff9a3a"/><circle cx="${cx}" cy="${cy}" r="14" fill="#ff9a3a" opacity=".18"/>
      <text x="${cx}" y="${cy + 24}" fill="#ffb21e" font-size="7" text-anchor="middle" font-family="Silkscreen">ENDURANCE</text>
      <text x="6" y="178" fill="#5f8f96" font-size="6" font-family="Silkscreen">EREBUS: 41.7 AU FROM ENDURANCE · ORBIT 268 YR · SURFACE -212 C</text></svg>`;
  }
  /** mapa del sistema en el puente (NAV): Erebus disponible, los demás con candado hasta que el DM los abra */
  systemMap() {
    const g = this.g; let sel = 'erebus'; sfx('beep');
    UI.panel('NAV // SYSTEM MAP', 440, 270, '', (el) => {
      const p = PLANETS.find((x) => x.id === sel)!; const open = p.id === 'erebus' || !!this.f.planets?.[p.id];
      const info = this.f.charts ? p.info : 'No survey data. (Star charts: TEC observatory, on the hill.)';
      el.querySelector('.scr')!.innerHTML = `${this.orbits(sel)}
        <div class="pls" style="display:flex;flex-flow:row wrap;gap:3px;margin-top:4px">${PLANETS.map((x) => `<button class="key pl${x.id === sel ? ' on' : ''}" style="width:auto;display:inline-block;padding:1px 5px" data-p="${x.id}">${x.short}</button>`).join('')}</div>
        <p><b>${p.name}</b> · ${p.id === 'erebus' ? '<b class="ok">LANDED</b>' : open ? '<b class="ok">COURSE AVAILABLE</b>' : '<b style="color:#ff6a4a">LOCKED · NO SAFE COURSE</b>'}<br><small>${UI.esc(info)}</small></p>
        ${g.dm && p.id !== 'erebus' ? `<div class="row"><button class="key ul">${open ? 'DM: LOCK' : 'DM: UNLOCK'}</button></div>` : ''}`;
      el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { sel = (b as HTMLElement).dataset.p!; sfx('click'); UI.refreshOpen(g); }));
      el.querySelector('.ul')?.addEventListener('click', () => { g.net.setWorld(`free/planets/${p.id}`, open ? null : true); g.net.log(open ? `> NAV: course to ${p.name} lost.` : `> NAV: new course plotted. ${p.name} is reachable.`); setTimeout(() => UI.refreshOpen(g), 100); });
    });
  }

  // ---------------------------------------------------------------- keypad del ascensor a Mercy Station
  keypad() {
    const g = this.g; let code = '';
    UI.panel('LIFT KEYPAD', 230, 210, '', (el) => {
      const lock = (this.f.keypadLock || 0) - Date.now();
      el.querySelector('.scr')!.innerHTML = `<div class="kp-screen">${lock > 0 ? `LOCKED ${Math.ceil(lock / 60000)} MIN` : code.replace(/./g, '•') || 'ENTER CODE'}</div>
        <div class="kp">${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'OK'].map((k) => `<button class="key kb" data-k="${k}">${k}</button>`).join('')}</div>`;
      el.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => {
        const k = (b as HTMLElement).dataset.k!; if ((this.f.keypadLock || 0) > Date.now()) return sfx('locked');
        if (k === 'CLR') code = ''; else if (k === 'OK') { this.tryCode(code); code = ''; } else if (code.length < 10) { code += k; sfx('click'); }
        UI.refreshOpen(g);
      }));
    });
  }
  tryCode(code: string) {
    const g = this.g; const m = this.f.mercy || {};
    g.journal(`tried a code on the lift keypad`);
    if (!m.active) { sfx('locked'); return g.localLog('> The keypad blinks once. NO RESPONSE. The lift is powered down from above.'); }
    if (code && code === String(m.code || '')) {
      sfx('launch'); g.net.setWorld('free/mercyOpen', true); g.net.log(`> ${g.sheet.name} enters the code. LIFT ACCESS GRANTED. Far above, something answers.`); g.journal('OPENED THE LIFT TO MERCY STATION');
      return UI.banner('ACCESS GRANTED', 'The lift cage begins to descend from orbit.', 'cyan', 5000);
    }
    const n = (this.f.keypadFails || 0) + 1; sfx('locked');
    if (n >= 3) { g.net.setWorld('free/keypadFails', 0); g.net.setWorld('free/keypadLock', Date.now() + 10 * 60000); return g.localLog('> WRONG CODE. Keypad locked for 10 minutes.'); }
    g.net.setWorld('free/keypadFails', n); g.localLog(`> WRONG CODE (${n}/3).`);
  }

  tecTask(id: string) { if (this.f.tec) this.g.home.complete(id); }
  payScrip(id: string) {
    if (id === 'tec_depot' && this.g.world.outcome && !this.f.hullArmor) { this.g.net.setWorld('free/hullArmor', true); this.g.net.setWorld('outcome/max', this.g.world.outcome.max + 5); this.g.localLog('> Salvaged rig plating: the MLR-7 hull max +5 for session 1.'); }
    const n = SCRIP[id]; if (n) { this.g.home.give(mkItem('scrip', { qty: n })); this.g.localLog(`> +${n} TEC SCRIP.`); this.g.persist(); } }

  // ---------------------------------------------------------------- terminales
  terminal(id: string) {
    const g = this.g;
    if (id === 'tec') return this.tecPanel();
    if (id === 'vend') return this.vendPanel();
    if (id === 'lever_a' || id === 'lever_b') return this.lever(id.slice(6));
    if (id === 'telescope') return this.telescope();
    if (id === 'charts') return this.charts();
    if (id === 'keypad') return this.keypad();
    if (id === 'antenna') { this.antennaSeen = true; sfx('beep'); return g.localLog('> The antenna is iced over but intact. Head back to the ship.'); }
    if (id.startsWith('lore_')) return this.lorePanel(id.slice(5));
  }
  tecPanel() {
    const g = this.g; const reg = !!this.f.tecReg?.[g.net.uid];
    UI.panel('TEC // WORK ORDERS', 380, 220, '', (el) => {
      const rows = ['tec_store', 'tec_audit', 'tec_pest', 'scope', 'tec_double', 'tec_depot'].map((t) => { const d = this.f.tasks?.[t]; const T = g.home.task(t)!;
        return `<div class="rc${d ? ' dim' : ''}"><div><b>${T.title}</b> ${d ? `<b class="ok">DONE · ${UI.esc(d.name)}</b>` : ''}<br><small>${UI.esc(T.text)}</small><br><small class="dim">PAY: ${UI.esc(T.reward)}</small></div></div>`; }).join('');
      el.querySelector('.scr')!.innerHTML = `<p class="pre">TSIOLKOVSKY EXTRACTION COMBINE
SHACKLETON ROW CONCESSION · SHIFT TERMINAL 04</p>
        ${reg ? `<p>Welcome back, <b>${UI.esc(g.sheet.name)}</b>. Your output is noted.</p>` : `<p>NEW PERSONNEL DETECTED. No contract on file.</p><div class="row"><button class="key rg">REGISTER AS WORKER</button></div>`}
        <h4>OPEN WORK ORDERS</h4><div class="rcl">${rows}</div>`;
      el.querySelector('.rg')?.addEventListener('click', () => this.register());
    });
  }
  register() {
    const g = this.g; g.net.setWorld(`free/tecReg/${g.net.uid}`, true);
    if (!this.f.tec) { g.net.setWorld('free/tec', true); g.net.log('> TEC TERMINAL: "Welcome to Shackleton Row. Your shift starts now." Work orders are open.'); }
    g.home.give(mkItem('scrip', { qty: 5 })); g.persist(); g.inv.refresh();
    g.localLog('> Signing bonus: 5 TEC SCRIP. Spend it at the company vending machine.'); g.journal('registered as a TEC worker'); sfx('beep'); UI.refreshOpen(g);
  }
  stock(k: string) { const s = this.f.vend?.[k.replace(':', '_')]; return s === undefined ? VEND[k].stock : s; }
  vendPanel() {
    const g = this.g;
    UI.panel('TEC VENDING', 360, 230, '', (el) => {
      const have = g.home.count('scrip');
      const rows = Object.entries(VEND).map(([k, v]) => { const [id, bp] = k.split(':'); const n = this.stock(k);
        const name = bp ? `BLUEPRINT: ${g.home.recipe(bp)?.name || bp}` : ITEMS[id].name;
        return `<div class="rc${n ? '' : ' dim'}"><div><b>${UI.esc(name)}</b><br><small>${v.price} SCRIP · ${n ? n + ' LEFT' : 'SOLD OUT'}</small></div><button class="key by" data-k="${k}"${n && have >= v.price ? '' : ' disabled'}>BUY</button></div>`; }).join('');
      el.querySelector('.scr')!.innerHTML = `<p>"Company goods at company prices." · YOU HAVE <b>${have}</b> SCRIP</p><div class="rcl">${rows}</div>`;
      el.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => this.buy((b as HTMLElement).dataset.k!)));
    });
  }
  async buy(k: string) {
    const g = this.g; const v = VEND[k]; if (g.home.count('scrip') < v.price) return g.localLog('> Not enough scrip.');
    const ok = await g.net.transact(`free/vend/${k.replace(':', '_')}`, (cur) => { const n = cur ?? v.stock; return n > 0 ? n - 1 : undefined; });
    if (!ok) return g.localLog('> SOLD OUT.');
    g.home.take('scrip', v.price); const [id, bp] = k.split(':'); g.home.give(mkItem(id, bp ? { bp } : id === 'scrap' || ITEMS[id].stack ? { qty: 1 } : {}));
    g.persist(); g.inv.refresh(); sfx('pickup'); g.journal(`bought ${bp ? 'a blueprint' : ITEMS[id].name} at the TEC machine`); UI.refreshOpen(g);
  }
  lorePanel(k: string) {
    const g = this.g; const L = LORE[k]; if (!L) return;
    if (L.hack && !g.world.unlocked?.[g.board!.data.id]?.['lore_' + k]) {
      const kit = findItem(g.save.inv, (i) => i.id === 'bypass' || i.id === 'wristterm');
      const ok = g.skillRoll('HACKING', L.hack, `cracks the ${L.title}`, false, kit ? 2 : 0);
      if (!ok) { sfx('locked'); return g.localLog('> ACCESS DENIED.' + (kit ? '' : ' A HACKING KIT would help (+2).')); }
      g.net.setWorld(`unlocked/${g.board!.data.id}/lore_${k}`, true); if (k === 'foreman') this.tecTask('tec_audit');
    }
    let sel = 0; sfx('talk');
    UI.panel(L.title, 420, 240, '', (el) => {
      el.querySelector('.scr')!.innerHTML = `<div class="term"><div class="tl">${L.entries.map((e, i) => `<div class="te${i === sel ? ' on' : ''}" data-i="${i}">${UI.esc(e.title)}</div>`).join('')}</div>
        <div class="tb pre">${UI.esc(L.entries[sel].approved ? L.entries[sel].text : '[ENTRY CORRUPTED · RECOVERY PENDING]')}</div></div>`;
      el.querySelectorAll('[data-i]').forEach((d) => d.addEventListener('click', () => { sel = +(d as HTMLElement).dataset.i!; sfx('click'); UI.refreshOpen(g); }));
    });
    g.journal(`read the ${L.title}`);
  }
}
