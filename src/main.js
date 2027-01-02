const { app, BrowserWindow, Menu, Tray, ipcMain, screen, nativeImage, powerMonitor, globalShortcut, dialog, shell, clipboard, safeStorage, session: sessions } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const usage = require('./usage');
const claude = require('./connect');
const activity = require('./activity');
const notes = require('./notes');
const foreground = require('./foreground');
const updates = require('./updates');
const calendar = require('./calendar');
const claudeAsk = require('./ask');
const plan = require('./plan');
const limits = require('./limits');
const { Music, Look } = require('./music');
const { Work, dayOf } = require('./work');
const { inside, Hover, BatteryAlert, limitAlert, windowX } = require('./rules');

const WIN = { width: 680, height: 600 };
const REST = { width: 188, height: 32 };
const LOOK = 4000; // the small notch shows the name of a new song for 4 seconds
const SCALES = [0.8, 0.85, 0.9, 0.95, 1]; // size of the open notch. The small notch always stays at 100%.
const zoom = () => (SCALES.includes(store.scale) ? store.scale : 0.9);
const PANELS = ['note', 'ask', 'calendar', 'add'];
const PAGES = ['home', 'today', 'plan', 'map', 'claude', 'win', 'break', 'end', 'help', 'usage', 'settings'];
const ALERT_TIME = { needs: 10000, done: 6000, limit: 8000, battery: 8000, update: 12000, updated: 6000, meeting: 20000, answer: 10000, task: 20000, rest: 20000 };
const SHORTCUTS = { note: ['Ctrl+Alt+N', 'Ctrl+Alt+J'], ask: ['Ctrl+Alt+A', 'Ctrl+Alt+K'] };
const HELP = { google: 'https://support.google.com/calendar/answer/37648', outlook: 'https://support.microsoft.com/office/share-your-calendar-in-outlook-com-or-outlook-on-the-web-7ecef8ae-139c-40d9-bae2-a23977ee58d5' };

app.commandLine.appendSwitch('disable-component-update');
const dir = app.getPath('userData');
const file = (name) => path.join(dir, name);
const claudeHome = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), claudeSettings = path.join(claudeHome, 'settings.json');
const obsidianFile = path.join(app.getPath('appData'), 'obsidian', 'obsidian.json');

const defaults = { clock24: true, position: 'centre', hideFromShare: true, known: {}, toldLimit: null, sessions: {}, notesFolder: null, version: null, shortcut: SHORTCUTS.note[0], askShortcut: SHORTCUTS.ask[0], calendars: {}, hover: true, corner: false, music: true, scale: 0.9, rest: 5, work: null, beat: 0 };
let store = defaults, win, panel, ring, tray, work = new Work(), mode = 'rest', battery = null, connection = 'free', alerts = 'off', planSetting = 'off', message = '';
let quitting = false, started = false, alertTimer, alertNow = null, waiting = [], unseen = null, pinnedUntil = 0, busy = false, typingIn = null, shortcutOk = {}, firstRun = false, updater = null, updateTold = null;
const found = { google: null, outlook: null }, calendarInfo = {}, toldMeetings = new Set(), toldTasks = new Set(), claudeWindows = new Map();
// page: the screen in the open notch. peek: it opened under the mouse and nothing was clicked yet, so it closes when the mouse leaves.
let page = 'home', selected = null, jobAt = 0, peek = false, outside = 0, lastAct = 0, notice = '', noticeTimer, size = { ...REST }, sizeMode = 'rest', fromPage = null;
let help = { block: null, busy: false, text: '', ok: true, job: null };
const clicks = new Map();
let talk = { question: '', answer: '', ok: true, session: null, running: null, since: 0 };
const hover = new Hover(), batteryAlert = new BatteryAlert();

function log(text) {
  try {
    if (fs.existsSync(file('notch.log')) && fs.statSync(file('notch.log')).size > 200000) fs.unlinkSync(file('notch.log'));
    fs.appendFileSync(file('notch.log'), `${new Date().toISOString()} ${text}\n`);
  } catch { /* the log must never stop the app */ }
}
process.on('uncaughtException', (error) => log('error: ' + (error.stack || error)));
process.on('unhandledRejection', (error) => log('error: ' + (error?.stack || error)));

function load() {
  try { store = { ...defaults, ...JSON.parse(fs.readFileSync(file('settings.json'), 'utf8')) }; }
  catch { store = { ...defaults }; return true; }
  return false;
}
function save() {
  try {
    fs.writeFileSync(file('settings.json.tmp'), JSON.stringify(store, null, 2));
    fs.renameSync(file('settings.json.tmp'), file('settings.json'));
  } catch (error) { log('save: ' + error.message); }
}

// Signs of life. In a terminal, the status line script changes a file after each answer.
// The Claude app has no status line, so there it is the session file. Claude Code still writes the question itself after the alert, so 3 seconds do not count.
function signs() {
  const times = {}, home = path.join(claudeHome, 'projects');
  for (const [id, s] of Object.entries(store.sessions)) {
    try { times[id] = fs.statSync(file(`seen-${id}.txt`)).mtimeMs; } catch { /* no answer yet */ }
    times[id] = Math.max(times[id] || 0, plan.changed(s.path || s.plan?.path, home) - 3000);
  }
  return times;
}

const all = () => calendar.join([found.google || [], found.outlook || []]);
function claudeJobs() {
  if (alerts !== 'on') return [];
  return activity.jobs(store.sessions, signs(), Date.now()).filter((j, i) => !i || j.state !== 'quiet').slice(0, 9).map(({ path: file, ...j }) => {
    const now = plan.look(file, path.join(claudeHome, 'projects'));
    return { ...j, at2: plan.current(j.steps), goal: now.request && !j.steps.length ? now.request : j.goal || now.request || '', doing: j.state === 'working' ? now.doing : null };
  });
}
function send() {
  if (!win || win.isDestroyed()) return;
  const now = Date.now(), jobs = claudeJobs(), events = all();
  if (unseen === 'needs' && jobs[0]?.state !== 'needs') unseen = null;
  const state = {
    mode, page, selected, job: jobAt, jobs, help: { block: help.block, busy: help.busy, text: help.text, ok: help.ok }, notice, message,
    prefs: { clock24: store.clock24, hover: store.hover, corner: store.corner, music: store.music, share: store.hideFromShare, rest: store.rest, zoom: zoom(), scales: SCALES },
    song: music?.song || null, look: looking, battery, connection, alerts, planSetting, alert: alertNow, dot: jobs[0]?.state === 'needs' ? 'needs' : unseen,
    shortcut: shortcutOk.note ? store.shortcut.replaceAll('+', ' + ') : '', askShortcut: shortcutOk.ask ? store.askShortcut.replaceAll('+', ' + ') : '',
    work: work.view(now),
    agenda: events.filter((e) => !e.plan && (e.allDay ? e.start <= now && e.end > now : dayOf(e.start) === dayOf(now))).map(({ id, title, start, end, allDay, join }) => ({ id, title, start, end, allDay, join })),
    meeting: calendar.next(events.filter((e) => !e.allDay && !e.plan), now),
    calendars: Object.fromEntries(Object.keys(calendar.SOURCES).map((id) => [id, { connected: Boolean(store.calendars[id]), ...calendarInfo[id] }])),
    talk: { question: talk.question, answer: talk.answer, ok: talk.ok, running: Boolean(talk.running), since: talk.since, canContinue: Boolean(talk.session) },
    notes: store.notesFolder ? { file: notes.FILE, folder: path.basename(store.notesFolder) } : null,
    update: updater && { ...updater.info }, version: app.getVersion(),
    usage: { ...usage.view(store.known, now / 1000), state: limitState }
  };
  for (const w of [win, panel, ring]) if (w && !w.isDestroyed()) w.webContents.send('state', state);
}
function say(text) {
  clearTimeout(noticeTimer);
  notice = text;
  noticeTimer = setTimeout(() => { notice = ''; send(); }, 3000);
  send();
}

function setMode(next) {
  if (mode === next) return;
  const last = mode;
  mode = next;
  if (PANELS.includes(last) && !PANELS.includes(mode)) hidePanel();
  if (last === 'alert') { clearTimeout(alertTimer); alertNow = null; }
  outside = 0;
  if (mode === 'open') { unseen = null; looking = false; foreground.pressed(); askLimits(true); }
  else message = '';
  if (mode === 'rest') { work.settle(Date.now()); notice = ''; peek = false; }
  letClicksPass();
  send();
  if (mode === 'rest' && waiting.length) setTimeout(nextAlert, 600);
}
// The screen that opens by itself.
function mainPage() {
  if (work.mode === 'break') return 'break';
  if (work.active) return 'map';
  return alerts === 'on' && claudeJobs()[0]?.state === 'needs' ? 'claude' : 'home';
}
function show(next, { hovered = false } = {}) {
  if (!PAGES.includes(next)) return;
  if (page === 'win' && next !== 'win') work.settle(Date.now());
  if ((next === 'map' || next === 'help') && !work.active) next = 'home';
  if (next === 'break' && work.mode !== 'break') next = 'home';
  if (next !== 'help') stopHelp();
  page = next; peek = hovered; outside = 0; lastAct = Date.now();
  if (!win.isVisible()) win.showInactive();
  if (mode === 'open') send(); else setMode('open');
}

// ---- Alerts
function addAlert(alert) {
  if (alert.kind === 'done' || alert.kind === 'needs') {
    // While the notch is open you can already see it.
    if (mode === 'open' && ['home', 'claude'].includes(page)) return send();
    unseen = alert.kind;
  }
  waiting = waiting.filter((w) => w.kind !== alert.kind);
  waiting.push(alert);
  nextAlert();
}
function nextAlert() {
  if (mode !== 'rest' || !waiting.length || !win.isVisible()) return send();
  waiting = waiting.filter((w) => (w.kind !== 'meeting' || w.start > Date.now() - 10 * 60000) && (w.kind !== 'task' || (work.mode === 'idle' && work.find(w.id, Date.now()))) && (w.kind !== 'rest' || work.mode === 'break'));
  if (!waiting.length) return send();
  waiting.sort((a, b) => Number(b.kind === 'needs') - Number(a.kind === 'needs'));
  alertNow = waiting.shift();
  setMode('alert');
  endAlert(ALERT_TIME[alertNow.kind]);
}
function endAlert(time) {
  clearTimeout(alertTimer);
  alertTimer = setTimeout(() => {
    if (mode !== 'alert') return;
    if (inside(screen.getCursorScreenPoint(), notchBox())) return endAlert(1000);
    setMode('rest');
  }, time);
}

// ---- Window and mouse
// The window is bigger than the black shape. The screen tells the real size of the shape.
function notchBox() {
  const [x, y] = win.getPosition(), z = zoom();
  // While it shows a new song it is wider, but the mouse must not open it there by accident.
  const box = mode === 'rest' && looking ? REST : sizeMode === mode ? size : mode === 'rest' ? REST : { width: 620 * z, height: 60 * z };
  return { x: x + (WIN.width - box.width) / 2, y, width: box.width, height: box.height };
}
function place() {
  if (!win || win.isDestroyed()) return;
  const area = screen.getPrimaryDisplay().bounds, box = { x: windowX(area, WIN.width, store.position), y: area.y, ...WIN };
  win.setBounds(box);
  panel?.setBounds(box);
  ring?.setBounds({ x: area.x + area.width - 92, y: area.y + area.height - 92, width: 72, height: 72 });
}
// Clicks beside the black shape, and all clicks on the small notch, go to the app behind it.
function letClicksPass(over = inside(screen.getCursorScreenPoint(), notchBox())) {
  for (const [w, on] of [[win, !PANELS.includes(mode) && over && (mode !== 'rest' || !store.hover)], [panel, PANELS.includes(mode) && over]]) {
    if (!w || w.isDestroyed() || clicks.get(w) === on) continue;
    clicks.set(w, on);
    w.setIgnoreMouseEvents(!on);
  }
}
const stays = () => page === 'end' || (page === 'break' && work.view(Date.now()).over) || (page === 'help' && help.busy);
function watchMouse() {
  if (!win || win.isDestroyed() || !win.isVisible() || busy) return;
  const now = Date.now(), over = inside(screen.getCursorScreenPoint(), notchBox());
  letClicksPass(over);
  if (mode === 'alert' || PANELS.includes(mode)) return; // they stay still, so you can click and type
  if (mode === 'rest') { if (store.hover && hover.next(false, over, now)) show(mainPage(), { hovered: true }); return; }
  const pressed = foreground.pressed();
  if (over) { outside = 0; return; }
  const before = outside;
  outside ||= now;
  const clicked = pressed && before && now - lastAct > 400 && page !== 'end'; // a click in your own app
  if (now < pinnedUntil && !clicked) return;
  // Under the mouse it closes when the mouse leaves. After a click it stays, until you click in your app or go away for a while.
  if (peek ? now - outside >= 260 : clicked || (!stays() && now - outside > (foreground.ready ? 12000 : 4000))) setMode('rest');
}
function watchWork() {
  const now = Date.now(), what = work.tick(now);
  if (what) saveWork();
  if (what === 'step') { if (mode === 'open' && page === 'win') { if (outside) setMode('rest'); else show('map'); } else send(); }
  if (what === 'break') { if (mode === 'rest' || (mode === 'open' && page === 'break')) show('break'); else addAlert({ kind: 'rest' }); }
  if (work.mode === 'run' && now - store.beat > 60000) { store.beat = now; save(); }
}
function saveWork() { store.work = work.data(); store.beat = Date.now(); save(); }

// ---- Claude Code
let lastRead = '';
function readUsage() {
  let text;
  try { text = fs.readFileSync(file('usage.json'), 'utf8').replace(/^\uFEFF/, ''); } catch { return; }
  if (text === lastRead) return;
  lastRead = text;
  try { useNumbers(JSON.parse(text)); } catch (error) { log('usage: ' + error.message); }
}
function useNumbers(numbers) {
  store.known = usage.merge(store.known, numbers);
  const { session } = usage.view(store.known, Date.now() / 1000), told = limitAlert(session, store.toldLimit);
  if (told) store.toldLimit = told;
  save();
  send();
  if (told) addAlert({ kind: 'limit', left: session.left, resetsAt: session.resetsAt });
}
// The status line works only in a terminal. This question works always, also when you use only the Claude app.
const asking = new limits.Timing();
let limitState = 'ok';
async function askLimits(soon = false) {
  const now = Date.now();
  asking.soon ||= soon; // too early now: then it asks at the next look
  if (quitting || (connection !== 'connected' && alerts !== 'on') || !asking.due(now, asking.soon)) return;
  if (!asking.soon && powerMonitor.getSystemIdleState(600) !== 'active') return; // nobody is at the computer
  asking.start(now); asking.soon = false;
  let result;
  try { result = await limits.read(file('usage-question')); } catch (error) { result = { state: 'failed', log: error.message }; }
  asking.stop(result.state === 'ok');
  if (quitting || (connection !== 'connected' && alerts !== 'on')) return; // you disconnected in the meantime
  if (result.state !== limitState || result.state === 'failed') log(`limits: ${result.state} ${result.log || ''}`);
  limitState = result.state;
  if (message === words.connected) message = '';
  if (result.numbers) useNumbers(result.numbers); else send();
}
function readEvents() {
  let names;
  try { names = fs.readdirSync(file('events')).filter((n) => n.endsWith('.json')).sort(); } catch { return; }
  if (!names.length) return;
  const news = [];
  for (const name of names) {
    const full = path.join(file('events'), name);
    try {
      const event = JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, ''));
      const result = activity.apply(store.sessions, event, Date.now());
      // You sent this message a moment ago, so the window in front is the window of Claude Code.
      if (event.event === 'UserPromptSubmit' && Date.now() - event.time < 4000 && !PANELS.includes(mode)) claudeWindows.set(event.session, foreground.current());
      store.sessions = result.sessions;
      if (result.alert) news.push({ ...result.alert, id: event.session, goal: claudeJobs().find((j) => j.id === event.session)?.goal || '' });
      if (event.event === 'Stop') setTimeout(() => askLimits(true), 2000);
    } catch (error) { log('event: ' + error.message); }
    try { fs.unlinkSync(full); } catch (error) { log('event file: ' + error.message); }
  }
  save();
  send();
  if (alerts === 'on') news.forEach(addAlert);
}
function cleanOld() {
  const old = Date.now() - 7 * 86400000;
  for (const [folder, pattern] of [[dir, /^(seen-.*\.txt|usage-\d+\.tmp)$/], [file('events'), /\.tmp$/]]) {
    let names = [];
    try { names = fs.readdirSync(folder); } catch { continue; }
    for (const name of names) {
      if (!pattern.test(name)) continue;
      try { if (fs.statSync(path.join(folder, name)).mtimeMs < old) fs.unlinkSync(path.join(folder, name)); } catch { /* try again next time */ }
    }
  }
}
const words = {
  connected: 'Connected. The numbers come in a moment.',
  taken: 'Claude Code already has a status line, so Notch did not change it.',
  unreadable: 'Notch could not read the Claude Code settings, so it changed nothing.',
  failed: 'Notch could not connect. Send me notch.log and I can look.'
};
function refresh() {
  connection = claude.status(claudeSettings);
  alerts = claude.alertStatus(claudeSettings);
  planSetting = claude.planStatus(claudeSettings);
  send();
  drawTray();
}
function attempt(name, work) {
  try { const result = work(); log(`${name}: ${result}`); return result; } catch (error) { log(`${name}: ${error.stack}`); return 'failed'; }
}
function connect() {
  const result = attempt('connect', () => claude.connect(claudeSettings, dir));
  if (result === 'connected' || result === 'taken') attempt('alerts', () => claude.alertsOn(claudeSettings, dir));
  pinnedUntil = Date.now() + 7000;
  show('usage');
  message = words[result];
  refresh();
  asking.fails = 0;
  setTimeout(() => askLimits(true), 500);
}
function alertsOn() {
  const result = attempt('alerts', () => claude.alertsOn(claudeSettings, dir));
  if (result !== 'on') { pinnedUntil = Date.now() + 7000; show('claude'); message = words[result]; }
  refresh();
}
function setPlan(on) {
  const result = attempt('plan', () => (on ? claude.planOn(claudeSettings, dir) : claude.planOff(claudeSettings, dir)));
  refresh();
  say(result === 'on' ? 'Close Claude Code and open it again' : result === 'off' ? 'The plan is off' : words[result] || words.failed);
}
function openClaude(id) {
  const handle = claudeWindows.get(id);
  if (handle && foreground.open(handle)) return setMode('rest');
  say('Send one message in Claude Code first. Then Notch knows its window.');
}
function alertsOff() {
  attempt('plan', () => claude.planOff(claudeSettings, dir));
  attempt('alerts', () => claude.alertsOff(claudeSettings));
  Object.assign(store, { sessions: {} });
  waiting = []; unseen = null;
  save(); refresh();
}
function disconnect() {
  alertsOff();
  attempt('disconnect', () => claude.disconnect(claudeSettings));
  store.known = {};
  try { fs.unlinkSync(file('usage.json')); } catch { /* it may not exist */ }
  lastRead = '';
  save(); refresh();
}

// ---- Quick note
function findNotesFolder() {
  if (store.notesFolder) return;
  store.notesFolder = notes.vaults(obsidianFile)[0] || null;
  if (store.notesFolder) save();
}
// The boxes where you type have their own window, because the notch itself must never take the keyboard from your app.
function openPanel(name, from = null) {
  if (busy || mode === name) return;
  if (!PANELS.includes(mode)) { typingIn = from || foreground.current(); fromPage = mode === 'open' ? page : null; }
  stopHelp();
  if (!win.isVisible()) win.showInactive();
  if (name === 'note') findNotesFolder();
  setMode(name);
  panel.show();
  panel.moveTop();
  panel.focus();
  drawTray();
}
function hidePanel() {
  // If you clicked another app, that app already has the keyboard.
  if (panel.isFocused() && !foreground.back(typingIn) && process.platform === 'win32') panel.blur();
  panel.hide();
  typingIn = null;
}
// Close and Esc go back to the screen where you were. Without one, the notch gets small.
function closePanel() {
  if (!PANELS.includes(mode)) return;
  const back = fromPage === 'win' ? mainPage() : fromPage;
  if (back) show(back); else setMode('rest');
}
// A menu is still open for a moment after a click in it. So this waits until the menu is gone.
let beforeMenu = null;
function fromMenu(name) {
  const from = beforeMenu;
  setTimeout(() => { busy = false; openPanel(name, from); }, 120);
}
const toggle = (name) => (mode === name ? setMode('rest') : openPanel(name));
function saveNote(text) {
  let ok = false;
  try { ok = notes.add(store.notesFolder, text); } catch (error) { log('note: ' + error.message); }
  panel.webContents.send('note-result', ok);
  if (ok) setTimeout(() => { if (mode === 'note') closePanel(); }, 1100);
}
async function chooseFolder() {
  busy = true;
  try {
    const result = await dialog.showOpenDialog({ title: 'Choose the folder for your notes', defaultPath: store.notesFolder || app.getPath('documents'), properties: ['openDirectory'] });
    if (!result.canceled && result.filePaths[0]) { store.notesFolder = result.filePaths[0]; save(); }
  } finally { busy = false; }
  send(); drawTray();
  if (PANELS.includes(mode)) panel.focus();
}
function setShortcuts() {
  globalShortcut.unregisterAll();
  shortcutOk = {};
  for (const [name, keys] of [['note', store.shortcut], ['ask', store.askShortcut]]) {
    if (!keys) continue;
    try { shortcutOk[name] = globalShortcut.register(keys, () => toggle(name)); } catch (error) { log('shortcut: ' + error.message); }
    if (!shortcutOk[name]) log(`shortcut ${keys} is used by another app`);
  }
}

// ---- Calendars. The links are private, so they are encrypted on this computer and never go to the log.
async function readCalendar(id, link) {
  const net = sessions.fromPartition('calendars');
  const response = await net.fetch(link, { signal: AbortSignal.timeout(30000), cache: 'no-store', credentials: 'omit' });
  if (!response.ok) throw new Error(response.status === 404 || response.status === 403 ? 'link' : 'code ' + response.status);
  const text = await response.text();
  if (text.length > 40e6) throw new Error('too big');
  const now = Date.now(), day = new Date(now).setHours(0, 0, 0, 0);
  return calendar.events(text, { from: day, to: day + 8 * 86400000, me: id === 'google' ? calendar.ownerOf(link) : '' });
}
const why = (error) => (error.message === 'link' ? 'The link does not work. Copy it again.' : error.message === 'not a calendar' ? 'This link has no calendar.' : 'Could not read it. Check the internet connection.');
async function readCalendars() {
  for (const id of Object.keys(calendar.SOURCES)) {
    if (!store.calendars[id]) continue;
    try {
      const { result } = await safeStorage.decryptStringAsync(Buffer.from(store.calendars[id], 'base64'));
      const list = await readCalendar(id, result);
      if (!store.calendars[id]) continue; // removed while it was loading
      found[id] = list;
      calendarInfo[id] = { count: list.length, readAt: Date.now() };
    } catch (error) {
      if (!calendarInfo[id]?.problem) log(`calendar ${id}: ${/^(link|not a calendar|too big|code \d+)$/.test(error.message) ? error.message : error.name}`);
      calendarInfo[id] = { ...calendarInfo[id], problem: why(error) };
    }
  }
  newEvents();
}
function newEvents() { work.setEvents(all()); send(); meetingAlert(); }
async function connectCalendar(id, text) {
  if (!calendar.SOURCES[id]) return;
  const link = calendar.cleanLink(id, text);
  if (!link) { calendarInfo[id] = { problem: `This is not a ${calendar.SOURCES[id].name} calendar link. It must end with .ics` }; return send(); }
  calendarInfo[id] = { loading: true }; send();
  try {
    const list = await readCalendar(id, link);
    store.calendars = { ...store.calendars, [id]: (await safeStorage.encryptStringAsync(link)).toString('base64') };
    found[id] = list;
    calendarInfo[id] = { count: list.length, readAt: Date.now() };
    save(); log(`calendar ${id}: connected`);
  } catch (error) { calendarInfo[id] = { problem: why(error) }; log(`calendar ${id}: not connected, ${error.name}`); }
  newEvents();
}
function removeCalendar(id) {
  if (!calendar.SOURCES[id]) return;
  store.calendars = { ...store.calendars }; delete store.calendars[id];
  found[id] = null; calendarInfo[id] = {};
  save(); newEvents();
}
function meetingAlert() {
  const now = Date.now(), m = calendar.soon(calendar.busy(all()).filter((e) => !e.plan), toldMeetings, now);
  const task = work.mode === 'idle' && work.today(now).find((t) => t.start <= now && now - t.start < 2 * 60000 && work.isOpen(t) && !toldTasks.has(t.id));
  if (task) { toldTasks.add(task.id); addAlert({ kind: 'task', id: task.id, title: task.title }); }
  if (!m) return;
  toldMeetings.add(`${m.start}|${m.title}`);
  addAlert({ kind: 'meeting', title: m.title, start: m.start, join: m.join });
}
function joinMeeting(link) {
  if (!calendar.isJoin(link)) return;
  shell.openExternal(link);
  setMode('rest');
}

// ---- Tasks
const day = (time, text) => { const [h, m] = String(text).split(':').map(Number), d = new Date(time); d.setHours(h, m, 0, 0); return d.getTime(); };
function addTask({ title, time, min } = {}) {
  const now = Date.now(), task = work.add({ title, min, start: day(now, time) }, now);
  if (!task) return;
  toldTasks.add(task.id);
  saveWork(); selected = task.id; show('plan');
}
function startTask(id) { if (work.start(id, Date.now())) { saveWork(); show('map'); } else show('today'); }

// The plan of today in words. Claude gets it with your question.
function context() {
  const now = Date.now(), v = work.view(now), time = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const rows = [...v.list.map((t) => ({ start: t.start, text: `${time(t.start)} task: ${t.title}${t.goal ? ` (goal: ${t.goal})` : ''}, ${t.at >= t.steps.length ? 'done' : `step ${t.at + 1} of ${t.steps.length}: ${t.steps.map((s) => `${s.name} ${s.min} min`).join('; ')}`}` })),
    ...all().filter((e) => !e.plan && dayOf(e.start) === dayOf(now)).map((e) => ({ start: e.start, text: `${e.allDay ? 'all day' : `${time(e.start)} to ${time(e.end)}`} event: ${e.title}` }))].sort((a, b) => a.start - b.start).slice(0, 40);
  const step = v.mode !== 'idle' && v.task?.steps[v.task.at];
  return `It is ${new Date(now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${time(now)}. My plan for today:\n${rows.map((l) => '- ' + l.text).join('\n') || '- nothing planned'}\n${step ? `Now I am in the task "${v.task.title}", step "${step.name}"${step.how ? ` (${step.how})` : ''}.` : 'No task is running now.'}`;
}

// ---- I am stuck
function stopHelp() { help.job?.stop(); help = { block: null, busy: false, text: '', ok: true, job: null }; }
async function askHelp(block) {
  const task = work.task, step = task?.steps[work.at(task)];
  if (!step || !work.active) return;
  help.job?.stop();
  if (block === 3) { help = { block, busy: false, text: '', ok: true, job: null }; return send(); }
  const want = [`I do not know how to start the step "${step.name}". Tell me the one smallest thing that I can do now, in less than 20 words.`,
    `The step "${step.name}" is too big for me. Tell me only the first part of it, for about ${Math.max(5, Math.round(step.min / 3))} minutes, in less than 20 words.`,
    `In the step "${step.name}" I wait for something from another person. Write one short and polite message that I can send to them. Give only the message.`][block];
  const job = claudeAsk.ask(`${context()}\n\n${want}`, { folder: askFolder(), stuck: true });
  help = { block, busy: true, text: '', ok: true, job };
  send();
  const result = await job.answer;
  if (help.job !== job || result.stopped) return;
  help = { block, busy: false, text: result.text, ok: result.ok, job: null };
  if (!result.ok) log('help: ' + (result.log || 'no answer'));
  send();
}
function solve() {
  const { block, text, ok } = help;
  if (block === 3) { work.rest(10, Date.now()); saveWork(); return show('break'); }
  if (!ok || !text) return;
  if (block === 2) clipboard.writeText(text);
  work.tip(block === 2 ? 'Send the message. Then do the part that you can do now.' : text);
  saveWork(); show('map');
  if (block === 2) say('Message copied');
}

// ---- Ask Claude
const askFolder = () => file('ask');
async function ask(question) {
  question = String(question).trim().slice(0, 20000);
  if (!question || talk.running) return;
  const job = claudeAsk.ask(talk.session ? question : `${context()}\n\nMy question: ${question}`, { session: talk.session, folder: askFolder() });
  talk = { ...talk, question, answer: '', ok: true, running: job, since: Date.now() };
  send();
  const result = await job.answer;
  if (talk.running !== job) return;
  talk.running = null;
  if (result.stopped) talk.answer = 'Stopped.';
  else Object.assign(talk, { answer: result.text, ok: result.ok, session: result.session || talk.session });
  if (!result.ok && !result.stopped) log('ask: ' + (result.log || 'no answer'));
  send();
  if (mode !== 'ask' && !result.stopped) addAlert({ kind: 'answer', question, ok: result.ok });
}
function newTalk() {
  const { running } = talk;
  talk = { question: '', answer: '', ok: true, session: null, running: null, since: 0 };
  running?.stop();
  send();
}
// ---- Updates
function updateChanged(info) {
  send();
  drawTray();
  if (info.state === 'ready' && updateTold !== info.version) { updateTold = info.version; addAlert({ kind: 'update', version: info.version }); }
}
function checkNow() {
  pinnedUntil = Date.now() + 6000;
  show('settings');
  updater.check(true);
}

// ---- Settings menu
// The installed app, not the files for developers, can start with Windows.
const canAutoStart = () => process.platform === 'win32' && app.isPackaged;

function menu() {
  const change = (values) => { Object.assign(store, values); save(); place(); for (const w of [win, panel, ring]) w?.setContentProtection(store.hideFromShare); send(); drawTray(); };
  const folders = [...new Set([...notes.vaults(obsidianFile), store.notesFolder].filter(Boolean))];
  return Menu.buildFromTemplate([
    connection === 'connected' ? { label: 'Disconnect Claude Code', click: disconnect } : { label: 'Connect Claude Code', click: connect },
    { label: 'Claude alerts', type: 'checkbox', checked: alerts === 'on', click: () => (alerts === 'on' ? alertsOff() : alertsOn()) },
    { label: 'Show the plan of Claude Code', type: 'checkbox', enabled: alerts === 'on' && planSetting !== 'unreadable', checked: planSetting === 'on', click: () => setPlan(planSetting !== 'on') },
    { type: 'separator' },
    { label: 'New task', click: () => fromMenu('add') },
    { label: 'Ask Claude', click: () => fromMenu('ask') },
    { label: 'Quick note', click: () => fromMenu('note') },
    { label: 'Calendars...', click: () => fromMenu('calendar') },
    { label: 'Save notes in', submenu: [
      ...folders.map((folder) => ({ label: path.basename(folder).replaceAll('&', '&&'), sublabel: folder, type: 'radio', checked: store.notesFolder === folder, click: () => change({ notesFolder: folder }) })),
      { type: 'separator' },
      { label: 'Another folder...', click: chooseFolder }] },
    ...[['Note shortcut', 'note', 'shortcut'], ['Ask shortcut', 'ask', 'askShortcut']].map(([label, name, key]) => ({ label, submenu: [...SHORTCUTS[name], null].map((keys) => ({
      label: keys ? keys + (keys === store[key] && !shortcutOk[name] ? ' (used by another app)' : '') : 'None', type: 'radio', checked: store[key] === keys,
      click: () => { store[key] = keys; setShortcuts(); change({}); } })) })),
    { type: 'separator' },
    { label: 'Position', submenu: ['left', 'centre', 'right'].map((p) => ({
      label: p[0].toUpperCase() + p.slice(1), type: 'radio', checked: store.position === p, click: () => change({ position: p }) })) },
    { label: 'Size of the open notch', submenu: SCALES.map((s) => ({
      label: `${Math.round(s * 100)}%`, type: 'radio', checked: zoom() === s, click: () => change({ scale: s }) })) },
    { label: '24-hour clock', type: 'checkbox', checked: store.clock24, click: () => change({ clock24: !store.clock24 }) },
    { label: 'Hide when I share my screen', type: 'checkbox', checked: store.hideFromShare, click: () => change({ hideFromShare: !store.hideFromShare }) },
    { label: 'Start with Windows', type: 'checkbox', enabled: canAutoStart(), checked: canAutoStart() && app.getLoginItemSettings().openAtLogin,
      click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked }); drawTray(); } },
    { type: 'separator' },
    ...(!updater ? [] : updater.info.state === 'ready'
      ? [{ label: `Restart and update to ${updater.info.version}`, click: () => updater.install() }]
      : [{ label: 'Check for updates', click: checkNow }]),
    { label: `Version ${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: win.isVisible() ? 'Hide the notch' : 'Show the notch', click: () => { setMode('rest'); win.isVisible() ? win.hide() : win.showInactive(); drawTray(); } },
    { label: 'Quit', click: () => app.quit() }
  ]);
}
function drawTray() { tray?.setContextMenu(menu()); }

function makeWindow(page, options) {
  const w = new BrowserWindow({
    ...WIN, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, hasShadow: false, thickFrame: false, alwaysOnTop: true, title: 'Notch', ...options,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false }
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setContentProtection(store.hideFromShare);
  w.on('show', () => w.setContentProtection(store.hideFromShare));
  // The notch never needs the internet, so it blocks every web request.
  const { session } = w.webContents;
  session.setSpellCheckerEnabled(false);
  session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, done) => done({ cancel: true }));
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (event) => event.preventDefault());
  w.webContents.on('render-process-gone', (_event, why) => { log(`${page} stopped: ${why.reason}`); if (why.reason !== 'clean-exit') w.reload(); });
  w.loadFile(path.join(__dirname, page));
  return w;
}
function create() {
  win = makeWindow('index.html', { focusable: false });
  panel = makeWindow('panel.html');
  for (const w of [win, panel]) { clicks.set(w, false); w.setIgnoreMouseEvents(true); }
  // You clicked another app. The text stays in the box for next time.
  // The calendar box stays open, because you copy the links from the browser.
  panel.on('blur', () => { if (PANELS.includes(mode) && mode !== 'calendar' && panel.isVisible() && !busy) setMode('rest'); });
  // On Windows (Electron 45), the notch gets no clicks after you click in the typing window. A fresh page repairs that.
  // You do not see it, because the typing window is on top at that moment. Tested in test/windows.ps1.
  if (process.platform === 'win32') {
    let timer;
    panel.webContents.on('input-event', (_event, input) => { if (input.type === 'mouseUp') { clearTimeout(timer); timer = setTimeout(() => { if (!quitting && !win.isDestroyed()) win.reload(); }, 150); } });
  }
  panel.on('close', (event) => { if (!quitting) { event.preventDefault(); setMode('rest'); } });
  place();
  setRing();
}
function setRing() {
  if (store.corner && !ring) {
    ring = makeWindow('corner.html', { width: 72, height: 72, focusable: false });
    ring.webContents.on('did-finish-load', () => { place(); ring?.showInactive(); send(); });
  } else if (!store.corner && ring) { ring.destroy(); ring = null; }
}

// ---- Spotify
let music = null, looking = false, lookTimer;
const look = new Look();
function newSong(song) {
  if (look.next(song) && mode !== 'open') { // in the open notch you see the song already
    looking = true;
    clearTimeout(lookTimer);
    lookTimer = setTimeout(() => { looking = false; send(); }, LOOK);
  } else if (!song?.playing) looking = false;
  send();
}
function setMusic() {
  music ||= new Music({ dir, onChange: newSong, log: (t) => log('music: ' + t), picture: (bytes) => { const p = nativeImage.createFromBuffer(bytes); return p.isEmpty() ? '' : 'data:image/jpeg;base64,' + p.resize({ width: 96, height: 96, quality: 'good' }).toJPEG(85).toString('base64'); } });
  if (store.music) music.start(); else music.stop();
}
// The uninstaller runs this.
if (process.argv.includes('--clean-up')) {
  attempt('clean-up', () => claude.planOff(claudeSettings, dir));
  attempt('clean-up', () => claude.alertsOff(claudeSettings));
  attempt('clean-up', () => claude.disconnect(claudeSettings));
  if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: false });
  app.exit(0);
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.showInactive(); pinnedUntil = Date.now() + 4000; show(mainPage()); drawTray(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; music?.stop(); work.sleep(Date.now()); saveWork(); });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); talk.running?.stop(); help.job?.stop(); });

  ipcMain.on('ready', () => {
    if (!started) win.showInactive();
    started = true;
    send();
    if (store.version !== app.getVersion()) {
      const updated = Boolean(store.version);
      store.version = app.getVersion();
      save();
      if (updated) addAlert({ kind: 'updated', version: store.version });
    }
    if (firstRun) { firstRun = false; pinnedUntil = Date.now() + 9000; show('home'); }
  });
  ipcMain.on('battery', (_event, value) => {
    battery = value;
    if (value && batteryAlert.next(value)) addAlert({ kind: 'battery', level: value.level });
    else send();
  });
  ipcMain.on('size', (event, value) => {
    const mine = PANELS.includes(mode) ? panel : win;
    if (event.sender !== mine?.webContents || value?.mode !== mode) return;
    size = { width: Math.min(WIN.width, Number(value.width) || 0), height: Math.min(WIN.height, Number(value.height) || 0) }; sizeMode = mode;
  });
  const now = () => Date.now(), pref = (values) => { Object.assign(store, values); save(); place(); send(); drawTray(); };
  const acts = {
    touch: () => { peek = false; }, open: () => show(mainPage()), collapse: () => setMode('rest'),
    home: () => show('home'), today: () => show('today'), usage: () => show('usage'), settings: () => show('settings'), map: () => show('map'), break: () => show('break'), end: () => show('end'),
    plan: (id) => { selected = id; show('plan'); }, claude: () => { jobAt = 0; show('claude'); }, job: () => { jobAt += 1; show('claude'); }, openClaude,
    start: startTask, goOn: () => { work.settle(now()); saveWork(); show('map'); }, pause: () => { work.pause(now()); saveWork(); show('map'); },
    done: () => { if (work.done(now())) { saveWork(); show('win'); } }, undo: () => { if (work.undo(now())) { saveWork(); show('map'); } }, back: (i) => { if (work.goBack(Number(i), now())) { saveWork(); show('map'); } },
    rest: () => { work.rest(store.rest, now()); saveWork(); show('break'); }, resume: () => { const on = work.resume(now()); saveWork(); if (mode === 'alert') setMode('rest'); show(on ? 'map' : 'home'); },
    help: () => { stopHelp(); show('help'); }, block: (i) => askHelp(Number(i)), solve,
    removeTask: (id) => { work.remove(id); saveWork(); show('today'); }, addTask,
    closeDay: () => { work.closeDay(now()); saveWork(); page = 'home'; setMode('rest'); }, copyWeek: () => { clipboard.writeText(work.week(now())); say('Copied. Paste it in your Sunday plan with Claude.'); },
    pet: () => say('Hi, I am Momo. One step at a time.'),
    openNote: () => openPanel('note'), openAsk: () => openPanel('ask'), openAdd: () => openPanel('add'), openCalendar: () => openPanel('calendar'), closePanel,
    closeAlert: () => { if (mode === 'alert') setMode('rest'); }, join: joinMeeting, install: () => updater?.install(),
    connect, alertsOn, 'plan-on': () => setPlan(true), 'plan-off': () => setPlan(false),
    hover: () => pref({ hover: !store.hover }), clock: () => pref({ clock24: !store.clock24 }), corner: () => { pref({ corner: !store.corner }); setRing(); }, music: () => { pref({ music: !store.music }); setMusic(); }, song: (name) => music?.press(name), openMusic: () => shell.openExternal('spotify:').catch(() => {}),
    scale: (s) => { if (SCALES.includes(Number(s))) pref({ scale: Number(s) }); }, restLength: (m) => pref({ rest: [5, 10, 15].includes(Number(m)) ? Number(m) : 5 }),
    share: () => { pref({ hideFromShare: !store.hideFromShare }); for (const w of [win, panel, ring]) w?.setContentProtection(store.hideFromShare); },
    askText: ask, askStop: () => talk.running?.stop(), askNew: newTalk, askCopy: () => { clipboard.writeText(talk.answer); say('Copied'); },
    askTerminal: async () => { if (await claudeAsk.terminal(talk.session, app.getPath('home'))) setMode('rest'); },
    calendarConnect: (v) => connectCalendar(v?.id, v?.link), calendarRemove: removeCalendar, calendarHelp: (id) => { if (HELP[id]) shell.openExternal(HELP[id]); },
    saveNote: (text) => saveNote(String(text).slice(0, 4000)), chooseFolder,
    menu: () => {
      busy = true;
      beforeMenu = foreground.current();
      const w = PANELS.includes(mode) ? panel : win;
      menu().popup({ window: w, callback: () => { busy = false; outside = 0; setTimeout(() => { beforeMenu = null; }, 500); } });
    }
  };
  ipcMain.on('act', (_event, { name, value } = {}) => { if (!Object.hasOwn(acts, name)) return; if (name !== 'touch') { peek = false; lastAct = Date.now(); } acts[name](value); });

  app.whenReady().then(() => {
    fs.mkdirSync(dir, { recursive: true });
    firstRun = load();
    if (firstRun) save();
    work = new Work(store.work);
    work.sleep(Math.min(Date.now(), store.beat + 60000)); // the computer stopped while a task was running
    work.clean(Date.now());
    log(`start ${app.getVersion()} on ${os.release()}, focus ${foreground.ready ? 'ready' : 'off ' + (foreground.error || '')}`);
    connection = claude.status(claudeSettings);
    alerts = claude.alertStatus(claudeSettings);
    planSetting = claude.planStatus(claudeSettings);
    try { claude.refresh(dir); } catch (error) { log('scripts: ' + error.message); }
    create();
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray.png')));
    tray.setToolTip('Notch');
    findNotesFolder();
    setShortcuts();
    if (app.isPackaged) {
      try { updater = updates.start({ app, log, changed: updateChanged }); } catch (error) { log('updater: ' + error.message); }
    }
    drawTray();
    cleanOld();
    readUsage();
    setInterval(watchMouse, 60);
    setInterval(watchWork, 500);
    setInterval(() => { if (mode === 'open' && ['home', 'claude'].includes(page)) send(); }, 2000);
    setInterval(readEvents, 400);
    setInterval(readUsage, 2000);
    setInterval(askLimits, 30000);
    setMusic();
    setTimeout(askLimits, 4000);
    setInterval(send, 15000);
    setInterval(meetingAlert, 15000);
    setInterval(readCalendars, 5 * 60000);
    readCalendars();
    // Other windows that stay on top can cover the notch. This puts it back.
    setInterval(() => { if (win.isVisible() && !busy && !PANELS.includes(mode)) win.moveTop(); }, 3000);
    for (const name of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(name, place);
    powerMonitor.on('suspend', () => { work.sleep(Date.now()); saveWork(); send(); });
    powerMonitor.on('resume', () => { place(); send(); setTimeout(readCalendars, 8000); });
  });
}
