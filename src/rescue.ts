// Modo libre · muerte y rescate. Al morir, el cuerpo se queda donde cayó (también si el jugador se desconecta), con una baliza.
// Lo que se recogió desde la última visita a la nave vuelve a su contenedor; lo demás queda en una bolsa junto al cuerpo.
// Otro recluso puede cargar el cuerpo hasta la enfermería de la MLR-7 y revivirlo. Si mueren todos, el DM revive con REV.
import type { Game } from './game';
import { ITEMS, type ItemInst } from './data';
import { autoPlace, findItem, removeItem, CONT_W, CONT_H } from './inventory';
import * as UI from './panels';
import { sfx } from './sfx';

export interface Body { name: string; map: string; q: number; r: number; look?: string; t: number; carrier?: string | null }

export class Rescue {
  carrying: string | null = null; private noBodySince = 0;
  private seenBeacons = new Set<string>();
  constructor(private g: Game) { setInterval(() => this.tick(), 400); }
  get bodies(): Record<string, Body> { return this.g.world.free?.bodies || {}; }
  isShip(map?: string) { return !!map && map.startsWith('mlr7'); }

  /** al subir a la nave, lo que trajiste ya es tuyo: se borra la marca de origen */
  safeAboard() {
    const inv = this.g.save.inv; let n = 0;
    for (const it of [...inv.pockets, ...inv.pack, ...Object.values(inv.slots)] as ItemInst[]) if (it && (it as any).src) { delete (it as any).src; n++; }
    if (n) this.g.persist();
  }
  /** marca lo que se toma de un contenedor del mundo (para devolverlo si mueres antes de volver a la nave) */
  tag(uids: string[], container: string) {
    const g = this.g; if (!g.free() || container === 'ship_storage' || container.startsWith('bag_') || this.isShip(g.board?.data.id)) return;
    for (const u of uids) { const it = findItem(g.save.inv, (i) => i.uid === u); if (it) (it as any).src = container; }
    g.persist();
  }

  // ---------------------------------------------------------------- muerte
  onDeath() {
    const g = this.g; if (!g.free() || g.dm) return;
    if (g.home.simActive()) return;   // en el simulador el daño no es real
    const inv = g.save.inv; const all = [...inv.pockets, ...inv.pack, ...Object.values(inv.slots)].filter(Boolean) as ItemInst[];
    const back: Record<string, ItemInst[]> = {}; const keep: ItemInst[] = [];
    for (const it of all) { const src = (it as any).src as string | undefined; delete (it as any).src; if (src) (back[src] ||= []).push(it); else keep.push(it); }
    for (const [cid, items] of Object.entries(back)) g.net.transact(`containers/${cid}`, (cur) => {
      const list: ItemInst[] = (cur?.items || []).slice(); for (const it of items) { it.x = -1; it.y = -1; if (!autoPlace(list, CONT_W, CONT_H, it)) keep.push(it); } return { items: list, opened: true };
    });
    const bag: ItemInst[] = []; for (const it of keep) { it.x = -1; it.y = -1; autoPlace(bag, CONT_W, CONT_H, it); }
    g.net.setWorld(`containers/bag_${g.net.uid}`, { items: bag, opened: true });
    inv.pockets = []; inv.pack = []; inv.slots = {}; g.persist(); g.inv.refresh(); g.updateHud();
    const h = g.hexOf(g.myId())!;
    g.net.setWorld(`free/bodies/${g.net.uid}`, { name: g.sheet.name, map: g.board!.data.id, q: h.q, r: h.r, look: g.save.look || 'inmate', t: Date.now(), carrier: null });
    const ret = Object.values(back).reduce((s, l) => s + l.length, 0);
    g.net.log(`> ${g.sheet.name} IS DOWN. Distress beacon active.`);
    g.journal(`died in ${g.board!.data.name.replace(/\s*\/\/\s*/, ' · ')} (${ret} looted items went back to their containers)`);
    UI.banner('YOU ARE DOWN', 'Your crew can carry you to the MLR-7 medbay. Your gear is in a bag by your body.', 'red', 7000);
  }
  revived() {
    const g = this.g; if (!g.free()) return;
    if (this.bodies[g.net.uid]) g.net.setWorld(`free/bodies/${g.net.uid}`, null);
  }

  // ---------------------------------------------------------------- cuerpos en el mapa
  /** actores para los cuerpos de quien no está conectado en este mapa */
  sync() {
    const g = this.g; const b = g.board; if (!b) return;
    for (const [uid, bd] of Object.entries(this.bodies)) {
      const id = 'b:' + uid; const online = g.players[uid] && g.players[uid].map === b.data.id;
      if (bd.map !== b.data.id || online || uid === g.net.uid) { g.removeActor(id); continue; }
      const h = b.map.get(bd.q, bd.r); if (!h) continue;
      const a = g.addActor(id, g.lookOf(bd.look), h, `${bd.name} · DOWN`, 'body');
      if (a.hex !== h && !a.moving) { a.hex = h; a.place(h.x, h.y); }
      a.setDead(true, true);
    }
    for (const id of [...b.actors.keys()]) if (id.startsWith('b:') && !this.bodies[id.slice(2)]) g.removeActor(id);
  }
  /** clic sobre un recluso caído: buscar en la bolsa o cargarlo */
  bodyAt(id: string) {
    const uid = id.slice(2); return this.bodies[uid] ? uid : null;
  }
  bodyPanel(uid: string) {
    const g = this.g; const bd = this.bodies[uid]; if (!bd) return;
    const carrier = bd.carrier; const busy = carrier && carrier !== g.net.uid && g.players[carrier] && !g.players[carrier].dead;
    UI.panel(`${bd.name} · DOWN`, 300, 130, '', (el) => {
      el.querySelector('.scr')!.innerHTML = `<p>${UI.esc(bd.name)} is not breathing. Get them to the <b>MLR-7 medbay</b>.</p>
        <div class="row">${busy ? `<small class="dim">${UI.esc(g.players[carrier!]?.name || '')} is carrying them.</small>` : this.carrying === uid ? '<button class="key dr">PUT DOWN</button>' : '<button class="key cy">CARRY</button>'}<button class="key bg">SEARCH BAG</button></div>`;
      el.querySelector('.cy')?.addEventListener('click', () => { UI.closeAll(); this.pickUp(uid); });
      el.querySelector('.dr')?.addEventListener('click', () => { UI.closeAll(); this.putDown(); });
      el.querySelector('.bg')?.addEventListener('click', () => { UI.closeAll(); g.openContainer(`bag_${uid}`, `${bd.name}'S BAG`, []); });
    });
  }
  pickUp(uid: string) {
    const g = this.g; if (this.carrying) return g.localLog('> You are already carrying someone.');
    if (g.save.body.dead) return;
    this.carrying = uid; g.net.setWorld(`free/bodies/${uid}/carrier`, g.net.uid); sfx('pickup');
    g.net.log(`> ${g.sheet.name} hoists ${this.bodies[uid]?.name} over a shoulder.`); g.journal(`is carrying ${this.bodies[uid]?.name}`);
    UI.banner('CARRYING', `${this.bodies[uid]?.name} · you move slowly. Medbay: lower deck of the MLR-7. X: put down.`, 'cyan', 4500);
  }
  putDown() {
    const g = this.g; const uid = this.carrying; if (!uid) return; this.carrying = null;
    if (this.bodies[uid]) g.net.setWorld(`free/bodies/${uid}/carrier`, null);
    g.localLog('> You put the body down.');
  }
  /** en la enfermería con alguien a cuestas: revivir (un botiquín asegura el éxito; si no, Medicina 12) */
  revive() {
    const g = this.g; const uid = this.carrying; if (!uid) return; const bd = this.bodies[uid]; if (!bd) { this.carrying = null; return; }
    const kit = findItem(g.save.inv, (i) => i.id === 'medkit' || i.id === 'biogel');
    let ok = false;
    if (kit) { removeItem(g.save.inv, kit.uid); g.persist(); g.inv.refresh(); ok = true; g.net.log(`> ${g.sheet.name} uses a ${ITEMS[kit.id].name} and the medbay pod.`); }
    else ok = !!g.skillRoll('MEDICINE', 12, `tries to bring ${bd.name} back`, false, g.home.helpers() ? 2 : 0);
    if (!ok) { sfx('locked'); return g.localLog('> No pulse yet. Try again (a MEDKIT guarantees it).'); }
    this.carrying = null;
    g.dmSend(uid, { kind: 'revive' }); g.net.setWorld(`free/bodies/${uid}`, null); sfx('heal');
    g.net.log(`> The medbay pod hisses. ${bd.name} gasps awake.`); g.journal(`revived ${bd.name}`);
    UI.banner('REVIVED', `${bd.name} is back.`, 'cyan', 3500); UI.closeAll();
  }

  // ---------------------------------------------------------------- reloj
  tick() {
    const g = this.g; if (!g.board || g.loading || !g.free()) return;
    const me = g.net.uid; let mine = this.bodies[me];
    // mi cuerpo guardado con otro uid (otro dispositivo o pestaña): lo adopto
    if (!mine && g.save.body.dead && !g.dm) { const old = Object.entries(this.bodies).find(([, x]) => x.name === g.sheet.name);
      if (old) { g.net.setWorld(`free/bodies/${me}`, old[1]); g.net.setWorld(`free/bodies/${old[0]}`, null); g.net.setWorld(`containers/bag_${me}`, g.world.containers?.[`bag_${old[0]}`] || null); mine = old[1]; } }
    // sin cuerpo y muerto: me revivieron mientras no estaba (enfermería o el DM)
    if (!mine && g.save.body.dead && !g.dm && !g.home.simActive()) { if (!this.noBodySince) this.noBodySince = Date.now(); else if (Date.now() - this.noBodySince > 3000) { this.noBodySince = 0; g.applyDmCmd({ kind: 'revive', t: Date.now() } as any); } }
    else this.noBodySince = 0;
    // mi cuerpo: si alguien me carga, mi pantalla me sigue
    if (mine && g.save.body.dead && !g.dm) {
      if (mine.map !== g.board.data.id) { g.enterMap(mine.map, [mine.q, mine.r]); return; }
      const h = g.hexOf(g.myId()); if (h && (h.q !== mine.q || h.r !== mine.r)) g.teleportHex(mine.q, mine.r);
    }
    // si cargo a alguien, su cuerpo va conmigo (también entre mapas)
    if (this.carrying) {
      const bd = this.bodies[this.carrying]; const h = g.hexOf(g.myId());
      if (!bd || bd.carrier !== me || g.save.body.dead) { if (g.save.body.dead && bd) g.net.setWorld(`free/bodies/${this.carrying}/carrier`, null); this.carrying = null; }
      else if (h && (bd.map !== g.board.data.id || bd.q !== h.q || bd.r !== h.r)) g.net.setWorld(`free/bodies/${this.carrying}`, { ...bd, map: g.board.data.id, q: h.q, r: h.r });
    }
    // balizas: aviso al ver un cuerpo nuevo
    for (const [uid, bd] of Object.entries(this.bodies)) {
      const k = `${uid}:${bd.t}`; if (uid === me || this.seenBeacons.has(k)) continue; this.seenBeacons.add(k);
      if (!g.dm) { UI.banner('DISTRESS BEACON', `Vital signs: ${bd.name} · ${this.place(bd.map)}`, 'red', 5000); sfx('alarm'); }
    }
    this.sync();
  }
  place(map: string) {
    const names: Record<string, string> = { mlr7: 'MLR-7 bridge', mlr7d: 'MLR-7 lower deck', erebus_town: 'Shackleton Row', er_dorm: 'the dormitory', er_cantina: 'the cantina', er_foreman: "the foreman's house",
      er_clinic: 'the clinic', erebus_mine: 'the mine yard', er_mine_in: 'mine level 1', er_depot: 'the explosives depot', erebus_hill: 'the hill', er_observatory: 'the observatory' };
    return names[map] || map;
  }
}
