const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const limits = require('../src/limits'), usage = require('../src/usage'), activity = require('../src/activity'), plan = require('../src/plan');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'notch limits ')), win = process.platform === 'win32';

test('the answer of Claude Code becomes the numbers of the ring', () => {
  const now = 1800000000, iso = (s) => new Date(s * 1000).toISOString();
  const n = limits.convert({ rate_limits: { five_hour: { utilization: 38, utilization_precise: 38.4, resets_at: iso(now + 3600) }, seven_day: { utilization: 20, resets_at: iso(now + 90000) } } }, now);
  const view = usage.view(usage.merge({}, n), now);
  assert.equal(view.session.left, 62); assert.equal(view.week.left, 80); assert.equal(view.savedAt, now);
  // A limit that has not started yet has no reset time. One limit can be missing.
  const fresh = limits.convert({ rate_limits: { five_hour: { utilization: 0, resets_at: null }, seven_day: null } }, now);
  assert.equal(usage.view(usage.merge({}, fresh), now).session.state, 'reset');
  for (const bad of [null, 'x', {}, { rate_limits: null }, { rate_limits: { five_hour: { utilization: null, resets_at: iso(now) } } }, { rate_limits: { five_hour: { utilization: 12, resets_at: 'x' } } }]) assert.equal(limits.convert(bad, now), null);
});
test('asks every 5 minutes, sooner when you open the notch, and waits longer after a problem', () => {
  const t = new limits.Timing(), min = 60000;
  assert.ok(t.due(0)); t.start(0); assert.ok(!t.due(10 * min)); t.stop(true);
  assert.ok(!t.due(4 * min)); assert.ok(t.due(5 * min)); assert.ok(!t.due(0.5 * min, true)); assert.ok(t.due(min, true));
  for (let i = 0; i < 9; i++) { t.start(0); t.stop(false); }
  assert.ok(!t.due(29 * min)); assert.ok(t.due(30 * min)); assert.ok(!t.due(5 * min, true));
});
test('reads the numbers through Claude Code, and its own hooks stay off', async () => {
  const fake = path.join(__dirname, 'fake', 'claude.js'), bin = path.join(folder, win ? 'claude.cmd' : 'claude');
  fs.writeFileSync(bin, win ? `@"${process.execPath}" "${fake}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`); fs.chmodSync(bin, 0o755);
  process.env.NOTCH_OUT = folder; fs.writeFileSync(path.join(folder, 'used.txt'), '38');
  const r = await limits.read(path.join(folder, 'work'), { bin });
  assert.equal(r.state, 'ok'); assert.equal(r.numbers.rate_limits.five_hour.used_percentage, 38);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, 'work', 'no-hooks.json'), 'utf8')), { disableAllHooks: true });
  assert.equal((await limits.read(folder, { bin: path.join(folder, 'nothing') })).state, 'failed');
});
test('in the Claude app, the session file shows that you answered', () => {
  const home = path.join(folder, 'projects'), file = path.join(home, 'p', 's.jsonl'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{}');
  assert.ok(plan.changed(file, home) > 0); assert.equal(plan.changed(path.join(folder, 'used.txt'), home), 0); assert.equal(plan.changed('', home), 0);
  const now = Date.now();
  let s = activity.apply({}, { session: 'a', time: now - 60000, event: 'UserPromptSubmit', folder: 'web', path: file }, now).sessions;
  s = activity.apply(s, { session: 'a', time: now - 30000, event: 'Notification', type: 'permission_prompt' }, now).sessions;
  assert.equal(s.a.path, file);
  assert.equal(activity.jobs(s, {}, now)[0].state, 'needs');
  assert.equal(activity.jobs(s, { a: now - 1000 }, now)[0].state, 'working');
});
