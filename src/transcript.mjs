// Liest ein Claude-Code-Protokoll (JSONL) Zeile für Zeile und merkt sich,
// woran der Agent gerade arbeitet.
import fs from 'node:fs';
import path from 'node:path';

const TAIL = 4 * 1024 * 1024; // beim ersten Lesen genügt das Ende der Datei
const LOG_SIZE = 12;

const short = (s, n = 90) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};
const file = (p) => (p ? String(p).split(/[\\/]/).pop() : 'eine Datei');
const host = (u) => {
  try { return new URL(u).hostname; } catch { return short(u, 40); }
};

/** Übersetzt einen Werkzeugaufruf in eine Tätigkeit: { kind, text }. */
export function describeTool(name, input = {}) {
  input = input && typeof input === 'object' ? input : {};
  switch (name) {
    case 'Edit':
    case 'MultiEdit': return { kind: 'code', text: `Bearbeitet ${file(input.file_path)}` };
    case 'Write': return { kind: 'code', text: `Schreibt ${file(input.file_path)}` };
    case 'NotebookEdit': return { kind: 'code', text: `Bearbeitet ${file(input.notebook_path)}` };
    case 'Read': return { kind: 'read', text: `Liest ${file(input.file_path)}` };
    case 'Grep': return { kind: 'read', text: `Sucht nach „${short(input.pattern, 40)}“` };
    case 'Glob': return { kind: 'read', text: `Sucht Dateien: ${short(input.pattern, 40)}` };
    case 'Bash':
    case 'PowerShell': return { kind: 'shell', text: short(input.description || input.command || 'Führt einen Befehl aus') };
    case 'Monitor': return { kind: 'shell', text: short(input.description || 'Beobachtet einen Prozess') };
    case 'WebSearch': return { kind: 'web', text: `Sucht im Web: ${short(input.query, 60)}` };
    case 'WebFetch': return { kind: 'web', text: `Liest ${host(input.url)}` };
    case 'Agent':
    case 'Task': return { kind: 'delegate', text: `Beauftragt Helfer: ${short(input.description, 60)}` };
    case 'Workflow': return { kind: 'delegate', text: 'Startet einen Workflow mit Helfern' };
    case 'SendMessage': return { kind: 'delegate', text: 'Spricht sich mit einem Helfer ab' };
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'EnterPlanMode': return { kind: 'delegate', text: 'Plant die nächsten Schritte' };
    case 'AskUserQuestion': return { kind: 'wait', text: short(input.questions?.[0]?.question || 'Hat eine Frage an dich') };
    case 'ExitPlanMode': return { kind: 'wait', text: 'Wartet auf deine Freigabe für den Plan' };
    case 'Skill': return { kind: 'read', text: `Liest Anleitung ${short(input.skill, 40)}` };
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name || '');
  if (mcp) return { kind: 'web', text: `${mcp[1].replace(/_/g, ' ')}: ${mcp[2].replace(/_/g, ' ')}` };
  return { kind: 'shell', text: `Benutzt ${short(name, 40)}` };
}

/** Entfernt automatisch eingefügte Blöcke, damit nur die Worte des Menschen bleiben. */
export function cleanPrompt(text) {
  return short(String(text ?? '')
    .replace(/<(system-reminder|ide_[a-z_]+|local-command-[a-z]+)\b[^>]*>[\s\S]*?<\/\1[^>]*>/g, ' ')
    .replace(/<command-(message|args)>([\s\S]*?)<\/command-\1>/g, (_, k, v) => (k === 'args' ? ` ${v}` : ' '))
    .replace(/<\/?command-name>/g, ' '), 160);
}

export class Transcript {
  constructor(filePath) {
    this.path = filePath;
    this.offset = null;
    this.rest = Buffer.alloc(0);
    this.reset();
  }

  reset() {
    this.open = new Map(); // laufende Werkzeugaufrufe
    this.seen = new Set(); // Aufrufe, die schon im Verlauf stehen
    this.now = null;
    this.finished = false;
    this.title = '';
    this.prompt = '';
    this.cwd = '';
    this.firstAt = 0;
    this.lastAt = 0;
    this.log = [];
  }

  /** Liest, was seit dem letzten Mal dazukam. */
  poll() {
    let fd;
    try { fd = fs.openSync(this.path, 'r'); } catch { return; }
    try {
      const { size } = fs.fstatSync(fd);
      let skipPartial = false;
      if (this.offset !== null && size < this.offset) { this.reset(); this.offset = null; this.rest = Buffer.alloc(0); }
      if (this.offset === null || size - this.offset > TAIL * 8) {
        this.offset = Math.max(0, size - TAIL);
        this.rest = Buffer.alloc(0);
        skipPartial = this.offset > 0;
      }
      if (size === this.offset) return;
      const buf = Buffer.alloc(size - this.offset);
      const n = fs.readSync(fd, buf, 0, buf.length, this.offset);
      this.offset += n;
      let data = Buffer.concat([this.rest, buf.subarray(0, n)]);
      if (skipPartial) data = data.subarray(data.indexOf(10) + 1);
      const end = data.lastIndexOf(10);
      this.rest = Buffer.from(data.subarray(end + 1));
      if (end < 0) return;
      for (const line of data.subarray(0, end).toString('utf8').split('\n')) this.feed(line);
    } finally { fs.closeSync(fd); }
  }

  feed(line) {
    if (!line.trim()) return;
    let d;
    try { d = JSON.parse(line); } catch { return; }
    if (!d || typeof d !== 'object') return;
    const at = Date.parse(d.timestamp) || 0;
    if (at) { this.firstAt ||= at; this.lastAt = Math.max(this.lastAt, at); }
    if (d.cwd && !this.cwd) this.cwd = d.cwd;

    if (d.type === 'ai-title' || d.type === 'custom-title') this.title = short(d.customTitle || d.aiTitle, 80);
    else if (d.type === 'last-prompt') this.prompt = cleanPrompt(d.lastPrompt) || this.prompt;
    else if (d.type === 'call-started') this.start(d.toolUseId, d.name, d.input, at);
    else if (d.type === 'assistant') this.assistant(d.message, at);
    else if (d.type === 'user') this.user(d, at);
  }

  assistant(msg, at) {
    for (const b of Array.isArray(msg?.content) ? msg.content : []) {
      if (b.type === 'tool_use') this.start(b.id, b.name, b.input, at);
      else if (b.type === 'thinking') this.set('think', 'Denkt nach', at);
      else if (b.type === 'text' && b.text?.trim()) {
        this.set('write', 'Schreibt eine Antwort', at);
        this.note('write', short(b.text, 140), at);
      }
    }
    this.finished = msg?.stop_reason === 'end_turn' || msg?.stop_reason === 'stop_sequence';
    if (this.finished) this.open.clear();
  }

  user(d, at) {
    const content = d.message?.content;
    const blocks = Array.isArray(content) ? content : [{ type: 'text', text: content }];
    let answered = false;
    for (const b of blocks) if (b?.type === 'tool_result') { this.open.delete(b.tool_use_id); answered = true; }
    if (answered) { this.finished = false; this.set('think', 'Denkt nach', at); return; }
    const text = blocks.filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
    if (/^\s*\[Request interrupted by user/.test(text)) {
      this.open.clear(); this.finished = true; return;
    }
    if (d.isMeta) return;
    const prompt = cleanPrompt(text);
    if (!prompt) return;
    this.open.clear();
    this.finished = false;
    this.prompt = prompt;
    this.set('think', 'Denkt nach', at);
  }

  start(id, name, input, at) {
    if (!id || this.seen.has(id)) return;
    this.seen.add(id);
    if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value);
    const act = { ...describeTool(name, input), since: at };
    this.open.set(id, act);
    this.finished = false;
    this.note(act.kind, act.text, at);
  }

  set(kind, text, since) { this.now = { kind, text, since }; }

  note(kind, text, at) {
    this.log.push({ kind, text, at });
    if (this.log.length > LOG_SIZE) this.log.shift();
  }

  /** Was passiert in diesem Moment? */
  activity() {
    const running = [...this.open.values()];
    return running.find((a) => a.kind === 'wait') || running.at(-1) || this.now
      || { kind: 'think', text: 'Fängt gerade an', since: this.lastAt };
  }
}

export const sessionIdOf = (p) => path.basename(p, '.jsonl');
export { short };
