// Gibt einen Klang, sobald ein Agent auf den Menschen wartet, und einen
// leiseren, wenn er fertig ist. Beide entstehen im Browser, ohne Tondatei.
{
const KEY = 'buero-ton';
const HOLD = 1500; // kurzes Aufblitzen eines Zustands bleibt stumm
const SOUNDS = { // Töne als [Frequenz, Beginn]
  waiting: { notes: [[659.25, 0], [880, 0.16]], volume: 0.2 },
  idle: { notes: [[523.25, 0], [392, 0.2]], volume: 0.06 },
};
const button = document.getElementById('sound');
const agents = new Map(); // id -> { status, timer }
const last = {};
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

function chime(kind) {
  if (!on || !ready()) return;
  if (audio.currentTime - last[kind] < 0.5) return; // mehrere zugleich klingen nur einmal
  last[kind] = audio.currentTime;
  const { notes, volume: loud } = SOUNDS[kind];
  const t = audio.currentTime + 0.02;
  notes.forEach(([freq, delay]) => {
    for (const [mult, volume] of [[1, loud], [2, loud / 4]]) {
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
  else { on = true; await unlock(); chime('waiting'); } // gleich als Hörprobe
  try { localStorage.setItem(KEY, on ? 'an' : 'aus'); } catch { /* gilt dann nur bis zum Neuladen */ }
  label();
});
for (const type of ['pointerdown', 'keydown']) {
  addEventListener(type, (e) => { if (on && !ready() && !button.contains(e.target)) unlock(); });
}

/** Bekommt bei jeder Änderung alle Agenten. */
self.notifySound = (all) => {
  const here = new Set(all.map((a) => a.id));
  for (const [id, a] of agents) if (!here.has(id)) { clearTimeout(a.timer); agents.delete(id); }
  for (const { id, parent, status } of all) {
    const a = agents.get(id);
    if (a?.status === status) continue;
    clearTimeout(a?.timer);
    // Wer beim Öffnen der Seite schon wartet, ist zu sehen und klingelt nicht.
    // Fertig ist, wer eben noch arbeitete. Helfer bleiben dabei still.
    const ring = status === 'waiting' ? started : status === 'idle' && !parent && a?.status === 'working';
    agents.set(id, { status, timer: ring ? setTimeout(chime, HOLD, status) : 0 });
  }
  started = true;
};

label();
if (on) unlock();
}
