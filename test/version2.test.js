const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const activity = require('../src/activity'), notes = require('../src/notes'), claude = require('../src/connect');
const { limitAlert } = require('../src/rules');

const T = 1_800_000_000_000;
const run = (list, state = {}) => list.reduce(([s, alerts], [event, after, extra = {}]) => {
  const r = activity.apply(s, { event, session: 'a', folder: 'site', time: T + after * 1000, ...extra }, T + after * 1000 + 500);
  return [r.sessions, [...alerts, r.alert && r.alert.kind]];
}, [state, []]);
const view = (s, after, signs = {}) => activity.summary(s, signs, T + after * 1000)?.state;
const ask = { type: 'permission_prompt' }, idle = { type: 'idle_prompt' };

test('alerts: finished only after a long task', () => {
  assert.deepEqual(run([['UserPromptSubmit', 0], ['Stop', 5]])[1], [null, null]);
  assert.deepEqual(run([['UserPromptSubmit', 0], ['Stop', 40], ['Stop', 41]])[1], [null, 'done', null]);
  assert.deepEqual(run([['Stop', 40]])[1], [null]);
});
test('alerts: "needs you" comes once, and again for a new question', () => {
  assert.deepEqual(run([['UserPromptSubmit', 0], ['PreToolUse', 5], ['Notification', 11, ask], ['UserPromptSubmit', 20], ['Notification', 30, ask]])[1], [null, 'needs', null, null, 'needs']);
});
test('alerts: none for old events or bad data, and late events do not go back in time', () => {
  assert.equal(activity.apply({}, { event: 'Notification', session: 'a', time: T, type: 'permission_prompt' }, T + 120000).alert, null);
  for (const bad of [null, {}, { session: 'a' }, { session: 'a', time: 'x' }]) assert.deepEqual(activity.apply({}, bad, T), { sessions: {}, alert: null });
  assert.equal(view(run([['Stop', 50], ['UserPromptSubmit', 10]])[0], 60), 'done');
});
test('task: an answer from Claude after the question means you replied', () => {
  const [s] = run([['UserPromptSubmit', 0], ['Notification', 10, ask]]);
  assert.equal(view(s, 20), 'needs');
  assert.equal(view(s, 40, { a: T + 30000 }), 'working');
});
test('task: after an interrupt it does not say "working" forever', () => {
  const [s] = run([['UserPromptSubmit', 0]]);
  assert.equal(view(s, 60), 'working'); assert.equal(view(s, 16 * 60), 'quiet'); assert.equal(view(s, 16 * 60, { a: T + 10 * 60000 }), 'working');
  assert.equal(view(run([['Notification', 60, idle]], s)[0], 61), 'done');
});
test('task: the most important session is first', () => {
  let s = run([['UserPromptSubmit', 0]])[0];
  s = activity.apply(s, { event: 'Notification', type: 'permission_prompt', session: 'b', folder: 'app', time: T + 1000 }, T + 1000).sessions;
  const top = activity.summary(s, {}, T + 2000);
  assert.deepEqual([top.folder, top.state, top.others], ['app', 'needs', 1]);
  assert.equal(activity.summary({}, {}, T), null);
});
test('limit alert: one for each limit', () => {
  const at = (left, resetsAt, state = 'live') => ({ left, resetsAt, state });
  assert.equal(limitAlert(at(21, 5), null), null); assert.equal(limitAlert(at(20, 5), null), 5);
  assert.equal(limitAlert(at(3, 5), 5), null); assert.equal(limitAlert(at(3, 9), 5), 9); assert.equal(limitAlert(at(3, 9, 'reset'), 5), null);
});

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'notch two '));
test('notes: adds one line to the end and changes nothing else', () => {
  const d = temp(), f = path.join(d, 'Inbox.md'), day = new Date(2027, 0, 1, 9, 5);
  assert.equal(notes.add(d, '  first\n idea ', day), true);
  fs.appendFileSync(f, 'my own text');
  notes.add(d, 'අදහස 💡', day);
  assert.equal(fs.readFileSync(f, 'utf8'), '- 2027-01-01 09:05 first idea\nmy own text\n- 2027-01-01 09:05 අදහස 💡\n');
  assert.equal(notes.add(d, '   ', day), false);
  assert.throws(() => notes.add(path.join(d, 'gone'), 'x'));
});
test('notes: the open vault is first, and missing vaults are left out', () => {
  const d = temp(), f = path.join(d, 'obsidian.json');
  for (const n of ['old', 'open', 'new']) fs.mkdirSync(path.join(d, n));
  fs.writeFileSync(f, JSON.stringify({ vaults: { a: { path: path.join(d, 'old'), ts: 1 }, b: { path: path.join(d, 'new'), ts: 9 }, c: { path: path.join(d, 'open'), ts: 5, open: true }, d: { path: path.join(d, 'gone'), ts: 99 } } }));
  assert.deepEqual(notes.vaults(f).map((v) => path.basename(v)), ['open', 'new', 'old']);
  assert.deepEqual(notes.vaults(path.join(d, 'none')), []);
});

const put = (text) => { const d = temp(), s = path.join(d, '.claude', 'settings.json'); fs.mkdirSync(path.dirname(s)); fs.writeFileSync(s, text); return { s, app: path.join(d, 'app') }; };
const read = (p) => JSON.parse(fs.readFileSync(p));
test('hooks: your own hooks stay, and turning alerts off puts everything back', () => {
  const mine = { model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'check' }] }], SessionEnd: [] } };
  const { s, app } = put(JSON.stringify(mine));
  assert.equal(claude.alertStatus(s), 'off');
  claude.alertsOn(s, app); claude.alertsOn(s, app);
  assert.equal(claude.alertStatus(s), 'on');
  const now = read(s).hooks;
  assert.equal(now.Stop.length, 2); assert.equal(now.Stop[0].hooks[0].command, 'mine'); assert.equal(now.Stop[1].hooks[0].async, true);
  assert.equal(now.PreToolUse[1].matcher, 'AskUserQuestion');
  assert.deepEqual(read(s + '.before-notch'), mine);
  claude.alertsOff(s);
  assert.deepEqual(read(s), mine);
});
test('hooks: version 1 users keep the status line and the first copy', () => {
  const { s, app } = put('{"model":"x"}');
  claude.connect(s, app); claude.alertsOn(s, app);
  assert.deepEqual(read(s + '.before-notch'), { model: 'x' });
  assert.equal(claude.status(s), 'connected');
  claude.alertsOff(s); claude.disconnect(s);
  assert.deepEqual(read(s), { model: 'x' });
});
test('hooks: a file with an unknown form is not changed', () => {
  for (const text of ['{"hooks":[]}', '{"hooks":{"Stop":"x"}}', '{bad']) {
    const { s, app } = put(text);
    assert.equal(claude.alertsOn(s, app), 'unreadable'); assert.equal(fs.readFileSync(s, 'utf8'), text);
  }
});

const pwsh = ['/opt/pwsh/pwsh', 'powershell'].find((p) => { try { execFileSync(p, ['-NoProfile', '-Command', '1']); return true; } catch { return false; } });
test('alert script: saves only what the notch needs, and prints nothing', { skip: !pwsh }, () => {
  const { s, app } = put('{}'); claude.alertsOn(s, app);
  const go = (data) => execFileSync(pwsh, ['-NoProfile', '-File', path.join(app, claude.EVENTS)], { input: typeof data === 'string' ? data : JSON.stringify(data) }).toString();
  assert.equal(go({ session_id: 'ab-1', cwd: 'C:\\Users\\me\\my site\\', hook_event_name: 'UserPromptSubmit', prompt: 'secret words' }), '');
  assert.equal(go({ session_id: 'ab-1', cwd: '/home/me/app', hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'secret' }), '');
  assert.equal(go('nonsense'), '');
  const files = fs.readdirSync(path.join(app, 'events')).sort().map((n) => fs.readFileSync(path.join(app, 'events', n), 'utf8'));
  assert.equal(files.length, 2); assert.ok(!files.join().includes('secret'));
  const [one, two] = files.map((t) => JSON.parse(t));
  assert.deepEqual([one.folder, one.event, one.session], ['my site', 'UserPromptSubmit', 'ab-1']);
  assert.deepEqual([two.folder, two.type], ['app', 'permission_prompt']);
  assert.ok(Math.abs(one.time - Date.now()) < 60000);
});
