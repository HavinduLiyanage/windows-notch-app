const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { merge, view } = require('../src/usage');
const claude = require('../src/connect');
const { Hover, BatteryAlert, windowX, inside } = require('../src/rules');

const file = (saved_at, rate_limits) => ({ saved_at, rate_limits });
const five = (used_percentage, resets_at) => ({ used_percentage, resets_at });

test('usage: percentage left, and a missing limit keeps its last value', () => {
  let k = merge({}, file(100, { five_hour: five(38, 1000), seven_day: five(19.4, 9000) }));
  assert.deepEqual(view(k, 500).session, { state: 'live', left: 62, resetsAt: 1000 });
  assert.equal(view(k, 500).week.left, 81);
  k = merge(k, file(200, { seven_day: five(25, 9000) }));
  assert.equal(view(k, 500).session.left, 62);
  assert.equal(view(k, 500).week.left, 75);
});
test('usage: after the reset time it does not show the old number', () => {
  const k = merge({}, file(100, { five_hour: five(90, 1000) }));
  assert.equal(view(k, 1000).session.state, 'reset');
  assert.equal(view(k, 1000).week.state, 'none');
});
test('usage: bad or older data is ignored', () => {
  const k = merge({}, file(100, { five_hour: five(10, 1000) }));
  for (const bad of [null, {}, file(0, { five_hour: five(1, 1) }), file(50, { five_hour: five(99, 1000) }), file(200, { five_hour: five(null, 1000) }), file(200, { five_hour: five('x', 1000) })])
    assert.deepEqual(merge(k, bad), k);
  assert.equal(view(merge({}, file(1, { five_hour: five(140, 1000) })), 1).session.left, 0);
});

const place = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'notch test ')); return { d, s: path.join(d, '.claude', 'settings.json'), app: path.join(d, 'App Data') }; };
const put = (p, text) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
test('connect: keeps other settings, makes a copy, and disconnect puts it back', () => {
  const { s, app } = place(), before = { model: 'opus', hooks: { Stop: [] } };
  put(s, JSON.stringify(before));
  assert.equal(claude.connect(s, app), 'connected');
  const now = JSON.parse(fs.readFileSync(s));
  assert.deepEqual(now.hooks, before.hooks);
  assert.match(now.statusLine.command, /notch-usage\.ps1"$/);
  assert.ok(!now.statusLine.command.includes('\\'));
  assert.deepEqual(JSON.parse(fs.readFileSync(s + '.before-notch')), before);
  assert.equal(claude.connect(s, app), 'connected');
  assert.deepEqual(JSON.parse(fs.readFileSync(s + '.before-notch')), before);
  assert.equal(claude.disconnect(s), 'free');
  assert.deepEqual(JSON.parse(fs.readFileSync(s)), before);
});
test('connect: works with no settings file', () => { const { s, app } = place(); assert.equal(claude.connect(s, app), 'connected'); });
test('connect: never changes another status line or a broken file', () => {
  for (const [text, want] of [['{"statusLine":{"type":"command","command":"mine.sh"}}', 'taken'], ['{broken', 'unreadable'], ['[]', 'unreadable']]) {
    const { s, app } = place(); put(s, text);
    assert.equal(claude.connect(s, app), want); assert.equal(claude.disconnect(s), want);
    assert.equal(fs.readFileSync(s, 'utf8'), text);
  }
});

const pwsh = ['/opt/pwsh/pwsh', 'powershell'].find((p) => { try { execFileSync(p, ['-NoProfile', '-Command', '1']); return true; } catch { return false; } });
test('status line script: saves only the limits, and ignores repeats', { skip: !pwsh }, () => {
  const { s, app } = place(); claude.connect(s, app);
  const run = (data) => execFileSync(pwsh, ['-NoProfile', '-File', path.join(app, claude.SCRIPT)], { input: typeof data === 'string' ? data : JSON.stringify(data, null, 1) }).toString().trim();
  const out = path.join(app, 'usage.json');
  const session = (id, api, used) => ({ session_id: id, cwd: 'C:\\Users\\සඳ\\x', cost: { total_api_duration_ms: api }, rate_limits: { five_hour: five(used, 4102444800), seven_day: five(19, 4102444800) } });
  assert.equal(run({ session_id: 'a' }), ''); assert.ok(!fs.existsSync(out));
  assert.equal(run('not json'), '');
  assert.equal(run(session('a', 10, 38.4)), '5-hour limit: 62% left, week: 81% left');
  const saved = JSON.parse(fs.readFileSync(out));
  assert.deepEqual(Object.keys(saved).sort(), ['rate_limits', 'saved_at']);
  assert.equal(view(merge({}, saved), Date.now() / 1000).session.left, 62);
  run(session('b', 5, 50)); run(session('a', 10, 38.4));
  assert.equal(JSON.parse(fs.readFileSync(out)).rate_limits.five_hour.used_percentage, 50);
});

test('hover: a quick pass does not open it, a rest does', () => {
  const h = new Hover();
  assert.equal(h.next(false, true, 0), false); assert.equal(h.next(false, false, 60), false);
  assert.equal(h.next(false, true, 120), false); assert.equal(h.next(false, true, 260), true);
  assert.equal(h.next(true, false, 300), true); assert.equal(h.next(true, true, 400), true);
  assert.equal(h.next(true, false, 500), true); assert.equal(h.next(true, false, 780), false);
});
test('battery: one alert for each step, again after charging', () => {
  const b = new BatteryAlert(), at = (level, charging = false) => b.next({ level, charging });
  assert.deepEqual([at(50), at(20), at(19), at(10), at(5), at(6, true), at(18)], [false, true, false, true, false, false, true]);
});
test('position: always on the screen', () => {
  const area = { x: 0, y: 0, width: 1280, height: 720 };
  for (const p of ['left', 'centre', 'right', 'bad']) { const x = windowX(area, 680, p); assert.ok(x >= 0 && x + 680 <= 1280); }
  assert.equal(windowX(area, 680, 'centre'), 300);
  assert.ok(inside({ x: 5, y: 0 }, { x: 0, y: 0, width: 10, height: 5 }));
});
