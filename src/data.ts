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
  id: string; name: string; w: number; h: number; icon: string; kg: number; type: 'weapon' | 'ammo' | 'med' | 'key' | 'armor' | 'bag' | 'grenade' | 'tool' | 'misc';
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
  key_control: { id: 'key_control', name: 'CONTROL KEYCARD', w: 1, h: 1, icon: 'icon_Prop_KeyCard', kg: 0.01, type: 'key', desc: 'Opens the control room.' },
  key_iso: { id: 'key_iso', name: 'ISOLATION KEY', w: 1, h: 1, icon: 'icon_Prop_KeyCard', kg: 0.01, type: 'key', desc: 'An old brass key. Isolation, infirmary.' },
  key_pantry: { id: 'key_pantry', name: 'PANTRY KEY', w: 1, h: 1, icon: 'icon_Prop_KeyCard', kg: 0.01, type: 'key', desc: 'Greasy. Smells of onions.' },
  key_armory: { id: 'key_armory', name: 'ARMORY KEYCARD', w: 1, h: 1, icon: 'icon_Prop_KeyCard', kg: 0.01, type: 'key', desc: 'Opens the armory cage.' },
  vest: { id: 'vest', name: 'GUARD VEST', w: 2, h: 3, icon: 'icon_vest', kg: 3.5, type: 'armor', armor: { dr: 2, zones: ['torso'] }, desc: 'Ballistic plates. DR 2 on the torso.' },
  suit: { id: 'suit', name: 'VACUUM SUIT', w: 2, h: 3, icon: 'icon_suit', kg: 4.0, type: 'armor', armor: { dr: 1, zones: ['head', 'torso', 'larm', 'rarm', 'lleg', 'rleg'] }, desc: 'Sealed suit. DR 1 everywhere, 2 h of oxygen.' },
  duffel: { id: 'duffel', name: 'GUARD DUFFEL', w: 3, h: 3, icon: 'icon_duffel', kg: 0.9, type: 'bag', bag: { w: 6, h: 4, kg: 10 }, desc: 'Backpack. Grid 6x4, +10 kg carry.' },
  hauler: { id: 'hauler', name: 'HAULER PACK', w: 3, h: 3, icon: 'icon_duffel', kg: 1.4, type: 'bag', bag: { w: 8, h: 6, kg: 15 }, desc: 'Backpack. Grid 8x6, +15 kg carry.' },
  // ---------------------------------------------------------------- catálogo ampliado (02-reglas/04-objetos.md)
  // armas de fuego y de energía
  smg: { id: 'smg', name: 'MACHINE PISTOL', w: 2, h: 2, icon: 'icon_smg', kg: 1.8, type: 'weapon', desc: 'Light, fast and always hungry for 9mm.',
    weapon: { acc: 0, dmg: '1d6', ap: 3, range: 7, mag: 15, ammo: 'ammo9', skill: 'FIREARMS' } },
  longrifle: { id: 'longrifle', name: 'LONG RIFLE', w: 5, h: 1, icon: 'icon_Gun_Sniper', kg: 4.6, type: 'weapon', desc: 'Bolt action. Slow, patient, final.',
    weapon: { acc: 3, dmg: '2d6', ap: 5, range: 20, mag: 5, ammo: 'ammo_lr', skill: 'FIREARMS', two: true } },
  laser: { id: 'laser', name: 'LASER PISTOL', w: 2, h: 2, icon: 'icon_laser', kg: 1.0, type: 'weapon', desc: 'Factory sidearm. Silent, no recoil, eats cells.',
    weapon: { acc: 1, dmg: '1d8+1', ap: 3, range: 10, mag: 12, ammo: 'cell', skill: 'FIREARMS' } },
  arc: { id: 'arc', name: 'ARC RIFLE', w: 4, h: 2, icon: 'icon_arc', kg: 4.2, type: 'weapon', desc: 'Lightning on a leash. Natural 19+ stuns.',
    weapon: { acc: 1, dmg: '2d6', ap: 5, range: 12, mag: 8, ammo: 'cell', skill: 'FIREARMS', two: true, stun: 19 } },
  // cuerpo a cuerpo
  knife: { id: 'knife', name: 'FOLDING KNIFE', w: 2, h: 1, icon: 'icon_knife', kg: 0.2, type: 'weapon', desc: 'Small, quick, easy to hide.',
    weapon: { acc: 1, dmg: '1d4', ap: 2, range: 1, mag: 0, skill: 'MELEE' } },
  shiv: { id: 'shiv', name: 'CERAMIC KNIFE', w: 2, h: 1, icon: 'icon_shiv', kg: 0.1, type: 'weapon', desc: 'Invisible to scanners. Holds an edge forever.',
    weapon: { acc: 1, dmg: '1d6', ap: 2, range: 1, mag: 0, skill: 'MELEE' } },
  pipe: { id: 'pipe', name: 'METAL PIPE', w: 4, h: 1, icon: 'icon_pipe', kg: 1.5, type: 'weapon', desc: 'The riot leader\'s argument.',
    weapon: { acc: 0, dmg: '1d6', ap: 3, range: 1, mag: 0, skill: 'MELEE' } },
  axe: { id: 'axe', name: 'FIRE AXE', w: 4, h: 2, icon: 'icon_axe', kg: 2.5, type: 'weapon', desc: 'Behind glass for emergencies. This is one.',
    weapon: { acc: -1, dmg: '1d10', ap: 4, range: 1, mag: 0, skill: 'MELEE', two: true } },
  crowbar: { id: 'crowbar', name: 'CROWBAR', w: 4, h: 1, icon: 'icon_crowbar', kg: 1.6, type: 'weapon', desc: 'Opens crates, doors and skulls. +2 to force a mechanical door.',
    weapon: { acc: 0, dmg: '1d6', ap: 3, range: 1, mag: 0, skill: 'MELEE' } },
  sledge: { id: 'sledge', name: 'SLEDGEHAMMER', w: 4, h: 1, icon: 'icon_sledge', kg: 4.0, type: 'weapon', desc: 'Slow. Final.',
    weapon: { acc: -1, dmg: '1d10', ap: 5, range: 1, mag: 0, skill: 'MELEE', two: true } },
  pick: { id: 'pick', name: 'MINING PICK', w: 3, h: 2, icon: 'icon_pick', kg: 3.0, type: 'weapon', desc: 'Built for rock. Works on armor.',
    weapon: { acc: 0, dmg: '1d8', ap: 4, range: 1, mag: 0, skill: 'MELEE', two: true } },
  cutter: { id: 'cutter', name: 'PLASMA CUTTER', w: 3, h: 2, icon: 'icon_cutter', kg: 2.2, type: 'weapon', desc: 'Mining tool. Cuts hull plate, and people.',
    weapon: { acc: 0, dmg: '1d10', ap: 4, range: 1, mag: 0, skill: 'MELEE' } },
  // munición y explosivos
  ammo_lr: { id: 'ammo_lr', name: 'LONG RIFLE ROUNDS', w: 1, h: 1, icon: 'icon_ammo_lr', kg: 0.05, type: 'ammo', stack: 10, desc: 'Long rifle ammunition.' },
  cell: { id: 'cell', name: 'ENERGY CELL', w: 1, h: 1, icon: 'icon_cell', kg: 0.05, type: 'ammo', stack: 24, desc: 'Charges for laser and arc weapons.' },
  emp: { id: 'emp', name: 'EMP CHARGE', w: 1, h: 1, icon: 'icon_emp', kg: 0.4, type: 'grenade', grenade: { dmg: '1d6', ap: 4, range: 6 }, desc: '1d6 in the blast. Drones and machines take 3d6 instead (DM).' },
  // protección
  plates: { id: 'plates', name: 'SCRAP PLATES', w: 2, h: 2, icon: 'icon_plates', kg: 3.0, type: 'armor', armor: { dr: 1, zones: ['torso', 'larm', 'rarm'] }, desc: 'Hammered plates and straps. DR 1 torso and arms.' },
  riot: { id: 'riot', name: 'RIOT ARMOR', w: 2, h: 3, icon: 'icon_riot', kg: 6.0, type: 'armor', armor: { dr: 2, zones: ['head', 'torso'] }, desc: 'Helmet and plates. DR 2 head and torso.' },
  // consumibles
  ration: { id: 'ration', name: 'RATION BAR', w: 1, h: 1, icon: 'icon_ration', kg: 0.2, type: 'med', heal: '1', uses: 1, desc: 'One day of food. Tastes like the wrapper.' },
  water: { id: 'water', name: 'WATER FLASK', w: 1, h: 2, icon: 'icon_water', kg: 1.0, type: 'med', heal: '0', uses: 3, desc: 'Clean water. 3 days.' },
  bandage: { id: 'bandage', name: 'BANDAGE', w: 1, h: 1, icon: 'icon_bandage', kg: 0.1, type: 'med', heal: '1', uses: 2, stopsBleed: true, desc: 'Stops bleeding. Heals 1. 2 uses.' },
  pills: { id: 'pills', name: 'PAINKILLERS', w: 1, h: 1, icon: 'icon_pills', kg: 0.1, type: 'med', heal: '1d4', uses: 3, desc: 'Heals 1d4. 3 doses.' },
  biogel: { id: 'biogel', name: 'BIOGEL POUCH', w: 1, h: 2, icon: 'icon_biogel', kg: 0.3, type: 'med', heal: '2d6', uses: 1, stopsBleed: true, desc: 'Grown, not made. Heals 2d6 and seals wounds. It moves a little.' },
  o2: { id: 'o2', name: 'O2 CANISTER', w: 1, h: 2, icon: 'icon_o2', kg: 1.2, type: 'med', heal: '0', uses: 1, desc: '+1 hour of air for a vacuum suit.' },
  adrenal: { id: 'adrenal', name: 'ADRENAL SHOT', w: 1, h: 2, icon: 'icon_Prop_Syringe', kg: 0.1, type: 'med', heal: '1d6', uses: 1, desc: 'Heals 1d6. +2 AP next turn (DM).' },
  // herramientas
  toolkit: { id: 'toolkit', name: 'TOOLKIT', w: 3, h: 2, icon: 'icon_toolkit', kg: 3.0, type: 'tool', desc: '+2 to Engineering. Repairs weapons and armor.' },
  wristterm: { id: 'wristterm', name: 'WRIST TERMINAL', w: 1, h: 1, icon: 'icon_wristterm', kg: 0.3, type: 'tool', desc: 'Cracked screen. +1 to Hacking when plugged in.' },
  bypass: { id: 'bypass', name: 'BYPASS SPIKE', w: 2, h: 1, icon: 'icon_bypass', kg: 0.2, type: 'tool', desc: '+2 to force an electronic lock. Burns out on a 1.' },
  dosimeter: { id: 'dosimeter', name: 'DOSIMETER', w: 1, h: 2, icon: 'icon_dosimeter', kg: 0.3, type: 'tool', desc: 'Clicks near radiation. The DM tells you how fast.' },
  cuffs: { id: 'cuffs', name: 'MAG CUFFS', w: 2, h: 1, icon: 'icon_cuffs', kg: 0.4, type: 'tool', desc: 'Magnetic restraints. Strength 18 to break.' },
  starmap: { id: 'starmap', name: 'STAR CHART', w: 2, h: 1, icon: 'icon_starmap', kg: 0.2, type: 'tool', desc: 'Stolen navigation slate. +2 to Science when plotting.' },
  // efectos personales
  photo: { id: 'photo', name: 'OLD PHOTO', w: 1, h: 1, icon: 'icon_photo', kg: 0.01, type: 'misc', desc: 'Someone who stayed behind.' },
  amulet: { id: 'amulet', name: 'SUN AMULET', w: 1, h: 1, icon: 'icon_amulet', kg: 0.1, type: 'misc', desc: 'Brass and glass. It hums at night.' },
  aicore: { id: 'aicore', name: 'DORMANT AI CORE', w: 1, h: 1, icon: 'icon_aicore', kg: 0.6, type: 'misc', desc: 'Fist-sized. Switched off. Probably.' },
  chip: { id: 'chip', name: 'DATA DRIVE', w: 1, h: 1, icon: 'icon_chip', kg: 0.1, type: 'misc', desc: 'Encrypted files. Someone wanted these buried.' },
  patch: { id: 'patch', name: 'CREW PATCH', w: 1, h: 1, icon: 'icon_patch', kg: 0.01, type: 'misc', desc: 'Insignia of a pirate crew nobody remembers.' },
  // salvamento y piezas de nave
  scrap: { id: 'scrap', name: 'SCRAP METAL', w: 2, h: 1, icon: 'icon_scrap', kg: 0.5, type: 'misc', stack: 10, desc: 'Metal, plates and bolts. Crafting material.' },
  wire: { id: 'wire', name: 'COPPER WIRE', w: 1, h: 1, icon: 'icon_wire', kg: 0.2, type: 'misc', stack: 5, desc: 'Raw material for electronics.' },
  circuit: { id: 'circuit', name: 'ELECTRONICS', w: 1, h: 1, icon: 'icon_circuit', kg: 0.1, type: 'misc', stack: 10, desc: 'Boards, chips and wire. Crafting material.' },
  fuelrod: { id: 'fuelrod', name: 'FUEL ROD', w: 1, h: 2, icon: 'icon_fuelrod', kg: 2.0, type: 'misc', desc: 'Reactor fuel. Keep it away from your lap.' },
  capacitor: { id: 'capacitor', name: 'SHIELD CAPACITOR', w: 1, h: 2, icon: 'icon_capacitor', kg: 1.5, type: 'misc', desc: 'Ship part. +2 to max shields once installed.' },
  hullpatch: { id: 'hullpatch', name: 'HULL PATCH KIT', w: 2, h: 1, icon: 'icon_hullpatch', kg: 2.5, type: 'misc', desc: 'Restores 1d6 hull with an Engineering 13 check.' },
  // ---------------------------------------------------------------- modo libre (Erebus): materiales, crafteo, encargos
  chems: { id: 'chems', name: 'CHEMICALS', w: 1, h: 1, icon: 'icon_chems', kg: 0.3, type: 'misc', stack: 10, desc: 'Reagents and solvents. Crafting material.' },
  filament: { id: 'filament', name: 'PRINT FILAMENT', w: 1, h: 1, icon: 'icon_filament', kg: 0.2, type: 'misc', stack: 10, desc: 'Polymer for the 3D printer. Crafting material.' },
  cloth: { id: 'cloth', name: 'CLOTH & INSULATION', w: 1, h: 1, icon: 'icon_cloth', kg: 0.2, type: 'misc', stack: 10, desc: 'Fabric and thermal batting. Crafting material.' },
  blueprint: { id: 'blueprint', name: 'BLUEPRINT', w: 2, h: 1, icon: 'icon_blueprint', kg: 0.05, type: 'misc', desc: 'Use it to teach the crew a new recipe.' },
  scrip: { id: 'scrip', name: 'TEC SCRIP', w: 1, h: 1, icon: 'icon_scrip', kg: 0.0, type: 'misc', stack: 999, desc: 'Company vouchers. Only the TEC vending machine takes them.' },
  lockpick: { id: 'lockpick', name: 'LOCKPICK', w: 2, h: 1, icon: 'icon_lockpick', kg: 0.05, type: 'tool', desc: '+2 to open mechanical locks.' },
  nailgun: { id: 'nailgun', name: 'NAIL GUN', w: 3, h: 2, icon: 'icon_nailgun', kg: 2.0, type: 'weapon', desc: 'Printed construction tool. Cheap and loud.',
    weapon: { acc: 0, dmg: '1d6', ap: 3, range: 6, mag: 10, ammo: 'nails', skill: 'FIREARMS' } },
  nails: { id: 'nails', name: 'NAIL STRIP', w: 1, h: 1, icon: 'icon_Prop_Ammo_Small', kg: 0.05, type: 'ammo', stack: 30, desc: 'Nail gun ammunition.' },
  thermwrap: { id: 'thermwrap', name: 'THERMAL WRAP', w: 1, h: 1, icon: 'icon_bandage', kg: 0.1, type: 'med', heal: '1', uses: 1, desc: 'Warms you up outside. Heals 1.' },
  powercell: { id: 'powercell', name: 'SHIP POWER CELL', w: 1, h: 2, icon: 'icon_capacitor', kg: 2.5, type: 'misc', desc: 'Install it in the lower deck to power the workstations.' },
  shard: { id: 'shard', name: 'STRANGE SHARD', w: 1, h: 1, icon: 'icon_shard', kg: 0.2, type: 'misc', desc: 'Violet crystal, warm to the touch.' },
};

/** objeto inicial por antecedente (02-reglas/02-creacion-de-personaje.md). Clave: antecedente sin acentos, en minúsculas */
export const BG_ITEMS: Record<string, [string, Partial<ItemInst>?][]> = {
  'contrabandista': [['knife'], ['starmap']], 'soldado desertor': [['plates']], 'hacker': [['wristterm']], 'medico caido': [['medkit', { uses: 3 }]],
  'saboteador': [['toolkit']], 'lider de disturbios': [['pipe']], 'minero sindicalista': [['cutter']], 'inocente': [['photo']], 'denunciante': [['chip']],
  'criminal genetico': [], 'sectario del sol': [['amulet']], 'pirata del cinturon': [['patch']], 'cazarrecompensas': [['cuffs']],
  'traficante de ia': [['aicore']], 'tecnico de reactor': [['dosimeter']], 'asesino': [['shiv']],
};
export const bgKey = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export type Zone = 'head' | 'torso' | 'larm' | 'rarm' | 'lleg' | 'rleg';
export const ZONES: { id: Zone; name: string; mod: number }[] = [
  { id: 'head', name: 'HEAD', mod: -6 }, { id: 'torso', name: 'TORSO', mod: -1 }, { id: 'larm', name: 'L ARM', mod: -3 },
  { id: 'rarm', name: 'R ARM', mod: -3 }, { id: 'lleg', name: 'L LEG', mod: -2 }, { id: 'rleg', name: 'R LEG', mod: -2 }];

export interface ItemInst { uid: string; id: string; x: number; y: number; rot: boolean; qty?: number; ammo?: number; uses?: number;
  /** mejoras instaladas en el banco (mira, cargador, silenciador, placa, forro, tanque, bolsillos) */ mods?: string[];
  /** plano: receta que enseña */ bp?: string }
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
  // lo que cada recluso escondió bajo el colchón (2 dic: el combate de celdas era a puño limpio)
  bunk1: [['shiv'], ['ration']], bunk2: [['pipe'], ['bandage']], bunk3: [['shiv'], ['pills']], bunk4: [['pipe'], ['photo']], bunk5: [['shiv'], ['bandage']],
  // lugares nuevos (1 dic)
  maint: [['toolkit'], ['wire'], ['crowbar'], ['bandage']],
  meds: [['medkit'], ['bandage'], ['bandage'], ['pills'], ['biogel']],
  docdesk: [['key_iso'], ['pills'], ['photo']],
  kitchen: [['knife'], ['ration'], ['ration'], ['water']],
  pantry: [['ration'], ['ration'], ['ration'], ['ration'], ['water'], ['water'], ['ration']],
  trays: [['shiv'], ['ration']],
  seclocker: [['key_control'], ['emp'], ['cuffs'], ['ammo9', { qty: 12 }]],
  yard: [['water'], ['o2'], ['bandage']],
  guard_t: [['longrifle', { ammo: 5 }], ['ammo_lr'], ['key_hangar']],
  // modo libre: la cubierta inferior de la MLR-7 empieza con repuestos para los primeros encargos
  shipstart: [['scrap', { qty: 6 }], ['circuit', { qty: 3 }], ['chems', { qty: 4 }], ['filament', { qty: 4 }], ['cloth', { qty: 3 }]],
  empty: [],
  shipcargo_free: [['ration'], ['water'], ['bandage']],
  // Erebus · Shackleton Row (botín finito: cada contenedor se llena una sola vez)
  lzcrate: [['powercell'], ['thermwrap'], ['scrap', { qty: 2 }]],
  podlocker: [['photo'], ['cloth', { qty: 2 }], ['ration']],
  towncar: [['toolkit'], ['scrap', { qty: 3 }], ['o2']],
  townminer: [['pick'], ['circuit', { qty: 2 }], ['blueprint', { bp: 'o2tank' }]],
  towncrates: [['chems', { qty: 3 }], ['filament', { qty: 3 }], ['ration'], ['water']],
  townshed: [['crowbar'], ['scrap', { qty: 4 }], ['blueprint', { bp: 'pockets' }]],
  dormlockers: [['cloth', { qty: 2 }], ['pills'], ['scrip', { qty: 6 }], ['photo']],
  dormstore: [['hauler'], ['ration'], ['ration'], ['water'], ['blueprint', { bp: 'extmag' }], ['filament', { qty: 2 }]],
  cantinakitchen: [['knife'], ['ration'], ['ration'], ['ration'], ['water'], ['chems', { qty: 2 }]],
  foremansafe: [['scrip', { qty: 40 }], ['blueprint', { bp: 'nailgun' }], ['revolver', { ammo: 3 }], ['ammo44', { qty: 6 }]],
  clinicmeds: [['medkit'], ['bandage'], ['biogel'], ['chems', { qty: 3 }], ['blueprint', { bp: 'stim' }]],
  nursery: [['photo'], ['cloth', { qty: 1 }], ['blueprint', { bp: 'silencer' }]],
  md_patrol: [['circuit', { qty: 1 }], ['scrap', { qty: 1 }]], md_welder: [['circuit', { qty: 1 }], ['scrap', { qty: 2 }], ['cell', { qty: 6 }]],
  md_lifter: [['circuit', { qty: 2 }], ['scrap', { qty: 3 }]],
  // la mina
  orecart: [['scrap', { qty: 3 }], ['shard']], mineshack: [['pick'], ['o2'], ['ration'], ['scrip', { qty: 10 }]],
  deepcache: [['arc', { ammo: 4 }], ['cell', { qty: 12 }], ['biogel'], ['blueprint', { bp: 'liner' }]],
  depotcrates: [['grenade'], ['grenade'], ['emp'], ['chems', { qty: 3 }]], depotshelf: [['toolkit'], ['circuit', { qty: 3 }], ['filament', { qty: 3 }]],
  md_boss: [['circuit', { qty: 4 }], ['scrap', { qty: 5 }], ['capacitor']],
  // la colina
  hillcache: [['o2'], ['scrap', { qty: 2 }], ['circuit', { qty: 1 }], ['thermwrap']], obslocker: [['circuit', { qty: 2 }], ['photo'], ['ration'], ['cloth', { qty: 2 }]],
};

export interface EnemyDef { name: string; short: string; wpn: string; hp: number; def: number; atk: number; weapon: WeaponDef; ap: number; ini: number; sprite: string; loot: string; flying?: boolean;
  /** telegraph: marca una zona roja en su turno y dispara ahí en el siguiente (lo mueve siempre la IA). talk: se le puede convencer de rendirse */
  telegraph?: boolean; talk?: boolean;
  /** color y tamaño del sprite (drones de mantenimiento de la TEC) */ tint?: number; scale?: number;
  /** holograma del simulador: no deja botín y el daño que hace no es real */ holo?: boolean }
// Escena 1 es la introducción: enemigos de nivel novato. Simulado (Monte Carlo, reglas del juego, reclusos a puño limpio):
// 5 reclusos ganan ~100% y muere alguien ~2% de las veces; 4 reclusos ~6%; 3 reclusos ~22%.
export const ENEMIES: Record<string, EnemyDef> = {
  guard: { name: 'LOYAL GUARD', short: 'GUARD', wpn: 'PISTOL', hp: 10, def: 11, atk: 1, ap: 5, ini: 1, sprite: 'guard', loot: 'guard', talk: true,
    weapon: { dmg: '1d6', ap: 4, range: 8, mag: 6, skill: 'FIREARMS' } },
  guard_t: { name: 'TOWER GUARD', short: 'TOWER', wpn: 'RIFLE', hp: 12, def: 12, atk: 2, ap: 5, ini: 2, sprite: 'guard', loot: 'guard_t', talk: true,
    weapon: { dmg: '1d8', ap: 5, range: 12, mag: 5, skill: 'FIREARMS' } },
  guard_b: { name: 'ROOKIE GUARD', short: 'ROOKIE', wpn: 'BATON', hp: 10, def: 11, atk: 1, ap: 6, ini: 1, sprite: 'guard', loot: 'guard_b', talk: true,
    weapon: { dmg: '1d4', ap: 3, range: 1, mag: 0, skill: 'MELEE', stun: 19 } },
  drone: { name: 'SECURITY DRONE', short: 'DRONE', wpn: 'TASER', hp: 6, def: 12, atk: 1, ap: 6, ini: 3, sprite: 'drone', loot: 'drone', flying: true, telegraph: true,
    weapon: { dmg: '1d4', ap: 3, range: 4, mag: 0, skill: 'FIREARMS', stun: 18 } },
  brann: { name: 'SGT. BRANN', short: 'SGT. BRANN', wpn: 'RIFLE', hp: 14, def: 12, atk: 3, ap: 6, ini: 2, sprite: 'brann', loot: 'brann',
    weapon: { dmg: '1d6', ap: 4, range: 14, mag: 20, skill: 'FIREARMS', two: true } },
  // Erebus: drones de mantenimiento de la TEC (ven a cualquier humano como «personal no autorizado»)
  md_patrol: { name: 'PATROL DRONE', short: 'PATROL', wpn: 'STUN PROD', hp: 6, def: 12, atk: 1, ap: 7, ini: 3, sprite: 'drone', loot: 'md_patrol', flying: true,
    weapon: { dmg: '1d4', ap: 3, range: 3, mag: 0, skill: 'FIREARMS', stun: 19 } },
  md_welder: { name: 'WELDER DRONE', short: 'WELDER', wpn: 'ARC TORCH', hp: 10, def: 11, atk: 2, ap: 5, ini: 2, sprite: 'drone', loot: 'md_welder', flying: true, tint: 0xffa060,
    weapon: { dmg: '1d8', ap: 3, range: 1, mag: 0, skill: 'MELEE' } },
  md_lifter: { name: 'CARGO LIFTER', short: 'LIFTER', wpn: 'CLAMPS', hp: 18, def: 10, atk: 2, ap: 4, ini: 0, sprite: 'drone', loot: 'md_lifter', flying: true, tint: 0xffd25a, scale: 1.35,
    weapon: { dmg: '1d10', ap: 4, range: 1, mag: 0, skill: 'MELEE' } },
  md_boss: { name: 'DRILL RIG', short: 'RIG', wpn: 'ROCK DRILL', hp: 40, def: 12, atk: 3, ap: 6, ini: 1, sprite: 'drone', loot: 'md_boss', flying: true, tint: 0xff6a4a, scale: 1.9,
    weapon: { dmg: '2d6', ap: 4, range: 2, mag: 0, skill: 'MELEE' } },
  // simulador de la MLR-7 (modo libre)
  holo_guard: { name: 'HOLO-GUARD', short: 'HOLO', wpn: 'PISTOL', hp: 10, def: 11, atk: 1, ap: 5, ini: 1, sprite: 'guard', loot: 'empty', holo: true,
    weapon: { dmg: '1d6', ap: 4, range: 8, mag: 6, skill: 'FIREARMS' } },
  holo_drone: { name: 'HOLO-DRONE', short: 'HOLO', wpn: 'TASER', hp: 6, def: 12, atk: 1, ap: 6, ini: 3, sprite: 'drone', loot: 'empty', flying: true, telegraph: true, holo: true,
    weapon: { dmg: '1d4', ap: 3, range: 4, mag: 0, skill: 'FIREARMS', stun: 18 } },
  holo_brann: { name: 'HOLO-SERGEANT', short: 'HOLO SGT', wpn: 'RIFLE', hp: 14, def: 12, atk: 3, ap: 6, ini: 2, sprite: 'brann', loot: 'empty', holo: true,
    weapon: { dmg: '1d6', ap: 4, range: 14, mag: 20, skill: 'FIREARMS', two: true } },
};

/** etiqueta corta para que el DM distinga unidades del mismo tipo: guard1 → G1, drone1 → D1, brann → BRANN */
export function enemyTag(id: string) { const m = id.match(/^([a-z_]+?)(\d+)$/i); return m ? m[1][0].toUpperCase() + m[2] : id.toUpperCase().slice(0, 5); }

/** aspectos de recluso (sprites en public/sprites/<id>.json). Cuando lleguen las referencias de cada jugador, sus sprites se agregan aquí */
export const LOOKS: { id: string; label: string; match?: string[] }[] = [
  { id: 'inmate', label: 'STANDARD' },
  { id: 'inmate-m-light', label: 'M · LIGHT' }, { id: 'inmate-m-medium', label: 'M · MEDIUM' },
  { id: 'inmate-f-medium', label: 'F · MEDIUM' }, { id: 'inmate-f-dark', label: 'F · DARK' },
  // personajes de los jugadores (06-arte/personajes-propuestas.png); match: se elige solo al importar una ficha con ese nombre
  { id: 'pc-theo', label: 'THEO FINCH', match: ['THEO FINCH'] },
  { id: 'pc-mobius', label: 'DR. MÖBIUS', match: ['MÖBIUS', 'MOBIUS'] },
  { id: 'pc-mikel', label: 'MIKEL OTXOA', match: ['MIKEL OTXOA', 'OTXOA'] },
];
/** aspecto que corresponde a un nombre de ficha, si hay uno hecho para ese personaje */
export const lookForName = (name: string) => { const n = name.toUpperCase(); return LOOKS.find((l) => l.match?.some((m) => n.includes(m)))?.id; };

/** puños: sin arma */
export const FISTS: WeaponDef = { dmg: '1d4', ap: 3, range: 1, mag: 0, skill: 'MELEE' };

export function rollDice(expr: string, rng = Math.random): { total: number; rolls: number[] } {
  const m = expr.match(/^(\d+)d(\d+)([+-]\d+)?$/); if (!m) return { total: +expr || 0, rolls: [] };
  const rolls = Array.from({ length: +m[1] }, () => 1 + Math.floor(rng() * +m[2]));
  return { total: rolls.reduce((a, b) => a + b, 0) + (m[3] ? +m[3] : 0), rolls };
}
