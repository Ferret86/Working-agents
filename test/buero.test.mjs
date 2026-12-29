import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Transcript, describeTool, cleanPrompt } from '../src/transcript.mjs';
import { Collector } from '../src/collector.mjs';
import { createServer } from '../src/server.mjs';

const stamp = () => new Date().toISOString();
const row = (o) => JSON.stringify({ timestamp: stamp(), ...o }) + '\n';
const prompt = (text) => row({ type: 'user', message: { content: text } });
const tool = (id, name, input) => row({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id) => row({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id }] } });
const answer = (text) => row({ type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'text', text }] } });

function office(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'buero-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const project = path.join(home, 'projects', '-code-shop');
  fs.mkdirSync(path.join(project, 's1', 'subagents'), { recursive: true });
  fs.mkdirSync(path.join(home, 'sessions'));
  const register = (o) => fs.writeFileSync(path.join(home, 'sessions', '1.json'), JSON.stringify({ pid: 1, sessionId: 's1', cwd: '/code/shop', ...o }));
  return { home, main: path.join(project, 's1.jsonl'), subs: path.join(project, 's1', 'subagents'), register };
}

test('Werkzeuge werden zu Tätigkeiten', () => {
  assert.deepEqual(describeTool('Edit', { file_path: 'C:\\a\\b.ts' }), { kind: 'code', text: 'Bearbeitet b.ts' });
  assert.equal(describeTool('mcp__github__list_issues').text, 'github: list issues');
  assert.equal(describeTool('Bash', null).kind, 'shell');
});

test('Eingefügte Blöcke gehören nicht zum Auftrag', () => {
  assert.equal(cleanPrompt('<system-reminder>geheim</system-reminder>\nBau den Warenkorb'), 'Bau den Warenkorb');
});

test('Protokoll wird stückweise gelesen, auch mitten in Zeile und Umlaut', (t) => {
  const { main } = office(t);
  const line = Buffer.from(tool('a', 'Read', { file_path: '/x/Büro.md' }));
  const cut = line.indexOf(0xc3) + 1;
  fs.writeFileSync(main, prompt('Lies das'));
  const tr = new Transcript(main);
  tr.poll();
  assert.equal(tr.activity().kind, 'think');
  fs.appendFileSync(main, line.subarray(0, cut)); tr.poll();
  assert.equal(tr.activity().kind, 'think');
  fs.appendFileSync(main, line.subarray(cut)); tr.poll();
  assert.equal(tr.activity().text, 'Liest Büro.md');
  fs.appendFileSync(main, result('a')); tr.poll();
  assert.equal(tr.activity().kind, 'think');
  fs.appendFileSync(main, answer('Fertig')); tr.poll();
  assert.equal(tr.finished, true);
});

test('Raum mit Sitzung und Helfer', (t) => {
  const o = office(t);
  o.register({ status: 'busy', name: 'Warenkorb' });
  fs.writeFileSync(o.main, prompt('Bau den Warenkorb') + tool('a', 'Agent', { description: 'Tests' }));
  fs.writeFileSync(path.join(o.subs, 'agent-x.jsonl'), prompt('Schreib Tests') + tool('b', 'Write', { file_path: '/t/cart.test.js' }));
  fs.writeFileSync(path.join(o.subs, 'agent-x.meta.json'), JSON.stringify({ agentType: 'Explore', description: 'Tests schreiben' }));
  const c = new Collector({ home: o.home, alive: () => true });
  const [room] = c.snapshot().rooms;
  assert.equal(room.name, 'shop');
  const [main, sub] = room.agents;
  assert.equal(main.status, 'working');
  assert.equal(main.activity.kind, 'delegate');
  assert.equal(sub.parent, 's1');
  assert.equal(sub.activity.text, 'Schreibt cart.test.js');

  fs.writeFileSync(path.join(o.subs, 'agent-x.meta.json'), JSON.stringify({ description: 'Tests schreiben', finished: true }));
  assert.equal(c.snapshot().rooms[0].agents[1].status, 'done');
  assert.equal(c.snapshot(Date.now() + 60_000).rooms[0].agents.length, 1);
});

test('Wartende, pausierende und beendete Sitzungen', (t) => {
  const o = office(t);
  fs.writeFileSync(o.main, prompt('Los') + tool('a', 'Bash', { description: 'Installiert Pakete' }));
  let alive = true;
  const c = new Collector({ home: o.home, alive: () => alive });
  o.register({ status: 'waiting' });
  assert.equal(c.snapshot().rooms[0].agents[0].status, 'waiting');
  o.register({ status: 'idle' });
  assert.equal(c.snapshot().rooms[0].agents[0].status, 'idle');
  alive = false;
  assert.deepEqual(c.snapshot().rooms, []);
});

const get = (port, p, headers) => new Promise((ok, bad) => {
  http.get({ port, path: p, headers, host: '127.0.0.1' }, (r) => { r.resume(); ok(r); r.on('error', () => {}); }).on('error', bad);
});

test('Server antwortet nur lokal und verbietet der Seite fremde Verbindungen', async (t) => {
  const s = createServer({ collector: { snapshot: () => ({ at: 0, rooms: [] }) } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.closeAllConnections(); s.close(); });
  const { port } = s.address();
  const page = await get(port, '/');
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'none'.*connect-src 'self'/);
  assert.equal((await get(port, '/', { host: 'boese.example' })).statusCode, 403);
  assert.equal((await get(port, '/../package.json')).statusCode, 404);
});

test('Quelltext enthält keine fremden Adressen', () => {
  for (const dir of ['src', 'public']) {
    const root = new URL(`../${dir}/`, import.meta.url);
    for (const f of fs.readdirSync(root)) {
      const foreign = (fs.readFileSync(new URL(f, root), 'utf8').match(/(https?|wss?):\/\/[^\s'"`]+/g) || []).filter((u) => !/^http:\/\/(localhost|x$)/.test(u));
      assert.deepEqual(foreign, [], f);
    }
  }
});
