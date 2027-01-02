'use strict';
// The notch window: the small notch, alerts, and every screen where you do not type.
const root = $('#notch'), content = $('#content');
const PANELS = ['note', 'ask', 'calendar', 'add'];
const TONE = { needs: 'yellow', working: 'blue', done: 'green', quiet: 'muted' };
const dot = (job) => `<i class="signal ${TONE[job?.state] || 'muted'}"></i>`;
const panel = (body) => `<div class="panel">${body}</div>`;
const value = (v) => `data-value="${clean(v)}"`;
const minutes = (t) => t.steps.slice(t.at).reduce((sum, s) => sum + s.min, 0);
const isOpen = (t) => t.at < t.steps.length;
const nowTask = () => (S.work.mode === 'idle' ? null : S.work.task);
const active = () => ['run', 'paused', 'next'].includes(S.work.mode);
const nextTask = () => S.work.list.find((t) => t.id === S.work.next) || null;
const jobs = () => S.jobs.filter((j, i) => !i || j.state !== 'quiet');
const say = (j) => (j.state === 'needs' ? 'Claude needs you' : j.state === 'working' ? 'Claude is working' : j.state === 'done' ? 'Claude has finished' : 'Claude is quiet');
const stepWords = (j) => (j.steps.length ? (j.at2 < 0 ? `${j.steps.length} of ${j.steps.length}` : `${j.at2 + 1} of ${j.steps.length}`) : '');

// ---- Small
const showsName = () => S.mode === 'rest' && S.look && S.song?.playing && S.work.mode !== 'break' && !active() && !jobs().some((j) => j.state === 'needs' || j.state === 'working');
function small() {
  const w = S.work, rest = w.mode === 'break', job = jobs().find((j) => j.state === 'needs' || j.state === 'working'), timing = rest || active(), alone = job && !timing;
  const label = rest ? (w.over ? 'Break is over' : 'Break') : active() ? w.task.steps[Math.min(w.task.at, w.task.steps.length - 1)].name : alone ? (job.state === 'needs' ? 'Claude needs you' : job.doing || (job.steps.length ? `Claude, step ${stepWords(job)}` : 'Claude is working')) :
    S.usage.session.state === 'live' ? percent() : S.usage.session.state === 'reset' ? 'New' : new Date().toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
  const song = S.song?.playing ? S.song : null, signal = S.dot && !alone ? `<i class="signal ${TONE[S.dot]}"></i>` : timing && job ? dot(job) : '', time = '<span class="time" data-clock></span>';
  // A new song: for a short time you see its name. Your task and the work of Claude always come first.
  if (showsName()) return [330, `<div class="compact row look">${cover(song)}<span class="clip grow"><b>${clean(song.title)}</b>${song.artist ? `<span class="by">${clean(song.artist)}</span>` : ''}</span>${signal || bars}${time}</div>`];
  return [timing ? 316 : alone ? 250 : 188, `<div class="compact row">${alone ? dot(job) : timing ? img : rings(17)}<span class="clip grow">${clean(label)}</span>${timing ? `<span data-timer class="${rest ? 'green' : 'accent'}"></span>` : ''}${signal}${song ? cover(song) : ''}${time}</div>`];
}

// ---- Alerts
const ALERTS = {
  needs: (a) => ['yellow', 'Claude needs you', a.goal || a.folder, ['openClaude', 'Show', a.id]],
  done: (a) => ['green', 'Claude has finished', a.goal || a.folder, ['openClaude', 'Show', a.id]],
  limit: (a) => ['red', `${a.left}% left in this limit`, `It resets at ${when(a.resetsAt * 1000)}`],
  battery: (a) => ['red', `Battery is at ${a.level}%`, 'Connect the charger'],
  update: (a) => ['blue', 'Update ready', `Notch ${a.version}`, ['install', 'Restart']],
  updated: (a) => ['green', 'Notch is updated', `Version ${a.version}`],
  meeting: (a) => ['blue', a.title, a.start > Date.now() ? `Starts in ${Math.max(1, Math.round((a.start - Date.now()) / 60000))} min, at ${clock(a.start)}` : 'Starts now', a.join && ['join', 'Join', a.join]],
  task: (a) => ['accent', a.title, 'It is time to start this', ['start', 'Start', a.id]],
  rest: () => ['green', 'Your break is over', 'Ready when you are', ['resume', 'Go on']],
  answer: (a) => ['accent', a.ok ? 'Claude answered' : 'Claude could not answer', a.question, ['openAsk', 'Show']]
};
function strip() {
  const [tone, title, text, action] = ALERTS[S.alert.kind](S.alert);
  return `<div class="strip" role="status"><span class="badge ${tone}">${img}<i></i></span><div class="grow"><b class="clip">${clean(title)}</b><small class="clip">${clean(text)}</small></div>${action ? btn(action[0], action[1], 'primary short', value(action[2] ?? '')) : ''}${btn('closeAlert', S.alert.kind === 'update' ? 'Later' : 'Close', 'soft short')}</div>`;
}

// ---- Screens
function home() {
  const w = S.work, t = nowTask() || nextTask(), rest = w.mode === 'break', on = active(), none = !w.list.length;
  const tag = rest ? 'On a break' : on ? (w.mode === 'paused' ? 'Paused' : 'In focus') : t ? 'Ready to focus' : none ? 'Nothing planned' : 'Tasks done';
  const title = rest ? 'Take a break' : t ? t.title : none ? 'What is next?' : 'All caught up';
  const sub = rest ? (w.over ? 'Your break is over' : '<span data-timer></span> left') : on ? `Step ${Math.min(t.at + 1, t.steps.length)} of ${t.steps.length}<i class="dot"></i>${clean(t.steps[Math.min(t.at, t.steps.length - 1)].name)}` :
    t ? `${clock(t.start)}<i class="dot"></i>${t.steps.length - t.at} step${t.steps.length - t.at === 1 ? '' : 's'}<i class="dot"></i>${length(minutes(t))}` : none ? 'Add a task, or plan your week with Claude' : 'You can close the day';
  const [act, icon, label, v] = rest ? ['resume', 'Play', w.next ? 'Resume' : 'Go on'] : on ? ['map', 'ArrowRight', 'Open'] : t ? ['start', 'Play', t.at ? 'Go on' : 'Start', t.id] : none ? ['openAdd', 'Plus', 'Add'] : ['end', 'ArrowRight', 'Review'];
  const view = rest ? ['break'] : t ? ['plan', t.id] : ['today'];
  return `<div class="hero">${momo(rest)}<div class="grow"><div class="tag">${ico(rest ? 'Coffee' : 'Headphones', 16)} ${tag}</div>
    ${btn(view[0], `<h1 class="clip">${clean(title)}</h1>${ico('ChevronDown', 17)}`, 'title', value(view[1] ?? ''))}<div class="row meta">${sub}</div></div>
    ${btn(act, ico(icon, 16) + label, 'primary start', value(v ?? ''))}</div>
    <div class="twins">${nextEvent()}${claudeTile()}</div>${S.update?.state === 'ready' ? `<div class="note-row"><span class="grow">Notch ${clean(S.update.version)} is ready</span>${btn('install', 'Restart', 'soft short')}</div>` : ''}${player()}`;
}
function nextEvent() {
  const all = Object.values(S.calendars), m = S.meeting;
  if (!all.some((c) => c.connected)) return btn('openCalendar', `<span class="cal blue">${ico('CalendarDays', 20)}</span><span class="grow"><b>Connect your calendars</b><small>Google and Outlook</small></span>${ico('ChevronRight', 17)}`, 'unit');
  const bad = all.some((c) => c.connected && c.problem), loading = all.some((c) => c.connected && !c.readAt && !c.problem);
  if (!m) return `<div class="unit"><span class="cal blue">${ico('CalendarDays', 20)}</span><div class="grow"><b>${loading ? 'Reading your calendars' : 'No more events'}</b><small>${bad ? 'A calendar is not updated' : 'In the next 7 days'}</small></div></div>`;
  const wait = Math.ceil((m.start - Date.now()) / 60000), text = wait <= 0 ? `Now, until ${clock(m.end)}` : wait < 60 ? `In ${wait} min, at ${clock(m.start)}` : `${sameDay(m.start, Date.now()) ? 'Today' : new Date(m.start).toLocaleDateString('en-US', { weekday: 'long' })}, ${clock(m.start)}`;
  return `<div class="unit"><span class="cal blue">${ico(m.join ? 'Video' : 'CalendarDays', 20)}</span><div class="grow"><b class="clip">${clean(m.title)}</b><small class="clip">${text}${bad ? ', not updated' : ''}</small></div>${m.join ? btn('join', 'Join', 'soft short', value(m.join)) : ''}</div>`;
}
function claudeTile() {
  const tile = (act, title, text, mark) => btn(act, `${mark}<span class="grow"><b class="clip">${clean(title)}</b><small class="clip">${clean(text)}</small></span>${ico('ChevronRight', 17)}`, 'unit');
  const spark = `<span class="cal accent">${claudeMark}</span>`;
  if (S.alerts !== 'on') return tile(S.connection === 'free' ? 'connect' : 'alertsOn', S.connection === 'free' ? 'Connect Claude Code' : 'Turn on Claude alerts', 'See what Claude does', spark);
  const j = S.jobs[0];
  if (!j) return tile('claude', 'Claude Code', 'No work yet', spark);
  // Your request is the title, because that is the work. Below it: what Claude does for it now.
  if (j.state === 'working') return tile('claude', j.goal || 'Claude is working', [stepWords(j), j.doing || (j.goal ? 'Claude is working' : j.folder)].filter(Boolean).join(', '), dot(j));
  return tile('claude', say(j), j.goal || j.folder, dot(j));
}
// The song of Spotify. Only when the Spotify app is open.
const bars = '<i class="bars" aria-label="Music plays"><i></i><i></i><i></i></i>';
const cover = (s) => (s.cover ? `<img class="cover" alt="" draggable="false" src="${clean(s.cover)}">` : `<span class="cover">${ico('Music', 17)}</span>`);
function player() {
  const s = S.song;
  if (!s) return '';
  return `<div class="song">${btn('openMusic', `${cover(s)}<span class="grow"><b class="clip">${clean(s.title)}</b><small class="clip">${clean(s.artist || 'Spotify')}</small></span>`, 'grow left', 'aria-label="Open Spotify" title="Open Spotify"')}${s.playing ? bars : ''}
    ${btn('song', ico('SkipBack', 17), 'icon', 'data-value="back" aria-label="Song before" title="Song before"')}${btn('song', ico(s.playing ? 'Pause' : 'Play', 17), 'icon', `data-value="toggle" aria-label="${s.playing ? 'Pause the music' : 'Play the music'}" title="${s.playing ? 'Pause' : 'Play'}"`)}${btn('song', ico('SkipForward', 17), 'icon', 'data-value="next" aria-label="Next song" title="Next song"')}</div>`;
}
const nav = () => `<nav aria-label="Shortcuts" class="tabs">${btn('today', ico('CalendarDays') + 'Today', '')}${btn('openNote', ico('SquarePen') + 'Quick note', '')}${btn('openAsk', claudeMark + (S.talk.running ? 'Claude is thinking' : 'Ask Claude'), '')}</nav>`;

function today() {
  const w = S.work, now = Date.now(), live = nowTask();
  const rows = [...w.list.map((t) => ({ ...t, task: true })), ...S.agenda].sort((a, b) => Number(Boolean(b.allDay)) - Number(Boolean(a.allDay)) || a.start - b.start).map((t) => {
    const done = t.task ? !isOpen(t) : !t.allDay && t.end <= now, here = live?.id === t.id, big = here || (!live && t.id === w.next && t.task);
    const label = `${t.allDay ? '<span class="whole">All day</span>' : `<span class="num">${clock(t.start)}</span>`}<span class="${done ? 'green' : t.task ? 'accent' : 'blue'}">${ico(done ? 'CircleCheck' : t.task ? 'Target' : t.join ? 'Video' : 'CalendarDays', 16)}</span><span class="grow clip ${done ? 'done' : ''}">${clean(t.title)}</span>`;
    const action = t.task ? (done ? '' : here ? btn(w.mode === 'break' ? 'break' : 'map', 'Open', 'primary short') : btn('start', t.at ? 'Go on' : 'Start', (big ? 'primary' : 'soft') + ' short', value(t.id))) : t.join && !done ? btn('join', 'Join', 'soft short', value(t.join)) : '';
    return `<div class="row agenda ${big ? 'sel' : ''}">${t.task ? btn('plan', label, 'grow left', value(t.id)) : `<div class="grow left">${label}</div>`}<small>${done ? 'Done' : t.task ? length(minutes(t)) : ''}</small>${action}</div>`;
  }).join('');
  const tools = `<div class="row">${ib('openAdd', 'Plus', 'New task')}${btn('end', 'End the day', 'soft short')}</div>`;
  return panel(heading(`Today <small>${w.total ? `${w.done} of ${w.total} tasks done` : ''}</small>`, tools) +
    (rows ? `<div class="list">${rows}</div>` : '<div class="box">Nothing is planned for today. Press the plus to add a task, or plan your week with Claude and put the tasks in your calendar.</div>') +
    (rows && !w.total ? '<p class="small spaced">No tasks yet. Press the plus to add one. A calendar event is a task when its description has steps.</p>' : ''));
}

function track(list, at, mine) {
  const first = Math.min(Math.max(0, at - 2), Math.max(0, list.length - 5));
  return `<div class="path ${mine ? '' : 'robot'}">${list.slice(first, first + 5).map((s, j) => {
    const i = first + j, cls = `node ${s.done ? 'passed' : i === at ? 'now' : 'later'}`, inside = `<span>${s.done ? ico('Check', 14) : i + 1}</span><em>${clean(s.name)}</em>`;
    return mine && s.done ? btn('back', inside, cls, `${value(i)} title="Go back to this step"`) : `<div class="${cls}">${inside}</div>`;
  }).join('')}</div>`;
}
function map() {
  const w = S.work, t = w.task, step = t.steps[t.at], paused = w.mode === 'paused', j = S.jobs[0];
  return panel(heading(clean(t.title), btn('claude', `${dot(j)}Claude ${ico('ChevronRight', 14)}`, 'soft short')) +
    (t.goal ? `<div class="small goal two">Finish line: ${clean(t.goal)}</div>` : '') + track(t.steps.map((s, i) => ({ name: s.name, done: i < t.at })), t.at, true) +
    `<div class="unit work"><div class="grow"><b class="accent">Step ${t.at + 1}. ${clean(step.name)}</b><small class="two">${clean(w.tip || step.how || 'Do only this step now')}</small></div>
    <div class="digits"><div class="timer" data-timer></div><small data-budget></small></div>${ib('pause', paused ? 'Play' : 'Pause', paused ? 'Go on' : 'Pause')}</div>
    <div class="actions">${btn('help', ico('CircleHelp', 16) + 'I am stuck')}${btn('rest', ico('Coffee', 16) + 'Take a break')}${btn('done', ico('Check', 16) + 'Step done', 'primary')}</div>${player()}`);
}
function plan() {
  const t = S.work.list.find((x) => x.id === S.selected);
  if (!t) return today();
  const live = nowTask()?.id === t.id, steps = t.steps.map((s, i) => `<div class="slot row ${i === t.at ? 'sel' : ''}">${ico(i < t.at ? 'CircleCheck' : i === t.at ? 'Target' : 'CircleDashed', 17)}<div class="grow">${clean(s.name)}${s.how ? `<div class="small">${clean(s.how)}</div>` : ''}</div><small>${s.min} min</small></div>`).join('');
  const go = !isOpen(t) ? btn('today', 'Back to today', 'primary') : live ? btn(S.work.mode === 'break' ? 'break' : 'map', 'Open', 'primary') : btn('start', active() ? 'Change to this task' : 'Start', 'primary', value(t.id));
  return panel(heading(clean(t.title), btn('today', 'Today', 'soft short')) + (t.goal ? `<p class="small goal two">Finish line: ${clean(t.goal)}</p>` : '') + `<div class="list">${steps}</div><div class="actions">${t.own && !live ? btn('removeTask', ico('Trash2', 16) + 'Delete', 'soft', value(t.id)) : ''}${go}</div>`);
}
function claude() {
  const list = jobs(), j = list[S.job % Math.max(1, list.length)], back = S.work.mode === 'break' ? btn('break', 'Back to my break') : active() ? btn('map', 'Back to my task') : btn('today', 'Today');
  if (S.alerts !== 'on') return panel(heading('Claude Code') + `<div class="box">${clean(S.message) || 'Connect Claude Code to see here what it does, and to get an alert when it needs you.'}</div><div class="actions">${back}${btn(S.connection === 'free' ? 'connect' : 'alertsOn', 'Connect', 'primary')}</div>`);
  const ask = S.planSetting === 'off' ? `<div class="note-row"><span class="grow">See the plan of Claude here<small class="field">Notch saves the start of your messages and the steps on this computer. Claude Code must start again.</small></span>${btn('plan-on', 'Turn on', 'soft short')}</div>` : '';
  if (!j) return panel(heading('Claude Code') + `<div class="box">${clean(S.message) || 'No work yet. Start Claude Code and send a message.'}</div>${ask}<div class="actions">${back}</div>`);
  const needs = j.state === 'needs', tone = TONE[j.state], step = j.steps[j.at2];
  const text = needs ? 'It waits for your answer' : j.state === 'done' ? 'Read the answer in the Claude window' : j.state === 'quiet' ? `Last active at ${when(j.at)}` : j.doing || step?.doing || 'Thinking';
  return panel(heading(clean(j.goal || j.folder), list.length > 1 ? btn('job', `Work ${S.job % list.length + 1} of ${list.length} ${ico('ChevronRight', 14)}`, 'soft short') : j.goal ? `<span class="badge2 clip">${clean(j.folder)}</span>` : '') +
    (j.steps.length ? track(j.steps.map((s) => ({ name: s.name, done: s.state === 'completed' })), j.at2 < 0 ? j.steps.length : j.at2, false) : S.planSetting === 'on' ? '<p class="small goal">Claude wrote no plan for this work.</p>' : '') +
    `<div class="unit work ${needs ? 'waiting' : ''}"><div class="grow"><b class="${tone}">${needs ? 'Claude needs you' : step && j.state === 'working' ? clean(step.name) : say(j)}</b><small class="two">${clean(text)}</small></div>${j.state === 'working' || needs ? `<span class="small" data-since="${step?.since || j.at}"></span>` : ''}</div>${ask}
    <div class="actions">${back}${btn('openClaude', `${needs ? 'Show and answer' : 'Open Claude'} ${ico('ArrowUpRight', 16)}`, 'primary', value(j.id))}</div>`);
}
function win() {
  const t = S.work.task, step = t && isOpen(t) && t.steps[t.at], next = nextTask();
  return panel(`<div class="row victory"><span class="green">${ico('CircleCheck', 34)}</span><div class="grow"><h2>${step ? `Step ${t.at} of ${t.steps.length} is done` : 'Task is done'}</h2><small class="clip">${step ? `Next: ${clean(step.name)}, ${step.min} min` : next ? `Next: ${clean(next.title)}` : 'All your tasks are done'}</small></div><div class="actions">${btn('undo', ico('Undo2', 16) + 'Undo')}${btn('rest', 'Break')}${step ? btn('goOn', 'Go on', 'primary') : next ? btn('start', 'Start next', 'primary', value(next.id)) : btn('end', 'End the day', 'primary')}</div></div>`);
}
function rest() {
  const { over, next } = S.work;
  return panel(`<div class="hero">${momo(true)}<div class="grow"><h2>${over ? 'Your break is over' : 'Take a breather'}</h2><small>${over ? 'Ready when you are' : 'Stand up and drink some water'}</small></div><span data-timer class="timer green"></span></div><div class="actions">${btn('resume', next ? 'Back to work' : 'Go on', 'primary')}</div>`);
}
function end() {
  const w = S.work, left = w.list.filter(isOpen);
  return panel(heading('Your day', btn('copyWeek', ico('Copy', 15) + 'Copy my week', 'soft short')) + `<div class="grid"><div class="box"><h2>${w.done} of ${w.total}</h2><small>Tasks done</small></div><div class="box"><h2>${length(Math.round(w.focus / 60000))}</h2><small>Focused time</small></div></div>
    <p class="subhead spaced two">${left.length ? `Still open: ${left.map((t) => clean(t.title)).join(', ')}. Plan ${left.length > 1 ? 'them' : 'it'} again on Sunday.` : w.total ? 'All your tasks are done. That is enough for today.' : 'No tasks today.'}</p><div class="actions">${btn('today', 'Back')}${btn('closeDay', 'Close the day', 'primary')}</div>`);
}
const REASONS = ['Where do I start?', 'It is too big', 'I wait for a person', 'I am tired'];
function help() {
  const h = S.help, text = h.block === 3 ? 'Take 10 minutes away from the screen. Your place is saved.' : h.busy ? 'Claude is thinking' : h.text;
  const ready = h.block === 3 || (h.text && h.ok && !h.busy);
  return panel(heading('What is in the way?', '', 'map') + `<div class="grid">${REASONS.map((r, i) => btn('block', r, i === h.block ? 'soft selected' : 'soft', value(i))).join('')}</div>` +
    (h.block === null ? '<p class="small spaced">Claude reads your step and gives you one small next move.</p>' : `<div class="box spaced ${h.busy ? 'thinking' : ''}" role="status">${clean(text)}</div><div class="actions">${h.busy ? btn('map', 'Back to my task') : ready ? btn('solve', ['Do that', 'Do this part', 'Copy the message', 'Take a break'][h.block], 'primary') : btn('block', 'Try again', 'primary', value(h.block))}</div>`));
}
const LIMITS = {
  ok: 'Notch looks every 5 minutes, and when you open it. The numbers include the Claude app, the website and your phone.',
  missing: 'Notch cannot find Claude Code on this computer. Install it to get new numbers.',
  'signed-out': 'Claude Code is not signed in. Open a terminal, type claude and sign in with your plan.',
  failed: 'Claude Code gave no new numbers. Notch tries again later.'
};
function usage() {
  const { session, week, savedAt } = S.usage, known = session.state !== 'none' || week.state !== 'none';
  const row = (w, name, limit, tone) => `<div class="${tone}">${w.state === 'live' ? `${w.left}% left ${name}` : w.state === 'reset' ? `New limit ${name}` : `No number ${name}`}</div><small class="field">${limit}${w.state === 'live' ? `, resets in ${span(w.resetsAt * 1000 - Date.now())}, at ${when(w.resetsAt * 1000)}` : ''}</small>`;
  const text = S.message || (S.connection === 'connected' || S.alerts === 'on' ? (known ? `Updated ${Date.now() / 1000 - savedAt < 90 ? 'just now' : span(Date.now() - savedAt * 1000) + ' ago'}. ` : '') + LIMITS[S.usage.state] : 'This adds a status line and alerts to Claude Code. Notch makes a copy of your settings first.');
  return panel(heading('Claude usage', S.connection !== 'connected' && !S.message ? btn('connect', 'Connect Claude Code', 'primary short') : '') + `<div class="row" style="gap:25px">${rings(100)}<div class="grow">${row(session, 'now', '5-hour limit', session.left <= 20 ? 'red' : 'accent')}<div style="height:12px"></div>${row(week, 'this week', 'Week limit', 'blue')}</div></div><div class="box spaced">${clean(text)}</div>`);
}
function settings() {
  const p = S.prefs, toggle = (act, label, on, off) => `<div class="slot row"><span class="grow">${label}</span>${btn(act, '', 'switch', `role="switch" aria-label="${label}" aria-checked="${on}" ${off ? 'disabled' : ''}`)}</div>`;
  const u = S.update, words = { checking: 'Looking for updates', newest: `You have the newest version, ${S.version}`, loading: `Downloading version ${u?.version}`, failed: 'Could not look for updates', ready: `Version ${u?.version} is ready` };
  return panel(heading('Settings', btn('home', 'Done', 'soft short')) + toggle('hover', 'Open when the mouse is on it', p.hover) + toggle('clock', '12-hour clock', !p.clock24) + toggle('corner', 'Claude usage in the corner of the screen', p.corner) + toggle('share', 'Hide when I share my screen', p.share) + toggle('music', 'Show the song of Spotify', p.music) +
    toggle(S.planSetting === 'on' ? 'plan-off' : 'plan-on', 'Show the plan of Claude Code', S.planSetting === 'on', S.planSetting === 'unreadable' || S.alerts !== 'on') +
    `<div class="slot row"><span class="grow">Size when it is open</span><div class="segment">${p.scales.map((s) => btn('scale', `${Math.round(s * 100)}%`, s === p.zoom ? 'on' : '', value(s))).join('')}</div></div>
    <div class="slot row"><span class="grow">Break length</span><div class="segment">${[5, 10, 15].map((m) => btn('restLength', `${m} min`, m === p.rest ? 'on' : '', value(m))).join('')}</div></div>
    <div class="actions">${btn('openCalendar', ico('CalendarDays', 16) + 'Calendars')}${btn('menu', ico('Settings', 16) + 'More settings')}</div>
    <p class="small spaced">${u?.asked && words[u.state] ? clean(words[u.state]) : [S.shortcut && `${S.shortcut} for a note`, S.askShortcut && `${S.askShortcut} to ask Claude`].filter(Boolean).map(clean).join(', ') || `Version ${clean(S.version)}`}</p>`);
}

const VIEWS = { home, today, plan, map, claude, win, break: rest, end, help, usage, settings };
let last = '', lastPage = '';
function draw() {
  if (!S) return;
  const { mode } = S, away = PANELS.includes(mode);
  root.classList.toggle('away', away);
  if (away) { last = told = ''; lastPage = mode; return; } // the typing window draws the shape now
  let page = S.page, width = 620, html;
  if (page === 'map' && !active()) page = 'home';
  if (mode === 'rest') [width, html] = small();
  else if (mode === 'alert' && S.alert) { width = 452; html = strip(); }
  else html = header(page) + `<section class="stage">${VIEWS[page]()}</section>${page === 'home' ? nav() : ''}${btn('collapse', '', 'handle', 'aria-label="Close" tabindex="-1"')}`;
  const name = mode === 'open' ? page : showsName() ? 'look' : mode, fresh = name !== lastPage;
  root.className = `${mode === 'rest' ? 'mini' : mode === 'alert' ? 'alert' : ''} ${mode === 'rest' && !S.prefs.hover ? 'click' : ''}`.trim();
  root.dataset.page = name;
  document.documentElement.style.setProperty('--small', (mode === 'rest' ? width / S.prefs.zoom : width) + 'px'); // the small notch keeps its size
  if (html !== last) {
    const list = content.querySelector('.list')?.scrollTop || 0;
    content.innerHTML = html; last = html;
    content.classList.toggle('fresh', fresh);
    if (fresh) content.scrollTop = 0; else if (list && content.querySelector('.list')) content.querySelector('.list').scrollTop = list;
  }
  lastPage = name;
  tick();
  notice();
  fit(width, mode);
}
root.addEventListener('pointerdown', () => window.notch.act('touch'));
root.addEventListener('click', () => { if (S?.mode === 'rest') window.notch.act('open'); });
new ResizeObserver(() => { if (S && !PANELS.includes(S.mode)) fit(S.mode === 'rest' ? small()[0] : S.mode === 'alert' ? 452 : 620, S.mode); }).observe(content);

window.notch.onState((next) => { S = next; draw(); });
navigator.getBattery?.().then((b) => {
  const report = () => window.notch.battery({ level: Math.round(b.level * 100), charging: b.charging });
  for (const name of ['levelchange', 'chargingchange']) b.addEventListener(name, report);
  report();
}).catch(() => {});
window.notch.ready();
