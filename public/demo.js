// Vorführung mit erfundenen Projekten, im selben Format wie der echte Server.
{
const A = (kind, text) => ({ kind, text });
const CAST = [
  { room: 'webshop', task: 'Warenkorb mit Gutscheinen', steps: [A('read', 'Liest cart.ts'), A('think', 'Denkt nach'), A('code', 'Bearbeitet cart.ts'), A('shell', 'Führt die Tests aus'), A('code', 'Bearbeitet coupon.ts'), A('write', 'Schreibt eine Antwort')] },
  { room: 'webshop', sub: 0, task: 'Preislogik durchsuchen', steps: [A('read', 'Sucht nach „discount“'), A('read', 'Liest pricing.ts'), A('think', 'Denkt nach')] },
  { room: 'webshop', sub: 0, task: 'Tests für Gutscheine', steps: [A('code', 'Schreibt coupon.test.ts'), A('shell', 'Startet npm test'), A('code', 'Bearbeitet coupon.test.ts')] },
  { room: 'webshop', task: 'Rechnungen als PDF', steps: [A('wait', 'Welches Format soll die Rechnungsnummer haben?'), A('code', 'Bearbeitet invoice.ts'), A('shell', 'Erzeugt eine Beispielrechnung')] },
  { room: 'wetter-app', task: 'Regenradar einbauen', steps: [A('web', 'Sucht im Web: Radar-Kacheln API'), A('think', 'Denkt nach'), A('code', 'Schreibt radar.js'), A('shell', 'Baut die App'), A('delegate', 'Plant die nächsten Schritte')] },
  { room: 'wetter-app', sub: 4, task: 'Kartendienste vergleichen', steps: [A('web', 'Liest docs.example.org'), A('web', 'Sucht im Web: Kachelserver'), A('write', 'Schreibt eine Antwort')] },
  { room: 'mini-spiel', task: 'Gegner klüger machen', steps: [A('code', 'Bearbeitet enemy.gd'), A('shell', 'Startet das Spiel zum Testen'), A('think', 'Denkt nach'), A('read', 'Liest pathfinding.gd')] },
  { room: 'mini-spiel', task: 'Level 3 entwerfen', steps: [A('idle', 'Macht Pause, wartet auf Arbeit'), A('read', 'Liest level2.json'), A('code', 'Schreibt level3.json')] },
  { room: 'portfolio', task: 'Startseite aufräumen', idle: true, steps: [A('idle', 'Macht Pause, wartet auf Arbeit')] },
];
self.startDemo = (show) => {
  const t0 = Date.now();
  const cast = CAST.map((c, i) => ({ ...c, id: 'demo-' + i, step: ['wait', 'idle'].includes(c.steps[0].kind) ? 0 : i % c.steps.length, since: t0 - 4000 - i * 9000, next: t0 + 3000 + i * 1100, log: [], startedAt: t0 - (i + 2) * 140000, gone: 0 }));
  for (const c of cast) if (!c.idle) for (let k = 0; k < 5; k++) c.log.push({ ...c.steps[(c.step + 5 * c.steps.length - k - 1) % c.steps.length], at: c.since - k * 21000 });
  const tick = () => {
    const now = Date.now();
    for (const c of cast) {
      if (c.idle || now < c.next) continue;
      if (c.gone) { if (now > c.gone) { c.gone = 0; c.rounds = 0; c.startedAt = now; } else continue; }
      c.log.unshift({ ...c.steps[c.step], at: c.since }); c.log.length = Math.min(8, c.log.length);
      c.step = (c.step + 1) % c.steps.length; c.since = now;
      c.next = now + 5000 + Math.random() * 6000;
      if (c.sub != null && (c.rounds = (c.rounds || 0) + 1) > 7) { c.gone = now + 16000; c.next = now + 16000; }
    }
    const rooms = new Map();
    for (const c of cast) {
      if (c.gone && c.gone - now < 7000) continue;
      if (!rooms.has(c.room)) rooms.set(c.room, { id: c.room, name: c.room, agents: [] });
      rooms.get(c.room).agents.push({
        id: c.id, parent: c.sub != null ? 'demo-' + c.sub : null, task: c.task, prompt: '', startedAt: c.startedAt, log: c.log.slice(),
        status: c.gone ? 'done' : c.steps[c.step].kind === 'wait' ? 'waiting' : c.steps[c.step].kind === 'idle' ? 'idle' : 'working',
        activity: c.gone ? { kind: 'done', text: 'Fertig, geht nach Hause', since: c.since } : { ...c.steps[c.step], since: c.since },
      });
    }
    show({ at: now, rooms: [...rooms.values()] });
  };
  tick();
  return setInterval(tick, 500);
};
}
