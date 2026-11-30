// Sonido generado por código (Web Audio): nada que descargar. Tono industrial, seco, como la interfaz de Fallout 2.
type Kind = 'click' | 'door' | 'shot' | 'melee' | 'hit' | 'miss' | 'boom' | 'death' | 'alarm' | 'dice' | 'beep' | 'warp' | 'glitch' | 'cryo' | 'step';

let ctx: AudioContext | null = null; let master: GainNode | null = null; let noiseBuf: AudioBuffer | null = null;
const KEY = 'nox-sound';
const cfg: { on: boolean; vol: number } = (() => { try { return { on: true, vol: 0.6, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { on: true, vol: 0.6 }; } })();
export const sound = {
  get on() { return cfg.on; }, get vol() { return cfg.vol; },
  set(on: boolean, vol = cfg.vol) { cfg.on = on; cfg.vol = Math.max(0, Math.min(1, vol)); try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* */ } if (master) master.gain.value = cfg.vol * 0.5; },
};

function init() {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; if (!AC) return null;
  ctx = new AC(); master = ctx.createGain(); master.gain.value = cfg.vol * 0.5; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}
// el navegador solo deja sonar después de un gesto del usuario
addEventListener('pointerdown', () => { const c = init(); if (c && c.state === 'suspended') c.resume(); }, { capture: true });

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
  }
}
