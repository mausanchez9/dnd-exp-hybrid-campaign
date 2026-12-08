// Paneles de hardware (DOM): menú/DM, habilidades, ficha, mapa, apuntar, dados, avisos, tooltip.
import type { Game } from './game';
import type { Hex } from './hex';
import { ITEMS, lookForName, SKILLS, ATTRS, ATTR_ES, ENEMIES, ZONES, LOOKS, bon, enemyTag, parseSheet, type Zone } from './data';
import { emptyWorld } from './net';
import { sfx, sound } from './sfx';
import { NARRATORS } from './npc';

export const SKILL_ATTR: Record<string, string> = Object.fromEntries(SKILLS.map((s) => [s[0], s[2]]));
const layer = () => document.getElementById('panels')!;
let current: { el: HTMLElement; refresh?: () => void } | null = null;
export function closeAll() { if (current) { current.el.remove(); current = null; } }
export function refreshOpen(_g: Game) { current?.refresh?.(); }
export function isOpen(title: string) { return !!current && current.el.querySelector('.plate')?.textContent?.startsWith(title) === true; }

export function panel(title: string, w: number, h: number, body: string, refresh?: (el: HTMLElement) => void) {
  closeAll();
  const el = document.createElement('div'); el.className = 'hw'; el.style.width = w + 'px'; el.style.minHeight = h + 'px';
  el.style.left = (640 - w) / 2 + 'px'; el.style.top = Math.max(8, (310 - h) / 2) + 'px';
  el.innerHTML = `<div class="plate">${title}<span class="x">×</span></div><div class="scr">${body}</div>`;
  el.querySelector('.x')!.addEventListener('click', closeAll);
  layer().appendChild(el); current = { el, refresh: refresh ? () => refresh(el) : undefined }; refresh?.(el); return el;
}
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function message(_g: Game, title: string, text: string) {
  panel(title, 300, 120, `<p class="pre">${esc(text)}</p><div class="row"><button class="key ok">OK</button></div>`).querySelector('.ok')!.addEventListener('click', closeAll);
}
export function confirm(_g: Game, title: string, text: string, yes: () => void) {
  const el = panel(title, 280, 110, `<p class="pre">${esc(text)}</p><div class="row"><button class="key y">YES</button><button class="key n">NO</button></div>`);
  el.querySelector('.y')!.addEventListener('click', () => { closeAll(); yes(); }); el.querySelector('.n')!.addEventListener('click', closeAll);
}

// ------------------------------------------------------------------ apuntar (disparo apuntado al estilo Fallout)
export function aim(_g: Game, t: { target: string; def: number; cover: number; cost: number; chance: (mod: number) => number; talk?: () => void }, fire: (z: Zone | null) => void) {
  const pc = (m: number) => Math.round(t.chance(m) * 100);
  const rows = ZONES.map((z) => `<button class="zonebtn" data-z="${z.id}"><span>${z.name}</span><b>${pc(z.mod)}%</b></button>`).join('');
  const el = panel(`TARGET // ${esc(t.target)}`, 320, 170, `
    <div class="aim"><div class="aimdoll"><img src="${import.meta.env.BASE_URL}ui/doll_holo.png">${rows}</div>
    <div class="aimside"><p>DEF ${t.def}${t.cover ? ` +${t.cover} COVER` : ''}</p><button class="key big fire">FIRE ${pc(0)}%<br><small>${t.cost} AP · RANDOM ZONE</small></button>
    ${t.talk ? '<button class="key talk">TALK DOWN · 3 AP<br><small>PERSUASION 12</small></button>' : ''}
    <p class="dim">Aimed shot: +1 AP.<br>Head ×1.5 damage.<br>Legs slow, arms disarm.</p></div></div>`);
  el.querySelector('.talk')?.addEventListener('click', () => { closeAll(); t.talk!(); });
  el.querySelector('.fire')!.addEventListener('click', () => { closeAll(); fire(null); });
  el.querySelectorAll('.zonebtn').forEach((b) => b.addEventListener('click', () => { closeAll(); fire((b as HTMLElement).dataset.z as Zone); }));
}

// ------------------------------------------------------------------ dados
let diceT: number | undefined;
export function dice(d: { d: number; mod: number; vs?: number; who: string; crit?: string }) {
  let el = document.getElementById('dice'); if (!el) { el = document.createElement('div'); el.id = 'dice'; document.getElementById('stage')!.appendChild(el); }
  el.className = 'show'; clearTimeout(diceT); let n = 0; sfx('dice');
  const roll = () => { n++; const v = n < 10 ? 1 + Math.floor(Math.random() * 20) : d.d;
    el!.innerHTML = `<div class="d20 ${n >= 10 ? d.crit || '' : ''}"><span>${v}</span></div><div class="dl">${esc(d.who)}<br>${n >= 10 ? `${d.d} ${d.mod >= 0 ? '+' : ''}${d.mod} = ${d.d + d.mod}${d.vs !== undefined ? ` vs ${d.vs}` : ''}` : 'ROLLING...'}</div>`;
    if (n < 10) diceT = window.setTimeout(roll, 45 + n * 8); else diceT = window.setTimeout(() => (el!.className = ''), 2200); };
  roll();
}

// ------------------------------------------------------------------ tooltip
export function tooltip(g: Game, h: Hex | undefined, x: number, y: number) {
  const el = document.getElementById('tip')!; const b = g.board; if (!h || !b) { el.style.display = 'none'; return; }
  let txt = '', sub = '';
  const actor = [...b.actors.values()].find((a) => a.hex === h && (b.isVisible(h) || g.dm));
  if (actor && actor.id.startsWith('n:')) { txt = actor.label.textContent || 'NPC'; sub = 'TALK'; }
  else if (actor && actor.id.startsWith('e:') && g.world.enemies[actor.id.slice(2)]?.surrendered) { txt = ENEMIES[g.world.enemies[actor.id.slice(2)].kind].name; sub = 'SURRENDERED · TALK'; }
  else if (actor && actor.id.startsWith('e:')) { const e = g.world.enemies[actor.id.slice(2)]; const d = ENEMIES[e.kind];
    if (g.dm) { txt = `${enemyTag(e.id)} · ${d.name}`; sub = e.dead ? 'DEAD' : `${e.hp}/${e.maxhp} HP · ${g.sel === actor.id ? 'SELECTED' : 'CLICK: SELECT'}`; }
    else { txt = d.name; sub = e.dead ? 'DEAD · LOOT' : `${hpWord(e.hp, e.maxhp)} · ATTACK`; } }
  else if (actor && actor.id.startsWith('p:') && actor.id !== g.myId()) { const p = g.players[actor.id.slice(2)]; txt = p?.name || ''; sub = p ? hpWord(p.hp, p.maxhp) : '';
    if (!g.dm && p && !p.dead) sub += ' · CLICK: BARTER';
    if (g.dm && g.sel && p && !p.dead) sub += ` · R-CLICK: ${enemyTag(g.sel.slice(2))} ATTACKS`; }
  else if (h.door) { const d = b.data.doors[h.door]; txt = d.label || 'DOOR'; sub = b.doorOpen[h.door] ? 'OPEN · SHIFT+CLICK CLOSES' : d.locked && !g.unlocked(h.door) ? 'LOCKED' : 'CLOSED · OPEN'; }
  else { const ci = b.rectAt(h.wx, h.wy, b.data.containers.map((c) => c.rect), 0.7); if (ci >= 0) { txt = b.data.containers[ci].label; sub = 'OPEN · LOOK'; }
    const ex = b.data.exits.find((e) => Math.hypot(h.wx - e.at[0], h.wy - e.at[1]) < 0.9); if (ex) { txt = '→ ' + ex.label; sub = b.doorOpen[ex.door] ? 'EXIT' : 'DOOR CLOSED'; }
    if (b.data.board && b.rectAt(h.wx, h.wy, [b.data.board.rect], 0.4) >= 0) { txt = b.data.board.label; sub = 'BOARD'; }
    const tm = (b.data.terminals || []).find((t) => b.rectAt(h.wx, h.wy, [t.rect], 1.0) >= 0);
    if (tm) { txt = tm.label; sub = tm.id.startsWith('st_') ? (g.world.ship?.stations?.[tm.id.slice(3) as 'eng'] ? 'STATION TAKEN · OPEN BRIDGE' : 'TAKE THIS STATION') : 'USE'; } }
  if (!txt) { el.style.display = 'none'; return; }
  el.style.display = 'block'; el.style.left = Math.min(x + 10, 560) + 'px'; el.style.top = Math.max(0, y - 22) + 'px';
  el.innerHTML = `<b>${esc(txt)}</b><br>${esc(sub)}`;
}
const hpWord = (hp: number, max: number) => hp <= 0 ? 'DOWN' : hp >= max ? 'UNHURT' : hp > max * 0.6 ? 'WOUNDED' : hp > max * 0.3 ? 'BADLY HURT' : 'NEAR DEATH';

// ------------------------------------------------------------------ habilidades
export function skills(g: Game) {
  const s = g.sheet;
  const rows = SKILLS.map(([en, , a]) => { const m = bon(s.attrs[a as keyof typeof s.attrs]) + (s.skills[en] || 0);
    return `<button class="skill" data-k="${en}"><span>${en}</span><small>${a}</small><b>+${m}</b></button>`; }).join('');
  const el = panel('SKILLS // ROLL d20', 300, 200, `<div class="skills">${rows}</div>
    <div class="row"><label>DC <input class="dc" size="3" placeholder="—"></label>${g.dm ? '<label><input type="checkbox" class="sec"> SECRET</label>' : ''}</div>`);
  el.querySelectorAll('.skill').forEach((b) => b.addEventListener('click', () => {
    const dc = (el.querySelector('.dc') as HTMLInputElement).value; const sec = !!(el.querySelector('.sec') as HTMLInputElement)?.checked;
    g.skillRoll((b as HTMLElement).dataset.k!, dc ? +dc : null, `rolls ${(b as HTMLElement).dataset.k}`, sec);
  }));
}

// ------------------------------------------------------------------ ficha
export function charPanel(g: Game) {
  const s = g.sheet, b = g.save.body;
  const at = ATTRS.map((a) => `<div class="at"><b>${s.attrs[a]}</b><small>${ATTR_ES[a].toUpperCase().slice(0, 6)}</small><i>+${bon(s.attrs[a])}</i></div>`).join('');
  const sk = SKILLS.filter(([en]) => s.skills[en]).map(([en]) => `${en} ${s.skills[en]}`).join(' · ') || 'NO TRAINED SKILLS';
  const el = panel(`INMATE FILE // ${esc(s.name)}`, 380, 250, `
    <div class="sub">${esc([s.id, s.origin, s.background, s.station].filter(Boolean).join(' · ') || 'NO FILE IMPORTED')}</div>
    <div class="attrs">${at}</div>
    <p>HEALTH ${b.hp}/${b.maxhp} · DEFENSE ${s.def} · INITIATIVE ${s.ini >= 0 ? '+' : ''}${s.ini} · CARRY ${s.carry} KG · MENTAL ${s.mental}</p>
    <p class="dim">${esc(sk)}</p><p class="dim">${esc(s.traits.join(' · '))}</p>
    <div class="looks">${LOOKS.map((l) => `<button class="look${(g.save.look || 'inmate') === l.id ? ' on' : ''}" data-look="${l.id}" title="${l.label}"><i style="background-image:url(${import.meta.env.BASE_URL}sprites/${l.id}_idle.png)"></i><small>${l.label}</small></button>`).join('')}</div>
    <details><summary>IMPORT INMATE FILE</summary><textarea class="imp" rows="4" placeholder="Paste the text from the Inmate Registry (Copiar)"></textarea><button class="key doimp">IMPORT</button><span class="msg"></span></details>`);
  el.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', async () => { await g.setLook((b as HTMLElement).dataset.look!); charPanel(g); }));
  el.querySelector('.doimp')!.addEventListener('click', async () => {
    const t = (el.querySelector('.imp') as HTMLTextAreaElement).value; const sh = parseSheet(t, g.sheet.name);
    if (!sh) { (el.querySelector('.msg') as HTMLElement).textContent = 'NOT AN INMATE FILE'; return; }
    g.save.sheet = sh; g.save.body.maxhp = sh.hp; g.save.body.hp = Math.min(g.save.body.hp, sh.hp) || sh.hp; g.persist(); g.grantBackground(); { const lk = lookForName(sh.name); if (lk) await g.setLook(lk); } g.updateHud(); g.inv.refresh(); charPanel(g);
  });
}

// ------------------------------------------------------------------ mapa
export function mapPanel(g: Game) {
  const names: Record<string, string> = { blockc: 'CELL BLOCK C', corridor: 'MAIN CORRIDOR', infirmary: 'INFIRMARY', mess: 'MESS HALL', control: 'CONTROL ROOM', yard: 'EXERCISE YARD', guard: 'GUARD ROOM', hangar: 'HANGAR BAY', mlr7: 'MLR-7 (SHIP)' };
  panel('FACILITY MAP // TERRA PENAL', 320, 290, '', (el) => {
    const who = (m: string) => Object.values(g.players).filter((p) => p.map === m).map((p) => esc(p.name) + (p.dm ? '*' : '')).join(', ') || '—';
    el.querySelector('.scr')!.innerHTML = Object.entries(names).map(([k, v]) => `<div class="maprow${g.board?.data.id === k ? ' here' : ''}"><b>${v}</b><span>${who(k)}</span>${g.dm && g.board?.data.id !== k ? `<button class="key go" data-map="${k}">GO</button>` : ''}</div>`).join('')
      + `<p class="dim">BLOCK C ⇄ MAIN CORRIDOR ⇄ INFIRMARY · MESS · CONTROL · GUARD ROOM · YARD ⇄ HANGAR<br>Arrows/WASD pan the view · C recenters.${g.dm ? '<br>DM: GO jumps to that map.' : ''}</p>`;
    el.querySelectorAll('.go').forEach((b) => b.addEventListener('click', () => { const m = (b as HTMLElement).dataset.map!; closeAll(); g.dmGoto(m); }));
  });
}

// ------------------------------------------------------------------ menú / DM
export function menu(g: Game) {
  if (!g.dm) {
    const el = panel('MENU', 280, 170, `<p class="pre">I  inventory      SPACE  end turn
R  reload         1-4    quick slots
C  recenter       WASD   pan the view
Right-click while dragging: rotate.
Click another inmate: barter.</p>
<div class="row"><button class="key fog">EXPLORED MAP: RESET</button></div>${soundRow()}`);
    bindSound(g, el);
    el.querySelector('.fog')!.addEventListener('click', () => { localStorage.removeItem('nox-explored-' + g.board!.data.id); location.reload(); });
    return el;
  }
  panel('DM CONSOLE', 380, 230, '', (el) => {
    const c = g.combat();
    const ents = Object.values(g.world.enemies || {}).filter((e) => e.map === g.board?.data.id)
      .map((e) => `<div class="ent"><span><b>${enemyTag(e.id)}</b> ${ENEMIES[e.kind].name}</span><b>${e.dead ? 'DEAD' : e.hp + '/' + e.maxhp}</b><button data-e="${e.id}" data-d="-1">−</button><button data-e="${e.id}" data-d="1">+</button></div>`).join('');
    const pls = Object.values(g.players).filter((p) => !p.dm).map((p) => `<div class="pl"><span>${esc(p.name)} <small>${p.aboard ? 'MLR-7' : p.map}</small></span><b>${p.dead ? 'DEAD' : p.hp + '/' + p.maxhp}</b>`
      + `<button data-p="${p.uid}" data-k="heal">+5</button><button data-p="${p.uid}" data-k="full">FULL</button><button data-p="${p.uid}" data-k="revive">REV</button><button data-p="${p.uid}" data-k="msg">MSG</button><button data-p="${p.uid}" data-k="give">GIVE</button></div>`).join('');
    el.querySelector('.scr')!.innerHTML = `
      <div class="row"><button class="key cb">${c ? 'END COMBAT' : 'START COMBAT'}</button><button class="key ai">${c && c.ai ? 'ENEMY AI: ON' : 'ENEMY AI: OFF'}</button>
      <button class="key sec">${g.secret ? 'SECRET ROLLS: ON' : 'SECRET ROLLS: OFF'}</button><button class="key fog">${g.fogDM ? 'FOG: PLAYER VIEW' : 'FOG: OFF'}</button></div>
      ${c ? `<p>ROUND ${c.round} · ${c.phase === 'team' ? `<b>TEAM PHASE</b> · ${Object.keys(c.done || {}).length}/${Object.keys(c.pap || {}).length} DONE` : `TURN: <b>${esc(g.entity(c.order[c.turn]).name)}</b> · ${c.ap} AP`} <button class="key nt">${c.phase === 'team' ? 'END TEAM PHASE' : 'NEXT TURN'}</button></p>` : ''}
      ${(() => { const o = Object.values(g.world.combats || {}).filter((x) => x?.active && x.map !== g.board?.data.id); return o.length ? `<p>OTHER FIGHTS: ${o.map((x) => `<b>${esc(x.map.toUpperCase())}</b> R${x.round} <button class="key go" data-go="${x.map}">GO</button>`).join(' · ')}</p>` : ''; })()}
      <h4>ENEMIES HERE</h4>${ents || '<p class="dim">none</p>'}
      <h4>INMATES</h4>${pls || '<p class="dim">none online</p>'}
      <div class="row"><button class="key cells">OPEN ALL CELLS</button><button class="key br">SPAWN BRANN</button><button class="key rs">RESET WORLD</button></div>
      ${soundRow()}
      <h4>TALK AS <small class="dim">(portrait on every screen in this map)</small></h4>
      <div class="row echo"><select class="tn">${Object.entries(NARRATORS).map(([k, n]) => `<option value="${k}">${esc(n.name)}</option>`).join('')}</select><input class="tt" maxlength="300" placeholder="what they say"><button class="key ts">SHOW</button></div>
      <h4>ECHOES <small class="dim">(secret)</small></h4>
      <div class="row echo"><select class="eu"><option value="">— nobody —</option>${Object.values(g.players).filter((p) => !p.dm).map((p) => `<option value="${p.uid}"${g.world.echoes?.uid === p.uid ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <b>RES ${g.world.echoes?.res || 0}</b><button class="key er">RES +1</button>${g.world.echoes?.boost ? '<small>+3 ARMED</small>' : ''}</div>
      <div class="row echo"><input class="ea" maxlength="200" placeholder="fake system error for them"><button class="key es">SEND ALERT</button></div>
      ${g.world.outcome ? `<p class="dim">LAST JUMP → ${esc(g.world.outcome.dest)} · ${g.world.outcome.state.toUpperCase()} · PURGED ${g.world.outcome.purge.join(', ').toUpperCase() || '—'} · HULL ${g.world.outcome.hull}/${g.world.outcome.max}${g.world.outcome.passengers?.length ? ` · ABOARD ${esc(g.world.outcome.passengers.join(', '))}` : ''}</p>` : ''}
      <h4>FREE MODE <small class="dim">(Erebus, between sessions 0 and 1)</small></h4>
      <div class="row"><button class="key fm">${g.free() ? 'FREE MODE: ON' : 'FREE MODE: OFF'}</button><button class="key jr">JOURNAL</button></div>
      ${g.free() && Object.keys(g.world.free?.bodies || {}).length ? `<div class="row echo"><span>DOWN:</span>${Object.entries(g.world.free.bodies).map(([u, bd]: [string, any]) => `<button class="key rv" data-rv="${u}">REVIVE ${esc(bd.name)}</button>`).join('')}</div>` : ''}
      ${g.free() ? `<div class="row echo"><span>MERCY LIFT</span><input class="mc" maxlength="10" placeholder="code" value="${esc(String(g.world.free?.mercy?.code || ''))}"><button class="key ms">SET</button><button class="key ma">${g.world.free?.mercy?.active ? 'KEYPAD: LIVE' : 'KEYPAD: DEAD'}</button><button class="key sm">SYSTEM MAP</button></div>${g.world.free?.mercyOpen ? '<p class="ok">THE LIFT WAS OPENED.</p>' : ''}` : ''}
      <div class="row"><button class="key ch">${g.world.challenge?.active ? 'RESET HANGAR CHALLENGE' : 'START HANGAR CHALLENGE'}</button><button class="key bridge">MLR-7 BRIDGE</button></div>`;
    el.querySelector('.cb')!.addEventListener('click', () => (g.combat() ? g.endCombat('> The DM ends the combat.') : g.startCombat('The DM calls it.')));
    el.querySelector('.ai')!.addEventListener('click', () => { const c = g.combat(); if (c) g.net.setWorld(`combats/${c.map}/ai`, !c.ai); });
    el.querySelector('.sec')!.addEventListener('click', () => { g.secret = !g.secret; refreshOpen(g); });
    el.querySelector('.fog')!.addEventListener('click', () => { g.fogDM = !g.fogDM; g.refreshFog(); refreshOpen(g); });
    el.querySelector('.nt')?.addEventListener('click', () => (g.combat()?.phase === 'team' ? g.forceTeamEnd() : g.endTurn()));
    el.querySelector('.br')!.addEventListener('click', () => { if (g.board?.data.id !== 'blockc') return; if (!g.combat()) g.startCombat('Reinforcements!'); const c = g.combat(); if (c) g.putCombat(g.spawnBrann(c)); });
    el.querySelector('.rs')!.addEventListener('click', () => confirm(g, 'RESET WORLD', 'Close all doors, refill containers and respawn every enemy?', () => {
      const w = emptyWorld(); for (const k of Object.keys(w) as (keyof typeof w)[]) g.net.setWorld(k, (w as any)[k]);
      g.net.setWorld('spawned', null); g.net.setWorld('unlocked', null); g.net.setWorld('dmg', null); g.net.setWorld('fx', null); g.net.setWorld('challenge', null); g.net.setWorld('ship', null); g.net.setWorld('trades', null); g.net.setWorld('marks', null); g.net.setWorld('sealed', null); g.net.setWorld('outcome', null); g.net.setWorld('flags', null); g.net.setWorld('npcs', null); g.net.setWorld('talk', null); g.net.setWorld('combatEnd', null); g.net.log('> The DM resets the facility.');
      setTimeout(() => g.enterMap(g.board!.data.id), 300);
    }));
    el.querySelector('.jr')!.addEventListener('click', () => journalPanel(g));
    el.querySelector('.ms')?.addEventListener('click', () => { const v = (el.querySelector('.mc') as HTMLInputElement).value.trim(); g.net.setWorld('free/mercy/code', v || null); g.localLog(v ? '> Lift code saved. Only the Echoes player should ever learn it.' : '> Lift code cleared.'); });
    el.querySelector('.ma')?.addEventListener('click', () => { g.net.setWorld('free/mercy/active', !g.world.free?.mercy?.active); setTimeout(() => refreshOpen(g), 100); });
    el.querySelector('.sm')?.addEventListener('click', () => g.erebus.systemMap());
    el.querySelectorAll('[data-rv]').forEach((x) => x.addEventListener('click', () => { const u = (x as HTMLElement).dataset.rv!; g.dmSend(u, { kind: 'revive' }); g.net.setWorld(`free/bodies/${u}`, null); g.net.log('> The DM brings someone back.'); setTimeout(() => refreshOpen(g), 150); }));
    el.querySelector('.fm')!.addEventListener('click', () => g.free()
      ? confirm(g, 'FREE MODE OFF', 'Back to the prison of session 0? Inmates stay where they are; the prison resets when you press RESET WORLD.', () => { g.net.setWorld('mode', null); g.net.log('> The DM closes free mode.'); })
      : confirm(g, 'FREE MODE ON', 'Start free mode on Erebus? Session 0 is archived (the last jump stays), the prison world is cleared and every inmate wakes up aboard the MLR-7. They can then play without you.', () => g.startFreeMode()));
    el.querySelectorAll('[data-go]').forEach((x) => x.addEventListener('click', () => { closeAll(); g.dmGoto((x as HTMLElement).dataset.go!); }));
    bindSound(g, el); el.querySelector('.cells')!.addEventListener('click', () => g.openAllCells());
    el.querySelector('.ch')!.addEventListener('click', () => g.ship.challengeReset(!g.world.challenge?.active));
    el.querySelector('.ts')!.addEventListener('click', () => { const i = el.querySelector('.tt') as HTMLInputElement; const t = i.value.trim(); if (!t) return;
      g.net.setWorld('talk', { npc: (el.querySelector('.tn') as HTMLSelectElement).value, text: t, t: Date.now(), map: g.board?.data.id }); i.value = ''; g.localLog('> Shown to the inmates in this map.'); });
    el.querySelector('.eu')!.addEventListener('change', (ev) => { const v = (ev.target as HTMLSelectElement).value; g.net.setWorld('echoes', v ? { uid: v, res: g.world.echoes?.uid === v ? g.world.echoes.res || 0 : 1 } : null); });
    el.querySelector('.er')!.addEventListener('click', () => { if (g.world.echoes) g.net.setWorld('echoes/res', (g.world.echoes.res || 0) + 1); });
    el.querySelector('.es')!.addEventListener('click', () => { const i = el.querySelector('.ea') as HTMLInputElement; if (!g.world.echoes) return g.localLog('> Pick the Echoes player first.'); g.echoSend(i.value); i.value = ''; g.localLog('> Alert sent.'); });
    el.querySelector('.bridge')!.addEventListener('click', () => { closeAll(); g.ship.toggleBridge(true); });
    el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
      const uid = (b as HTMLElement).dataset.p!, k = (b as HTMLElement).dataset.k!;
      if (k === 'msg') return whisperForm(g, uid);
      if (k === 'give') return giveForm(g, uid);
      g.dmSend(uid, k === 'heal' ? { kind: 'heal', n: 5 } : { kind: k as 'full' | 'revive' });
    }));
    el.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', () => {
      const e = { ...g.world.enemies[(b as HTMLElement).dataset.e!] }; e.hp = Math.max(0, Math.min(e.maxhp, e.hp + +(b as HTMLElement).dataset.d!)); e.dead = e.hp <= 0;
      g.net.setWorld(`enemies/${e.id}`, e);
    }));
  });
}

// ------------------------------------------------------------------ DM: lista de unidades (siempre a la vista)
let rosterSig = '';
export function roster(g: Game) {
  let el = document.getElementById('roster');
  if (!el) {
    el = document.createElement('div'); el.id = 'roster'; document.getElementById('stage')!.appendChild(el);
    el.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement;
      const u = t.closest('[data-u]') as HTMLElement | null; if (u) return g.selectUnit(u.dataset.u!, true);
      if (t.closest('.et')) return g.endTurn();
      if (t.closest('.ai')) { const c = g.combat(); if (c) g.net.setWorld(`combats/${c.map}/ai`, !c.ai); return; }
      if (t.closest('.plate')) toggleRoster();
    });
    el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  }
  rosterSig = ''; refreshRoster(g);
}
export function toggleRoster() { const el = document.getElementById('roster'); if (!el) return; el.classList.toggle('min'); rosterSig = ''; const g = (window as any).nox as Game | undefined; if (g) refreshRoster(g); }
export function refreshRoster(g: Game) {
  const el = document.getElementById('roster'); if (!el || !g.dm) return;
  const c = g.combat(); const here = !!c && c.map === g.board?.data.id; const cur = here ? g.curId(c!) : undefined;
  const rows = g.units().map((id) => {
    const e = g.world.enemies[id.slice(2)]; const d = ENEMIES[e.kind]; const pct = Math.max(0, Math.round((100 * e.hp) / e.maxhp));
    const state = e.dead ? 'DEAD' : e.surrendered ? 'SURRENDERED' : cur === id ? `TURN · ${c!.ap} AP` : here && c!.phase === 'team' ? 'WAITING · TEAM PHASE' : e.stun ? 'STUNNED' : here && c!.order.includes(id) ? 'WAITING' : 'IDLE';
    return `<button class="unit${g.sel === id ? ' sel' : ''}${cur === id ? ' turn' : ''}${e.dead ? ' dead' : ''}" data-u="${id}">`
      + `<i>${enemyTag(e.id)}</i><span>${esc(d.short)}</span><b>${e.hp}/${e.maxhp}</b><em><u style="width:${pct}%"></u></em><small>${d.wpn} · ${state}</small></button>`;
  }).join('');
  const min = el.classList.contains('min');
  const sig = `${rows}|${here ? `${c!.round}:${c!.ai}:${cur}:${c!.ap}` : '-'}|${min}`;
  if (sig === rosterSig) return; rosterSig = sig;
  el.innerHTML = `<div class="plate">UNITS <small>[U]</small><span>${min ? '▸' : '▾'}</span></div>`
    + (min ? '' : `<div class="scr">${rows || '<p class="dim">No enemies on this map.</p>'}`
    + (here ? `<div class="row"><small>R${c!.round}</small><button class="key et"${cur?.startsWith('e:') ? '' : ' disabled'}>END TURN</button><button class="key ai">AI ${c!.ai ? 'ON' : 'OFF'}</button></div>` : '')
    + `<p class="dim">L-CLICK · TAB: select<br>R-CLICK: move · attack<br>SPACE: end its turn</p></div>`);
}

// ------------------------------------------------------------------ DM: mensaje privado
function whisperForm(g: Game, uid: string) {
  const name = g.players[uid]?.name || '?';
  const el = panel(`PRIVATE MESSAGE // ${esc(name)}`, 300, 120, `<textarea class="wm" rows="3" maxlength="300" placeholder="Only ${esc(name)} will see this."></textarea>
    <div class="row"><button class="key send">SEND</button><button class="key back">BACK</button></div>`);
  (el.querySelector('.wm') as HTMLTextAreaElement).focus();
  el.querySelector('.send')!.addEventListener('click', () => { g.whisperTo(uid, (el.querySelector('.wm') as HTMLTextAreaElement).value); g.localLog(`> Message sent to ${name}.`); menu(g); });
  el.querySelector('.back')!.addEventListener('click', () => menu(g));
}
const GIVE_GROUPS: [string, string[]][] = [['WEAPONS', ['weapon']], ['AMMO & EXPLOSIVES', ['ammo', 'grenade']], ['ARMOR & PACKS', ['armor', 'bag']],
  ['MEDS & SUPPLIES', ['med']], ['TOOLS', ['tool']], ['KEYS', ['key']], ['PERSONAL & SALVAGE', ['misc']]];
/** DM: dar un objeto del catálogo a un recluso (lo coloca el cliente del jugador, en bolsillos o mochila) */
function giveForm(g: Game, uid: string) {
  const name = g.players[uid]?.name || '?';
  const opts = GIVE_GROUPS.map(([lab, types]) => `<optgroup label="${lab}">${Object.values(ITEMS).filter((d) => types.includes(d.type))
    .map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</optgroup>`).join('');
  const el = panel(`GIVE ITEM // ${esc(name)}`, 300, 140, `<select class="gi">${opts}</select>
    <div class="row"><label>QTY <input class="gq" type="number" min="1" max="60" value="1"></label></div>
    <p class="dim gd"></p>
    <div class="row"><button class="key send">GIVE</button><button class="key back">BACK</button></div>`);
  const sel = el.querySelector('.gi') as HTMLSelectElement, q = el.querySelector('.gq') as HTMLInputElement, info = el.querySelector('.gd') as HTMLElement;
  const show = () => { const d = ITEMS[sel.value]; info.textContent = d.desc; q.disabled = !d.stack; if (d.stack) q.max = String(d.stack); };
  sel.addEventListener('change', show); show();
  el.querySelector('.send')!.addEventListener('click', () => { g.dmSend(uid, { kind: 'give', item: sel.value, n: +q.value || 1 }); g.localLog(`> ${ITEMS[sel.value].name} sent to ${name}.`); menu(g); });
  el.querySelector('.back')!.addEventListener('click', () => menu(g));
}
/** mensaje privado recibido: interferencia magenta en pantalla, clic para cerrar */
export function whisper(text: string) {
  const el = document.createElement('div'); el.className = 'whisper'; el.innerHTML = `<div>${esc(text)}</div><small>CLICK TO DISMISS</small>`;
  el.addEventListener('click', () => el.remove()); document.getElementById('stage')!.appendChild(el); sfx('glitch');
}

/** franja de compañeros: nombre, vida y dónde están (si no es en tu mapa) */
let partySig = '';
export function party(g: Game) {
  let el = document.getElementById('party'); if (!el) { el = document.createElement('div'); el.id = 'party'; document.getElementById('stage')!.appendChild(el); }
  const names: Record<string, string> = { blockc: 'BLOCK C', corridor: 'CORRIDOR', infirmary: 'MED', mess: 'MESS', control: 'CONTROL', yard: 'YARD', guard: 'GUARD', hangar: 'HANGAR', mlr7: 'MLR-7', mlr7d: 'DECK', erebus_town: 'TOWN', er_dorm: 'DORM', er_cantina: 'CANTINA', er_foreman: 'FOREMAN', er_clinic: 'CLINIC', erebus_mine: 'MINE', er_mine_in: 'SHAFT', er_depot: 'DEPOT', erebus_hill: 'HILL', er_observatory: 'OBSERVATORY' };
  const ps = Object.values(g.players).filter((p) => !p.dm && p.uid !== g.net.uid);
  const html = ps.map((p) => { const k = Math.max(0, Math.min(1, p.hp / (p.maxhp || 1)));
    return `<div class="pm${p.dead ? ' dead' : ''}"><span>${esc(p.name)}</span><i><u style="width:${Math.round(k * 100)}%" class="${k < 0.34 ? 'low' : ''}"></u></i>${p.map !== g.board?.data.id ? `<small>${names[p.map] || p.map}</small>` : ''}</div>`; }).join('');
  if (html === partySig) return; partySig = html; el.innerHTML = html;
}
/** franja grande en el centro: empieza o termina el combate */
export function banner(title: string, sub: string, tone: 'red' | 'cyan', ms = 3200) {
  document.querySelectorAll('.banner').forEach((e) => e.remove());
  const el = document.createElement('div'); el.className = `banner ${tone}`; el.innerHTML = `<b>${esc(title)}</b><small>${esc(sub)}</small>`; el.style.animationDuration = ms + 'ms';
  document.getElementById('stage')!.appendChild(el); setTimeout(() => el.remove(), ms);
}
/** alerta camuflada: parece un error del sistema cualquiera */
export function sysAlert(text: string) {
  const el = document.createElement('div'); el.className = 'sysalert';
  el.innerHTML = `<div class="plate">SYSTEM // ERR 0x${(Math.random() * 0xffff | 0).toString(16).toUpperCase().padStart(4, '0')}</div><p>${esc(text)}</p><small>[ ACKNOWLEDGE ]</small>`;
  el.addEventListener('click', () => el.remove()); document.getElementById('stage')!.appendChild(el); sfx('glitch');
  setTimeout(() => el.remove(), 12000);
}
/** lectura de señal: solo la ve el jugador de los Ecos */
let echoSig = '';
export function echoWidget(g: Game) {
  const e = g.world.echoes; const mine = e?.uid === g.net.uid && !g.dm;
  let el = document.getElementById('signal');
  const sig = mine ? `${e!.res || 0}:${!!e!.boost}:${g.world.ship?.phase}` : '';
  if (sig === echoSig && (!!el === mine)) return; echoSig = sig;
  if (!mine) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'signal'; document.getElementById('stage')!.appendChild(el); el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    el.addEventListener('click', (ev) => { const t = (ev.target as HTMLElement).closest('[data-s]') as HTMLElement | null; if (t && !(t as HTMLButtonElement).disabled) g.spendSignal(t.dataset.s as 'amplify' | 'interfere'); }); }
  const n = e!.res || 0; const chase = g.world.ship?.phase === 'chase';
  el.innerHTML = `<span title="?">▒ SIGNAL ${'◆'.repeat(n)}${'◇'.repeat(Math.max(0, 3 - n))}</span>`
    + `<button data-s="amplify"${n && !e!.boost ? '' : ' disabled'}>${e!.boost ? 'AMPLIFIED' : 'AMPLIFY'}</button>`
    + (chase ? `<button data-s="interfere"${n ? '' : ' disabled'}>INTERFERE</button>` : '');
}

// ------------------------------------------------------------------ sonido
function soundRow() {
  return `<div class="row snd"><button class="key mute">SOUND: ${sound.on ? 'ON' : 'OFF'}</button><label>VOLUME <input type="range" class="vol" min="0" max="100" value="${Math.round(sound.vol * 100)}"></label><label>AMBIENCE <input type="range" class="amb" min="0" max="100" value="${Math.round(sound.amb * 100)}"></label></div>`;
}
function bindSound(g: Game, el?: HTMLElement) {
  const root = el || (document.querySelector('#panels .hw') as HTMLElement); if (!root) return root;
  root.querySelector('.mute')?.addEventListener('click', (e) => { sound.set(!sound.on); (e.target as HTMLElement).textContent = `SOUND: ${sound.on ? 'ON' : 'OFF'}`; sfx('click'); });
  root.querySelector('.amb')?.addEventListener('change', (e) => { sound.set(sound.on, sound.vol, +(e.target as HTMLInputElement).value / 100); });
  root.querySelector('.vol')?.addEventListener('change', (e) => { sound.set(sound.on, +(e.target as HTMLInputElement).value / 100); sfx('beep'); });
  void g; return root;
}

// ------------------------------------------------------------------ DM: registro de lo que hizo cada jugador (modo libre)
let journalSub = false; let journalData: import('./net').JournalEntry[] = []; let journalWho = '';
export function journalPanel(g: Game) {
  const draw = (el: HTMLElement) => {
    const names = [...new Set(journalData.map((j) => j.name))].sort();
    const rows = journalData.filter((j) => !journalWho || j.name === journalWho).slice().sort((a, b) => b.t - a.t).slice(0, 150)
      .map((j) => `<div class="jr-row"><small>${new Date(j.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small> <b>${esc(j.name)}</b> <small class="dim">${esc(j.map.toUpperCase())}</small> ${esc(j.text)}</div>`).join('');
    el.querySelector('.scr')!.innerHTML = `<div class="row echo"><select class="jw"><option value="">— everyone —</option>${names.map((n) => `<option${n === journalWho ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><button class="key back">BACK</button></div>
      <div class="jr-list">${rows || '<p class="dim">Nothing yet. Entries appear when inmates move, loot or fight.</p>'}</div>`;
    el.querySelector('.jw')!.addEventListener('change', (ev) => { journalWho = (ev.target as HTMLSelectElement).value; draw(el); });
    el.querySelector('.back')!.addEventListener('click', () => menu(g));
  };
  const el = panel('JOURNAL', 420, 240, '', draw);
  if (!journalSub) { journalSub = true; g.net.onJournal((j) => { journalData = j; if (current?.el.querySelector('.jr-list')) draw(current.el); }); } else draw(el);
}
