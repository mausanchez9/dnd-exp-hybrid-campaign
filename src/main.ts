import './style.css';
import { createNet, type Net } from './net';
import { LOCAL_MODE } from './config';
import { defaultSheet, parseSheet, type Sheet } from './data';
import { Game } from './game';

const W = 640, H = 410;
function fit() {
  const s = Math.max(1, Math.floor(Math.min(innerWidth / W, innerHeight / H)));
  document.getElementById('stage')!.style.setProperty('--s', String(s));
}
addEventListener('resize', fit); fit();

function login(net: Net): Promise<{ name: string; dm: boolean; sheet: Sheet }> {
  const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
  const box = document.getElementById('login')!; box.classList.remove('hidden');
  $('f-mode').textContent = LOCAL_MODE ? 'LOCAL TEST MODE · CODE: NOX · DM PASS: dm' : 'ONLINE';
  $('f-name').value = localStorage.getItem('nox-name') || '';
  $('f-code').value = localStorage.getItem('nox-code') || '';
  $('f-isdm').onchange = () => document.getElementById('dm-pass')!.classList.toggle('hidden', !$('f-isdm').checked);
  return new Promise((res) => {
    const go = async () => {
      const raw = (document.getElementById('f-sheet') as HTMLTextAreaElement).value.trim();
      let name = $('f-name').value.trim().toUpperCase();
      const parsed = raw ? parseSheet(raw, name || 'INMATE') : null;
      if (raw && !parsed) { $('f-msg').textContent = 'THAT IS NOT AN INMATE FILE'; return; }
      if (parsed && !name) name = parsed.name;
      if (!name) { $('f-msg').textContent = 'CALLSIGN REQUIRED'; return; }
      const code = $('f-code').value.trim();
      $('f-msg').textContent = 'CONNECTING...';
      const r = await net.join(name, code, $('f-isdm').checked ? $('f-pass').value : undefined);
      if (!r.ok) { $('f-msg').textContent = r.error || 'ERROR'; return; }
      localStorage.setItem('nox-name', name); localStorage.setItem('nox-code', code);
      box.classList.add('hidden');
      res({ name, dm: r.dm, sheet: parsed ? { ...parsed, name } : defaultSheet(name) });
    };
    $('f-go').onclick = go;
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') go(); });
  });
}

(async () => {
  let net: Net;
  try { net = await createNet(); }
  catch (e) {
    // sin esto la pantalla quedaba en blanco si Firebase no responde o falta el acceso anónimo
    console.error(e);
    document.getElementById('login')!.classList.remove('hidden');
    (document.getElementById('f-go') as HTMLButtonElement).disabled = true;
    document.getElementById('f-msg')!.textContent = 'NO LINK TO THE SERVER. CHECK YOUR CONNECTION OR ASK THE DM.';
    return;
  }
  const me = await login(net);
  const g = new Game(net, me.dm, me.name, me.sheet);
  (window as any).nox = g;
  await g.start();
})();
