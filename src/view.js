'use strict';
const $ = (id) => document.getElementById(id);
const two = (n) => String(n).padStart(2, '0');
let state = null;

function clockText(date) {
  const h = date.getHours();
  return (state?.clock24 ?? true) ? `${two(h)}:${two(date.getMinutes())}` : `${h % 12 || 12}:${two(date.getMinutes())}`;
}
function fill(id, r, left) {
  const round = 2 * Math.PI * r;
  $(id).style.strokeDasharray = `${round * left / 100} ${round}`;
  $(id).style.visibility = left > 0 ? 'visible' : 'hidden';
}
function span(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60)), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (days) return `${days} d ${hours % 24} h`;
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}
function when(seconds, now) {
  const date = new Date(seconds * 1000);
  const day = date.toDateString() === now.toDateString() ? '' : date.toLocaleDateString('en-GB', { weekday: 'long' }) + ', ';
  return day + clockText(date);
}
function ago(seconds) {
  if (seconds < 90) return 'just now';
  return span(seconds - 59) + ' ago';
}

function tick() {
  const now = new Date();
  $('restTime').textContent = $('time').textContent = clockText(now);
  $('seconds').textContent = two(now.getSeconds());
  $('date').textContent = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' });
}

function limit(win, name, suffix, now) {
  if (win.state === 'live') {
    $(name + 'Text').textContent = `${win.left}% left ${suffix}`;
    $(name + 'Reset').textContent = `Resets in ${span(win.resetsAt - now / 1000)}, ${name === 'week' ? '' : 'at '}${when(win.resetsAt, now)}`;
  } else {
    $(name + 'Text').textContent = win.state === 'reset' ? `New limit ${suffix}` : `No number ${suffix}`;
    $(name + 'Reset').textContent = win.state === 'reset' ? `Reset ${name === 'week' ? '' : 'at '}${when(win.resetsAt, now)}` : 'Comes with the next message';
  }
}

function draw() {
  if (!state) return;
  const now = new Date(), { session, week, savedAt } = state.usage, open = state.mode === 'open';
  $('shell').dataset.mode = state.mode;
  $('shell').classList.toggle('low', session.state === 'live' && session.left <= 20);
  const has = session.state !== 'none' || week.state !== 'none';
  const show = has && !state.message;
  $('limits').hidden = !show;
  $('setup').hidden = show;

  fill('mini', 7, session.state === 'live' ? session.left : 0);
  $('miniText').textContent = session.state === 'live' ? session.left + '%' : session.state === 'reset' ? 'New' :
    now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
  fill('outer', 52, open && session.state === 'live' ? session.left : 0);
  fill('inner', 36, open && week.state === 'live' ? week.left : 0);
  $('ringText').textContent = session.state === 'live' ? session.left + '%' : session.state === 'reset' ? 'New' : '-';
  limit(session, 'session', 'now', now);
  limit(week, 'week', 'this week', now);

  const connected = state.connection === 'connected';
  $('setupTitle').textContent = state.message ? 'Claude usage' : connected ? 'Waiting for the first numbers' : 'See your Claude limits here';
  $('setupText').textContent = state.message || (connected ? 'Open Claude Code in a terminal and send a message.' : 'This adds a status line and alerts to Claude Code. Notch makes a copy of your settings first.');
  $('connect').hidden = connected || Boolean(state.message);
  $('foot').textContent = show && savedAt ? `Claude numbers updated ${ago(now / 1000 - savedAt)}` : '';

  const u = state.update, ready = u?.state === 'ready';
  $('hint').hidden = ready;
  $('updateNow').hidden = !ready;
  if (ready) $('updateNow').textContent = `Restart to update to ${u.version}`;
  const words = { checking: 'Looking for updates', newest: `You have the newest version, ${state.version}`, loading: `Downloading version ${u?.version}`, failed: 'Could not check for updates' };
  if (u?.asked && words[u.state]) $('foot').textContent = words[u.state];

  const b = state.battery;
  $('battery').hidden = !b;
  if (b) {
    $('batteryText').textContent = b.level + '%';
    $('charge').setAttribute('width', Math.max(1.5, 18 * b.level / 100));
    $('battery').classList.toggle('low', b.level <= 20 && !b.charging);
    $('battery').classList.toggle('charging', b.charging);
  }
  drawMeeting(now);
  drawTask(now);
  drawAlert(now);
  tick();
}

function drawMeeting(now) {
  const { meeting, calendars } = state, all = Object.values(calendars), connected = all.some((c) => c.connected);
  $('meeting').hidden = !connected;
  $('calendars').hidden = connected;
  if (!connected) return;
  const problem = Object.entries(calendars).filter(([, c]) => c.connected && c.problem).map(([id]) => id[0].toUpperCase() + id.slice(1));
  const loading = all.some((c) => c.connected && !c.readAt && !c.problem);
  $('meetingTitle').textContent = meeting ? meeting.title : loading ? 'Reading your calendars' : 'No more meetings this week';
  const left = meeting && Math.ceil((meeting.start - now) / 60000);
  const text = !meeting ? '' : left <= 0 ? `Now, until ${when(meeting.end / 1000, now)}` : left < 60 ? `In ${left} min, at ${when(meeting.start / 1000, now)}` : `${new Date(meeting.start).toDateString() === now.toDateString() ? 'Today, ' : ''}${when(meeting.start / 1000, now)}`;
  const other = Object.entries(calendars).filter(([, c]) => !c.connected).map(([id]) => id[0].toUpperCase() + id.slice(1));
  $('addCalendar').hidden = !other.length;
  $('addCalendar').textContent = `Add ${other.join(' and ')}`;
  $('meetingText').textContent = problem.length ? `${text ? text + '. ' : ''}${problem.join(' and ')} not updated` : text;
  $('join').hidden = !meeting?.join || left > 15;
  if (!$('join').hidden) $('addCalendar').hidden = true;
}

function drawTask(now) {
  const { task, alerts, dot } = state;
  $('dot').hidden = !dot;
  $('dot').className = dot || '';
  $('task').hidden = alerts !== 'on';
  $('alertsOn').hidden = alerts === 'on';
  $('taskDot').className = task?.state || 'quiet';
  $('taskTitle').textContent = task ? task.folder : 'Claude Code';
  const time = task && when(task.at / 1000, now);
  const more = task?.others ? `, ${task.others} more active` : '';
  $('taskText').textContent = !task ? 'No task yet' :
    { needs: 'Needs you', working: `Working since ${time}`, done: `Finished at ${time}`, quiet: `Last active at ${time}` }[task.state] + more;
  $('shortcut').textContent = state.shortcut;
  $('askShortcut').textContent = state.talk.running ? 'Thinking' : state.askShortcut;
}

const ALERTS = {
  needs: (a) => ['#ffd27a', 'M15.5 16C15.5 13 17.5 11.5 20 11.5C22.6 11.5 24.5 13.2 24.5 15.6C24.5 19 20 19 20 22.5M20 28.500V28.600', 'Claude needs you', a.folder],
  done: (a) => ['#7fdcae', 'M12.5 20.5L18 26L28 15', 'Claude has finished', a.folder],
  limit: (a, now) => ['#ff7a6b', 'M20 11V21M20 28.500V28.600', `${a.left}% left in this limit`, `It resets at ${when(a.resetsAt, now)}`],
  battery: (a) => ['#ff7a6b', 'M10 15H27V25H10ZM30.500 18.500V21.500M14 19V21', `Battery is at ${a.level}%`, 'Connect the charger'],
  update: (a) => ['#8fa6ff', 'M20 11V26M13 20L20 27L27 20', 'Update ready', `Notch ${a.version}`],
  updated: (a) => ['#7fdcae', 'M12.5 20.5L18 26L28 15', 'Notch is updated', `Version ${a.version}`],
  meeting: (a, now) => ['#8fa6ff', 'M20 11.5V20.5L26 24', a.title, a.start > now ? `Starts in ${Math.max(1, Math.round((a.start - now) / 60000))} min, at ${when(a.start / 1000, now)}` : 'Starts now'],
  answer: (a) => ['#ffb08a', 'M11 14H29V25H19L14 29V25H11Z', a.ok ? 'Claude answered' : 'Claude could not answer', a.question]
};
function drawAlert(now) {
  if (!state.alert) return; // keep the old words while it closes
  const [tone, icon, title, text] = ALERTS[state.alert.kind](state.alert, now);
  $('alertTone').style.fill = tone;
  $('alertIcon').setAttribute('d', icon);
  $('alertTitle').textContent = title;
  $('alertText').textContent = text;
  const action = { update: 'Restart', answer: 'Show', meeting: state.alert.join ? 'Join' : '' }[state.alert.kind] || '';
  $('alertAction').hidden = !action;
  $('alertAction').textContent = action;
  $('closeAlert').textContent = state.alert.kind === 'update' ? 'Later' : 'Close';
}

$('updateNow').addEventListener('click', () => window.notch.installUpdate());
$('alertAction').addEventListener('click', () => {
  const { kind, join } = state.alert || {};
  if (kind === 'update') window.notch.installUpdate();
  if (kind === 'answer') window.notch.openPanel('ask');
  if (kind === 'meeting') window.notch.join(join);
});
$('join').addEventListener('click', () => window.notch.join(state.meeting?.join));
$('meeting').addEventListener('click', (event) => { if (!event.target.closest('#join')) window.notch.openPanel('calendar'); });
$('calendars').addEventListener('click', () => window.notch.openPanel('calendar'));
$('askOpen').addEventListener('click', () => window.notch.openPanel('ask'));
$('noteOpen').addEventListener('click', () => window.notch.openPanel('note'));
$('alertsOn').addEventListener('click', () => window.notch.alertsOn());

window.notch.onState((next) => { state = next; draw(); });
$('connect').addEventListener('click', () => window.notch.connect());
$('closeAlert').addEventListener('click', () => window.notch.closeAlert());
addEventListener('contextmenu', (event) => { event.preventDefault(); window.notch.menu(); });

(function everySecond() { tick(); setTimeout(everySecond, 1000 - Date.now() % 1000 + 5); })();

navigator.getBattery?.().then((b) => {
  const report = () => window.notch.battery({ level: Math.round(b.level * 100), charging: b.charging });
  for (const name of ['levelchange', 'chargingchange']) b.addEventListener(name, report);
  report();
}).catch(() => {});
window.notch.ready();
