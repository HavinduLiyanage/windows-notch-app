const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const calendar = require('../src/calendar'), plan = require('../src/plan'), activity = require('../src/activity'), claude = require('../src/connect'), { args } = require('../src/ask');
const { Work } = require('../src/work');
const pwsh = ['pwsh', 'powershell'].find((p) => spawnSync(p, ['-NoProfile', '-Command', 'exit 0']).status === 0);
const MIN = 60000, T = new Date(2027, 0, 4, 9, 0).getTime();
const ics = (body) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}END:VCALENDAR\r\n`;

test('calendar: an event with steps is a task', () => {
  const p = calendar.planOf('Goal: Send it by 16:00<br><ul><li>Collect facts (20 min): Find the prices &amp; the email</li><li>Outline 15 min</li></ul>- [ ] Send - 10 mins - Attach the PDF');
  assert.deepEqual(p, { goal: 'Send it by 16:00', steps: [{ name: 'Collect facts', min: 20, how: 'Find the prices & the email' }, { name: 'Outline', min: 15, how: '' }, { name: 'Send', min: 10, how: 'Attach the PDF' }] });
  assert.equal(calendar.planOf('Join https://teams.microsoft.com/x\n- Bring the laptop\n- Agenda'), null);
  assert.equal(calendar.planOf('Steps:\n1. Read: the file\n2. Write').steps.length, 2);
  assert.equal(calendar.planOf(''), null);
  assert.equal(calendar.planOf('- a 1 min\n'.repeat(50)).steps.length, 12);
});

test('calendar: all events come, with all-day and free ones marked', () => {
  const list = calendar.events(ics(
    'BEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Holiday\r\nDTSTART;VALUE=DATE:20270104\r\nDTEND;VALUE=DATE:20270105\r\nEND:VEVENT\r\n' +
    'BEGIN:VEVENT\r\nUID:b\r\nSUMMARY:Gym\r\nTRANSP:TRANSPARENT\r\nDTSTART:20270104T180000\r\nDTEND:20270104T190000\r\nEND:VEVENT\r\n' +
    'BEGIN:VEVENT\r\nUID:c\r\nSUMMARY:Proposal\r\nDESCRIPTION:- Outline (15 min)\\n- Send (5 min)\r\nDTSTART:20270104T140000\r\nDTEND:20270104T150000\r\nRRULE:FREQ=DAILY;COUNT=2\r\nEND:VEVENT\r\n'), { from: T - 10 * 3600000, to: T + 3 * 86400000 });
  assert.deepEqual(list.map((e) => [e.title, e.allDay, e.free, e.plan?.steps.length || 0]), [['Holiday', true, false, 0], ['Proposal', false, false, 2], ['Gym', false, true, 0], ['Proposal', false, false, 2]]);
  assert.notEqual(list[1].id, list[3].id);
  assert.equal(calendar.busy(list).length, 2);
});

const job = { id: 'x', title: 'Proposal', start: T, allDay: false, plan: { goal: 'Send it', steps: [{ name: 'A', min: 20, how: '' }, { name: 'B', min: 10, how: '' }, { name: 'C', min: 5, how: '' }] } };
const other = { id: 'y', title: 'Website', start: T + 3600000, allDay: false, plan: { goal: '', steps: [{ name: 'D', min: 10, how: '' }] } };
const ready = (saved) => { const w = new Work(saved); w.setEvents([other, job, { id: 'z', title: 'Meeting', start: T, plan: null }]); return w; };

test('work: steps, time, undo, and the next step that starts by itself', () => {
  const w = ready();
  assert.equal(w.next(T).id, 'x');
  assert.ok(w.start('x', T));
  assert.equal(w.spent(T + 5 * MIN), 5 * MIN);
  w.pause(T + 5 * MIN); assert.equal(w.spent(T + 50 * MIN), 5 * MIN); w.pause(T + 50 * MIN);
  assert.equal(w.done(T + 55 * MIN), 'step');
  assert.equal(w.done(T + 55 * MIN), null, 'a second click changes nothing');
  assert.ok(w.undo(T + 55 * MIN)); assert.equal(w.spent(T + 55 * MIN), 10 * MIN);
  w.done(T + 55 * MIN);
  assert.equal(w.tick(T + 55 * MIN + 7000), null);
  assert.equal(w.tick(T + 55 * MIN + 9000), 'step');
  assert.equal(w.spent(T + 55 * MIN + 9000), 1000);
  w.done(T + 60 * MIN); w.settle(T + 61 * MIN);
  assert.equal(w.done(T + 62 * MIN), 'task');
  const v = w.view(T + 62 * MIN);
  assert.deepEqual([v.mode, v.done, v.total, v.next], ['idle', 1, 2, 'y']);
  assert.ok(w.undo(T + 62 * MIN)); assert.equal(w.view(T + 62 * MIN).done, 0);
});

test('work: each task keeps its place, and a break keeps the time', () => {
  const w = ready();
  w.start('x', T); w.done(T + MIN); w.start('y', T + 2 * MIN); w.start('x', T + 4 * MIN);
  assert.equal(w.view(T + 4 * MIN).task.at, 1);
  w.rest(5, T + 5 * MIN);
  assert.equal(w.tick(T + 6 * MIN), null); assert.equal(w.tick(T + 10 * MIN), 'break'); assert.equal(w.tick(T + 11 * MIN), null, 'it tells you once');
  w.resume(T + 12 * MIN); assert.equal(w.spent(T + 13 * MIN), 2 * MIN);
  const again = ready(JSON.parse(JSON.stringify(w.data())));
  assert.equal(again.spent(T + 13 * MIN), 2 * MIN);
  again.sleep(T + 13 * MIN); assert.equal(again.mode, 'paused'); assert.equal(again.spent(T + 500 * MIN), 2 * MIN);
});

test('work: a task of your own, the end of the day, and the week', () => {
  const w = ready(), mine = w.add({ title: '  Call   the bank ', start: T + MIN, min: '25' }, T);
  assert.equal(mine.title, 'Call the bank'); assert.equal(w.today(T).length, 3);
  assert.equal(w.add({ title: '', start: T, min: 5 }, T), null); assert.equal(w.add({ title: 'a', start: T, min: 0 }, T), null);
  w.start(mine.id, T); w.done(T + 20 * MIN); w.closeDay(T + 21 * MIN);
  assert.match(w.week(T + 21 * MIN), /0 h 20 min of focused work\n- Done: Call the bank\n- Still open: Proposal\n- Still open: Website/);
  w.remove(mine.id); assert.equal(w.today(T).length, 2);
});

test('work: bad saved data, and an event that goes away, do no harm', () => {
  for (const bad of [null, 5, { mode: 'run' }, { mode: 'hello', task: {} }]) assert.equal(new Work(bad).mode, 'idle');
  const w = ready(); w.start('x', T); w.setEvents([]);
  assert.equal(w.view(T + MIN).task.title, 'Proposal'); assert.equal(w.done(T + MIN), 'step');
});

const P = (time, more) => ({ event: 'Plan', session: 's', time, ...more });
test('plan: the steps of Claude Code', () => {
  let s = {};
  const go = (e) => { s = activity.apply(s, e, 1000000).sessions; };
  go(P(1000, { prompt: 'Make the login work on a phone', path: '/x/a.jsonl' }));
  go({ event: 'UserPromptSubmit', session: 's', time: 1001, folder: 'site' });
  go(P(1100, { tool: 'TaskCreate', input: { subject: 'Read the code' }, response: { task: { id: '1', subject: 'Read the code' } } }));
  go(P(1101, { tool: 'TaskCreate', input: { subject: 'Fix the form', activeForm: 'Fixing the form' }, response: 'Task #2 created successfully: Fix the form' }));
  go(P(1102, { tool: 'TaskUpdate', input: { taskId: '1', status: 'completed' } }));
  go(P(1103, { tool: 'TaskUpdate', input: { task_id: '2', status: 'in_progress' } }));
  go(P(1104, { prompt: 'yes, go on' }));
  const [j] = activity.jobs(s, {}, 2000);
  assert.deepEqual([j.state, j.folder, j.goal, j.steps.map((x) => x.state), plan.current(j.steps)], ['working', 'site', 'Make the login work on a phone', ['completed', 'in_progress'], 1]);
  go(P(1105, { tool: 'TaskUpdate', input: { taskId: '2', status: 'completed' } }));
  assert.equal(plan.current(activity.jobs(s, {}, 2000)[0].steps), -1);
  go(P(1106, { prompt: 'Now the price page' }));
  assert.deepEqual([s.s.plan.goal, s.s.plan.steps], ['Now the price page', []]);
  go(P(1107, { tool: 'TodoWrite', input: { todos: [{ content: 'One', status: 'in_progress', activeForm: 'Doing one' }, { content: 'Two', status: 'pending' }] } }));
  assert.equal(s.s.plan.steps.length, 2);
});

test('plan: what Claude does now', () => {
  const line = (content, more) => JSON.stringify({ type: 'assistant', message: { content }, ...more }), tool = (name, input) => ({ type: 'tool_use', name, input });
  assert.equal(plan.lastAction([line([tool('Edit', { file_path: 'C:\\x\\login.css' })]), '{"type":"user"}', '{broken "assistant"'].join('\n')), 'Editing login.css');
  assert.equal(plan.lastAction([line([tool('Bash', { command: 'npm test', description: 'Run the tests' })]), line([tool('TaskUpdate', {})]), line([tool('Read', { file_path: 'a' })], { isSidechain: true })].join('\n')), 'Run the tests');
  assert.equal(plan.lastAction(''), null);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-')), file = path.join(home, 'a.jsonl');
  fs.writeFileSync(file, line([tool('WebSearch', {})]) + '\n');
  assert.equal(plan.doing(file, home), 'Searching the web');
  assert.equal(plan.doing(file, path.join(home, 'other')), null, 'only files of Claude Code are read');
  assert.equal(plan.doing(path.join(home, 'none.jsonl'), home), null);
});

const place = (settings) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-')), s = path.join(dir, 'settings.json'), app = path.join(dir, 'app'); if (settings) fs.writeFileSync(s, JSON.stringify(settings)); return { s, app, read: () => JSON.parse(fs.readFileSync(s, 'utf8')) }; };
test('plan: turning it on and off leaves your settings as they were', () => {
  for (const before of [{ model: 'opus' }, { env: { A: '1' }, hooks: { PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'mine' }] }] } }, { env: { [claude.PLAN_SETTING]: '1' } }, { env: { [claude.PLAN_SETTING]: '0' } }]) {
    const p = place(before);
    claude.alertsOn(p.s, p.app); claude.planOn(p.s, p.app); claude.planOn(p.s, p.app);
    assert.equal(claude.planStatus(p.s), 'on'); assert.equal(claude.alertStatus(p.s), 'on');
    assert.equal(p.read().hooks.UserPromptSubmit.length, 2);
    assert.equal(p.read().env[claude.PLAN_SETTING], before.env?.[claude.PLAN_SETTING] ?? '1');
    claude.planOff(p.s, p.app); assert.equal(claude.planStatus(p.s), 'off'); assert.equal(claude.alertStatus(p.s), 'on');
    claude.alertsOff(p.s); assert.deepEqual(p.read(), before);
    assert.deepEqual(JSON.parse(fs.readFileSync(p.s + '.before-notch', 'utf8')), before);
  }
});

test('plan script: saves the steps, and not the work of helpers', { skip: !pwsh }, () => {
  const p = place({}); claude.planOn(p.s, p.app);
  const run = (data, env) => spawnSync(pwsh, ['-NoProfile', '-File', path.join(p.app, claude.PLAN)], { input: JSON.stringify(data), encoding: 'utf8', env: { ...process.env, ...env } });
  const events = () => { const dir = path.join(p.app, 'events'); return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, ''))) : []; };
  assert.equal(run({ session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'TaskCreate', agent_id: 'h', tool_input: { subject: 'x' } }).stdout, '');
  run({ session_id: 's1', prompt: 'a' }, { NOTCH_ASK: '1' });
  assert.equal(events().length, 0);
  assert.equal(run({ session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'TaskCreate', transcript_path: 'C:\\a.jsonl', tool_input: { subject: 'Read' }, tool_response: { task: { id: '4', subject: 'Read' } } }).stdout, '');
  run({ session_id: 's1', prompt: 'b'.repeat(900) });
  const [a, b] = events().sort((x, y) => x.time - y.time);
  assert.equal(plan.apply(null, a).steps[0].id, '4'); assert.equal(a.path, 'C:\\a.jsonl'); assert.equal(b.prompt.length, 300);
});

test('ask: help for a step gets no tools at all', () => {
  const list = args(null, { web: false, style: 'x' });
  assert.equal(list[list.indexOf('--tools') + 1], ''); assert.ok(!list.includes('--allowedTools'));
});
