// Red: Firebase Realtime Database (en línea) o BroadcastChannel (modo local para probar).
// Dos tipos de datos: posiciones de jugadores (uno por jugador) y el "mundo" compartido (puertas, contenedores, enemigos, combate).
import { firebaseConfig, LOCAL_MODE, LOCAL_CAMPAIGN_CODE, LOCAL_DM_PASSWORD } from './config';
import type { ItemInst, Sheet, Zone } from './data';

export interface Body { hp: number; maxhp: number; zones: Partial<Record<Zone, number>>; bleed: number; dead: boolean; stun?: boolean }
export interface PlayerState extends Body {
  uid: string; name: string; dm: boolean; map: string;
  q: number; r: number; dir: number; moving: boolean; t: number;
  def: number; ini: number; ap: number; weapon: string; atk: number; sheet?: Sheet; dr?: Record<string, number>;
  /** a bordo del puente de la MLR-7 */ aboard?: boolean;
  /** aspecto (sprite) del recluso */ look?: string;
}
export interface LogEntry { text: string; t: number; secret?: boolean; local?: boolean; dice?: { d: number; mod: number; vs?: number; who: string; crit?: string } }
export interface EnemyState extends Body { surrendered?: boolean; id: string; kind: string; map: string; q: number; r: number; dir: number; ammo: number; loot?: ItemInst[]; anim?: string; animT?: number }
/** combate por fases: 'team' = todos los reclusos actúan a la vez (cada uno con sus AP en pap) hasta terminar o hasta deadline;
 * 'enemy' = los enemigos uno por uno según order/turn, con c.ap */
export interface CombatState { active: boolean; map: string; round: number; order: string[]; turn: number; ap: number; defBonus: Record<string, number>; brann?: boolean; ai?: boolean;
  phase?: 'team' | 'enemy'; pap?: Record<string, number>; done?: Record<string, boolean>; deadline?: number;
  /** reclusos que salieron del mapa durante el combate (escapada); talked: enemigo → ronda del último intento de convencerlo */
  escaped?: string[]; fled?: Record<string, boolean>; talked?: Record<string, number> }
/** registro para el DM: qué hizo cada jugador (solo lo lee el DM) */
export interface JournalEntry { t: number; uid: string; name: string; map: string; text: string }
export interface DmgEvent { dmg: number; zone: Zone; bleed: number; stun: boolean; from: string; t: number }
export interface World {
  doors: Record<string, Record<string, { open: boolean }>>;
  /** opened: marca que el contenedor ya se generó (Firebase borra los objetos vacíos; sin la marca un cajón vacío volvía a llenarse) */
  containers: Record<string, { items?: ItemInst[]; opened?: boolean }>;
  enemies: Record<string, EnemyState>;
  /** un combate por mapa (clave = id del mapa) */
  combats?: Record<string, CombatState>;
  /** zonas que el dron marcó para su próximo disparo */
  marks?: Record<string, { map: string; hexes: number[][] }>;
  /** puertas selladas por el bloqueo (solo el DM las abre) */
  sealed?: Record<string, Record<string, boolean>>;
  fx?: { t: number; from: [number, number]; to: [number, number]; kind: string; map: string; hit?: boolean; attacker?: string; target?: string };
  /** daño pendiente para cada jugador: un evento por clave (no se pisan entre sí) */
  dmg?: Record<string, Record<string, DmgEvent>>;
  spawned?: Record<string, boolean>;
  unlocked?: Record<string, Record<string, boolean>>;
  /** órdenes del DM para un jugador (curar, revivir): un evento por clave */
  dmcmd?: Record<string, Record<string, DmCmd>>;
  /** mensajes privados del DM: un evento por clave */
  whisper?: Record<string, Record<string, { text: string; t: number }>>;
  trades?: Record<string, Trade>;
  challenge?: Challenge | null;
  ship?: ShipState | null;
  outcome?: Outcome | null;
  /** decisiones de la historia (diálogos, consola) */
  flags?: Record<string, boolean>;
  npcs?: Record<string, NpcState>;
  /** el DM habla con un retrato: lo ven todos en ese mapa */
  talk?: { npc: string; text: string; t: number; map?: string } | null;
  /** 'free' = modo libre en Erebus (entre la sesión 0 y la 1); sin valor = la prisión de la sesión 0 */
  mode?: 'free' | null;
  /** modo libre: energía, recetas aprendidas, fabricaciones, encargos, simulador, mejoras de la nave */
  free?: any;
  /** lo que quedó de la sesión 0 al pasar al modo libre */
  archive?: Record<string, unknown>;
  /** jugador de los Ecos: resonancia (solo la ve él) y alertas camufladas del DM */
  echoes?: { uid: string; res?: number; alerts?: Record<string, { text: string; t: number }>; boost?: boolean } | null;
}
export interface DmCmd { kind: 'heal' | 'full' | 'revive' | 'give'; n?: number; item?: string; t: number; from?: string }
/** NPC en el mundo: dónde está y si ya se fue (se unió a los reclusos o huyó) */
export interface NpcState { id: string; map: string; q: number; r: number; dir: number; gone?: boolean }
/** trueque entre dos reclusos: cada lado ofrece copias de sus objetos; al estar ambos READY cada cliente aplica su lado */
export interface Trade {
  id: string; a: string; b: string; an: string; bn: string; map: string;
  /** ask: esperando respuesta · open: armando ofertas · check: cada lado verifica que puede cumplir · apply: cada lado aplica el suyo · cancel */
  state: 'ask' | 'open' | 'check' | 'apply' | 'cancel';
  offerA?: ItemInst[]; offerB?: ItemInst[]; readyA?: boolean; readyB?: boolean; okA?: boolean; okB?: boolean; doneA?: boolean; doneB?: boolean;
  t: number; reason?: string;
}
export interface Challenge { active: boolean; succ: number; fail: number; done: boolean; tasks?: Record<string, boolean>; last?: string;
  /** careful: intentos con cuidado (+2 a la tirada, la fragata gana 1 ronda) · cargo: 2 de 3 contenedores · crew: el DM abrió el ala B */
  careful?: number; cargo?: string[]; crew?: boolean }
/** lo que cada estación decidió en la fase de planeación de la ronda */
export interface PlanEntry { by: string; text: string; d?: number; b?: number; dbl?: boolean; ok?: boolean }
export type Station = 'eng' | 'comms' | 'helm' | 'gun' | 'nav';
export interface ShipState {
  phase: 'dock' | 'chase' | 'jump' | 'jumping' | 'cryo';
  round: number; step: number; charges: number; adv: number; damaged?: boolean;
  mlr: { hull: number; max: number; shields: number }; foe: { hull: number; max: number; shields: number };
  mods: { def: number; jam: number; scan: number; S: number; E: number; W: number; gun: number; dbl: boolean };
  stations?: Partial<Record<Station, string>>;
  res?: Partial<Record<Station, string>>;
  cfg: { corr: number; sec: number; dest: string; dist: string; echo: string; glitch: boolean };
  t?: number;
  /** persecución por rondas simultáneas: cada estación planea a la vez, luego se resuelve en cascada */
  plan?: Partial<Record<Station, PlanEntry>>; deadline?: number;
  route?: 'debris' | 'rad' | 'void'; broken?: Partial<Record<Station, boolean>>; breaks?: number;
  cargo?: string[]; crew?: boolean; spoofs?: number; nomiss?: boolean; hitT?: number;
  /** salto: 2 de 4 sistemas purgados y el destino que eligió NAV */
  purge?: string[]; jump?: { dest: string; state?: string; d?: number };
}
/** lo que queda para la sesión 1 */
export interface Outcome { dest: string; state: string; purge: string[]; hull: number; max: number; damaged: boolean; cargo: string[]; crew: boolean; passengers?: string[]; t: number }
export const emptyWorld = (): World => ({ doors: {}, containers: {}, enemies: {}, combats: {} });

export interface Net {
  uid: string; mode: 'local' | 'firebase';
  join(name: string, code: string, dmPassword?: string): Promise<{ ok: boolean; dm: boolean; error?: string }>;
  onPlayers(cb: (players: Record<string, PlayerState>) => void): void;
  update(state: PlayerState): void;
  onLog(cb: (entries: LogEntry[]) => void): void;
  log(e: string | Omit<LogEntry, 't'>): void;
  onWorld(cb: (w: World) => void): void;
  setWorld(path: string, value: unknown): void;   // ej. 'doors/blockc/c05'
  /** cambio atómico: fn recibe el valor actual y devuelve el nuevo, o undefined para abortar. true si se escribió */
  transact(path: string, fn: (cur: any) => any): Promise<boolean>;
  world(): World;
  /** anota en el registro del DM */
  journal(e: Omit<JournalEntry, 't' | 'uid'>): void;
  /** solo el DM: las últimas entradas del registro */
  onJournal(cb: (j: JournalEntry[]) => void): void;
}
function getPath(obj: any, path: string) { let o = obj; for (const k of path.split('/')) { if (o == null) return null; o = o[k]; } return o ?? null; }

function setPath(obj: any, path: string, value: unknown) {
  const ks = path.split('/'); let o = obj;
  for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null || typeof o[ks[i]] !== 'object') o[ks[i]] = {}; o = o[ks[i]]; }
  if (value === null || value === undefined) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = value;
}
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- modo local
class LocalNet implements Net {
  mode = 'local' as const;
  uid = sessionStorage.getItem('nox-uid') || crypto.randomUUID().slice(0, 8);
  private ch = new BroadcastChannel('nox-perpetua');
  private players: Record<string, PlayerState> = {};
  private logs: LogEntry[] = JSON.parse(localStorage.getItem('nox-log') || '[]');
  private w: World = Object.assign(emptyWorld(), JSON.parse(localStorage.getItem('nox-world') || '{}'));
  private pcb: ((p: Record<string, PlayerState>) => void)[] = [];
  private lcb: ((l: LogEntry[]) => void)[] = [];
  private wcb: ((w: World) => void)[] = [];
  private me?: PlayerState;
  constructor() {
    sessionStorage.setItem('nox-uid', this.uid);
    this.ch.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'state') { this.players[m.state.uid] = m.state; this.emitP(); }
      if (m.type === 'leave') { delete this.players[m.uid]; this.emitP(); }
      if (m.type === 'hello' && this.me) this.ch.postMessage({ type: 'state', state: this.me });
      if (m.type === 'log') { this.logs = m.logs; this.emitL(); }
      if (m.type === 'world') { setPath(this.w, m.path, m.value); this.emitW(); }
      if (m.type === 'journal') { const j = JSON.parse(localStorage.getItem('nox-journal') || '[]'); for (const cb of this.jcb) cb(j); }
    };
    setInterval(() => {
      if (this.me) { this.me.t = Date.now(); this.ch.postMessage({ type: 'state', state: this.me }); }
      const now = Date.now(); let c = false;
      for (const [k, p] of Object.entries(this.players)) if (k !== this.uid && now - p.t > 6000) { delete this.players[k]; c = true; }
      if (c) this.emitP();
    }, 2000);
    addEventListener('beforeunload', () => this.ch.postMessage({ type: 'leave', uid: this.uid }));
  }
  async join(_name: string, code: string, pw?: string) {
    if (code.trim().toUpperCase() !== LOCAL_CAMPAIGN_CODE) return { ok: false, dm: false, error: 'INVALID CAMPAIGN CODE' };
    const dm = pw !== undefined;
    if (dm && pw !== LOCAL_DM_PASSWORD) return { ok: false, dm: false, error: 'DM PASSWORD REJECTED' };
    this.ch.postMessage({ type: 'hello' }); return { ok: true, dm };
  }
  onPlayers(cb: (p: Record<string, PlayerState>) => void) { this.pcb.push(cb); this.emitP(); }
  update(s: PlayerState) { this.me = clone(s); this.players[s.uid] = this.me; this.ch.postMessage({ type: 'state', state: this.me }); this.emitP(); }
  onLog(cb: (l: LogEntry[]) => void) { this.lcb.push(cb); cb(this.logs); }
  log(e: string | Omit<LogEntry, 't'>) {
    const entry: LogEntry = typeof e === 'string' ? { text: e.slice(0, 200), t: Date.now() } : { ...e, text: e.text.slice(0, 200), t: Date.now() };
    this.logs = [...this.logs, entry].slice(-60);
    localStorage.setItem('nox-log', JSON.stringify(this.logs));
    this.ch.postMessage({ type: 'log', logs: this.logs }); this.emitL();
  }
  onWorld(cb: (w: World) => void) { this.wcb.push(cb); cb(this.w); }
  setWorld(path: string, value: unknown) {
    const v = value === undefined ? null : clone(value);
    setPath(this.w, path, v); localStorage.setItem('nox-world', JSON.stringify(this.w));
    this.ch.postMessage({ type: 'world', path, value: v }); this.emitW();
  }
  async transact(path: string, fn: (cur: any) => any) {
    // localStorage es compartido y síncrono entre pestañas: se lee lo último que escribió cualquiera
    const fresh = JSON.parse(localStorage.getItem('nox-world') || 'null') || this.w;
    const next = fn(clone(getPath(fresh, path))); if (next === undefined) return false;
    this.setWorld(path, next); return true;
  }
  world() { return this.w; }
  private jcb: ((j: JournalEntry[]) => void)[] = [];
  journal(e: Omit<JournalEntry, 't' | 'uid'>) {
    const j: JournalEntry[] = JSON.parse(localStorage.getItem('nox-journal') || '[]');
    j.push({ ...e, text: e.text.slice(0, 200), t: Date.now(), uid: this.uid }); const out = j.slice(-400);
    localStorage.setItem('nox-journal', JSON.stringify(out)); this.ch.postMessage({ type: 'journal' }); for (const cb of this.jcb) cb(out);
  }
  onJournal(cb: (j: JournalEntry[]) => void) { this.jcb.push(cb); cb(JSON.parse(localStorage.getItem('nox-journal') || '[]')); }
  private emitP() { for (const cb of this.pcb) cb({ ...this.players }); }
  private emitL() { for (const cb of this.lcb) cb(this.logs); }
  private emitW() { for (const cb of this.wcb) cb(this.w); }
}

// ---------------------------------------------------------------- Firebase
class FirebaseNet implements Net {
  mode = 'firebase' as const;
  uid = '';
  private fb: any; private db: any; private w: World = emptyWorld();
  async init() {
    const [{ initializeApp }, auth, dbm] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/database')]);
    const app = initializeApp(firebaseConfig);
    const cred = await auth.signInAnonymously(auth.getAuth(app));
    this.uid = cred.user.uid; this.fb = dbm; this.db = dbm.getDatabase(app);
  }
  async join(name: string, code: string, pw?: string) {
    const { ref, set, onDisconnect } = this.fb;
    try { await set(ref(this.db, `members/${this.uid}`), { name, code: code.trim().toUpperCase() }); }
    catch { return { ok: false, dm: false, error: 'INVALID CAMPAIGN CODE' }; }
    let dm = false;
    if (pw !== undefined) {
      try { await set(ref(this.db, `dmClaims/${this.uid}`), { pwd: pw }); dm = true; }
      catch { return { ok: false, dm: false, error: 'DM PASSWORD REJECTED' }; }
    }
    onDisconnect(ref(this.db, `positions/${this.uid}`)).remove();
    return { ok: true, dm };
  }
  onPlayers(cb: (p: Record<string, PlayerState>) => void) { const { ref, onValue } = this.fb; onValue(ref(this.db, 'positions'), (s: any) => cb(s.val() || {})); }
  update(s: PlayerState) { const { ref, set } = this.fb; set(ref(this.db, `positions/${this.uid}`), clone(s)); }
  onLog(cb: (l: LogEntry[]) => void) {
    const { ref, onValue, query, limitToLast } = this.fb;
    onValue(query(ref(this.db, 'log'), limitToLast(60)), (s: any) => cb(Object.values(s.val() || {}) as LogEntry[]));
  }
  log(e: string | Omit<LogEntry, 't'>) {
    const { ref, push, serverTimestamp } = this.fb;
    // las reglas de la base rechazan textos de más de 200 caracteres
    const entry = typeof e === 'string' ? { text: e.slice(0, 200) } : { ...e, text: e.text.slice(0, 200) };
    push(ref(this.db, 'log'), { ...clone(entry), t: serverTimestamp(), uid: this.uid });
  }
  onWorld(cb: (w: World) => void) {
    const { ref, onValue } = this.fb;
    onValue(ref(this.db, 'world'), (s: any) => { this.w = Object.assign(emptyWorld(), s.val() || {}); cb(this.w); });
  }
  setWorld(path: string, value: unknown) {
    const { ref, set } = this.fb; setPath(this.w, path, value === undefined ? null : clone(value));
    set(ref(this.db, `world/${path}`), value === undefined ? null : clone(value));
  }
  async transact(path: string, fn: (cur: any) => any) {
    const { ref, runTransaction } = this.fb;
    try { const r = await runTransaction(ref(this.db, `world/${path}`), (cur: any) => { const n = fn(cur); return n === undefined ? undefined : clone(n); });
      if (r.committed) setPath(this.w, path, r.snapshot.val()); return !!r.committed; } catch { return false; }
  }
  world() { return this.w; }
  journal(e: Omit<JournalEntry, 't' | 'uid'>) {
    // necesita la regla «journal» en la base; si el DM aún no la publicó, se ignora sin romper nada
    const { ref, push, serverTimestamp } = this.fb;
    push(ref(this.db, 'journal'), { ...clone(e), text: e.text.slice(0, 200), t: serverTimestamp(), uid: this.uid }).catch(() => {});
  }
  onJournal(cb: (j: JournalEntry[]) => void) {
    const { ref, onValue, query, limitToLast } = this.fb;
    onValue(query(ref(this.db, 'journal'), limitToLast(400)), (s: any) => cb(Object.values(s.val() || {}) as JournalEntry[]), () => cb([]));
  }
}

export async function createNet(): Promise<Net> {
  if (LOCAL_MODE) return new LocalNet();
  const n = new FirebaseNet(); await n.init(); return n;
}
