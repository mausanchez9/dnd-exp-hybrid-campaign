// NPCs, diálogos estilo Fallout (retrato de cámara de seguridad + respuestas) y terminales de la prisión.
// Los textos que ve el jugador van en inglés; los comentarios, en español.
// Nunca se nombra el destino real del salto ni los Ecos: el preso aislado solo insinúa.
import type { Game } from './game';
import { ITEMS, mkItem } from './data';
import { autoPlace, packSize, findItem } from './inventory';
import { key } from './hex';
import { sfx } from './sfx';

const BASE = import.meta.env.BASE_URL;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** una respuesta del jugador */
export interface DOpt {
  t: string;                  // lo que dice el recluso
  go?: string;                // siguiente nodo (sin tirada)
  skill?: string; dc?: number; ok?: string; fail?: string;   // con tirada
  fx?: string[];              // efectos al elegirla (o al acertar la tirada)
  failfx?: string[];          // efectos si falla
  if?: string; not?: string;  // condiciones: flag:x · door:map/id · echo · item:id · gone:npc
}
export interface DNode { say: string; opts: DOpt[]; fx?: string[] }
export interface Dialog { name: string; role: string; cam: string; portrait: string; start: (g: Game) => string; nodes: Record<string, DNode> }

const END: DOpt = { t: '[Leave]', go: 'END' };

// ------------------------------------------------------------------ diálogos de la sesión 0
export const DIALOGS: Record<string, Dialog> = {
  doctora: {
    name: 'DR. ELENA VOSS', role: 'PRISON PHYSICIAN', cam: 'CAM 04 · INFIRMARY', portrait: 'doctora',
    start: (g) => (g.flag('doc_joins') ? 'joined' : g.flag('doc_met') ? 'again' : 'start'),
    nodes: {
      start: { say: "Don't come any closer. I'm not armed. I'm a doctor.\nAre any of you hurt?", fx: ['flag:doc_met'], opts: [
        { t: 'We need patching up.', go: 'heal', not: 'flag:doc_healed' },
        { t: "We're getting out. Come with us.", go: 'come' },
        { t: "Who's in the isolation cell?", go: 'iso' },
        { t: 'Give us what is in that cabinet.', skill: 'PERSUASION', dc: 12, ok: 'meds', fail: 'nomeds', not: 'flag:doc_meds' },
        END] },
      again: { say: 'Still here? The frigate will not wait for you.', opts: [
        { t: 'We need patching up.', go: 'heal', not: 'flag:doc_healed' },
        { t: 'Come with us. Last chance.', go: 'come' },
        { t: "Who's in the isolation cell?", go: 'iso' },
        END] },
      heal: { say: 'Sit. Hold still.\nShe works fast, without a word. It stings like hell.', fx: ['flag:doc_healed', 'healhere:6'], opts: [{ t: 'Thanks, doc.', go: 'again' }] },
      come: { say: "I can't. Patient 0417 is on a ventilator. If I unplug him, he dies in four minutes.\nThey left him. I won't.", opts: [
        { t: 'Let me look at him. Maybe he can travel.', skill: 'MEDICINE', dc: 13, ok: 'saved', fail: 'worse' },
        { t: 'Then he dies either way. Come on.', skill: 'PERSUASION', dc: 15, ok: 'cold', fail: 'refuse' },
        { t: 'Then stay. Good luck.', go: 'END' }] },
      saved: { say: 'You rig the portable unit to his line. The numbers hold.\n"...That will last six hours. Maybe more." She grabs her bag. "I\'m coming. Both of us."', fx: ['flag:doc_joins', 'leave:doctora', 'log:Dr. Voss and patient 0417 head for the hangar.'], opts: [{ t: 'Move. Hangar bay.', go: 'END' }] },
      worse: { say: 'His heart stutters on the monitor. She shoves you away.\n"Get out. GET OUT."', fx: ['flag:doc_angry'], opts: [END] },
      cold: { say: 'She looks at the monitor for a long time. Then she turns it off.\n"...Don\'t ever ask me to forgive you."', fx: ['flag:doc_joins', 'flag:doc_cold', 'leave:doctora', 'log:Dr. Voss follows you, silent.'], opts: [{ t: '[Say nothing]', go: 'END' }] },
      refuse: { say: '"No." She does not even look at you.', opts: [END] },
      iso: { say: "Inmate 0001. He was here before I was. Eleven years in that cell.\nThe warden came down every Sunday to... talk to him. Don't open it.", opts: [
        { t: 'What did they talk about?', go: 'iso2' }, { t: 'Something else.', go: 'again' }] },
      iso2: { say: 'I never asked. He knows things he should not.\nHe knew the Sun would turn red before the news did.', opts: [{ t: 'Something else.', go: 'again' }, END] },
      meds: { say: 'She tosses you a bag. "Biogel, stims. Use them on someone who deserves it."', fx: ['flag:doc_meds', 'give:biogel', 'give:stim', 'give:stim'], opts: [{ t: 'Thanks.', go: 'again' }] },
      nomeds: { say: '"Those are for patients. Get shot first and then we\'ll talk."', fx: ['flag:doc_meds'], opts: [{ t: 'Fine.', go: 'again' }] },
      joined: { say: "We're ready. Get us to that ship.", opts: [END] },
    },
  },
  cocinero: {
    name: 'ODELL "BIG O" MBEKI', role: 'INMATE · KITCHEN TRUSTEE', cam: 'CAM 09 · MESS HALL', portrait: 'cocinero',
    start: (g) => (g.flag('cook_joins') ? 'joined' : g.flag('cook_met') ? 'again' : 'start'),
    nodes: {
      start: { say: "Kitchen's closed. End of the world and all.\nYou lot are from C block, yeah? Didn't think they'd let you out.", fx: ['flag:cook_met'], opts: [
        { t: 'Which guards are still loyal?', go: 'guards' },
        { t: 'We need food for the trip.', go: 'food' },
        { t: "There's a ship. Come with us.", go: 'come' },
        END] },
      again: { say: 'Back again. Hungry?', opts: [
        { t: 'Which guards are still loyal?', go: 'guards' },
        { t: 'We need food for the trip.', go: 'food', not: 'item:key_pantry' },
        { t: "There's a ship. Come with us.", go: 'come' }, END] },
      guards: { say: 'Brann. Always Brann. The rookie in your block, he\'s scared, he\'ll fold if you talk to him.\nOne in control, one in the yard tower with a rifle. Don\'t cross that yard in the open. Not under that sun.', fx: ['flag:cook_intel'], opts: [{ t: 'Good to know.', go: 'again' }] },
      food: { say: 'Pantry\'s locked and the key\'s in my apron. What\'s it worth to you?', opts: [
        { t: 'Your life. Hand it over.', skill: 'PERSUASION', dc: 14, ok: 'key', fail: 'nokey' },
        { t: 'Name your price.', go: 'price' },
        { t: '[Leave it]', go: 'again' }] },
      price: { say: 'A seat on that ship of yours. Me and the food, together. Deal?', opts: [
        { t: 'Deal. You cook, you fly.', go: 'joinkey' }, { t: 'No deal.', go: 'again' }] },
      key: { say: 'He laughs, but he hands it over. "Take the dried stuff. Leave me the coffee."', fx: ['give:key_pantry'], opts: [{ t: 'Thanks.', go: 'again' }] },
      nokey: { say: '"Nah." He goes back to scrubbing a pot that has not been used in hours.', opts: [END] },
      come: { say: 'On a ship? With you lot? ...Thirty years I\'ve been feeding this place.\nAlright. Somebody\'s got to make sure you eat.', opts: [{ t: 'Welcome aboard.', go: 'joinkey' }] },
      joinkey: { say: 'He pulls the pantry key from his apron and presses it into your hand.\n"I\'ll meet you at the hangar. Don\'t leave without me."', fx: ['give:key_pantry', 'flag:cook_joins', 'leave:cocinero', 'log:Odell heads for the hangar with a sack of food.'], opts: [{ t: 'Go.', go: 'END' }] },
      joined: { say: 'See you at the ship.', opts: [END] },
    },
  },
  aislado: {
    name: 'INMATE 0001', role: 'ISOLATION · NO RECORD', cam: 'CAM 04-B · ISOLATION', portrait: 'aislado',
    start: (g) => (g.flag('iso_met') ? 'again' : 'start'),
    nodes: {
      start: { say: 'You\'re late.', fx: ['flag:iso_met'], opts: [
        { t: 'Late for what?', go: 'late' },
        { t: 'Who are you?', go: 'who' },
        { t: 'You hear them too.', go: 'echo', if: 'echo' },
        END] },
      again: { say: 'The light is getting redder. Can you feel it on your skin?', opts: [
        { t: 'Late for what?', go: 'late' }, { t: 'Who are you?', go: 'who' },
        { t: 'You hear them too.', go: 'echo', if: 'echo' },
        { t: 'The door is open. Walk with us.', go: 'free', if: 'door:infirmary/iso', not: 'flag:iso_joins' },
        END] },
      who: { say: 'A number. 0001. The first one they kept.\nThey kept me for the day the sky turned red. It is red now, isn\'t it?', opts: [
        { t: 'How did you know it would?', skill: 'SCIENCE', dc: 14, ok: 'know', fail: 'laugh' }, { t: 'Something else.', go: 'again' }] },
      know: { say: 'He leans to the bars. Very calm.\n"Because I already heard you arrive. All of you. Over and over."', opts: [{ t: '...', go: 'again' }] },
      laugh: { say: 'He laughs until he coughs. He does not answer.', opts: [{ t: 'Something else.', go: 'again' }, END] },
      late: { say: 'For the jump. You will take it. All of you.\nAnd you will go much farther than you planned.', opts: [{ t: 'What does that mean?', go: 'late2' }, END] },
      late2: { say: 'It means pack warm clothes.', opts: [{ t: 'Something else.', go: 'again' }, END] },
      echo: { say: 'He stops smiling. For a long moment he only looks at you.\n"Then you know they are not asking. Don\'t answer them yet."', fx: ['res:1'], opts: [{ t: '[Step back]', go: 'END' }] },
      free: { say: 'He stands. Straightens his collar like a man going to church.\n"Thank you. I will walk behind you. I am used to walking behind."', fx: ['flag:iso_joins', 'leave:aislado', 'log:Inmate 0001 walks out of isolation.'], opts: [END] },
    },
  },
  tecnico: {
    name: 'PIM HALVERSEN', role: 'SECURITY TECHNICIAN', cam: 'CAM 01 · CONTROL', portrait: 'tecnico',
    start: (g) => (g.flag('tech_ally') ? 'ally' : g.flag('tech_met') ? 'again' : 'start'),
    nodes: {
      start: { say: "Don't shoot! Don't shoot, I just run the cameras!\nI saw you on the feeds. I'm not a guard. I'm not anybody.", fx: ['flag:tech_met'], opts: [
        { t: 'Help us and you live.', skill: 'PERSUASION', dc: 12, ok: 'ally', fail: 'alarm' },
        { t: "What's happening out there?", go: 'news' },
        { t: 'Get away from that console.', go: 'away' },
        END] },
      again: { say: 'What do you want now?', opts: [
        { t: 'Help us. Please.', skill: 'PERSUASION', dc: 12, ok: 'ally', fail: 'scared' },
        { t: "What's happening out there?", go: 'news' }, END] },
      news: { say: 'Evacuation ships left an hour ago. All of them. There\'s a frigate in orbit, the Custodia.\nOrders on the channel are... no witnesses. Nobody leaves Terra Penal.', opts: [{ t: 'Then we leave anyway.', go: 'again' }] },
      away: { say: 'He crawls out from under the desk, hands up.', fx: ['flag:tech_off'], opts: [{ t: "What's happening out there?", go: 'news' }, END] },
      alarm: { say: 'His hand slams the panic button. Klaxons. "HELP! CONTROL ROOM!"', fx: ['flag:tech_alarm', 'combat'], opts: [END] },
      scared: { say: 'He shakes his head, too scared to speak.', opts: [END] },
      ally: { say: 'Okay. Okay. I can drive the console for you.\nCameras, doors, the lockdown, wing B. Just get me on that ship.', fx: ['flag:tech_ally'], opts: [
        { t: 'Open the isolation cell.', fx: ['unlock:infirmary/iso', 'log:A heavy bolt slides in the infirmary.'], go: 'ally' },
        { t: 'Unlock the pantry.', fx: ['unlock:mess/pantry', 'log:The pantry lock clicks open.'], go: 'ally' },
        { t: 'Come with us.', fx: ['flag:tech_joins', 'leave:tecnico', 'log:Pim runs for the hangar.'], go: 'END' },
        END] },
    },
  },
  novato: {
    name: 'PVT. DANNY RUIZ', role: 'GUARD · 19 Y.O.', cam: 'CAM 12 · BLOCK C', portrait: 'novato',
    start: () => 'start',
    nodes: {
      start: { say: 'Please. I just want to go home.\n...There is no home anymore, is there.', opts: [
        { t: 'Then come with us.', fx: ['flag:rookie_joins', 'leaveenemy:guard2', 'log:Ruiz follows you.'], go: 'END' },
        { t: 'Go. Run. Find a place to hide.', fx: ['leaveenemy:guard2', 'log:Ruiz runs.'], go: 'END' },
        END] },
    },
  },
};
/** retratos que solo usa el DM para narrar (Varga, Brann y un guardia cualquiera) */
export const NARRATORS: Record<string, { name: string; role: string; cam: string }> = {
  varga: { name: 'CPL. VARGA', role: 'GUARD · NIGHT SHIFT', cam: 'CAM 12 · BLOCK C' },
  brann: { name: 'SGT. BRANN', role: 'GUARD SERGEANT', cam: 'CAM 06 · GUARD ROOM' },
  novato: { name: 'PVT. DANNY RUIZ', role: 'GUARD · 19 Y.O.', cam: 'CAM 12 · BLOCK C' },
  doctora: { name: 'DR. ELENA VOSS', role: 'PRISON PHYSICIAN', cam: 'CAM 04 · INFIRMARY' },
  cocinero: { name: 'ODELL MBEKI', role: 'KITCHEN TRUSTEE', cam: 'CAM 09 · MESS HALL' },
  aislado: { name: 'INMATE 0001', role: 'ISOLATION', cam: 'CAM 04-B · ISOLATION' },
  tecnico: { name: 'PIM HALVERSEN', role: 'SECURITY TECH', cam: 'CAM 01 · CONTROL' },
};

// ------------------------------------------------------------------ pantalla de diálogo
let dlgEl: HTMLElement | null = null;
export function closeDialog() { dlgEl?.remove(); dlgEl = null; }
export function dialogOpen() { return !!dlgEl; }

function frame(portrait: string, cam: string, name: string, role: string, body: string) {
  return `<div class="dlg-cam"><img src="${BASE}portraits/${portrait}.png" onerror="this.src='${BASE}portraits/unknown.png'"><span class="rec">● REC</span><span class="camid">${esc(cam)}</span><i class="scan"></i></div>
    <div class="dlg-side"><div class="dlg-name">${esc(name)}<small>${esc(role)}</small></div>${body}</div>`;
}

/** el recluso habla con un NPC (solo él ve el diálogo; los demás ven una línea en el registro) */
export function talkTo(g: Game, npcId: string) {
  const D = DIALOGS[npcId]; if (!D) return;
  g.net.log(`> ${g.sheet.name} talks to ${D.name}.`); sfx('talk');
  show(g, npcId, D.start(g));
}
function cond(g: Game, c: string | undefined, want: boolean) {
  if (!c) return true; const [k, v] = c.split(':');
  let r = false;
  if (k === 'flag') r = g.flag(v);
  else if (k === 'door') { const [m, d] = v.split('/'); r = !!g.world.doors?.[m]?.[d]?.open || !!g.world.unlocked?.[m]?.[d]; }
  else if (k === 'echo') r = g.world.echoes?.uid === g.net.uid;
  else if (k === 'item') r = !!findItem(g.save.inv, (it) => it.id === v);
  else if (k === 'gone') r = !!g.world.npcs?.[v]?.gone;
  return r === want;
}
function show(g: Game, npcId: string, nodeId: string, extra = '') {
  const D = DIALOGS[npcId]; if (nodeId === 'END' || !D.nodes[nodeId]) return closeDialog();
  const n = D.nodes[nodeId]; if (n.fx) applyFx(g, npcId, n.fx);
  const opts = n.opts.filter((o) => cond(g, o.if, true) && cond(g, o.not, false));
  const say = esc(n.say).replace(/\n/g, '<br>');
  const body = `<div class="dlg-say">${extra}${say}</div><ol class="dlg-opts">${opts.map((o, i) => `<li data-i="${i}">${o.skill ? `<b>[${o.skill} ${o.dc}]</b> ` : ''}${esc(o.t)}</li>`).join('')}</ol>`;
  closeDialog(); const el = document.createElement('div'); el.id = 'dialog'; el.innerHTML = frame(D.portrait, D.cam, D.name, D.role, body);
  document.getElementById('stage')!.appendChild(el); dlgEl = el;
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.querySelectorAll('.dlg-opts li').forEach((li) => li.addEventListener('click', () => pick(g, npcId, opts[+(li as HTMLElement).dataset.i!])));
  const keys = (e: KeyboardEvent) => { if (!dlgEl || dlgEl !== el) return removeEventListener('keydown', keys); const k = +e.key; if (k >= 1 && k <= opts.length) { e.preventDefault(); pick(g, npcId, opts[k - 1]); } };
  addEventListener('keydown', keys);
}
function pick(g: Game, npcId: string, o: DOpt) {
  if (!o) return;
  if (o.skill) {
    const ok = g.skillRoll(o.skill, o.dc!, `(${DIALOGS[npcId].name}) ${o.t.toLowerCase()}`);
    if (ok) { if (o.fx) applyFx(g, npcId, o.fx); return show(g, npcId, o.ok!, `<em class="ok">[${o.skill} ✓]</em> `); }
    if (o.failfx) applyFx(g, npcId, o.failfx); return show(g, npcId, o.fail!, `<em class="bad">[${o.skill} ✗]</em> `);
  }
  if (o.fx) applyFx(g, npcId, o.fx);
  show(g, npcId, o.go || 'END');
}
/** efectos: flag:x · give:item · healhere:n · leave:npc · leaveenemy:id · unlock:map/door · log:texto · combat · res:n */
export function applyFx(g: Game, npcId: string, fx: string[]) {
  for (const f of fx) {
    const i = f.indexOf(':'); const k = i < 0 ? f : f.slice(0, i); const v = i < 0 ? '' : f.slice(i + 1);
    if (k === 'flag') g.net.setWorld(`flags/${v}`, true);
    else if (k === 'give') giveMe(g, v);
    else if (k === 'healhere') {
      for (const p of Object.values(g.players).filter((p) => p.uid !== g.net.uid && p.map === g.board?.data.id && !p.dm && !p.dead)) g.dmSend(p.uid, { kind: 'heal', n: +v, from: DIALOGS[npcId]?.name });
      if (!g.dm && !g.save.body.dead) g.applyDmCmd({ kind: 'heal', n: +v, from: DIALOGS[npcId]?.name, t: Date.now() });
    } else if (k === 'leave') g.net.setWorld(`npcs/${v}/gone`, true);
    else if (k === 'leaveenemy') { const e = g.world.enemies[v]; if (e) g.net.setWorld(`enemies/${v}`, { ...e, map: '_gone' }); }
    else if (k === 'unlock') { const [m, d] = v.split('/'); g.net.setWorld(`unlocked/${m}/${d}`, true); }
    else if (k === 'log') g.net.log(`> ${v}`);
    else if (k === 'combat') { closeDialog(); if (!g.combat()) g.startCombat('> ALARM in the control room!', true); }
    else if (k === 'res') { const e = g.world.echoes; if (e?.uid === g.net.uid) g.net.setWorld('echoes/res', (e.res || 0) + +v); }
  }
}
function giveMe(g: Game, id: string) {
  if (!ITEMS[id]) return; const it = mkItem(id); const inv = g.save.inv;
  const ok = autoPlace(inv.pockets, 4, 2, it) || (packSize(inv)[0] > 0 && autoPlace(inv.pack, ...packSize(inv), it));
  g.localLog(ok ? `> You got ${ITEMS[id].name}.` : `> No room for ${ITEMS[id].name}.`); g.persist(); g.inv.refresh();
}

// ------------------------------------------------------------------ narración del DM con retrato (lo ven todos los del mapa)
export function showNarration(g: Game, t: { npc: string; text: string; t: number; map?: string }) {
  const N = NARRATORS[t.npc] || { name: t.npc.toUpperCase(), role: '', cam: 'CAM ?? · UNKNOWN' };
  const body = `<div class="dlg-say">${esc(t.text).replace(/\n/g, '<br>')}</div><ol class="dlg-opts"><li data-x="1">[Continue]</li></ol>`;
  closeDialog(); sfx('talk'); const el = document.createElement('div'); el.id = 'dialog'; el.className = 'narr'; el.innerHTML = frame(t.npc, N.cam, N.name, N.role, body);
  document.getElementById('stage')!.appendChild(el); dlgEl = el; el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.querySelector('[data-x]')!.addEventListener('click', closeDialog);
  void g;
}

// ------------------------------------------------------------------ terminales y puntos de habilidad
export interface TerminalDef { id: string; label: string; rect: number[] }
export function useTerminal(g: Game, id: string) {
  if (id === 'lockdown') return securityConsole(g);
  if (id === 'st_nav' && g.free()) return g.erebus.systemMap();
  if (id.startsWith('st_')) return g.ship.stationTerminal(id.slice(3) as any);
  if (id.startsWith('ws_')) return g.home.station(id.slice(3));
  if (['tec', 'vend', 'antenna', 'keypad', 'telescope', 'charts', 'lever_a', 'lever_b'].includes(id) || id.startsWith('lore_')) return g.erebus.terminal(id);
  if (id === 'fusebox') {
    if (g.flag('fuse_done')) return g.localLog('> The fuse box is already rewired.');
    const ok = g.skillRoll('ENGINEERING', 12, 'rewires the fuse box');
    if (ok) { g.net.setWorld('flags/fuse_done', true); g.net.setWorld('unlocked/corridor/control', true); g.net.log('> Sparks. The CONTROL ROOM door lock dies with a clunk.'); }
    else { g.net.log('> A jolt throws you back (1 damage).'); g.applyDmCmd({ kind: 'heal', n: -1, from: 'FUSE BOX', t: Date.now() }); }
    return;
  }
  if (id === 'shadow') {
    // cruzar el patio pegado al muro: SIGILO 13. Bien: llegas a la puerta del hangar sin que la torre te vea
    const ok = g.skillRoll('STEALTH', 13, 'slips along the shadow of the wall');
    if (ok) { g.hiddenUntil = Date.now() + 90000; const b = g.board!; const gate = b.data.exits.find((e) => e.to === 'hangar'); if (gate) g.teleportNear(gate.at[0] + 1.2, gate.at[1]); g.net.log(`> ${g.sheet.name} reaches the hangar gate unseen.`); }
    else if (!g.combat()) g.startCombat(`> The tower spots ${g.sheet.name}!`, true);
    return;
  }
  if (id === 'tower') {
    if (!g.world.enemies?.guard6?.dead) return g.localLog('> The tower guard is still up there.');
    if (g.flag('tower_loot')) return g.localLog('> Nothing left up there.');
    const ok = g.skillRoll('ATHLETICS', 13, 'climbs the guard tower');
    if (ok) { g.net.setWorld('flags/tower_loot', true); giveMe(g, 'longrifle'); giveMe(g, 'ammo_lr'); g.net.log('> On the platform: a long rifle and a box of rounds.'); }
    return;
  }
}
function securityConsole(g: Game) {
  const ally = g.flag('tech_ally'); const logged = ally || g.flag('console_in');
  const lines = !logged ? `<p>TERRA PENAL SECURITY // LOGIN REQUIRED</p><ol class="dlg-opts"><li data-a="login"><b>[HACKING 14]</b> Break the login</li><li data-a="x">[Leave]</li></ol>`
    : `<p>TERRA PENAL SECURITY // ${ally ? 'OPERATOR: P. HALVERSEN' : 'OVERRIDE ACTIVE'}</p><ol class="dlg-opts">
      <li data-a="cams">Camera feeds</li>
      <li data-a="iso">${g.world.unlocked?.infirmary?.iso ? '<s>Open isolation cell</s>' : 'Open isolation cell'}</li>
      <li data-a="pantry">${g.world.unlocked?.mess?.pantry ? '<s>Unlock pantry</s>' : 'Unlock pantry'}</li>
      <li data-a="wingb">${g.flag('wingb_open') ? '<s>Open wing B</s>' : 'Open wing B (prisoners crew the ship, no delay)'}</li>
      <li data-a="seal">${g.world.sealed?.blockc?.west ? 'Release the block C seal' : 'Block C seal: OK'}</li>
      <li data-a="rec">Inmate records</li><li data-a="x">[Leave]</li></ol>`;
  const body = `<div class="dlg-say term">${lines}</div>`;
  closeDialog(); const el = document.createElement('div'); el.id = 'dialog'; el.className = 'term';
  el.innerHTML = frame('console', 'CONTROL · MAIN CONSOLE', 'SECURITY CONSOLE', 'TERRA PENAL', body);
  document.getElementById('stage')!.appendChild(el); dlgEl = el; el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.querySelectorAll('[data-a]').forEach((li) => li.addEventListener('click', () => {
    const a = (li as HTMLElement).dataset.a!;
    if (a === 'x') return closeDialog();
    if (a === 'login') { const ok = g.skillRoll('HACKING', 14, 'breaks the console login'); if (ok) g.net.setWorld('flags/console_in', true); else if (!g.flag('tech_alarm') && g.world.enemies?.guard5 && !g.world.enemies.guard5.dead) { g.net.log('> ACCESS DENIED. A security lock trips.'); } return securityConsole(g); }
    if (a === 'iso') { g.net.setWorld('unlocked/infirmary/iso', true); g.net.log('> CONSOLE: isolation cell unlocked.'); }
    if (a === 'pantry') { g.net.setWorld('unlocked/mess/pantry', true); g.net.log('> CONSOLE: pantry unlocked.'); }
    if (a === 'wingb') { g.net.setWorld('flags/wingb_open', true); g.net.log('> CONSOLE: WING B doors open. Prisoners flood toward the hangar.'); }
    if (a === 'seal' && g.world.sealed?.blockc?.west) { g.net.setWorld('sealed/blockc/west', null); g.net.setWorld('doors/blockc/west', { open: true }); g.net.log('> CONSOLE: block C seal released.'); }
    if (a === 'cams') return cameras(g);
    if (a === 'rec') return records(g);
    securityConsole(g);
  }));
}
function cameras(g: Game) {
  const feeds = Object.entries(DIALOGS).filter(([id]) => id !== 'novato').map(([id, d]) => {
    const st = g.world.npcs?.[id]; const where = st?.gone ? 'NO SIGNAL' : (st?.map || '?').toUpperCase();
    return `<div class="feed"><img src="${BASE}portraits/${d.portrait}.png"><span>${esc(d.cam)}</span><small>${esc(where)}</small></div>`;
  }).join('');
  closeDialog(); const el = document.createElement('div'); el.id = 'dialog'; el.className = 'cams';
  el.innerHTML = `<div class="plate">CAMERA FEEDS <span class="x">×</span></div><div class="feeds">${feeds}</div>`;
  document.getElementById('stage')!.appendChild(el); dlgEl = el; el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.querySelector('.x')!.addEventListener('click', () => securityConsole(g));
}
function records(g: Game) {
  const ps = [g.me, ...Object.values(g.players)].filter((p, i, a) => !p.dm && a.findIndex((q) => q.uid === p.uid) === i);
  const rows = ps.map((p) => `<li>${esc(p.name)} — <span class="dim">CLASSIFICATION: ${p.uid.slice(0, 4).toUpperCase()}-${(p.name.length * 37) % 900 + 100} · STATUS: ESCAPED</span></li>`).join('');
  closeDialog(); const el = document.createElement('div'); el.id = 'dialog'; el.className = 'term';
  el.innerHTML = frame('console', 'CONTROL · RECORDS', 'INMATE RECORDS', 'TERRA PENAL', `<div class="dlg-say term"><p>Records for the current residents of block C.<br>The DM reads you the details.</p><ul>${rows}</ul></div><ol class="dlg-opts"><li data-b="1">[Back]</li></ol>`);
  document.getElementById('stage')!.appendChild(el); dlgEl = el; el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.querySelector('[data-b]')!.addEventListener('click', () => securityConsole(g));
}
void key;
