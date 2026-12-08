// Inventario tipo Tarkov: rejillas, ranuras, contenedores compartidos. Interfaz en DOM sobre el panel renderizado.
import { sfx } from './sfx';
import { ITEMS, FISTS, type ItemInst, type Sheet, bon, ZONES, type Zone } from './data';

export type SlotId = 'primary' | 'secondary' | 'melee' | 'armor' | 'back' | 'q1' | 'q2' | 'q3' | 'q4';
export interface Inv { pockets: ItemInst[]; pack: ItemInst[]; slots: Partial<Record<SlotId, ItemInst>> }
export const emptyInv = (): Inv => ({ pockets: [], pack: [], slots: {} });

export const sizeOf = (it: ItemInst) => { const d = ITEMS[it.id]; return it.rot ? [d.h, d.w] : [d.w, d.h]; };
export function fits(list: ItemInst[], gw: number, gh: number, it: ItemInst, x: number, y: number, ignore?: string) {
  const [w, h] = sizeOf(it); if (x < 0 || y < 0 || x + w > gw || y + h > gh) return false;
  for (const o of list) { if (o.uid === ignore || o.uid === it.uid) continue; const [ow, oh] = sizeOf(o);
    if (x < o.x + ow && o.x < x + w && y < o.y + oh && o.y < y + h) return false; }
  return true;
}
export function autoPlace(list: ItemInst[], gw: number, gh: number, it: ItemInst): boolean {
  for (const rot of [it.rot, !it.rot]) { it.rot = rot;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (fits(list, gw, gh, it, x, y)) { it.x = x; it.y = y; list.push(it); return true; } }
  return false;
}
/** suma lo apilable a las pilas que ya hay (mochila y bolsillos); true si no sobró nada */
export function stackInto(inv: Inv, it: ItemInst): boolean {
  const lim = ITEMS[it.id].stack; if (!lim) return false; const max = Number(lim);
  for (const o of [...inv.pack, ...inv.pockets]) {
    if (o.id !== it.id || o === it) continue; const room = max - (o.qty || 1); if (room <= 0) continue;
    const n = Math.min(room, it.qty || 1); o.qty = (o.qty || 1) + n; it.qty = (it.qty || 1) - n; if (it.qty <= 0) return true;
  }
  return false;
}
export const packSize = (inv: Inv): [number, number] => { const b = inv.slots.back && ITEMS[inv.slots.back.id].bag; return b ? [b.w, b.h] : [0, 0]; };
export const CONT_W = 8, CONT_H = 6;

export function weight(inv: Inv) {
  const all = [...inv.pockets, ...inv.pack, ...Object.values(inv.slots).filter(Boolean) as ItemInst[]];
  return all.reduce((s, it) => s + ITEMS[it.id].kg * (it.qty ?? 1), 0);
}
export function carryMax(sheet: Sheet, inv: Inv) { const b = inv.slots.back && ITEMS[inv.slots.back.id].bag; return sheet.carry + (b ? b.kg : 0) + (inv.slots.armor?.mods?.includes('pockets') ? 5 : 0); }
export function findItem(inv: Inv, pred: (it: ItemInst) => boolean) {
  for (const it of [...inv.pockets, ...inv.pack, ...Object.values(inv.slots) as ItemInst[]]) if (it && pred(it)) return it;
  return undefined;
}
export function removeItem(inv: Inv, uid: string) {
  inv.pockets = inv.pockets.filter((i) => i.uid !== uid); inv.pack = inv.pack.filter((i) => i.uid !== uid);
  for (const k of Object.keys(inv.slots) as SlotId[]) if (inv.slots[k]?.uid === uid) delete inv.slots[k];
}
/** arma activa: principal > secundaria > cuerpo a cuerpo > puños */
export function activeWeapon(inv: Inv): ItemInst | null { return inv.slots.primary || inv.slots.secondary || inv.slots.melee || null; }
export function attackBonus(sheet: Sheet, wpn: ItemInst | null) {
  const w = wpn ? ITEMS[wpn.id].weapon! : { skill: 'MELEE' as const };
  const attr = w.skill === 'FIREARMS' ? 'AGI' : 'FUE';
  return bon(sheet.attrs[attr]) + (sheet.skills[w.skill] || 0) + ((w as { acc?: number }).acc || 0) - (wpn ? 0 : 1) + (wpn?.mods?.includes('sight') ? 1 : 0);
}
export const hitChance = (atk: number, def: number) => Math.max(0.05, Math.min(0.95, (21 - (def - atk)) / 20));
export function armorDR(inv: Inv, zone: Zone) { const ar = inv.slots.armor; const a = ar && ITEMS[ar.id].armor; return a && a.zones.includes(zone) ? a.dr + (ar!.mods?.includes('plate') ? 1 : 0) : 0; }
/** cargador: el ampliado da la mitad más */
export function magOf(it: ItemInst) { const m = ITEMS[it.id].weapon?.mag || 0; return it.mods?.includes('extmag') ? Math.ceil(m * 1.5) : m; }

// =================================================================== interfaz
type Loc = { kind: 'pockets' | 'pack' | 'cont'; } | { kind: 'slot'; slot: SlotId };
export interface InvUI {
  open(container?: { id: string; label: string; items: ItemInst[] }): void; close(): void; isOpen(): boolean; refresh(): void;
  /** id del contenedor abierto */ containerId(): string | undefined;
  /** otro jugador cambió el contenedor abierto: se muestra lo que hay ahora */ syncContainer(items: ItemInst[]): void;
}
interface Ctx {
  inv: () => Inv; sheet: () => Sheet; body: () => { hp: number; maxhp: number; zones: Partial<Record<Zone, number>>; bleed: number };
  save: () => void; saveContainer: (id: string, items: ItemInst[]) => void; log: (t: string) => void;
  /** aplica un cambio al contenedor de forma atómica: falla si alguien ya se llevó algo de lo que quito */
  commitContainer: (id: string, removed: string[], added: ItemInst[], moved: ItemInst[]) => Promise<boolean>;
  useItem: (it: ItemInst) => void; inCombat: () => boolean; spendAP: (n: number) => boolean; canSpend: (n: number) => boolean; enemyDef: () => number;
}
const SLOT_OK: Record<SlotId, (id: string) => boolean> = {
  primary: (i) => !!ITEMS[i].weapon && ITEMS[i].weapon!.skill === 'FIREARMS', secondary: (i) => !!ITEMS[i].weapon && ITEMS[i].weapon!.skill === 'FIREARMS' && !ITEMS[i].weapon!.two,
  melee: (i) => !!ITEMS[i].weapon && ITEMS[i].weapon!.skill === 'MELEE', armor: (i) => ITEMS[i].type === 'armor', back: (i) => ITEMS[i].type === 'bag',
  q1: (i) => ['med', 'grenade', 'ammo'].includes(ITEMS[i].type), q2: (i) => ['med', 'grenade', 'ammo'].includes(ITEMS[i].type),
  q3: (i) => ['med', 'grenade', 'ammo'].includes(ITEMS[i].type), q4: (i) => ['med', 'grenade', 'ammo'].includes(ITEMS[i].type),
};
const C = 16;
export function createInvUI(root: HTMLElement, L: any, ctx: Ctx): InvUI {
  const base = import.meta.env.BASE_URL;
  root.innerHTML = `<img class="pbg" src="${base}ui/panel_inv.png"><div class="title"></div><img class="doll" src="${base}ui/doll_holo.png"><div class="zones"></div>
    <div class="stats"></div><div class="info"></div><div class="contlabel"></div><div class="grids"></div>
    <div class="btn take" style="left:${L.take[0]}px;top:${L.take[1]}px;width:${L.take[2] - L.take[0]}px;height:${L.take[3] - L.take[1]}px"></div>
    <div class="btn done" style="left:${L.done[0]}px;top:${L.done[1]}px;width:${L.done[2] - L.done[0]}px;height:${L.done[3] - L.done[1]}px"></div>`;
  const $ = (s: string) => root.querySelector(s) as HTMLElement;
  let cont: { id: string; label: string; items: ItemInst[] } | undefined;
  let drag: { it: ItemInst; from: Loc; el: HTMLElement; ox: number; oy: number; rot0: boolean } | null = null;
  let hover: ItemInst | null = null;
  const grids = $('.grids');
  const S = () => parseFloat(getComputedStyle(document.getElementById('stage')!).getPropertyValue('--s')) || 1;
  function listFor(loc: Loc): ItemInst[] | null {
    const inv = ctx.inv(); if (loc.kind === 'pockets') return inv.pockets; if (loc.kind === 'pack') return inv.pack; if (loc.kind === 'cont') return cont ? cont.items : null; return null;
  }
  function dims(kind: 'pockets' | 'pack' | 'cont'): [number, number, number, number] {
    if (kind === 'pockets') return [L.pockets[0], L.pockets[1], 4, 2];
    if (kind === 'pack') { const [w, h] = packSize(ctx.inv()); return [L.pack[0], L.pack[1], w, h]; }
    return [L.cont[0] + 29, L.cont[1], CONT_W, CONT_H];
  }
  function iconEl(it: ItemInst, w: number, h: number) {
    const d = ITEMS[it.id]; const e = document.createElement('div'); e.className = 'item' + (d.type === 'weapon' ? ' wpn' : d.type === 'med' ? ' med' : d.type === 'key' ? ' key' : '');
    e.style.width = w + 'px'; e.style.height = h + 'px';
    const img = document.createElement('img'); img.src = `${base}icons/${d.icon}.png`; if (it.rot) img.classList.add('rot');
    img.style.setProperty('--w', (it.rot ? h : w) + 'px'); img.style.setProperty('--h', (it.rot ? w : h) + 'px'); e.appendChild(img);
    const n = it.qty ? `x${it.qty}` : it.ammo !== undefined && d.weapon?.mag ? `${it.ammo}/${d.weapon.mag}` : it.uses && (d.uses || 0) > 1 ? `${it.uses}u` : '';
    if (n) { const t = document.createElement('span'); t.textContent = n; e.appendChild(t); }
    e.onpointerdown = (ev) => startDrag(ev, it, e);
    e.onpointerenter = () => { hover = it; info(); }; e.onpointerleave = () => { if (hover === it) { hover = null; info(); } };
    const use = () => { if (cont && cont.items.includes(it)) return takeOne(it); ctx.useItem(it); render(); };
    e.ondblclick = use;
    e.oncontextmenu = (ev) => { ev.preventDefault(); use(); };
    return e;
  }
  function render() {
    grids.innerHTML = ''; const inv = ctx.inv(), sh = ctx.sheet(), body = ctx.body();
    $('.title').textContent = `${sh.name}${sh.id ? ' // ' + sh.id : ''} // INVENTORY`;
    // rejillas
    for (const kind of ['pockets', 'pack', 'cont'] as const) {
      if (kind === 'cont' && !cont) continue;
      const [x0, y0, gw, gh] = dims(kind); const list = listFor({ kind })!;
      const g = document.createElement('div'); g.className = 'grid'; g.dataset.kind = kind;
      Object.assign(g.style, { left: x0 + 'px', top: y0 + 'px', width: gw * C + 'px', height: gh * C + 'px' });
      if (kind === 'pack' && !gw) { const t = document.createElement('div'); t.className = 'empty'; t.textContent = 'NO BACKPACK'; Object.assign(t.style, { left: L.pack[0] + 'px', top: L.pack[1] + 40 + 'px', width: '128px' }); grids.appendChild(t); continue; }
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const c = document.createElement('div'); c.className = 'cell'; c.style.left = x * C + 'px'; c.style.top = y * C + 'px'; g.appendChild(c); }
      for (const it of list) { const [w, h] = sizeOf(it); const e = iconEl(it, w * C - 2, h * C - 2); e.style.left = it.x * C + 1 + 'px'; e.style.top = it.y * C + 1 + 'px'; g.appendChild(e); }
      grids.appendChild(g);
    }
    // ranuras
    const slotBox: Record<SlotId, number[]> = { primary: L.pri, secondary: L.sec, melee: L.melee, armor: L.armor, back: L.back, q1: L.quick[0], q2: L.quick[1], q3: L.quick[2], q4: L.quick[3] };
    for (const [sid, b] of Object.entries(slotBox) as [SlotId, number[]][]) {
      const s = document.createElement('div'); s.className = 'slot'; s.dataset.slot = sid;
      Object.assign(s.style, { left: b[0] + 'px', top: b[1] + 'px', width: b[2] - b[0] + 'px', height: b[3] - b[1] + 'px' });
      const it = inv.slots[sid]; if (it) { const e = iconEl(it, b[2] - b[0] - 4, b[3] - b[1] - 4); e.style.left = '2px'; e.style.top = '2px'; e.classList.add('fit'); s.appendChild(e); }
      grids.appendChild(s);
    }
    $('.contlabel').textContent = cont ? cont.label : 'NOTHING NEARBY';
    // muñeco
    const zs = $('.zones'); zs.innerHTML = '';
    const pos: Record<Zone, [number, number, string]> = { head: [8, 36, 'l'], torso: [8, 86, 'l'], rarm: [8, 132, 'l'], larm: [124, 132, 'r'], rleg: [8, 192, 'l'], lleg: [124, 192, 'r'] };
    for (const z of ZONES) { const dmg = body.zones[z.id] || 0; const pct = Math.max(0, Math.round(100 - (dmg / (body.maxhp * (z.id === 'torso' || z.id === 'head' ? 1 : 0.5))) * 100));
      const d = document.createElement('div'); d.className = 'zone ' + pos[z.id][2] + (pct < 50 ? ' bad' : pct < 100 ? ' hurt' : '');
      d.style.left = L.doll[0] + pos[z.id][0] + 'px'; d.style.top = L.doll[1] + pos[z.id][1] + 'px';
      d.innerHTML = `${z.name}<br>${pct}%${armorDR(inv, z.id) ? ` <i>DR${armorDR(inv, z.id)}</i>` : ''}`; zs.appendChild(d); }
    const hb = document.createElement('div'); hb.className = 'zone l vida'; hb.style.left = L.doll[0] + 6 + 'px'; hb.style.top = L.doll[3] - 22 + 'px';
    hb.innerHTML = `HEALTH ${body.hp}/${body.maxhp}${body.bleed ? ' <b>BLEEDING</b>' : ''}<br>MENTAL ${sh.mental}`; zs.appendChild(hb);
    stats(); info();
  }
  function stats() {
    const inv = ctx.inv(), sh = ctx.sheet(); const w = activeWeapon(inv); const atk = attackBonus(sh, w);
    const kg = weight(inv), max = carryMax(sh, inv); const def = ctx.enemyDef();
    const wd = w ? ITEMS[w.id].weapon! : null;
    const prev = hover && ITEMS[hover.id].weapon ? attackBonus(sh, hover) : null;
    const pc = (a: number) => Math.round(hitChance(a, def) * 100);
    $('.stats').innerHTML = `<div>WEAPON <b>${w ? ITEMS[w.id].name : 'FISTS'}</b></div>
      <div>HIT vs DEF ${def} <b>${pc(atk)}%</b>${prev !== null && prev !== atk ? ` <em class="${prev > atk ? 'up' : 'dn'}">→ ${pc(prev)}%</em>` : ''}</div>
      <div>DMG <b>${(wd || FISTS).dmg}</b>  AP <b>${(wd || FISTS).ap}</b>  RANGE <b>${(wd || FISTS).range}</b></div>
      <div>DEF <b>${sh.def}</b>  AP/TURN <b>${5 + bon(sh.attrs.AGI)}</b></div>
      <div class="${kg > max ? 'over' : ''}">CARRY <b>${kg.toFixed(1)} / ${max} KG</b>${kg > max ? ' OVERLOADED' : ''}</div>`;
  }
  function info() {
    const it = hover; const el = $('.info');
    if (!it) { el.innerHTML = '<div class="dim">Hover an item.<br><br>Drag to move. R or right-click while dragging: rotate.<br>Double-click: use / equip.</div>'; return; }
    const d = ITEMS[it.id]; const lines = [d.name, '------------------'];
    if (d.weapon) { lines.push(`DMG      ${d.weapon.dmg}`, `AP       ${d.weapon.ap}`, `RANGE    ${d.weapon.range} HEX`); if (d.weapon.mag) lines.push(`AMMO     ${it.ammo ?? 0}/${d.weapon.mag}`); }
    if (d.heal) lines.push(`HEAL     ${d.heal}`); if (d.armor) lines.push(`DR       ${d.armor.dr}`); if (d.bag) lines.push(`GRID     ${d.bag.w}x${d.bag.h}`);
    lines.push(`WEIGHT   ${(d.kg * (it.qty ?? 1)).toFixed(1)} KG`, '', d.desc);
    el.innerHTML = lines.map((l, i) => `<div${i === 0 ? ' class="hl"' : ''}>${l}</div>`).join('');
  }
  // ---------------- arrastre
  function startDrag(ev: PointerEvent, it: ItemInst, el: HTMLElement) {
    if (ev.button !== 0) return; ev.preventDefault();
    const from = locate(it); if (!from) return;
    const r = el.getBoundingClientRect(); const s = S();
    const ghost = el.cloneNode(true) as HTMLElement; ghost.classList.add('ghost'); root.appendChild(ghost);
    drag = { it, from, el: ghost, ox: (ev.clientX - r.left) / s, oy: (ev.clientY - r.top) / s, rot0: it.rot };
    const [w, h] = sizeOf(it); ghost.style.width = w * C - 2 + 'px'; ghost.style.height = h * C - 2 + 'px';
    el.style.opacity = '0.3'; move(ev);
    addEventListener('pointermove', move); addEventListener('pointerup', drop, { once: true }); addEventListener('keydown', rotKey); addEventListener('contextmenu', rotCtx);
  }
  function local(ev: PointerEvent) { const r = root.getBoundingClientRect(); const s = S(); return [(ev.clientX - r.left) / s, (ev.clientY - r.top) / s]; }
  function move(ev: PointerEvent) { if (!drag) return; const [x, y] = local(ev); drag.el.style.left = x - drag.ox + 'px'; drag.el.style.top = y - drag.oy + 'px'; drag.el.style.position = 'absolute'; }
  function rotate() { if (!drag) return; drag.it.rot = !drag.it.rot; const [w, h] = sizeOf(drag.it);
    drag.el.style.width = w * C - 2 + 'px'; drag.el.style.height = h * C - 2 + 'px'; const img = drag.el.querySelector('img')!; img.classList.toggle('rot', drag.it.rot);
    img.style.setProperty('--w', (drag.it.rot ? h * C - 2 : w * C - 2) + 'px'); img.style.setProperty('--h', (drag.it.rot ? w * C - 2 : h * C - 2) + 'px'); [drag.ox, drag.oy] = [drag.oy, drag.ox]; }
  const rotKey = (e: KeyboardEvent) => { if (e.key === 'r' || e.key === 'R') rotate(); };
  const rotCtx = (e: MouseEvent) => { if (drag) { e.preventDefault(); rotate(); } };
  function drop(ev: PointerEvent) {
    removeEventListener('pointermove', move); removeEventListener('keydown', rotKey); removeEventListener('contextmenu', rotCtx);
    if (!drag) return; const d = drag; drag = null; d.el.remove();
    const [x, y] = local(ev); const it = d.it; const inv = ctx.inv();
    const tx = x - d.ox + C / 2, ty = y - d.oy + C / 2;
    let target: Loc | null = null; let gx = 0, gy = 0;
    for (const kind of ['pockets', 'pack', 'cont'] as const) {
      if (kind === 'cont' && !cont) continue; const [x0, y0, gw, gh] = dims(kind); if (!gw) continue;
      if (x >= x0 && x < x0 + gw * C && y >= y0 && y < y0 + gh * C) { target = { kind }; gx = Math.floor((tx - x0) / C); gy = Math.floor((ty - y0) / C); }
    }
    const slotEl = (document.elementsFromPoint(ev.clientX, ev.clientY).find((e) => (e as HTMLElement).dataset?.slot) as HTMLElement | undefined);
    if (slotEl) target = { kind: 'slot', slot: slotEl.dataset.slot as SlotId };
    // soltar en el mismo lugar (un clic, o el primer clic de un doble clic) no es mover: no cuesta AP
    const same = target && target.kind === d.from.kind && (target.kind === 'slot' ? target.slot === (d.from as any).slot : gx === it.x && gy === it.y) && it.rot === d.rot0;
    if (same) { render(); return; }
    // en combate mover cuesta 2 AP: se comprueba ANTES de mover (antes se movía igual aunque no hubiera AP)
    const cost = ctx.inCombat() ? 2 : 0;
    const snap = snapshot();
    if (target && !ctx.canSpend(cost)) { it.rot = d.rot0; ctx.log(cost ? `> Moving items costs ${cost} AP, on your turn.` : '> You cannot do that now.'); render(); return; }
    const ok = target && place(it, d.from, target, gx, gy);
    if (!ok) it.rot = d.rot0;
    if (ok && cost) ctx.spendAP(cost);
    if (ok) { if (cont && (d.from.kind === 'cont' || target!.kind === 'cont')) commit(snap); else ctx.save(); }
    void inv; render();
  }
  // ---------------- contenedores compartidos: cada cambio se confirma contra lo que hay de verdad
  function snapshot() { const inv = ctx.inv(); return { inv: JSON.stringify({ pockets: inv.pockets, pack: inv.pack, slots: inv.slots }), cont: cont ? JSON.parse(JSON.stringify(cont.items)) as ItemInst[] : [] }; }
  function commit(snap: ReturnType<typeof snapshot>) {
    if (!cont) return; const c = cont; const before = new Map(snap.cont.map((i) => [i.uid, i]));
    const after = c.items; const afterIds = new Set(after.map((i) => i.uid));
    const removed = snap.cont.filter((i) => !afterIds.has(i.uid)).map((i) => i.uid);
    // nuevos (los puse yo) y movidos dentro de la caja (solo cuentan si siguen ahí: si otro se los llevó, no reaparecen)
    const added = after.filter((i) => !before.has(i.uid));
    const moved = after.filter((i) => { const b = before.get(i.uid); return b && (b.x !== i.x || b.y !== i.y || b.rot !== i.rot || b.qty !== i.qty); });
    ctx.save();
    ctx.commitContainer(c.id, removed, added, moved).then((ok) => {
      if (ok) { if (removed.length) sfx('pickup'); return; }
      // alguien se lo llevó primero: se deshace lo que hice
      const inv = ctx.inv(); const o = JSON.parse(snap.inv); inv.pockets = o.pockets; inv.pack = o.pack; inv.slots = o.slots;
      ctx.save(); ctx.log('> Someone else took it first.'); render();
    });
  }
  function takeOne(it: ItemInst) {
    if (!cont) return; if (!ctx.canSpend(ctx.inCombat() ? 2 : 0)) { ctx.log('> Taking items costs 2 AP, on your turn.'); return; }
    const snap = snapshot(); const inv = ctx.inv(); const [pw, ph] = packSize(inv);
    const keep = { x: it.x, y: it.y, rot: it.rot };
    if (ITEMS[it.id].bag && !inv.slots.back) { inv.slots.back = Object.assign(it, { x: -1, y: -1, rot: false }); if (ctx.inCombat()) ctx.spendAP(2); cont.items.splice(cont.items.indexOf(it), 1); commit(snap); render(); ctx.log(`> You put on the ${ITEMS[it.id].name}.`); return; }
    if (!(stackInto(inv, it) || (pw && autoPlace(inv.pack, pw, ph, it)) || autoPlace(inv.pockets, 4, 2, it))) { Object.assign(it, keep); ctx.log('> No room.'); commit(snap); render(); return; }
    if (ctx.inCombat()) ctx.spendAP(2);
    cont.items.splice(cont.items.indexOf(it), 1); commit(snap); render();
  }
  function locate(it: ItemInst): Loc | null {
    const inv = ctx.inv();
    if (inv.pockets.includes(it)) return { kind: 'pockets' }; if (inv.pack.includes(it)) return { kind: 'pack' };
    if (cont && cont.items.includes(it)) return { kind: 'cont' };
    for (const k of Object.keys(inv.slots) as SlotId[]) if (inv.slots[k] === it) return { kind: 'slot', slot: k };
    return null;
  }
  function place(it: ItemInst, from: Loc, to: Loc, gx: number, gy: number): boolean {
    const inv = ctx.inv();
    if (to.kind === 'slot') {
      if (!SLOT_OK[to.slot](it.id)) { ctx.log(`> ${ITEMS[it.id].name} doesn't go there.`); return false; }
      if (to.slot === 'back' && inv.pack.length && from.kind !== 'slot') { ctx.log('> Empty your backpack before swapping it.'); return false; }
      const prev = inv.slots[to.slot]; if (prev && prev !== it) {
        // intercambio: lo anterior vuelve a donde estaba el nuevo
        detach(it, from); inv.slots[to.slot] = it; if (!putInto(prev, from)) { if (!autoPlace(inv.pockets, 4, 2, prev) && !(packSize(inv)[0] && autoPlace(inv.pack, ...packSize(inv), prev))) { inv.slots[to.slot] = prev; putInto(it, from); return false; } }
        return true;
      }
      if (from.kind === 'slot' && from.slot === 'back' && inv.pack.length) { ctx.log('> Empty your backpack first.'); return false; }
      detach(it, from); inv.slots[to.slot] = it; return true;
    }
    const list = listFor(to)!; const [, , gw, gh] = dims(to.kind);
    if (from.kind === 'slot' && from.slot === 'back' && to.kind === 'pack') return false;
    // apilar munición igual
    const under = list.find((o) => o.uid !== it.uid && o.id === it.id && ITEMS[it.id].stack && gx >= o.x && gx < o.x + sizeOf(o)[0] && gy >= o.y && gy < o.y + sizeOf(o)[1]);
    if (under) { detach(it, from); under.qty = (under.qty || 0) + (it.qty || 0); return true; }
    if (!fits(list, gw, gh, it, gx, gy)) return false;
    detach(it, from); it.x = gx; it.y = gy; list.push(it); return true;
  }
  function detach(it: ItemInst, from: Loc) {
    const inv = ctx.inv();
    if (from.kind === 'slot') { if (inv.slots[from.slot] === it) delete inv.slots[from.slot]; return; }
    const l = listFor(from)!; const i = l.indexOf(it); if (i >= 0) l.splice(i, 1);
  }
  function putInto(it: ItemInst, loc: Loc): boolean {
    const inv = ctx.inv(); if (loc.kind === 'slot') { if (!SLOT_OK[loc.slot](it.id)) return false; inv.slots[loc.slot] = it; return true; }
    const [, , gw, gh] = dims(loc.kind); return autoPlace(listFor(loc)!, gw, gh, it);
  }
  $('.done').onclick = () => ui.close();
  $('.take').onclick = () => {
    if (!cont) return; if (!ctx.canSpend(ctx.inCombat() ? 2 : 0)) { ctx.log('> Taking items costs 2 AP, on your turn.'); return; }
    if (ctx.inCombat()) ctx.spendAP(2);
    const snap = snapshot();
    const inv = ctx.inv(); let n = 0;
    // primero las mochilas: si no llevas, te pones la primera (no cabe en los bolsillos)
    const items = [...cont.items].sort((a, b) => (ITEMS[b.id].bag ? 1 : 0) - (ITEMS[a.id].bag ? 1 : 0));
    for (const it of items) {
      const keep = { x: it.x, y: it.y, rot: it.rot }; const [pw, ph] = packSize(inv);
      const tryPut = () => (ITEMS[it.id].bag && !inv.slots.back ? (inv.slots.back = Object.assign(it, { x: -1, y: -1, rot: false }), true) : false) || stackInto(inv, it) || (pw && autoPlace(inv.pack, pw, ph, it)) || autoPlace(inv.pockets, 4, 2, it);
      if (tryPut()) { cont.items.splice(cont.items.indexOf(it), 1); n++; } else Object.assign(it, keep);   // sin lugar: se queda igual en la caja
    }
    if (cont.items.length) ctx.log(`> Took ${n}. No room for the rest.`); else ctx.log(`> Took everything from ${cont.label}.`);
    commit(snap); render();
  };
  let open = false;
  const ui: InvUI = {
    open(c) { cont = c; open = true; root.classList.remove('hidden'); render(); },
    close() { open = false; cont = undefined; root.classList.add('hidden'); },
    isOpen: () => open, refresh() { if (open) render(); },
    containerId: () => (open && cont ? cont.id : undefined),
    syncContainer(items) {
      if (!cont || drag || JSON.stringify(items) === JSON.stringify(cont.items)) return;
      cont.items = JSON.parse(JSON.stringify(items)); render();
    },
  };
  return ui;
}
