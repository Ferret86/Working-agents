// Verbindet Daten und Darstellung: Räume anlegen, Listen pflegen, Bilder takten.
{
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const set = (e, text) => { if (e.textContent !== text) e.textContent = text; };
const rooms = new Map();
let openId = null, skew = 0, made = 0, demo = null;

const span = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 86400)} T`;
};
const clock = (at) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const seen = new IntersectionObserver((list) => list.forEach((e) => { for (const r of rooms.values()) if (r.canvas === e.target) r.view.visible = e.isIntersecting; }));

function makeRoom(data) {
  const box = el('section', 'room'), head = el('h2', '', data.name), canvas = el('canvas'), people = el('ul', 'people');
  canvas.setAttribute('role', 'img');
  const view = new Room(canvas, made++);
  box.style.setProperty('--wall', view.theme.wall);
  box.append(head, canvas, people);
  canvas.addEventListener('click', (e) => { const id = view.hit(e.offsetX, e.offsetY); if (id) toggle(id); });
  $('rooms').append(box);
  seen.observe(canvas);
  return { box, canvas, people, view, rows: new Map(), first: true };
}

function toggle(id) {
  openId = openId === id ? null : id;
  for (const r of rooms.values()) { r.view.selected = openId; for (const row of r.rows.values()) fill(row); }
}

function makeRow(a) {
  const li = el('li'), btn = el('button', 'who'), row = { li, btn, dot: el('span', 'dot'), task: el('span', 'task'), time: el('span', 'time'), act: el('span', 'act'), more: el('div', 'more') };
  btn.type = 'button';
  btn.append(row.dot, row.task, row.time, row.act);
  btn.addEventListener('click', () => toggle(a.id));
  li.append(btn, row.more);
  return row;
}

function fill(row) {
  const a = row.data, open = openId === a.id;
  row.li.className = (a.parent ? 'sub ' : '') + a.status;
  row.li.style.setProperty('--c', Room.color(a.parent || a.id));
  set(row.task, a.task);
  set(row.act, a.activity.text);
  set(row.time, span(Date.now() + skew - a.activity.since));
  row.btn.setAttribute('aria-expanded', open);
  row.more.hidden = !open;
  if (!open) return;
  const parts = [];
  if (a.prompt && a.prompt !== a.task) parts.push(el('p', '', `Auftrag: ${a.prompt}`));
  parts.push(el('p', '', `${a.role ? a.role + ', da' : 'Da'} seit ${span(Date.now() + skew - a.startedAt)}`));
  const ol = el('ol');
  for (const l of a.log) { const li = el('li'); li.append(el('time', '', l.at ? clock(l.at) : ''), el('span', '', l.text)); ol.append(li); }
  parts.push(ol);
  row.more.replaceChildren(...parts);
}

// Jede Sitzung bekommt eine eigene Farbe, solange der Vorrat reicht.
function paint(agents) {
  const ids = new Set(agents.map((a) => a.id));
  for (const id of Room.colors.keys()) if (!ids.has(id)) Room.colors.delete(id);
  for (const a of agents) {
    if (a.parent || Room.colors.has(a.id)) continue;
    const used = new Set(Room.colors.values());
    Room.colors.set(a.id, Room.COLORS.find((c) => !used.has(c)) || Room.COLORS[Room.colors.size % Room.COLORS.length]);
  }
}

function show(state) {
  skew = state.at - Date.now();
  const all = state.rooms.flatMap((r) => r.agents);
  paint(all);
  const ids = new Set(state.rooms.map((r) => r.id));
  for (const [id, r] of rooms) if (!ids.has(id)) { seen.unobserve(r.canvas); r.box.remove(); rooms.delete(id); }
  for (const data of state.rooms) {
    let r = rooms.get(data.id);
    if (!r) rooms.set(data.id, (r = makeRoom(data)));
    r.view.update(data.agents, r.first);
    r.first = false;
    r.canvas.setAttribute('aria-label', `Büro ${data.name} mit ${data.agents.length} Agenten`);
    const live = new Set();
    // Helfer stehen direkt unter ihrem Auftraggeber
    const order = data.agents.filter((a) => !a.parent).flatMap((a) => [a, ...data.agents.filter((b) => b.parent === a.id)]);
    order.forEach((a, i) => {
      live.add(a.id);
      let row = r.rows.get(a.id);
      if (!row) r.rows.set(a.id, (row = makeRow(a)));
      row.data = a;
      fill(row);
      if (r.people.children[i] !== row.li) r.people.insertBefore(row.li, r.people.children[i] || null);
    });
    for (const [id, row] of r.rows) if (!live.has(id)) { row.li.remove(); r.rows.delete(id); }
  }
  notifyWaiting(all.filter((a) => a.status === 'waiting').map((a) => a.id));
  const n = (s) => all.filter((a) => a.status === s).length;
  const waiting = n('waiting'), working = n('working'), idle = n('idle');
  const words = [`${working} ${working === 1 ? 'arbeitet' : 'arbeiten'}`];
  if (waiting) words.push(`${waiting} ${waiting === 1 ? 'wartet' : 'warten'} auf dich`);
  if (idle) words.push(`${idle} ${idle === 1 ? 'macht' : 'machen'} Pause`);
  set($('summary'), all.length ? words.join(', ') : 'Alle sind zu Hause');
  $('empty').hidden = all.length > 0;
  const title = (waiting ? `(${waiting}) ` : '') + 'Digitales Büro';
  if (document.title !== title) document.title = title;
}

const mode = (text) => { $('mode').hidden = !text; set($('mode'), text); };
function playDemo() {
  if (demo) return;
  source?.close();
  mode('Vorführung mit erfundenen Projekten');
  demo = startDemo(show);
}

let source = null, connected = false;
$('showDemo').addEventListener('click', playDemo);
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.hash !== '#demo') {
  source = new EventSource('events');
  source.onmessage = (e) => { connected = true; mode(''); show(JSON.parse(e.data)); };
  source.onerror = () => { if (demo) return; if (connected) mode('Verbindung verloren, versuche es erneut …'); else if (source.readyState === 2) playDemo(); };
} else playDemo();

setInterval(() => { for (const r of rooms.values()) for (const row of r.rows.values()) set(row.time, span(Date.now() + skew - row.data.activity.since)); }, 1000);

let before = performance.now();
const frame = (now) => {
  const dt = Math.min(0.1, (now - before) / 1000);
  before = now;
  for (const r of rooms.values()) {
    if (!r.view.visible || !r.view.resize()) continue;
    r.view.tick(now, dt);
    r.view.draw(now);
  }
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
}
