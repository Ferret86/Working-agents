// Zeichnet einen Büroraum isometrisch auf ein Canvas und bewegt die Agenten darin.
{
const W = 9.4, D = 7, WALL = 3.1;
const INK = '#17262b';
const THEMES = [
  { wall: '#f4a58a', left: '#e58f73', right: '#f7b8a1', floor: '#e9c79a', plank: '#ddb784', rug: '#c9523f' },
  { wall: '#8fd0c4', left: '#74bcb0', right: '#a6dcd1', floor: '#e6d3ae', plank: '#d9c398', rug: '#23756b' },
  { wall: '#f3cb63', left: '#e2b749', right: '#f8d884', floor: '#d9a87c', plank: '#cb986b', rug: '#a8522b' },
  { wall: '#a9c3ee', left: '#8eabdf', right: '#bfd3f5', floor: '#e4cfb2', plank: '#d6bf9e', rug: '#3a5aa3' },
  { wall: '#efaec2', left: '#e096ad', right: '#f5c3d2', floor: '#dcc3a4', plank: '#cfb391', rug: '#9d3b5c' },
];
const COLORS = ['#e4572e', '#2f7de1', '#17a07a', '#d99a00', '#b04ac0', '#00a3b8', '#d6336c', '#6b8e23'];

const HAIR = ['#f7a8c4', '#6b4a3a', '#a58be0', '#f4d27a', '#7cc4e8', '#3b3550', '#e88b6a', '#8fd6bd', '#dfe3ee'];
const EYES = ['#3f8fe0', '#8a5bd0', '#2f9e78', '#c2703d', '#d8577f'];
const SKIN = ['#ffe3d3', '#f8d0b4', '#e0a780', '#a86f4c'];

// Plätze im Raum: Boden-Koordinaten x (nach rechts unten), y (nach links unten)
// In dieser Reihenfolge werden Schreibtische besetzt, damit sich alle verteilen
const DESKS = [[4.75, 2.9], [8.05, 2.9], [4.75, 4.8], [6.4, 2.9], [8.05, 4.8], [3.1, 4.8], [6.4, 4.8], [3.1, 2.9]].map(([x, y]) => ({ x, y }));
const SPOTS = {
  read: [[1.3, 0.9], [1.3, 2.4], [2.4, 1.9]],
  shell: [[7.0, 1.4], [8.2, 1.4], [9.1, 1.9]],
  delegate: [[2.6, 0.9], [3.7, 0.9], [3.4, 1.8]],
  web: [[4.6, 1.1], [6.1, 1.1], [5.6, 1.8]],
  idle: [[0.85, 5.1], [0.85, 6.4], [2.1, 6.4], [2.0, 5.1]],
  wait: [[4.6, 6.35], [5.8, 6.35], [7.0, 6.35], [3.4, 6.35], [8.2, 6.35]],
  floor: [[3.8, 5.95], [5.0, 5.95], [6.2, 5.95], [7.4, 5.95], [8.6, 5.95]],
};
const DOOR = [0.35, 3.75];

// Wegfindung auf einem halben Raster, damit niemand durch Tische läuft
const GX = Math.ceil(W * 2), GY = D * 2;
const blocked = new Uint8Array(GX * GY);
for (const d of DESKS) {
  for (let x = Math.floor((d.x - 0.55) * 2); x <= Math.floor((d.x + 0.55) * 2); x++) blocked[Math.floor(d.y * 2) * GX + x] = 1;
}
const cell = (x, y) => Math.min(GY - 1, Math.max(0, Math.floor(y * 2))) * GX + Math.min(GX - 1, Math.max(0, Math.floor(x * 2)));
function route(from, to) {
  const a = cell(...from), b = cell(...to);
  const prev = new Int16Array(GX * GY).fill(-1);
  const queue = [a];
  prev[a] = a;
  for (let i = 0; i < queue.length && prev[b] < 0; i++) {
    const c = queue[i], cx = c % GX;
    for (const n of [cx > 0 ? c - 1 : -1, cx < GX - 1 ? c + 1 : -1, c - GX, c + GX]) {
      if (n < 0 || n >= prev.length || prev[n] >= 0 || (blocked[n] && n !== b)) continue;
      prev[n] = c; queue.push(n);
    }
  }
  const path = [to];
  if (prev[b] >= 0) for (let c = prev[b]; c !== a && c !== prev[c]; c = prev[c]) path.unshift([(c % GX) / 2 + 0.25, Math.floor(c / GX) / 2 + 0.25]);
  return path;
}

const hash = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
// Verrührt den Wert gut, damit auch ähnliche ids verschieden aussehen
const stir = (h) => { h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
const mix = (hex, k) => { // k<0 dunkler, k>0 heller
  const n = parseInt(hex.slice(1), 16), t = k < 0 ? 0 : 255, p = Math.abs(k);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (t - v) * p).toString(16).padStart(2, '0')).join('');
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');

class Room {
  constructor(canvas, index) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.theme = THEMES[index % THEMES.length];
    this.people = new Map();
    this.back = document.createElement('canvas');
    this.light = 1;
    this.visible = true;
    this.selected = null;
  }

  // ---------- Zustand ----------
  update(agents, first) {
    const here = new Set();
    for (const a of agents) {
      here.add(a.id);
      let p = this.people.get(a.id);
      if (!p) {
        p = { id: a.id, seed: stir(hash(a.id)), pos: [...DOOR], path: [], place: null, hold: 0, face: 1, step: 0 };
        this.people.set(a.id, p);
        p.fresh = first;
      }
      p.data = a;
      p.sub = !!a.parent;
      p.color = Room.color(a.parent || a.id);
      p.leaving = false;
    }
    for (const p of this.people.values()) if (!here.has(p.id)) p.leaving = true;
  }

  static color(id) { return Room.colors.get(id) || COLORS[hash(id) % COLORS.length]; }

  free(kind) {
    const taken = new Set([...this.people.values()].map((p) => p.place?.key));
    const spots = kind === 'desk' ? DESKS.map((d) => [d.x, d.y - 0.42]) : SPOTS[kind];
    const i = spots.findIndex((_, n) => !taken.has(kind + n));
    return i < 0 ? null : { kind, key: kind + i, at: spots[i] };
  }

  wanted(p) {
    const { status, activity } = p.data;
    if (p.leaving || status === 'done') return 'door';
    if (status === 'waiting') return 'wait';
    if (status === 'idle') return 'idle';
    return ['read', 'shell', 'delegate', 'web'].includes(activity.kind) ? activity.kind : 'desk';
  }

  send(p, now) {
    const want = this.wanted(p);
    if (p.place?.want === want) return;
    const urgent = want === 'door' || want === 'wait' || want === 'idle' || !p.place || ['idle', 'wait'].includes(p.place.want);
    if (!urgent && (p.path.length || now < p.hold)) return; // erst ankommen und kurz bleiben
    p.place = null;
    const place = want === 'door' ? { kind: 'door', key: 'door' + p.id, at: DOOR } : this.free(want) || this.free('desk') || this.free('floor') || { kind: 'floor', key: 'x' + p.id, at: [2.6 + (p.seed % 60) / 10, 6.6] };
    p.place = { ...place, want };
    if (p.fresh || calm.matches) { p.pos = [...place.at]; p.path = []; p.fresh = false; } else p.path = route(p.pos, place.at);
    p.hold = now + 4500;
  }

  tick(now, dt) {
    for (const p of this.people.values()) {
      this.send(p, now);
      let left = dt * (p.sub ? 3 : 2.6);
      while (left > 0 && p.path.length) {
        const [tx, ty] = p.path[0], dx = tx - p.pos[0], dy = ty - p.pos[1], dist = Math.hypot(dx, dy);
        if (Math.abs(dx - dy) > 0.05) p.face = dx - dy > 0 ? 1 : -1;
        if (dist <= left) { p.pos = [tx, ty]; p.path.shift(); left -= dist; if (!p.path.length) p.hold = now + 4500; } else {
          p.pos = [p.pos[0] + (dx / dist) * left, p.pos[1] + (dy / dist) * left]; left = 0;
        }
        p.step += dt * 11;
      }
      if (p.leaving && !p.path.length && p.place?.kind === 'door') this.people.delete(p.id);
    }
    const busy = [...this.people.values()].some((p) => ['working', 'waiting'].includes(p.data.status));
    this.light += ((busy ? 1 : 0.45) - this.light) * Math.min(1, dt * 2);
  }

  // ---------- Geometrie ----------
  resize() {
    const w = this.canvas.clientWidth;
    if (!w) return false;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const T = (w - 24) / (W + D);
    const h = Math.round((W + D) * T / 2 + WALL * T + 34);
    const hour = new Date().getHours();
    if (this.w === w && this.dpr === dpr && this.hour === hour) return true;
    Object.assign(this, { w, h, dpr, T, hour, ox: 12 + D * T, oy: WALL * T + 14 });
    for (const c of [this.canvas, this.back]) { c.width = w * dpr; c.height = h * dpr; }
    this.canvas.style.height = h + 'px';
    const live = this.g;
    this.g = this.back.getContext('2d');
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawShell();
    this.g = live;
    return true;
  }

  pt(x, y, z = 0) { return [this.ox + (x - y) * this.T, this.oy + (x + y) * this.T / 2 - z * this.T]; }
  poly(points, fill) {
    const g = this.g;
    g.beginPath();
    points.forEach((p, i) => { const [a, b] = this.pt(...p); i ? g.lineTo(a, b) : g.moveTo(a, b); });
    g.closePath(); g.fillStyle = fill; g.fill();
  }
  // Quader mit Licht von rechts oben
  box(x, y, z, w, d, h, color) {
    this.poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], mix(color, -0.12));
    this.poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], mix(color, -0.28));
    this.poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], mix(color, 0.12));
  }
  onRight(x, z, w, h, fill, y = 0) { this.poly([[x, y, z], [x + w, y, z], [x + w, y, z + h], [x, y, z + h]], fill); }
  onLeft(y, z, d, h, fill, x = 0) { this.poly([[x, y, z], [x, y + d, z], [x, y + d, z + h], [x, y, z + h]], fill); }

  // ---------- Unbewegtes ----------
  drawShell() {
    const c = this.theme, g = this.g;
    g.clearRect(0, 0, this.w, this.h);
    this.poly([[0, D, 0], [W, D, 0], [W, D, -0.3], [0, D, -0.3]], mix(c.plank, -0.35));
    this.poly([[W, 0, 0], [W, D, 0], [W, D, -0.3], [W, 0, -0.3]], mix(c.plank, -0.5));
    this.poly([[0, 0], [W, 0], [W, D], [0, D]], c.floor);
    for (let y = 0; y < D; y += 1) this.poly([[0, y], [W, y], [W, y + 0.5], [0, y + 0.5]], c.plank);
    this.onLeft(0, 0, D, WALL, c.left);
    this.onRight(0, 0, W, WALL, c.right);
    this.onLeft(0, 0, D, 0.16, mix(c.left, -0.25));
    this.onRight(0, 0, W, 0.16, mix(c.right, -0.2));

    // Fenster mit der echten Tageszeit
    const h = this.hour;
    const [top, low] = h < 6 || h >= 21 ? ['#101f46', '#27407a'] : h < 8 ? ['#7fb2e0', '#ffc7a0'] : h >= 18 ? ['#4a5fa8', '#ff9d6b'] : ['#5bb4ee', '#c9ecfb'];
    const [x0, y0] = this.pt(4.3, 0, 2.7), [, y1] = this.pt(6.4, 0, 1.2);
    const sky = g.createLinearGradient(x0, y0, x0, y1);
    sky.addColorStop(0, top); sky.addColorStop(1, low);
    this.onRight(4.2, 1.1, 2.3, 1.7, '#fffaf0');
    this.onRight(4.3, 1.2, 1.0, 1.5, sky);
    this.onRight(5.4, 1.2, 1.0, 1.5, sky);
    if (h >= 21 || h < 6) for (const [a, b] of [[4.5, 2.4], [4.95, 2.1], [5.7, 2.5], [6.1, 2.2], [5.6, 1.8]]) this.onRight(a, b, 0.05, 0.05, '#fff');
    else for (const [a, b, w] of [[4.4, 2.1, 0.6], [5.6, 1.7, 0.7]]) this.onRight(a, b, w, 0.16, 'rgba(255,255,255,.75)');

    // Tafel mit Plan
    this.onRight(1.7, 1.0, 2.1, 1.55, '#6d5a4b');
    this.onRight(1.78, 1.08, 1.94, 1.39, '#fdfdf8');
    [['#ffcf3f', 1.95, 1.95], ['#ff8a70', 2.5, 1.95], ['#7cc8ff', 3.05, 1.95], ['#9be0a8', 1.95, 1.4], ['#ffcf3f', 2.5, 1.4]].forEach(([f, x, z]) => this.onRight(x, z, 0.36, 0.36, f));
    this.onRight(3.05, 1.6, 0.5, 0.05, INK); this.onRight(3.05, 1.45, 0.35, 0.05, INK);

    // Tür
    this.onLeft(3.2, 0, 1.15, 2.35, mix(c.left, -0.35));
    this.onLeft(3.28, 0, 0.99, 2.25, '#5b3f30');
    this.onLeft(3.42, 1.25, 0.7, 0.8, '#7d5a46');
    this.onLeft(3.42, 0.25, 0.7, 0.8, '#7d5a46');
    this.onLeft(4.08, 1.08, 0.09, 0.09, '#ffcf3f');

    // Bücherregal
    this.box(0, 0.5, 0, 0.5, 2.1, 2.5, '#8a5a3c');
    const books = ['#e4572e', '#2f7de1', '#ffcf3f', '#17a07a', '#f3efe4', '#b04ac0', '#00a3b8'];
    for (let s = 0; s < 3; s++) {
      const z = 0.18 + s * 0.78;
      this.onLeft(0.6, z, 1.9, 0.66, '#53321f', 0.5);
      for (let y = 0.64, i = s * 3; y < 2.3 - s * 0.12; i++) {
        const w = 0.12 + ((i * 7) % 3) * 0.04;
        this.onLeft(y, z, w, 0.42 + ((i * 5) % 4) * 0.05, books[i % books.length], 0.5);
        y += w + 0.025;
      }
    }

    // Serverschrank
    for (const x of [6.9, 7.75]) {
      this.box(x, 0.05, 0, 0.78, 0.75, 2.4, '#33424d');
      for (let i = 0; i < 6; i++) this.onRight(x + 0.08, 0.22 + i * 0.35, 0.62, 0.25, '#1c272f', 0.8);
    }

    // Teppich, Sofa, Kaffeetisch
    this.poly([[0.15, 4.65], [2.75, 4.65], [2.75, 6.85], [0.15, 6.85]], c.rug);
    this.poly([[0.3, 4.8], [2.6, 4.8], [2.6, 6.7], [0.3, 6.7]], mix(c.rug, 0.14));
    this.box(0.05, 4.7, 0, 0.3, 2.1, 1.05, mix(c.rug, 0.3));
    this.box(0.35, 4.7, 0, 0.65, 2.1, 0.45, mix(c.rug, 0.38));
    this.poly([[2.7, 6.0], [8.9, 6.0], [8.9, 6.8], [2.7, 6.8]], 'rgba(255,255,255,.16)');
  }

  // ---------- Bewegtes ----------
  draw(now) {
    const g = this.g, t = calm.matches ? 0 : now / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.back, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const at = (kind) => [...this.people.values()].filter((p) => p.place?.kind === kind && !p.path.length);
    const shells = at('shell').length;
    for (const x of [6.9, 7.75]) for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) {
      const on = Math.sin(t * (shells ? 9 : 1.6) + i * 2.1 + k * 1.7 + x * 3) > 0.1;
      this.onRight(x + 0.14 + k * 0.13, 0.31 + i * 0.35, 0.07, 0.07, on ? (k === 3 ? '#ffcf3f' : '#54f0a5') : '#2c3a44', 0.8);
    }

    const items = [];
    const users = new Map(at('desk').map((p) => [p.place.key, p]));
    DESKS.forEach((d, i) => items.push([d.x + d.y, () => this.desk(d, users.get('desk' + i), t)]));
    items.push([5.3 + 0.55, () => this.globe(5.3, 0.62, t, at('web').length)]);
    items.push([9 + 0.6, () => this.plant(9.0, 0.5, t)]);
    items.push([8.95 + 6.6, () => this.plant(9.0, 6.6, t + 2)]);
    for (const p of this.people.values()) items.push([p.pos[0] + p.pos[1] + 0.01, () => this.person(p, t)]);
    items.sort((a, b) => a[0] - b[0]).forEach((i) => i[1]());

    if (this.light < 0.98) {
      this.poly([[0, 0, WALL], [W, 0, WALL], [W, 0, 0], [W, 0, -0.3], [W, D, -0.3], [0, D, -0.3], [0, D, WALL]], `rgba(12,28,58,${(1 - this.light) * 0.8})`);
    }
    for (const p of this.people.values()) this.bubble(p, t);
  }

  desk(d, user, t) {
    const x = d.x - 0.62, y = d.y;
    this.poly([[x + 0.05, y + 0.1], [x + 1.3, y + 0.1], [x + 1.3, y + 0.75], [x + 0.05, y + 0.75]], 'rgba(23,38,43,.18)');
    for (const [a, b] of [[0.04, 0.02], [1.12, 0.02], [0.04, 0.5], [1.12, 0.5]]) this.box(x + a, y + b, 0, 0.08, 0.08, 0.6, '#5a4a40');
    this.box(x, y, 0.6, 1.24, 0.62, 0.09, '#f6efe2');
    // Laptop, von hinten gesehen
    const lid = user ? user.color : '#8b979d';
    this.box(x + 0.32, y + 0.12, 0.69, 0.58, 0.32, 0.03, '#c6ced2');
    this.poly([[x + 0.32, y + 0.45, 0.72], [x + 0.9, y + 0.45, 0.72], [x + 0.9, y + 0.52, 1.1], [x + 0.32, y + 0.52, 1.1]], mix(lid, -0.1));
    const pulse = user ? 0.65 + 0.35 * Math.sin(t * 5 + d.x) : 0.35;
    this.poly([[x + 0.55, y + 0.49, 0.86], [x + 0.67, y + 0.49, 0.86], [x + 0.67, y + 0.505, 0.98], [x + 0.55, y + 0.505, 0.98]], `rgba(255,255,255,${pulse})`);
    this.box(x + 1.02, y + 0.3, 0.69, 0.11, 0.11, 0.15, user ? '#ffcf3f' : '#dfe6e6');
  }

  globe(x, y, t, active) {
    const g = this.g, T = this.T, [cx, cy] = this.pt(x, y, 1.2), r = T * 0.36;
    this.box(x - 0.22, y - 0.22, 0, 0.44, 0.44, 0.72, '#7d5a46');
    g.fillStyle = '#3c9be0'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.save(); g.clip(); g.fillStyle = '#7bd389';
    const spin = t * (active ? 1.6 : 0.25);
    for (let i = 0; i < 4; i++) {
      const a = (spin + i * 1.57) % 6.283;
      if (Math.cos(a) < -0.2) continue;
      g.beginPath(); g.ellipse(cx + Math.sin(a) * r, cy + (i % 2 ? r * 0.3 : -r * 0.3), r * 0.4 * Math.max(0.2, Math.cos(a)), r * 0.34, 0.4, 0, 7); g.fill();
    }
    g.fillStyle = 'rgba(10,30,60,.18)'; g.beginPath(); g.arc(cx - r * 0.5, cy + r * 0.5, r, 0, 7); g.fill();
    g.restore();
  }

  plant(x, y, t) {
    const g = this.g, T = this.T;
    this.box(x - 0.2, y - 0.2, 0, 0.4, 0.4, 0.45, '#f3efe4');
    const [cx, cy] = this.pt(x, y, 0.5);
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.38 + Math.sin(t * 0.9 + i) * 0.04, l = T * (1.05 - Math.abs(i - 3) * 0.1);
      g.save(); g.translate(cx, cy); g.rotate(a); g.fillStyle = i % 2 ? '#2f8f5b' : '#46ad72';
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(T * 0.24, -l * 0.55, 0, -l); g.quadraticCurveTo(-T * 0.24, -l * 0.55, 0, 0); g.fill(); g.restore();
    }
  }

  person(p, t) {
    const g = this.g, s = this.T * (p.sub ? 0.96 : 1.32), walking = p.path.length > 0 && !calm.matches;
    const kind = walking ? 'walk' : p.place?.kind, off = (p.seed % 100) / 16;
    const sofa = kind === 'idle' && p.pos[0] < 1;
    const seated = kind === 'desk' || kind === 'idle' || kind === 'floor';
    const lift = sofa ? 0.42 : kind === 'desk' ? (p.sub ? 0.52 : 0.3) : 0;
    const [x, y] = this.pt(p.pos[0], p.pos[1], lift);
    p.screen = [x, y - s * 0.9, s];
    const thinking = p.data.activity.kind === 'think' && kind === 'desk', asleep = kind === 'idle';
    const look = p.look ||= {
      hair: HAIR[p.seed % HAIR.length], style: (p.seed >>> 4) % 5, skin: SKIN[(p.seed >>> 7) % SKIN.length],
      eyes: EYES[(p.seed >>> 9) % EYES.length], ears: (p.seed >>> 12) % 3 === 0,
    };
    const hair = look.hair, shade = mix(hair, -0.2), skin = look.skin, coat = p.color, dark = mix(coat, -0.22);
    const round = (a, b, w, h, r, fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(a * s, b * s, w * s, h * s, r * s); g.fill(); };
    const oval = (a, b, rx, ry, fill, turn = 0) => { g.fillStyle = fill; g.beginPath(); g.ellipse(a * s, b * s, rx * s, ry * s, turn, 0, 7); g.fill(); };
    // Fläche aus Startpunkt und Kurven [cx, cy, x, y]
    const shape = (fill, start, ...curves) => {
      g.fillStyle = fill; g.beginPath(); g.moveTo(start[0] * s, start[1] * s);
      for (const c of curves) g.quadraticCurveTo(c[0] * s, c[1] * s, c[2] * s, c[3] * s);
      g.closePath(); g.fill();
    };

    if (!sofa) { const [fx, fy] = this.pt(...p.pos); g.fillStyle = 'rgba(23,38,43,.22)'; g.beginPath(); g.ellipse(fx, fy, s * 0.38, s * 0.18, 0, 0, 7); g.fill(); }
    g.save();
    g.translate(x, y);
    if (kind === 'desk') round(-0.34, -0.72, 0.68, 0.72, 0.16, '#3c4a55'); // Stuhl
    const swing = walking ? Math.sin(p.step) * 0.12 : 0;
    const bob = walking ? Math.abs(Math.sin(p.step)) * 0.06 : 0;
    const sway = Math.sin(t * 1.5 + off) * 0.025 - (walking ? p.face * 0.07 : 0);
    const breath = Math.sin(t * 2 + off) * 0.01;

    // Beine mit Strumpfhose und Schuhen
    if (kind !== 'desk') {
      const leg = seated ? 0.14 : 0.27;
      for (const [a, m] of [[-0.15, swing], [0.04, -swing]]) { round(a + m, -leg, 0.11, leg, 0.05, '#39424f'); round(a + m - 0.02, -0.07, 0.15, 0.08, 0.04, '#6b3f35'); }
    }
    g.translate(0, -s * ((seated ? 0.12 : 0.23) + bob));

    // Haare hinter dem Körper
    const tail = (side, top, length) => shape(shade, [side * 0.34, top], [side * 0.72, top - 0.02, side * (0.62 + sway * side), top + length * 0.6], [side * 0.58, top + length * 0.95, side * (0.46 + sway * side), top + length], [side * 0.42, top + length * 0.5, side * 0.3, top + 0.16]);
    if (look.style === 0) { tail(-1, -0.98, 0.72); tail(1, -0.98, 0.72); }
    else if (look.style === 1) shape(shade, [-0.42, -0.9], [-0.56, -0.42, -0.36, -0.4], [0, -0.34, 0.36, -0.4], [0.56, -0.42, 0.42, -0.9]);
    else if (look.style === 2) shape(shade, [-0.42, -0.95], [-0.58, -0.3, -0.42 + sway, -0.06], [0, 0.04, 0.42 + sway, -0.06], [0.58, -0.3, 0.42, -0.95]);
    else if (look.style === 3) tail(1, -1.14, 0.95);
    else for (const m of [-1, 1]) { oval(m * 0.31, -1.2, 0.17, 0.17, shade); oval(m * 0.33, -1.23, 0.09, 0.08, hair); }

    // Rock, Strickjacke, Bluse und Schleife
    shape('#33415c', [-0.2, -0.24], [-0.28, -0.1, -0.31, 0.05], [0, 0.12, 0.31, 0.05], [0.28, -0.1, 0.2, -0.24]);
    round(-0.23, -0.5 - breath, 0.46, 0.42 + breath, 0.14, coat);
    shape('#fffdf8', [-0.11, -0.5], [-0.04, -0.3, 0, -0.24], [0.04, -0.3, 0.11, -0.5]);
    shape('#ffcf3f', [0, -0.42], [-0.1, -0.5, -0.1, -0.36], [-0.04, -0.36, 0, -0.42], [0.1, -0.5, 0.1, -0.36], [0.04, -0.36, 0, -0.42]);

    // Arme je nach Tätigkeit
    const hand = (a, b) => oval(a, b, 0.062, 0.062, skin);
    const arm = (side, a, b) => {
      g.strokeStyle = dark; g.lineWidth = s * 0.115; g.lineCap = 'round';
      g.beginPath(); g.moveTo(side * s * 0.2, -s * 0.4); g.quadraticCurveTo(side * s * 0.34, -s * 0.26, s * a, s * b); g.stroke();
      hand(a, b);
    };
    if (kind === 'walk') { arm(-1, -0.28 - swing, -0.12); arm(1, 0.28 - swing, -0.12); }
    else if (kind === 'desk' || kind === 'floor') {
      arm(-1, -0.12, -0.14 + (thinking ? 0 : Math.sin(t * 19 + off) * 0.045));
      if (!thinking) arm(1, 0.12, -0.14 + Math.sin(t * 23 + off) * 0.045);
    } else if (kind === 'wait') { arm(-1, -0.27, -0.1); arm(1, 0.58 + Math.sin(t * 7) * 0.07, -1.0); }
    else if (kind === 'read') { arm(-1, -0.2, -0.2); arm(1, 0.2, -0.2); }
    else if (asleep) { arm(-1, -0.08, -0.1); arm(1, 0.08, -0.1); }
    else { arm(-1, -0.27, -0.1); arm(1, 0.5 + Math.sin(t * 6 + off) * 0.05, -0.62 + Math.cos(t * 5 + off) * 0.05); }

    // Kopf
    g.save();
    g.translate(0, -s * 0.5);
    g.rotate(asleep ? 0.13 + Math.sin(t * 1.2 + off) * 0.03 : Math.sin(t * 0.9 + off) * 0.03 + (thinking ? -0.07 : 0));
    g.translate(0, s * 0.5);
    if (look.ears) for (const m of [-1, 1]) {
      shape(shade, [m * 0.12, -1.24], [m * 0.24, -1.44, m * 0.36, -1.5], [m * 0.42, -1.3, m * 0.38, -1.06]);
      shape('#ffb3c1', [m * 0.2, -1.24], [m * 0.28, -1.36, m * 0.33, -1.41], [m * 0.36, -1.28, m * 0.33, -1.14]);
    }
    shape(skin, [-0.38, -0.88], [-0.4, -0.52, 0, -0.45], [0.4, -0.52, 0.38, -0.88], [0.3, -1.25, 0, -1.25], [-0.3, -1.25, -0.38, -0.88]);
    const gaze = walking ? p.face * 0.035 : kind === 'read' || kind === 'delegate' ? -0.02 : Math.sin(t * 0.7 + off) * 0.015;
    const up = thinking ? -0.02 : kind === 'desk' || kind === 'read' ? 0.012 : 0;
    const happy = p.data.status === 'done';
    const closed = asleep || happy || (t * 0.29 + off) % 1 < 0.03;
    g.strokeStyle = '#3a2430'; g.lineCap = 'round';
    for (const m of [-1, 1]) {
      const ex = m * 0.175 + gaze, ey = -0.76;
      g.lineWidth = s * 0.035;
      g.beginPath();
      if (closed) { happy ? g.arc(s * ex, s * (ey + 0.05), s * 0.075, 3.5, 5.92) : g.arc(s * ex, s * (ey - 0.03), s * 0.075, 0.35, 2.79); g.stroke(); }
      else {
        oval(ex, ey, 0.085, 0.115, '#fff');
        oval(ex + gaze * 0.6, ey + 0.01 + up, 0.07, 0.1, look.eyes);
        oval(ex + gaze * 0.6, ey - 0.012 + up, 0.045, 0.062, '#2a1c2c');
        oval(ex - 0.022 + gaze * 0.6, ey - 0.045 + up, 0.026, 0.032, '#fff');
        oval(ex + 0.028 + gaze * 0.6, ey + 0.052 + up, 0.014, 0.016, '#fff');
        g.beginPath(); g.arc(s * ex, s * (ey - 0.005), s * 0.105, 3.75, 5.67); g.stroke();
      }
      oval(m * 0.265 + gaze, -0.615, 0.055, 0.03, 'rgba(255,105,120,.42)');
    }
    if (kind === 'wait') oval(gaze, -0.58, 0.04, 0.045, '#b8434f');
    else { g.strokeStyle = '#a8505a'; g.lineWidth = s * 0.024; g.beginPath(); g.arc(s * gaze, -s * 0.62, s * 0.045, 0.4, 2.74); g.stroke(); }

    // Pony, Seitensträhnen und Glanz
    for (const m of [-1, 1]) shape(hair, [m * 0.42, -0.95], [m * 0.47, -0.62, m * (0.4 + sway * m * 0.4), -0.46], [m * 0.32, -0.6, m * 0.32, -0.95]);
    shape(hair, [-0.43, -0.78], [-0.48, -1.32, 0, -1.33], [0.48, -1.32, 0.43, -0.78], [0.35, -0.84, 0.31, -1.0], [0.23, -0.84, 0.1, -1.02], [0.02, -0.84, -0.11, -1.0], [-0.22, -0.84, -0.31, -1.0], [-0.35, -0.84, -0.43, -0.78]);
    g.strokeStyle = mix(hair, 0.4); g.lineWidth = s * 0.045; g.beginPath(); g.arc(0, -s * 0.86, s * 0.33, 4.05, 4.95); g.stroke();
    const bow = (a, b) => { for (const m of [-1, 1]) shape(coat, [a, b], [a + m * 0.13, b - 0.13, a + m * 0.14, b], [a + m * 0.13, b + 0.11, a, b]); oval(a, b, 0.032, 0.032, dark); };
    if (look.style === 0) { bow(-0.37, -1.02); bow(0.37, -1.02); }
    else if (look.style === 3) bow(0.32, -1.18);
    else if (look.style !== 4) bow(0.27, -1.13);
    if (thinking) { arm(1, 0.15, -0.5); }
    g.restore();

    if (kind === 'read') { // Buch, das umblättert
      const f = Math.abs(Math.sin(t * 1.4 + off));
      round(-0.27, -0.34, 0.54, 0.29, 0.03, dark);
      round(-0.25, -0.35, 0.245, 0.26, 0.02, '#fdfdf8'); round(0.005, -0.35, 0.245, 0.26, 0.02, '#fdfdf8');
      g.fillStyle = '#d8dcd4'; g.fillRect(0, -s * 0.35, s * 0.23 * f, s * 0.26);
    }
    if (kind === 'floor') round(-0.26, -0.24, 0.52, 0.3, 0.05, dark);
    g.restore();
    if (this.selected === p.id) {
      g.strokeStyle = '#fff'; g.lineWidth = 2.5; const [fx, fy] = this.pt(...p.pos);
      g.beginPath(); g.ellipse(fx, fy, s * 0.55, s * 0.28, 0, 0, 7); g.stroke();
    }
  }

  bubble(p, t) {
    if (!p.screen) return;
    const g = this.g, [x, y0] = p.screen, asleep = p.data.status === 'idle', waiting = p.data.status === 'waiting';
    const s = Math.max(p.sub ? 15 : 18, this.T * (p.sub ? 0.5 : 0.62));
    const y = y0 - p.screen[2] * 0.78 - s * 0.5 - (waiting ? Math.abs(Math.sin(t * 4)) * s * 0.3 : 0);
    if (asleep) {
      if (p.path.length) return;
      for (let i = 0; i < 3; i++) {
        const k = (t * 0.4 + i / 3) % 1;
        g.globalAlpha = Math.sin(k * Math.PI); g.fillStyle = '#fff'; g.font = `700 ${s * (0.45 + k * 0.4)}px system-ui`;
        g.textAlign = 'center'; g.fillText('z', x + s * (0.3 + k * 0.7), y + s * (0.6 - k * 1.1));
      }
      g.globalAlpha = 1; return;
    }
    const kind = p.data.status === 'done' ? 'done' : waiting ? 'wait' : p.data.activity.kind;
    const w = s * 1.5, h = s * 1.02;
    g.fillStyle = waiting ? '#ffcf3f' : '#fff';
    g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, h * 0.42); g.fill();
    g.beginPath(); g.moveTo(x - s * 0.15, y + h * 0.45); g.lineTo(x, y + h * 0.75); g.lineTo(x + s * 0.15, y + h * 0.45); g.fill();
    g.save(); g.translate(x, y); this.icon(kind, s * 0.5, t, p); g.restore();
  }

  icon(kind, r, t, p) {
    const g = this.g;
    g.strokeStyle = g.fillStyle = INK; g.lineWidth = Math.max(1.6, r * 0.2); g.lineCap = g.lineJoin = 'round';
    const line = (...pts) => { g.beginPath(); for (let i = 0; i < pts.length; i += 2) g[i ? 'lineTo' : 'moveTo'](pts[i] * r, pts[i + 1] * r); g.stroke(); };
    if (kind === 'code') { line(-0.55, -0.45, -1, 0, -0.55, 0.45); line(0.55, -0.45, 1, 0, 0.55, 0.45); line(0.18, -0.55, -0.18, 0.55); }
    else if (kind === 'shell') { line(-0.85, -0.45, -0.35, 0, -0.85, 0.45); if (Math.sin(t * 6) > -0.3) line(0, 0.45, 0.75, 0.45); }
    else if (kind === 'read') { for (const [i, w] of [[-0.45, 0.8], [0, 0.8], [0.45, 0.35]]) line(-0.8, i, w, i); }
    else if (kind === 'web') { g.beginPath(); g.arc(0, 0, r * 0.68, 0, 7); g.stroke(); g.beginPath(); g.ellipse(0, 0, r * 0.68 * Math.abs(Math.cos(t * 1.6)), r * 0.68, 0, 0, 7); g.stroke(); line(-0.68, 0, 0.68, 0); }
    else if (kind === 'delegate') { for (const [a, b] of [[0, -0.45], [-0.6, 0.45], [0.6, 0.45]]) { g.beginPath(); g.arc(a * r, b * r, r * 0.24, 0, 7); g.fill(); } line(0, -0.45, -0.6, 0.45); line(0, -0.45, 0.6, 0.45); }
    else if (kind === 'wait') { line(0, -0.6, 0, 0.1); g.beginPath(); g.arc(0, r * 0.55, r * 0.14, 0, 7); g.fill(); }
    else if (kind === 'done') line(-0.55, 0.05, -0.12, 0.45, 0.6, -0.4);
    else if (kind === 'write') { const k = (t * 0.9 + (p.seed % 9)) % 1; line(-0.8, -0.25, -0.8 + 1.6 * Math.min(1, k * 2), -0.25); if (k > 0.5) line(-0.8, 0.3, -0.8 + 1.6 * (k - 0.5) * 2, 0.3); }
    else for (let i = 0; i < 3; i++) { g.beginPath(); g.arc((i - 1) * r * 0.62, -Math.max(0, Math.sin(t * 5 - i * 0.8)) * r * 0.35, r * 0.19, 0, 7); g.fill(); }
  }

  hit(x, y) {
    let best = null, near = 34;
    for (const p of this.people.values()) {
      if (!p.screen) continue;
      const d = Math.hypot(p.screen[0] - x, p.screen[1] - y);
      if (d < near) { near = d; best = p.id; }
    }
    return best;
  }
}
Room.colors = new Map();
Room.COLORS = COLORS;
self.Room = Room;
}
