// Tipos y datos del juego (objetos, botín, enemigos).
export type Attr = 'FUE' | 'AGI' | 'RES' | 'INT' | 'PER' | 'VOL';
export const ATTRS: Attr[] = ['FUE', 'AGI', 'RES', 'INT', 'PER', 'VOL'];
export const ATTR_ES: Record<Attr, string> = { FUE: 'Fuerza', AGI: 'Agilidad', RES: 'Resistencia', INT: 'Intelecto', PER: 'Percepción', VOL: 'Voluntad' };
export const SKILLS = [
  ['FIREARMS', 'Armas de fuego', 'AGI'], ['MELEE', 'Cuerpo a cuerpo', 'FUE'], ['ATHLETICS', 'Atletismo', 'FUE'], ['STEALTH', 'Sigilo', 'AGI'],
  ['PILOTING', 'Pilotaje', 'AGI'], ['GUNNERY', 'Artillería', 'PER'], ['ENGINEERING', 'Ingeniería', 'INT'], ['HACKING', 'Hackeo', 'INT'],
  ['MEDICINE', 'Medicina', 'INT'], ['SCIENCE', 'Ciencia', 'INT'], ['SURVIVAL', 'Supervivencia', 'PER'], ['PERSUASION', 'Persuasión', 'VOL'],
] as const;
export type Skill = typeof SKILLS[number][0];

export interface Sheet {
  name: string; id: string; origin: string; background: string; station: string;
  attrs: Record<Attr, number>; skills: Record<string, number>;
  hp: number; def: number; ini: number; carry: number; mental: number; traits: string[]; imported: boolean;
}
export const bon = (v: number) => Math.floor(v / 2);

export function defaultSheet(name: string): Sheet {
  const attrs = { FUE: 5, AGI: 5, RES: 5, INT: 5, PER: 5, VOL: 5 } as Record<Attr, number>;
  return { name, id: '', origin: '', background: '', station: '', attrs, skills: Object.fromEntries(SKILLS.map((s) => [s[0], 0])),
    hp: 10 + 5 * 2, def: 10 + bon(5), ini: bon(5) + bon(5), carry: 25, mental: 10, traits: [], imported: false };
}

/** Lee el texto del Inmate Registry ("NOX PERPETUA · EXPEDIENTE DE RECLUSO ...") */
export function parseSheet(txt: string, fallbackName: string): Sheet | null {
  if (!/EXPEDIENTE DE RECLUSO/i.test(txt)) return null;
  const lines = txt.split(/\r?\n/).map((l) => l.trim());
  const s = defaultSheet(fallbackName); s.imported = true;
  const head = lines[1] || ''; const m = head.match(/^(.*?)\s+[—-]\s+Recluso\s+(\S+)/);
  if (m) { s.name = m[1].trim().toUpperCase(); s.id = m[2]; }
  const parts = (lines[2] || '').split('·').map((x) => x.trim()); [s.origin, s.background, s.station] = [parts[0] || '', parts[1] || '', parts[2] || ''];
  for (const a of ATTRS) { const r = txt.match(new RegExp(`${ATTR_ES[a]}:\\s*(\\d+)`)); if (r) s.attrs[a] = +r[1]; }
  for (const [en, es] of SKILLS) { const r = txt.match(new RegExp(`${es} \\([A-Z]+\\): rango (\\d+)`)); if (r) s.skills[en] = +r[1]; }
  const num = (k: string) => { const r = txt.match(new RegExp(`${k}:\\s*([+-]?\\d+)`)); return r ? +r[1] : undefined; };
  s.hp = num('Vida') ?? s.hp; s.def = num('Defensa') ?? s.def; s.ini = num('Iniciativa') ?? s.ini;
  s.carry = num('Carga') ?? s.carry; s.mental = num('Umbral mental') ?? s.mental;
  const ti = lines.indexOf('RASGOS'); if (ti >= 0) for (let i = ti + 1; i < lines.length && lines[i] && lines[i] !== 'EQUIPO'; i++) if (lines[i] !== 'Ninguno') s.traits.push(lines[i].split(':')[0]);
  return s;
}

// ------------------------------------------------------------------ objetos
export interface WeaponDef { acc?: number; dmg: string; ap: number; range: number; mag: number; ammo?: string; skill: 'FIREARMS' | 'MELEE'; two?: boolean; burst?: number; stun?: number }
export interface ItemDef {
  id: string; name: string; w: number; h: number; icon: string; kg: number; type: 'weapon' | 'ammo' | 'med' | 'key' | 'armor' | 'bag' | 'grenade';
  desc: string; weapon?: WeaponDef; stack?: number; heal?: string; uses?: number; stopsBleed?: boolean;
  armor?: { dr: number; zones: Zone[] }; bag?: { w: number; h: number; kg: number }; grenade?: { dmg: string; ap: number; range: number };
}
export const ITEMS: Record<string, ItemDef> = {
  pistol: { id: 'pistol', name: '9MM PISTOL', w: 2, h: 1, icon: 'icon_Gun_Pistol', kg: 1.1, type: 'weapon', desc: 'Guard sidearm. Reliable, if you clean it.',
    weapon: { acc: 1, dmg: '1d8', ap: 3, range: 8, mag: 6, ammo: 'ammo9', skill: 'FIREARMS' } },
  revolver: { id: 'revolver', name: 'HEAVY REVOLVER', w: 3, h: 2, icon: 'icon_Gun_Revolver', kg: 1.6, type: 'weapon', desc: 'Old armory stock. Kicks like a mule.',
    weapon: { acc: 0, dmg: '1d10', ap: 4, range: 7, mag: 6, ammo: 'ammo44', skill: 'FIREARMS' } },
  rifle: { id: 'rifle', name: 'ASSAULT RIFLE', w: 4, h: 2, icon: 'icon_Gun_Rifle', kg: 3.9, type: 'weapon', desc: 'Sergeant issue. The stock is taped together.',
    weapon: { acc: 2, dmg: '1d10', ap: 4, range: 14, mag: 20, ammo: 'ammo556', skill: 'FIREARMS', two: true, burst: 5 } },
  baton: { id: 'baton', name: 'STUN BATON', w: 3, h: 1, icon: 'icon_baton', kg: 0.9, type: 'weapon', desc: 'On a natural 18+ the target loses its next action.',
    weapon: { acc: 1, dmg: '1d6', ap: 3, range: 1, mag: 0, skill: 'MELEE', stun: 18 } },
  ammo9: { id: 'ammo9', name: '9MM ROUNDS', w: 1, h: 1, icon: 'icon_Prop_Ammo_Small', kg: 0.02, type: 'ammo', stack: 24, desc: 'Pistol ammunition.' },
  ammo44: { id: 'ammo44', name: '.44 ROUNDS', w: 1, h: 1, icon: 'icon_Prop_Ammo_Small', kg: 0.03, type: 'ammo', stack: 18, desc: 'Revolver ammunition.' },
  ammo556: { id: 'ammo556', name: '5.56 MAGAZINE', w: 1, h: 2, icon: 'icon_Gun_SMG_Ammo', kg: 0.02, type: 'ammo', stack: 60, desc: 'Rifle ammunition.' },
  medkit: { id: 'medkit', name: 'FIELD MEDKIT', w: 2, h: 2, icon: 'icon_Prop_HealthPack', kg: 0.8, type: 'med', heal: '2d4+2', uses: 2, stopsBleed: true, desc: 'Heals 2d4+2 and stops bleeding. 2 uses.' },
  stim: { id: 'stim', name: 'STIM TUBE', w: 1, h: 2, icon: 'icon_Prop_HealthPack_Tube', kg: 0.2, type: 'med', heal: '1d4+1', uses: 1, desc: 'Quick heal 1d4+1.' },
  antirad: { id: 'antirad', name: 'RAD-X SYRINGE', w: 1, h: 2, icon: 'icon_Prop_Syringe', kg: 0.1, type: 'med', heal: '0', uses: 1, stopsBleed: true, desc: 'Clotting agent. Stops bleeding.' },
  grenade: { id: 'grenade', name: 'FRAG GRENADE', w: 1, h: 2, icon: 'icon_Prop_Grenade', kg: 0.4, type: 'grenade', grenade: { dmg: '2d6', ap: 4, range: 6 }, desc: '2d6 to everything in the hex and next to it.' },
  key_hangar: { id: 'key_hangar', name: 'HANGAR KEYCARD', w: 1, h: 1, icon: 'icon_Prop_KeyCard', kg: 0.01, type: 'key', desc: 'Opens the hangar bay door.' },
  key_armory: { id: 'key_armory', name: 'ARMORY KEYCARD', w: 1, h: 1, icon: 'icon_Prop_KeyCard', kg: 0.01, type: 'key', desc: 'Opens the armory cage.' },
  vest: { id: 'vest', name: 'GUARD VEST', w: 2, h: 3, icon: 'icon_vest', kg: 3.5, type: 'armor', armor: { dr: 2, zones: ['torso'] }, desc: 'Ballistic plates. DR 2 on the torso.' },
  suit: { id: 'suit', name: 'VACUUM SUIT', w: 2, h: 3, icon: 'icon_suit', kg: 4.0, type: 'armor', armor: { dr: 1, zones: ['head', 'torso', 'larm', 'rarm', 'lleg', 'rleg'] }, desc: 'Sealed suit. DR 1 everywhere, 2 h of oxygen.' },
  duffel: { id: 'duffel', name: 'GUARD DUFFEL', w: 3, h: 3, icon: 'icon_duffel', kg: 0.9, type: 'bag', bag: { w: 6, h: 4, kg: 10 }, desc: 'Backpack. Grid 6x4, +10 kg carry.' },
  hauler: { id: 'hauler', name: 'HAULER PACK', w: 3, h: 3, icon: 'icon_duffel', kg: 1.4, type: 'bag', bag: { w: 8, h: 6, kg: 15 }, desc: 'Backpack. Grid 8x6, +15 kg carry.' },
};

export type Zone = 'head' | 'torso' | 'larm' | 'rarm' | 'lleg' | 'rleg';
export const ZONES: { id: Zone; name: string; mod: number }[] = [
  { id: 'head', name: 'HEAD', mod: -6 }, { id: 'torso', name: 'TORSO', mod: -1 }, { id: 'larm', name: 'L ARM', mod: -3 },
  { id: 'rarm', name: 'R ARM', mod: -3 }, { id: 'lleg', name: 'L LEG', mod: -2 }, { id: 'rleg', name: 'R LEG', mod: -2 }];

export interface ItemInst { uid: string; id: string; x: number; y: number; rot: boolean; qty?: number; ammo?: number; uses?: number }
export const mkItem = (id: string, extra: Partial<ItemInst> = {}): ItemInst => {
  const d = ITEMS[id];
  return { uid: Math.random().toString(36).slice(2, 10), id, x: -1, y: -1, rot: false,
    ...(d.stack ? { qty: d.stack } : {}), ...(d.weapon && d.weapon.mag ? { ammo: d.weapon.mag } : {}), ...(d.uses ? { uses: d.uses } : {}), ...extra };
};

/** botín fijo de la sesión 0 (contenedores y enemigos) */
export const LOOT: Record<string, [string, Partial<ItemInst>?][]> = {
  supply: [['medkit'], ['ammo9', { qty: 12 }], ['stim'], ['grenade']],
  desk: [['key_armory'], ['ammo9', { qty: 12 }], ['stim']],
  lockers: [['vest'], ['duffel'], ['baton'], ['ammo9', { qty: 6 }]],
  armory: [['revolver'], ['ammo44', { qty: 18 }], ['grenade'], ['grenade'], ['medkit'], ['hauler']],
  suits: [['suit'], ['suit'], ['suit'], ['suit'], ['suit']],
  guard: [['pistol', { ammo: 4 }], ['ammo9', { qty: 6 }]],
  guard_b: [['baton'], ['stim']],
  drone: [],
  brann: [['rifle', { ammo: 12 }], ['key_hangar'], ['ammo556', { qty: 20 }]],
};

export interface EnemyDef { name: string; short: string; wpn: string; hp: number; def: number; atk: number; weapon: WeaponDef; ap: number; ini: number; sprite: string; loot: string; flying?: boolean }
// Escena 1 es la introducción: enemigos de nivel novato. Simulado (Monte Carlo, reglas del juego, reclusos a puño limpio):
// 5 reclusos ganan ~100% y muere alguien ~2% de las veces; 4 reclusos ~6%; 3 reclusos ~22%.
export const ENEMIES: Record<string, EnemyDef> = {
  guard: { name: 'LOYAL GUARD', short: 'GUARD', wpn: 'PISTOL', hp: 10, def: 11, atk: 1, ap: 5, ini: 1, sprite: 'guard', loot: 'guard',
    weapon: { dmg: '1d6', ap: 4, range: 8, mag: 6, skill: 'FIREARMS' } },
  guard_b: { name: 'LOYAL GUARD', short: 'GUARD', wpn: 'BATON', hp: 10, def: 11, atk: 1, ap: 6, ini: 1, sprite: 'guard', loot: 'guard_b',
    weapon: { dmg: '1d4', ap: 3, range: 1, mag: 0, skill: 'MELEE', stun: 19 } },
  drone: { name: 'SECURITY DRONE', short: 'DRONE', wpn: 'TASER', hp: 6, def: 12, atk: 1, ap: 6, ini: 3, sprite: 'drone', loot: 'drone', flying: true,
    weapon: { dmg: '1d4', ap: 3, range: 3, mag: 0, skill: 'FIREARMS', stun: 20 } },
  brann: { name: 'SGT. BRANN', short: 'SGT. BRANN', wpn: 'RIFLE', hp: 14, def: 12, atk: 3, ap: 6, ini: 2, sprite: 'brann', loot: 'brann',
    weapon: { dmg: '1d6', ap: 4, range: 14, mag: 20, skill: 'FIREARMS', two: true } },
};

/** etiqueta corta para que el DM distinga unidades del mismo tipo: guard1 → G1, drone1 → D1, brann → BRANN */
export function enemyTag(id: string) { const m = id.match(/^([a-z_]+?)(\d+)$/i); return m ? m[1][0].toUpperCase() + m[2] : id.toUpperCase().slice(0, 5); }

/** aspectos de recluso (sprites en public/sprites/<id>.json). Cuando lleguen las referencias de cada jugador, sus sprites se agregan aquí */
export const LOOKS: { id: string; label: string }[] = [
  { id: 'inmate', label: 'STANDARD' },
  { id: 'inmate-m-light', label: 'M · LIGHT' }, { id: 'inmate-m-medium', label: 'M · MEDIUM' },
  { id: 'inmate-f-medium', label: 'F · MEDIUM' }, { id: 'inmate-f-dark', label: 'F · DARK' },
];

/** puños: sin arma */
export const FISTS: WeaponDef = { dmg: '1d4', ap: 3, range: 1, mag: 0, skill: 'MELEE' };

export function rollDice(expr: string, rng = Math.random): { total: number; rolls: number[] } {
  const m = expr.match(/^(\d+)d(\d+)([+-]\d+)?$/); if (!m) return { total: +expr || 0, rolls: [] };
  const rolls = Array.from({ length: +m[1] }, () => 1 + Math.floor(rng() * +m[2]));
  return { total: rolls.reduce((a, b) => a + b, 0) + (m[3] ? +m[3] : 0), rolls };
}
