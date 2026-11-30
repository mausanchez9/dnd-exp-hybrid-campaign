// Trueque entre reclusos al estilo Fallout 2: dos columnas, ambos marcan READY y el intercambio se hace en dos fases
// (cada lado comprueba que puede cumplir y luego cada lado aplica el suyo), para que nadie pierda ni duplique objetos.
import type { Game } from './game';
import type { Trade } from './net';
import { ITEMS, type ItemInst } from './data';
import { autoPlace, removeItem, packSize, type Inv } from './inventory';
import { hexDist } from './hex';
import { sfx } from './sfx';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
export const TRADE_RANGE = 2;

export class Trading {
  private el: HTMLElement; private sig = ''; private seenEnd = new Set<string>(); private applied = new Set<string>(); private busy = false; private dirty = false;
  constructor(private g: Game) {
    this.el = document.createElement('div'); this.el.id = 'trade'; this.el.className = 'hidden';
    document.getElementById('stage')!.appendChild(this.el);
    this.el.addEventListener('click', (ev) => this.onClick(ev.target as HTMLElement));
    this.el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  }
  private me() { return this.g.net.uid; }
  /** el trueque activo en el que participo */
  mine(): Trade | undefined { return Object.values(this.g.world.trades || {}).find((t) => t && (t.a === this.me() || t.b === this.me()) && t.state !== 'cancel'); }
  private side(t: Trade) { return t.a === this.me() ? 'A' : 'B'; }
  private set(t: Trade, patch: Partial<Trade>) { for (const [k, v] of Object.entries(patch)) this.g.net.setWorld(`trades/${t.id}/${k}`, v as unknown); }

  /** clic sobre otro recluso: pedirle un trueque */
  request(uid: string) {
    const g = this.g, other = g.players[uid];
    if (!other || other.dm || other.dead || g.save.body.dead) return;
    if (g.combat()) return g.localLog('> No bartering during combat.');
    if (this.mine()) return g.localLog('> Finish your current barter first.');
    if (Object.values(g.world.trades || {}).some((t) => t && (t.a === uid || t.b === uid) && t.state !== 'cancel')) return g.localLog(`> ${other.name} is busy bartering.`);
    const a = g.hexOf(g.myId()), b = g.hexOf('p:' + uid);
    if (!a || !b || other.map !== g.board?.data.id || hexDist(a, b) > TRADE_RANGE) return g.localLog(`> Get closer to ${other.name} to barter.`);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const t: Trade = { id, a: this.me(), b: uid, an: g.sheet.name, bn: other.name, map: g.board!.data.id, state: 'ask', t: Date.now() };
    g.net.setWorld(`trades/${id}`, t); g.localLog(`> You offer to barter with ${other.name}.`);
  }

  /** se llama en cada cambio del mundo */
  update() {
    // guardar() publica la ficha y eso vuelve a llamar a update() al instante: sin este candado se aplicaba dos veces
    if (this.busy) { this.dirty = true; return; } this.busy = true;
    try { for (let i = 0; i < 6; i++) { this.dirty = false; this.step(); if (!this.dirty) break; } } finally { this.busy = false; }
  }
  private step() {
    const t = this.mine();
    // un trueque que terminó o se canceló: avisar una vez y limpiar
    for (const x of Object.values(this.g.world.trades || {})) if (x && (x.a === this.me() || x.b === this.me()) && x.state === 'cancel' && !this.seenEnd.has(x.id)) {
      this.seenEnd.add(x.id); this.g.localLog(`> Barter cancelled${x.reason ? ': ' + x.reason : '.'}`);
      if (x.a === this.me()) setTimeout(() => this.g.net.setWorld(`trades/${x.id}`, null), 300);
    }
    if (!t) { this.hide(); return; }
    // se rompe si empieza un combate o alguien se aleja
    if (t.state === 'open' || t.state === 'ask') {
      const a = this.g.hexOf('p:' + t.a), b = this.g.hexOf('p:' + t.b), pa = this.g.players[t.a], pb = this.g.players[t.b];
      const far = !a || !b || pa?.map !== t.map || pb?.map !== t.map || hexDist(a, b) > TRADE_RANGE + 1;
      if (this.g.combat() || far) { if (this.side(t) === 'A') this.set(t, { state: 'cancel', reason: this.g.combat() ? 'combat started' : 'too far apart' }); return; }
    }
    if (t.state === 'check') this.check(t);
    if (t.state === 'apply') this.apply(t);
    this.render(t);
  }

  // ---------------- dos fases
  /** fase 1: ¿mis objetos ofrecidos siguen conmigo y me caben los suyos? */
  private check(t: Trade) {
    const s = this.side(t); if ((s === 'A' ? t.okA : t.okB)) { if (t.okA && t.okB && s === 'A') this.set(t, { state: 'apply' }); return; }
    const why = this.cannot(t);
    if (why) { this.set(t, { state: 'cancel', reason: why }); return; }
    this.set(t, s === 'A' ? { okA: true } : { okB: true });
    const other = s === 'A' ? t.okB : t.okA; if (other) this.set(t, { state: 'apply' });
  }
  private cannot(t: Trade): string | null {
    const s = this.side(t); const mine = (s === 'A' ? t.offerA : t.offerB) || []; const theirs = (s === 'A' ? t.offerB : t.offerA) || [];
    const inv = this.g.save.inv; const all = allItems(inv);
    for (const it of mine) if (!all.some((x) => x.uid === it.uid)) return `${this.g.sheet.name} no longer has the ${ITEMS[it.id].name}`;
    const sim = clone(inv); for (const it of mine) removeItem(sim, it.uid);
    if (!placeAll(sim, theirs.map((x) => clone(x)))) return `no room in ${this.g.sheet.name}'s pockets`;
    return null;
  }
  /** fase 2: cada lado entrega lo suyo y recibe lo del otro, una sola vez */
  private apply(t: Trade) {
    const s = this.side(t); if ((s === 'A' ? t.doneA : t.doneB) || this.applied.has(t.id)) { if (t.doneA && t.doneB && s === 'A') this.finish(t); return; }
    this.applied.add(t.id);
    const mine = (s === 'A' ? t.offerA : t.offerB) || []; const theirs = (s === 'A' ? t.offerB : t.offerA) || [];
    const inv = this.g.save.inv;
    for (const it of mine) removeItem(inv, it.uid);
    placeAll(inv, theirs.map((x) => clone(x)));
    this.set(t, s === 'A' ? { doneA: true } : { doneB: true });
    this.g.persist(); this.g.updateHud(); this.g.inv.refresh();
    if (s === 'A' ? t.doneB : t.doneA) this.finish(t);
  }
  private finish(t: Trade) {
    if (this.seenEnd.has(t.id)) return; this.seenEnd.add(t.id);
    const n = (o?: ItemInst[]) => (o || []).map((i) => ITEMS[i.id].name + (i.qty ? ' x' + i.qty : '')).join(', ') || 'nothing';
    this.g.net.log(`> Barter: ${t.an} gives ${n(t.offerA)} · ${t.bn} gives ${n(t.offerB)}.`);
    setTimeout(() => this.g.net.setWorld(`trades/${t.id}`, null), 300);
  }

  // ---------------- interfaz
  private hide() { this.el.classList.add('hidden'); this.sig = ''; }
  private render(t: Trade) {
    const s = this.side(t); const meName = s === 'A' ? t.an : t.bn, other = s === 'A' ? t.bn : t.an;
    const myOffer = (s === 'A' ? t.offerA : t.offerB) || [], theirOffer = (s === 'A' ? t.offerB : t.offerA) || [];
    const myReady = s === 'A' ? t.readyA : t.readyB, theirReady = s === 'A' ? t.readyB : t.readyA;
    const stock = allItems(this.g.save.inv).filter((i) => !myOffer.some((o) => o.uid === i.uid));
    const sig = JSON.stringify([t, stock.map((i) => [i.uid, i.qty, i.ammo, i.uses])]); if (sig === this.sig) return; this.sig = sig;
    this.el.classList.remove('hidden');
    if (t.state === 'ask') {
      this.el.innerHTML = s === 'B'
        ? `<div class="plate">BARTER REQUEST</div><div class="scr"><p>${esc(other)} wants to barter with you.</p><div class="row"><button class="key acc">ACCEPT</button><button class="key cancel">DECLINE</button></div></div>`
        : `<div class="plate">BARTER REQUEST</div><div class="scr"><p>Waiting for ${esc(other)}…</p><div class="row"><button class="key cancel">CANCEL</button></div></div>`;
      if (s === 'B' && !this.el.classList.contains('small')) sfx('beep');
      this.el.className = 'small'; return;
    }
    this.el.className = '';
    const busy = t.state === 'check' || t.state === 'apply';
    this.el.innerHTML = `<div class="plate">BARTER // ${esc(meName)} ⇄ ${esc(other)}</div>
      <div class="cols">
        <div class="col"><h4>YOUR GEAR</h4><div class="list">${stock.map((i) => row(i, 'add')).join('') || '<p class="dim">Empty.</p>'}</div></div>
        <div class="col"><h4>YOU OFFER ${myReady ? '<b>✓ READY</b>' : ''}</h4><div class="list">${myOffer.map((i) => row(i, 'del')).join('') || '<p class="dim">Click your gear to offer it.</p>'}</div></div>
        <div class="col"><h4>${esc(other)} OFFERS ${theirReady ? '<b>✓ READY</b>' : ''}</h4><div class="list">${theirOffer.map((i) => row(i, '')).join('') || '<p class="dim">Nothing yet.</p>'}</div></div>
      </div>
      <div class="row">${busy ? '<span class="dim">TRADING…</span>' : `<button class="key ready${myReady ? ' on' : ''}">${myReady ? 'UNREADY' : 'READY'}</button><button class="key cancel">CANCEL</button>`}</div>`;
  }
  private onClick(el: HTMLElement) {
    const t = this.mine(); if (!t) return; const s = this.side(t);
    if (el.closest('.acc')) return this.set(t, { state: 'open' });
    if (el.closest('.cancel')) return this.set(t, { state: 'cancel', reason: `${this.g.sheet.name} walked away` });
    if (t.state !== 'open') return;
    const key = s === 'A' ? 'offerA' : 'offerB'; const offer = ((s === 'A' ? t.offerA : t.offerB) || []).slice();
    const r = el.closest('[data-add],[data-del]') as HTMLElement | null;
    if (r) {
      if (r.dataset.add) { const it = allItems(this.g.save.inv).find((i) => i.uid === r.dataset.add); if (it) offer.push(clone(it)); }
      else { const i = offer.findIndex((o) => o.uid === r.dataset.del); if (i >= 0) offer.splice(i, 1); }
      // cualquier cambio en las ofertas obliga a confirmar de nuevo
      return this.set(t, { [key]: offer, readyA: false, readyB: false } as Partial<Trade>);
    }
    if (el.closest('.ready')) {
      const now = !(s === 'A' ? t.readyA : t.readyB);
      if (now) { const why = this.cannot(t); if (why) return this.g.localLog(`> Can't accept: ${why}.`); }
      const other = s === 'A' ? t.readyB : t.readyA;
      if (now && other) return this.set(t, { [s === 'A' ? 'readyA' : 'readyB']: true, state: 'check' } as Partial<Trade>);
      this.set(t, { [s === 'A' ? 'readyA' : 'readyB']: now } as Partial<Trade>);
    }
  }
}

function row(i: ItemInst, act: 'add' | 'del' | '') {
  const d = ITEMS[i.id]; const n = i.qty ? `x${i.qty}` : i.ammo !== undefined && d.weapon?.mag ? `${i.ammo}/${d.weapon.mag}` : i.uses && (d.uses || 0) > 1 ? `${i.uses}u` : '';
  return `<div class="it${act ? ' act' : ''}"${act ? ` data-${act}="${i.uid}"` : ''}><img src="${import.meta.env.BASE_URL}icons/${d.icon}.png"><span>${esc(d.name)}</span><small>${n}</small></div>`;
}
export function allItems(inv: Inv): ItemInst[] { return [...inv.pockets, ...inv.pack, ...(Object.values(inv.slots).filter(Boolean) as ItemInst[])]; }
/** acomoda objetos en bolsillos y luego mochila; false si alguno no cabe */
function placeAll(inv: Inv, items: ItemInst[]) {
  for (const it of items) { const [pw, ph] = packSize(inv); if (!autoPlace(inv.pockets, 4, 2, it) && !(pw && autoPlace(inv.pack, pw, ph, it))) return false; }
  return true;
}
