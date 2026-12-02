// Sonido generado por código (Web Audio): nada que descargar. Tono industrial, seco, como la interfaz de Fallout 2.
type Kind = 'click' | 'door' | 'shot' | 'melee' | 'hit' | 'miss' | 'boom' | 'death' | 'alarm' | 'dice' | 'beep' | 'warp' | 'glitch' | 'cryo' | 'step'
  | 'laser' | 'zap' | 'pickup' | 'open' | 'locked' | 'heal' | 'talk' | 'launch' | 'hum' | 'turn';

let ctx: AudioContext | null = null; let master: GainNode | null = null; let ambBus: GainNode | null = null; let noiseBuf: AudioBuffer | null = null;
const KEY = 'nox-sound';
const cfg: { on: boolean; vol: number; amb: number } = (() => { try { return { on: true, vol: 0.6, amb: 0.5, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { on: true, vol: 0.6, amb: 0.5 }; } })();
export const sound = {
  get on() { return cfg.on; }, get vol() { return cfg.vol; }, get amb() { return cfg.amb; },
  set(on: boolean, vol = cfg.vol, amb = cfg.amb) {
    cfg.on = on; cfg.vol = Math.max(0, Math.min(1, vol)); cfg.amb = Math.max(0, Math.min(1, amb)); try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* */ }
    if (master) master.gain.value = cfg.vol * 0.5; if (ambBus) ambBus.gain.value = cfg.on ? cfg.amb : 0;
  },
};

function init() {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; if (!AC) return null;
  ctx = new AC(); master = ctx.createGain(); master.gain.value = cfg.vol * 0.5; master.connect(ctx.destination);
  ambBus = ctx.createGain(); ambBus.gain.value = cfg.on ? cfg.amb : 0; ambBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}
// el navegador solo deja sonar después de un gesto del usuario
addEventListener('pointerdown', () => { const c = init(); if (c && c.state === 'suspended') c.resume().then(() => applyAmbient()); else applyAmbient(); }, { capture: true });

function env(g: GainNode, t: number, a: number, peak: number, dec: number) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
function tone(type: OscillatorType, f0: number, f1: number, dur: number, peak = 0.3, at = 0, a = 0.005) {
  const c = ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  env(g, t, a, peak, dur); o.connect(g).connect(master!); o.start(t); o.stop(t + a + dur + 0.05);
}
function noise(dur: number, peak = 0.3, lp = 3000, hp = 60, at = 0, a = 0.003, sweepTo?: number) {
  const c = ctx!, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), h = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.setValueAtTime(lp, t); if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  h.type = 'highpass'; h.frequency.value = hp; env(g, t, a, peak, dur); s.connect(f).connect(h).connect(g).connect(master!); s.start(t); s.stop(t + a + dur + 0.05);
}

export function sfx(k: Kind) {
  if (!cfg.on || !init() || ctx!.state !== 'running') return;
  switch (k) {
    case 'click': tone('square', 1800, 900, 0.025, 0.08); noise(0.02, 0.06, 6000, 2000); break;
    case 'beep': tone('square', 880, 880, 0.07, 0.08); tone('square', 1320, 1320, 0.07, 0.07, 0.09); break;
    case 'dice': for (let i = 0; i < 4; i++) noise(0.03, 0.12, 5000, 1500, i * 0.07); break;
    case 'step': noise(0.05, 0.05, 700, 80); break;
    case 'door': noise(0.55, 0.18, 400, 60, 0, 0.08, 1800); tone('sawtooth', 70, 55, 0.5, 0.06, 0, 0.05); noise(0.08, 0.2, 900, 80, 0.55); break;
    case 'shot': noise(0.18, 0.5, 6000, 120, 0, 0.002, 300); tone('square', 160, 40, 0.12, 0.25); break;
    case 'melee': noise(0.12, 0.25, 1200, 100, 0, 0.01, 200); tone('sine', 120, 50, 0.12, 0.3, 0.03); break;
    case 'hit': tone('sine', 140, 45, 0.18, 0.4); noise(0.08, 0.2, 1500, 100); break;
    case 'miss': noise(0.22, 0.08, 2500, 900, 0, 0.04, 6000); break;
    case 'boom': noise(1.2, 0.7, 1400, 30, 0, 0.005, 80); tone('sine', 90, 28, 0.9, 0.5); break;
    case 'death': tone('sawtooth', 220, 55, 0.7, 0.12, 0, 0.02); noise(0.3, 0.15, 600, 60, 0.15); break;
    case 'alarm': for (let i = 0; i < 3; i++) { tone('sawtooth', 520, 760, 0.28, 0.1, i * 0.36, 0.02); tone('sawtooth', 760, 520, 0.06, 0.06, i * 0.36 + 0.28); } break;
    case 'warp': tone('sawtooth', 60, 900, 1.6, 0.12, 0, 0.3); noise(1.6, 0.1, 300, 60, 0, 0.4, 5000); break;
    case 'glitch': for (let i = 0; i < 6; i++) { noise(0.05, 0.25, 8000, 200, i * 0.06); tone('square', 50 + Math.random() * 900, 40 + Math.random() * 600, 0.05, 0.08, i * 0.06); } break;
    case 'cryo': tone('sine', 110, 55, 2.5, 0.12, 0, 0.6); tone('sine', 165, 82, 2.5, 0.06, 0, 0.6); break;
    case 'laser': tone('sawtooth', 2400, 300, 0.22, 0.14); tone('square', 1200, 150, 0.2, 0.06, 0.01); break;
    case 'zap': for (let i = 0; i < 5; i++) noise(0.03, 0.22, 9000, 2500, i * 0.035); tone('square', 90, 60, 0.18, 0.08); break;
    case 'pickup': tone('square', 660, 660, 0.04, 0.07); tone('square', 990, 990, 0.05, 0.07, 0.05); break;
    case 'open': noise(0.25, 0.12, 900, 120, 0, 0.02, 3000); tone('square', 1400, 1400, 0.03, 0.05); break;
    case 'locked': tone('square', 220, 200, 0.09, 0.12); tone('square', 180, 160, 0.12, 0.12, 0.11); break;
    case 'heal': tone('sine', 520, 780, 0.35, 0.1, 0, 0.05); tone('sine', 780, 1040, 0.35, 0.06, 0.12, 0.05); break;
    case 'talk': noise(0.12, 0.08, 3500, 900); tone('square', 1100, 1100, 0.03, 0.05, 0.12); break;
    case 'turn': tone('square', 440, 440, 0.05, 0.08); tone('square', 660, 660, 0.05, 0.08, 0.07); tone('square', 880, 880, 0.08, 0.08, 0.14); break;
    case 'launch': noise(4.0, 0.5, 220, 25, 0, 0.6, 1600); tone('sawtooth', 38, 120, 3.6, 0.22, 0.2, 0.8); tone('sine', 55, 40, 4, 0.3, 0, 0.5); break;
    case 'hum': tone('sine', 60, 60, 0.4, 0.05); break;
  }
}

// ================================================================== ambiente: un paisaje sonoro continuo por lugar
// Se arma con osciladores y ruido filtrado (sin archivos). Capas: base del lugar + tensión de combate + motor en la persecución.
type Layer = { stop: () => void };
let want = { place: '', combat: false, chase: false }; let cur: { place: string; layers: Layer[]; bus: GainNode } | null = null;
let combatL: { bus: GainNode; stop: () => void } | null = null; let chaseL: { bus: GainNode; stop: () => void } | null = null;
let events: number | undefined;

function loopNoise(bus: AudioNode, lp: number, hp: number, gain: number, q = 0.7) {
  const c = ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), h = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = q; h.type = 'highpass'; h.frequency.value = hp; g.gain.value = gain;
  s.connect(f).connect(h).connect(g).connect(bus); s.start(); return { src: s, f, g, stop: () => { try { s.stop(); } catch { /* */ } } };
}
function drone(bus: AudioNode, type: OscillatorType, f: number, gain: number, lfo = 0, depth = 0) {
  const c = ctx!, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.value = gain; o.connect(g).connect(bus); o.start();
  let l: OscillatorNode | null = null;
  if (lfo) { l = c.createOscillator(); const lg = c.createGain(); l.frequency.value = lfo; lg.gain.value = depth; l.connect(lg).connect(g.gain); l.start(); }
  return { o, g, stop: () => { try { o.stop(); l?.stop(); } catch { /* */ } } };
}
/** una capa que respira: el filtro de un ruido sube y baja (viento, ventiladores, respirador) */
function breathe(bus: AudioNode, lp: number, hp: number, gain: number, rate: number, depth: number) {
  const n = loopNoise(bus, lp, hp, gain); const c = ctx!, l = c.createOscillator(), lg = c.createGain(); l.frequency.value = rate; lg.gain.value = depth; l.connect(lg).connect(n.f.frequency); l.start();
  return { stop: () => { n.stop(); try { l.stop(); } catch { /* */ } } };
}
const PLACES: Record<string, (bus: GainNode) => Layer[]> = {
  blockc: (b) => [drone(b, 'sine', 50, 0.05), drone(b, 'triangle', 100, 0.015, 0.2, 0.01), loopNoise(b, 380, 60, 0.05)],
  corridor: (b) => [drone(b, 'sawtooth', 120, 0.008, 7, 0.006), drone(b, 'sine', 60, 0.04), loopNoise(b, 500, 80, 0.045)],
  infirmary: (b) => [drone(b, 'sine', 60, 0.03), breathe(b, 900, 200, 0.03, 0.22, 600)],
  mess: (b) => [drone(b, 'sine', 55, 0.035), drone(b, 'triangle', 165, 0.006, 0.1, 0.004), loopNoise(b, 600, 90, 0.04)],
  control: (b) => [drone(b, 'sine', 70, 0.03), loopNoise(b, 1800, 400, 0.025), drone(b, 'square', 15700, 0.0015)],
  guard: (b) => [drone(b, 'sine', 55, 0.04), loopNoise(b, 450, 70, 0.04)],
  yard: (b) => [breathe(b, 700, 80, 0.12, 0.07, 500), breathe(b, 2400, 900, 0.025, 0.11, 1400), drone(b, 'sine', 38, 0.03)],
  hangar: (b) => [breathe(b, 500, 40, 0.1, 0.05, 300), drone(b, 'sine', 42, 0.05), drone(b, 'triangle', 84, 0.01, 0.15, 0.008)],
  mlr7: (b) => [drone(b, 'sawtooth', 46, 0.012), drone(b, 'sine', 46, 0.05, 0.3, 0.015), loopNoise(b, 260, 40, 0.06)],
};
/** sonidos sueltos que dan vida a cada lugar (gotas, monitores, chispas, radio...) */
const EVENTS: Record<string, () => void> = {
  blockc: () => pick([() => noise(0.35, 0.05, 300, 50, 0, 0.05, 900), () => { tone('sine', 1400, 900, 0.06, 0.03); }, () => noise(0.9, 0.04, 220, 40, 0, 0.2)]),
  corridor: () => pick([() => { for (let i = 0; i < 3; i++) noise(0.04, 0.09, 7000, 2500, i * 0.05); }, () => tone('sawtooth', 520, 760, 0.5, 0.012, 0, 0.1)]),
  infirmary: () => { tone('sine', 1000, 1000, 0.08, 0.035); },
  mess: () => pick([() => tone('sine', 1800, 700, 0.05, 0.05), () => tone('sine', 2100, 900, 0.05, 0.04)]),
  control: () => { for (let i = 0; i < 4; i++) tone('square', 600 + Math.random() * 1600, 600 + Math.random() * 1600, 0.04, 0.025, i * 0.07); },
  guard: () => { noise(0.4, 0.05, 3500, 800, 0, 0.02); tone('square', 900, 900, 0.03, 0.03, 0.42); },
  yard: () => pick([() => noise(0.6, 0.08, 300, 40, 0, 0.2, 120), () => tone('sawtooth', 180, 120, 0.7, 0.02, 0, 0.3)]),
  hangar: () => pick([() => { noise(1.2, 0.06, 2600, 500, 0, 0.05); tone('square', 700, 700, 0.06, 0.03); }, () => tone('sawtooth', 260, 190, 1.0, 0.015, 0, 0.3)]),
  mlr7: () => pick([() => tone('sine', 900, 900, 0.05, 0.02), () => noise(0.2, 0.04, 1200, 300)]),
};
function pick(a: (() => void)[]) { a[Math.floor(Math.random() * a.length)](); }
function fade(g: GainNode, to: number, s: number) { const t = ctx!.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(to, t + s); }
/** el juego avisa dónde está el recluso y si hay combate o persecución */
export function ambient(place: string, combat = false, chase = false) { want = { place, combat, chase }; applyAmbient(); }
function applyAmbient() {
  if (!ctx || ctx.state !== 'running' || !ambBus) return;
  if (cur?.place !== want.place) {
    if (cur) { const old = cur; fade(old.bus, 0, 1.2); setTimeout(() => old.layers.forEach((l) => l.stop()), 1400); }
    cur = null;
    const mk = PLACES[want.place];
    if (mk) { const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(ambBus); cur = { place: want.place, layers: mk(bus), bus }; fade(bus, 1, 1.5); }
  }
  // tensión de combate: un pulso grave y un zumbido que late
  if (want.combat && !combatL) {
    const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(ambBus);
    const d = drone(bus, 'sine', 55, 0.0, 1.6, 0.06); const h = drone(bus, 'sawtooth', 110, 0.004, 0.25, 0.003);
    combatL = { bus, stop: () => { d.stop(); h.stop(); } }; fade(bus, 1, 1.0);
  } else if (!want.combat && combatL) { const old = combatL; combatL = null; fade(old.bus, 0, 1.5); setTimeout(old.stop, 1700); }
  // persecución: el motor de la MLR-7 a fondo
  if (want.chase && !chaseL) {
    const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(ambBus);
    const a = drone(bus, 'sawtooth', 58, 0.02, 0.5, 0.008); const n = breathe(bus, 300, 30, 0.12, 0.3, 120);
    chaseL = { bus, stop: () => { a.stop(); n.stop(); } }; fade(bus, 1, 2.5);
  } else if (!want.chase && chaseL) { const old = chaseL; chaseL = null; fade(old.bus, 0, 2); setTimeout(old.stop, 2200); }
  if (events === undefined) events = window.setInterval(() => {
    if (!cfg.on || !ctx || ctx.state !== 'running' || !cur || Math.random() > (cur.place === 'infirmary' ? 1 : 0.35)) return;
    const prev = master!; const g = ctx.createGain(); g.gain.value = cfg.amb * 1.4; g.connect(prev);
    master = g; try { EVENTS[cur.place]?.(); } finally { master = prev; setTimeout(() => g.disconnect(), 4000); }
  }, 1300);
}
