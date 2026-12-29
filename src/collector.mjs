// Findet laufende Claude-Code-Sitzungen samt Subagenten und baut daraus
// den Zustand des Büros: ein Raum je Projekt, darin die Agenten.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Transcript, sessionIdOf, short } from './transcript.mjs';

const UNREGISTERED_MS = 2 * 60_000; // Sitzung ohne Eintrag gilt so lange als anwesend
const LEAVING_MS = 20_000;          // so lange bleibt ein fertiger Helfer sichtbar
const STALE_SUB_MS = 15 * 60_000;   // Helfer ohne Lebenszeichen

const list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const json = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const mtime = (p) => { try { return fs.statSync(p).mtimeMs; } catch { return 0; } };

export function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

export class Collector {
  constructor({ home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), alive = isAlive } = {}) {
    this.home = home;
    this.alive = alive;
    this.transcripts = new Map();
    this.roomOrder = [];
  }

  read(file) {
    let t = this.transcripts.get(file);
    if (!t) this.transcripts.set(file, (t = new Transcript(file)));
    t.used = true;
    t.poll();
    return t;
  }

  /** Alle Protokolle von Hauptsitzungen: sessionId -> Datei. */
  sessionFiles() {
    const files = new Map();
    const root = path.join(this.home, 'projects');
    for (const dir of list(root)) {
      if (!dir.isDirectory()) continue;
      for (const f of list(path.join(root, dir.name))) {
        if (f.isFile() && f.name.endsWith('.jsonl') && !f.name.startsWith('agent-')) {
          files.set(sessionIdOf(f.name), path.join(root, dir.name, f.name));
        }
      }
    }
    return files;
  }

  registered() {
    const dir = path.join(this.home, 'sessions');
    return list(dir)
      .filter((f) => f.name.endsWith('.json'))
      .map((f) => json(path.join(dir, f.name)))
      .filter((s) => s?.sessionId);
  }

  subagentFiles(sessionFile) {
    const out = [];
    const walk = (dir, depth) => {
      for (const f of list(dir)) {
        const p = path.join(dir, f.name);
        if (f.isDirectory() && depth < 3) walk(p, depth + 1);
        else if (/^agent-.+\.jsonl$/.test(f.name)) out.push(p);
      }
    };
    walk(path.join(sessionFile.slice(0, -'.jsonl'.length), 'subagents'), 0);
    return out;
  }

  snapshot(now = Date.now()) {
    for (const t of this.transcripts.values()) t.used = false;
    const files = this.sessionFiles();
    const sessions = new Map();
    const ended = new Set();
    for (const s of this.registered()) {
      if (this.alive(s.pid)) sessions.set(s.sessionId, s);
      else ended.add(s.sessionId);
    }
    for (const [id, f] of files) {
      if (!sessions.has(id) && !ended.has(id) && now - mtime(f) < UNREGISTERED_MS) sessions.set(id, { sessionId: id });
    }

    const agents = [];
    for (const [id, s] of sessions) {
      const file = files.get(id);
      const t = file ? this.read(file) : null;
      const main = this.mainAgent(id, s, t, now);
      agents.push(main);
      if (!file) continue;
      for (const sub of this.subagentFiles(file)) {
        const a = this.subAgent(sub, main, now);
        if (a) agents.push(a);
      }
    }
    for (const [file, t] of this.transcripts) if (!t.used) this.transcripts.delete(file);
    return { at: now, rooms: this.rooms(agents) };
  }

  mainAgent(id, s, t, now) {
    let act = t?.activity() || { kind: 'idle', text: 'Gerade angekommen', since: s.startedAt || now };
    let status = !t || t.finished || !t.lastAt ? 'idle' : 'working';
    if (act.kind === 'wait' && status === 'working') status = 'waiting';
    // Das Verzeichnis der Sitzungen weiß es genauer als das Protokoll.
    if (s.status === 'idle') status = 'idle';
    else if (/wait|permission|input|block|action/i.test(s.status || '')) {
      status = 'waiting';
      if (act.kind !== 'wait') act = { kind: 'wait', text: `Braucht deine Freigabe: ${act.text}`, since: s.statusUpdatedAt || act.since };
    } else if (s.status === 'busy' && status === 'idle') {
      status = 'working';
      act = { kind: 'think', text: 'Denkt nach', since: s.statusUpdatedAt || now };
    }
    if (status === 'idle') act = { kind: 'idle', text: 'Macht Pause, wartet auf Arbeit', since: s.statusUpdatedAt || t?.lastAt || now };
    const cwd = s.cwd || t?.cwd || '';
    return {
      id, parent: null, cwd, status, activity: act,
      task: short(s.name || t?.title || t?.prompt || 'Neue Sitzung', 100),
      prompt: t?.prompt || '',
      startedAt: s.startedAt || t?.firstAt || now,
      log: (t?.log || []).slice().reverse(),
    };
  }

  subAgent(file, main, now) {
    const meta = json(file.replace(/\.jsonl$/, '.meta.json')) || {};
    const touched = mtime(file);
    const done = () => meta.finished === true && touched - mtime(file.replace(/\.jsonl$/, '.meta.json')) < 3000;
    // Längst fertige Helfer gar nicht erst einlesen.
    if (now - touched > LEAVING_MS && (done() || now - touched > STALE_SUB_MS)) return null;
    const t = this.read(file);
    const over = done() || t.finished;
    if (over && now - touched > LEAVING_MS) return null;
    return {
      id: path.basename(file, '.jsonl'), parent: main.id, cwd: main.cwd,
      status: over ? 'done' : 'working',
      activity: over ? { kind: 'done', text: 'Fertig, geht nach Hause', since: touched } : t.activity(),
      task: short(meta.description || t.prompt || 'Helfer', 100),
      role: meta.agentType || '',
      prompt: t.prompt,
      startedAt: t.firstAt || touched,
      log: t.log.slice().reverse(),
    };
  }

  rooms(agents) {
    const rooms = new Map();
    for (const a of agents) {
      const key = a.cwd || '?';
      if (!rooms.has(key)) rooms.set(key, { id: key, name: key.split(/[\\/]/).filter(Boolean).pop() || 'Ohne Projekt', agents: [] });
      rooms.get(key).agents.push(a);
    }
    // Räume behalten ihren Platz, solange das Büro läuft.
    for (const key of rooms.keys()) if (!this.roomOrder.includes(key)) this.roomOrder.push(key);
    return this.roomOrder.filter((k) => rooms.has(k)).map((k) => rooms.get(k));
  }
}
