// Red: Firebase Realtime Database (en línea) o BroadcastChannel (modo local para probar).
import { firebaseConfig, LOCAL_MODE, LOCAL_CAMPAIGN_CODE, LOCAL_DM_PASSWORD } from './config';

export interface PlayerState {
  uid: string; name: string; dm: boolean;
  q: number; r: number; dir: number; moving: boolean; t: number;
}
export interface LogEntry { text: string; t: number }

export interface Net {
  uid: string;
  mode: 'local' | 'firebase';
  join(name: string, code: string, dmPassword?: string): Promise<{ ok: boolean; dm: boolean; error?: string }>;
  onPlayers(cb: (players: Record<string, PlayerState>) => void): void;
  update(state: PlayerState): void;
  onLog(cb: (entries: LogEntry[]) => void): void;
  log(text: string): void;
}

// ---------------------------------------------------------------- modo local
class LocalNet implements Net {
  mode = 'local' as const;
  uid = sessionStorage.getItem('nox-uid') || crypto.randomUUID().slice(0, 8);
  private ch = new BroadcastChannel('nox-perpetua');
  private players: Record<string, PlayerState> = {};
  private logs: LogEntry[] = JSON.parse(localStorage.getItem('nox-log') || '[]');
  private pcb: ((p: Record<string, PlayerState>) => void)[] = [];
  private lcb: ((l: LogEntry[]) => void)[] = [];
  private me?: PlayerState;
  constructor() {
    sessionStorage.setItem('nox-uid', this.uid);
    this.ch.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'state') { this.players[m.state.uid] = m.state; this.emitP(); }
      if (m.type === 'leave') { delete this.players[m.uid]; this.emitP(); }
      if (m.type === 'hello' && this.me) this.ch.postMessage({ type: 'state', state: this.me });
      if (m.type === 'log') { this.logs = m.logs; this.emitL(); }
    };
    setInterval(() => {                                   // latido + limpieza de desconectados
      if (this.me) { this.me.t = Date.now(); this.ch.postMessage({ type: 'state', state: this.me }); }
      const now = Date.now(); let ch = false;
      for (const [k, p] of Object.entries(this.players)) if (k !== this.uid && now - p.t > 6000) { delete this.players[k]; ch = true; }
      if (ch) this.emitP();
    }, 2000);
    addEventListener('beforeunload', () => this.ch.postMessage({ type: 'leave', uid: this.uid }));
  }
  async join(name: string, code: string, pw?: string) {
    if (code.trim().toUpperCase() !== LOCAL_CAMPAIGN_CODE) return { ok: false, dm: false, error: 'INVALID CAMPAIGN CODE' };
    const dm = pw !== undefined;
    if (dm && pw !== LOCAL_DM_PASSWORD) return { ok: false, dm: false, error: 'DM PASSWORD REJECTED' };
    this.ch.postMessage({ type: 'hello' });
    void name; return { ok: true, dm };
  }
  onPlayers(cb: (p: Record<string, PlayerState>) => void) { this.pcb.push(cb); this.emitP(); }
  update(s: PlayerState) { this.me = s; this.players[s.uid] = s; this.ch.postMessage({ type: 'state', state: s }); this.emitP(); }
  onLog(cb: (l: LogEntry[]) => void) { this.lcb.push(cb); cb(this.logs); }
  log(text: string) {
    this.logs = [...this.logs, { text, t: Date.now() }].slice(-40);
    localStorage.setItem('nox-log', JSON.stringify(this.logs));
    this.ch.postMessage({ type: 'log', logs: this.logs }); this.emitL();
  }
  private emitP() { for (const cb of this.pcb) cb({ ...this.players }); }
  private emitL() { for (const cb of this.lcb) cb(this.logs); }
}

// ---------------------------------------------------------------- Firebase
class FirebaseNet implements Net {
  mode = 'firebase' as const;
  uid = '';
  private fb: any;
  private db: any;
  async init() {
    const [{ initializeApp }, auth, dbm] = await Promise.all([
      import('firebase/app'), import('firebase/auth'), import('firebase/database'),
    ]);
    const app = initializeApp(firebaseConfig);
    const a = auth.getAuth(app);
    const cred = await auth.signInAnonymously(a);
    this.uid = cred.user.uid;
    this.fb = dbm; this.db = dbm.getDatabase(app);
  }
  async join(name: string, code: string, pw?: string) {
    const { ref, set, onDisconnect } = this.fb;
    try {
      // las reglas validan el código de campaña contra /secrets (que nadie puede leer)
      await set(ref(this.db, `members/${this.uid}`), { name, code: code.trim().toUpperCase() });
    } catch { return { ok: false, dm: false, error: 'INVALID CAMPAIGN CODE' }; }
    let dm = false;
    if (pw !== undefined) {
      try { await set(ref(this.db, `dmClaims/${this.uid}`), { pwd: pw }); dm = true; }
      catch { return { ok: false, dm: false, error: 'DM PASSWORD REJECTED' }; }
    }
    onDisconnect(ref(this.db, `positions/${this.uid}`)).remove();
    return { ok: true, dm };
  }
  onPlayers(cb: (p: Record<string, PlayerState>) => void) {
    const { ref, onValue } = this.fb;
    onValue(ref(this.db, 'positions'), (snap: any) => cb(snap.val() || {}));
  }
  update(s: PlayerState) { const { ref, set } = this.fb; set(ref(this.db, `positions/${this.uid}`), s); }
  onLog(cb: (l: LogEntry[]) => void) {
    const { ref, onValue, query, limitToLast } = this.fb;
    onValue(query(ref(this.db, 'log'), limitToLast(40)), (snap: any) => cb(Object.values(snap.val() || {}) as LogEntry[]));
  }
  log(text: string) { const { ref, push, serverTimestamp } = this.fb; push(ref(this.db, 'log'), { text, t: serverTimestamp(), uid: this.uid }); }
}

export async function createNet(): Promise<Net> {
  if (LOCAL_MODE) return new LocalNet();
  const n = new FirebaseNet(); await n.init(); return n;
}
