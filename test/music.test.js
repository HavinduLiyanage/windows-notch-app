const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Music, Look } = require('../src/music'), plan = require('../src/plan');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'notch music '));
const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); return ok(); };

test('Spotify: shows the song, and play, next and stop work', async (t) => {
  const seen = [], m = new Music({ dir: folder, onChange: (s) => seen.push(s) });
  m.command = () => [process.execPath, [path.join(__dirname, 'fake', 'spotify.js')]];
  t.after(() => m.stop()); // also after a failed check
  m.start();
  assert.ok(await until(() => m.song)); assert.equal(m.song.title, 'Morning light'); assert.equal(m.song.playing, true);
  m.press('toggle'); assert.equal(m.song.playing, false, 'the button changes at once');
  m.press('next'); assert.ok(await until(() => m.song.artist.startsWith('Paper')));
  m.press('format c:'); assert.ok(m.song, 'an unknown word does nothing');
  m.stop(); assert.equal(m.song, null); assert.equal(seen.at(-1), null);
});
test('Spotify: bad lines, no song and a broken picture are not a problem', () => {
  const m = new Music({ dir: folder, onChange: () => {}, picture: () => { throw new Error('x'); } });
  for (const line of ['', 'x', '{"open":false}', '{"open":true,"title":""}']) { m.read(line); assert.equal(m.song, null); }
  m.read(JSON.stringify({ open: true, title: ' a  b ', artist: null, playing: 1, cover: 'AAAA' }));
  assert.deepEqual(m.song, { title: 'a b', artist: '', playing: true, cover: '' });
});
test('Spotify: the small notch shows each new song one time', () => {
  const look = new Look(), song = (title, playing = true, artist = 'x') => look.next({ title, playing, artist });
  assert.equal(look.next(null), false); assert.equal(song('A', false), false, 'not before it plays');
  assert.equal(song('A'), true); assert.equal(song('A', true, 'late artist'), false); assert.equal(song('A', false), false); assert.equal(song('A'), false, 'not after a pause');
  assert.equal(look.next(null), false); assert.equal(song('A'), false); assert.equal(song('B'), true); assert.equal(song('A'), true);
});
test('Claude: your request and what Claude does now, from the session file', () => {
  const home = path.join(folder, 'projects'), file = path.join(home, 'p', 's.jsonl'); fs.mkdirSync(path.dirname(file), { recursive: true });
  const add = (...list) => fs.appendFileSync(file, list.map((x) => JSON.stringify(x) + '\n').join(''));
  const you = (content, more) => ({ type: 'user', message: { role: 'user', content }, ...more }), does = (name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  add(you('Fix the menu of the website'), does('Edit', { file_path: '/x/menu.js' }), you([{ type: 'tool_result', content: 'ok' }]), you('<command-name>/model</command-name>'), you('a note', { isMeta: true }));
  let now = plan.look(file, home); assert.equal(now.request, 'Fix the menu of the website'); assert.equal(now.doing, 'Editing menu.js');
  fs.appendFileSync(file, '{"type":"assistant","message":{"content":[{"type":"tool_'); // half a line
  assert.equal(plan.look(file, home).doing, 'Editing menu.js');
  fs.appendFileSync(file, 'use","name":"Read","input":{"file_path":"/x/style.css"}}]}}\n');
  assert.equal(plan.look(file, home).doing, 'Reading style.css');
  add(you([{ type: 'text', text: '<system-reminder>x</system-reminder>Now write the tests' }]));
  now = plan.look(file, home); assert.equal(now.request, 'Now write the tests'); assert.equal(now.doing, null, 'new work has no action yet');
  assert.deepEqual(plan.look(path.join(folder, 'other.jsonl'), home), { request: null, doing: null });
});
