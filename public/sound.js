// Gibt einen Klang, sobald ein Agent auf den Menschen wartet.
// Der Klang wird im Browser erzeugt, es gibt keine Tondatei.
{
const KEY = 'buero-ton';
const HOLD = 1500; // kurzes Aufblitzen beim Warten bleibt stumm
const button = document.getElementById('sound');
const timers = new Map(); // Wartende: id -> Timer
let on = true, audio = null, started = false;
try { on = localStorage.getItem(KEY) !== 'aus'; } catch { /* ohne Speicher gilt: an */ }

const ready = () => audio?.state === 'running';
const label = () => {
  button.textContent = !on ? 'Ton ist aus' : ready() ? 'Ton ist an' : 'Ton freigeben';
  button.setAttribute('aria-pressed', on && ready());
  button.title = on && !ready() ? 'Der Browser spielt Töne erst nach einem Klick auf die Seite ab' : '';
};

// Browser erlauben Ton meist erst nach einem Klick oder Tastendruck.
async function unlock() {
  try {
    if (!audio) { audio = new AudioContext(); audio.onstatechange = label; }
    if (!ready()) await audio.resume();
  } catch { /* bleibt stumm, der Knopf zeigt es an */ }
  label();
}

function chime() {
  if (!on || !ready()) return;
  const t = audio.currentTime + 0.02;
  [[659.25, 0], [880, 0.16]].forEach(([freq, delay]) => {
    for (const [mult, volume] of [[1, 0.2], [2, 0.05]]) {
      const tone = audio.createOscillator(), gain = audio.createGain();
      tone.frequency.value = freq * mult;
      gain.gain.setValueAtTime(0.0001, t + delay);
      gain.gain.exponentialRampToValueAtTime(volume, t + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.9);
      tone.connect(gain).connect(audio.destination);
      tone.start(t + delay);
      tone.stop(t + delay + 1);
    }
  });
}

button.addEventListener('click', async () => {
  const wasReady = ready();
  if (on && wasReady) on = false;
  else { on = true; await unlock(); chime(); } // gleich als Hörprobe
  try { localStorage.setItem(KEY, on ? 'an' : 'aus'); } catch { /* gilt dann nur bis zum Neuladen */ }
  label();
});
for (const type of ['pointerdown', 'keydown']) {
  addEventListener(type, (e) => { if (on && !ready() && !button.contains(e.target)) unlock(); });
}

/** Bekommt bei jeder Änderung die ids aller Wartenden. */
self.notifyWaiting = (ids) => {
  for (const [id, timer] of timers) if (!ids.includes(id)) { clearTimeout(timer); timers.delete(id); }
  // Wer beim Öffnen der Seite schon wartet, ist zu sehen und klingelt nicht.
  for (const id of ids) if (!timers.has(id)) timers.set(id, started ? setTimeout(chime, HOLD) : 0);
  started = true;
};

label();
if (on) unlock();
}
