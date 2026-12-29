#!/usr/bin/env node
// Kleiner Webserver ohne Abhängigkeiten: liefert die Seite aus und schickt
// ihr den Zustand des Büros live per Server-Sent Events.
// Alles bleibt auf diesem Rechner: Der Server lauscht nur auf 127.0.0.1, baut
// selbst keine Verbindungen auf und verbietet sie per CSP auch der Seite.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Collector } from './collector.mjs';

const HOST = '127.0.0.1';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/room.js': ['room.js', 'text/javascript; charset=utf-8'],
  '/demo.js': ['demo.js', 'text/javascript; charset=utf-8'],
  '/sound.js': ['sound.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
};

export function createServer({ collector = new Collector(), interval = 1000 } = {}) {
  const clients = new Set();
  let last = '';
  const frame = () => {
    const state = collector.snapshot();
    return { body: JSON.stringify(state), rooms: JSON.stringify(state.rooms) };
  };
  const timer = setInterval(() => {
    if (!clients.size) return;
    let f;
    try { f = frame(); } catch (e) { console.error('Konnte Sitzungen nicht lesen:', e.message); return; }
    if (f.rooms === last) return;
    last = f.rooms;
    for (const res of clients) res.write(`data: ${f.body}\n\n`);
  }, interval);
  const beat = setInterval(() => { for (const res of clients) res.write(': da\n\n'); }, 15_000);
  timer.unref(); beat.unref();

  const server = http.createServer((req, res) => {
    const deny = (code, text) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text); };
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return deny(400, 'Ungültige Adresse'); }
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) {
      return deny(403, 'Nur über localhost erreichbar.'); // schützt vor DNS-Rebinding
    }
    if (req.method !== 'GET') return deny(405, 'Nur GET');

    if (url.pathname === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      try { res.write(`data: ${frame().body}\n\n`); } catch (e) { console.error(e.message); }
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    const hit = FILES[url.pathname];
    if (!hit) return deny(404, 'Nicht gefunden');
    fs.readFile(path.join(PUBLIC, hit[0]), (err, data) => {
      if (err) return deny(500, 'Datei fehlt');
      res.writeHead(200, { 'content-type': hit[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': CSP });
      res.end(data);
    });
  });
  server.on('close', () => { clearInterval(timer); clearInterval(beat); });
  return server;
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('npm start -- [--port 4242]');
    process.exit(0);
  }
  const at = args.indexOf('--port');
  const port = Number(at >= 0 ? args[at + 1] : process.env.PORT || 4242);
  const server = createServer();
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} ist belegt. Versuch: npm start -- --port ${port + 1}` : e.message);
    process.exit(1);
  });
  server.listen(port, HOST, () => console.log(`Das Büro ist offen: http://localhost:${port}`));
}
