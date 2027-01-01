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
const { inside, Hover, BatteryAlert, limitAlert, windowX } = require('./rules');

const WIN = { width: 680, height: 316 };
const SIZES = { rest: [188, 32], open: [620, 290], alert: [440, 72], note: [620, 160], ask: [620, 168], calendar: [620, 270] };
const PANELS = ['note', 'ask', 'calendar'];
const ALERT_TIME = { needs: 10000, done: 6000, limit: 8000, battery: 8000, update: 12000, updated: 6000, meeting: 20000, answer: 10000 };
const SHORTCUTS = { note: ['Ctrl+Alt+N', 'Ctrl+Alt+J'], ask: ['Ctrl+Alt+A', 'Ctrl+Alt+K'] };
const HELP = { google: 'https://support.google.com/calendar/answer/37648', outlook: 'https://support.microsoft.com/office/share-your-calendar-in-outlook-com-or-outlook-on-the-web-7ecef8ae-139c-40d9-bae2-a23977ee58d5' };

app.commandLine.appendSwitch('disable-component-update');
const dir = app.getPath('userData');
const file = (name) => path.join(dir, name);
const claudeSettings = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
const obsidianFile = path.join(app.getPath('appData'), 'obsidian', 'obsidian.json');

const defaults = { clock24: true, position: 'centre', hideFromShare: true, known: {}, toldLimit: null, sessions: {}, notesFolder: null, version: null, shortcut: SHORTCUTS.note[0], askShortcut: SHORTCUTS.ask[0], calendars: {} };
let store = defaults, win, panel, tray, mode = 'rest', battery = null, connection = 'free', alerts = 'off', message = '';
let quitting = false, alertTimer, alertNow = null, waiting = [], unseen = null, pinnedUntil = 0, busy = false, typingIn = null, shortcutOk = {}, firstRun = false, updater = null, updateTold = null;
const meetings = { google: null, outlook: null }, calendarInfo = {}, toldMeetings = new Set();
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

// The status line script changes these files after each answer, so they show that a session is alive.
function signs() {
  const found = {};
  for (const id of Object.keys(store.sessions)) {
    try { found[id] = fs.statSync(file(`seen-${id}.txt`)).mtimeMs; } catch { /* no answer yet */ }
  }
  return found;
}

function send() {
  if (!win || win.isDestroyed()) return;
  const task = alerts === 'on' ? activity.summary(store.sessions, signs(), Date.now()) : null;
  if (unseen === 'needs' && task?.state !== 'needs') unseen = null;
  const state = {
    mode, clock24: store.clock24, battery, connection, alerts, message, task, alert: alertNow,
    dot: task?.state === 'needs' ? 'needs' : unseen,
    shortcut: shortcutOk.note ? store.shortcut.replaceAll('+', ' + ') : '', askShortcut: shortcutOk.ask ? store.askShortcut.replaceAll('+', ' + ') : '',
    meeting: calendar.next(calendar.join([meetings.google || [], meetings.outlook || []]), Date.now()),
    calendars: Object.fromEntries(Object.keys(calendar.SOURCES).map((id) => [id, { connected: Boolean(store.calendars[id]), ...calendarInfo[id] }])),
    talk: { question: talk.question, answer: talk.answer, ok: talk.ok, running: Boolean(talk.running), since: talk.since, canContinue: Boolean(talk.session) },
    notes: store.notesFolder ? { file: notes.FILE, folder: path.basename(store.notesFolder) } : null,
    update: updater && { ...updater.info }, version: app.getVersion(),
    usage: usage.view(store.known, Date.now() / 1000)
  };
  for (const w of [win, panel]) if (w && !w.isDestroyed()) w.webContents.send('state', state);
}

function setMode(next) {
  if (mode === next) return;
  const last = mode;
  mode = next;
  if (PANELS.includes(last) && !PANELS.includes(mode)) hidePanel();
  if (last === 'alert') { clearTimeout(alertTimer); alertNow = null; }
  // When the notch is small, clicks go to the app behind it.
  win.setIgnoreMouseEvents(mode === 'rest' || PANELS.includes(mode));
  if (PANELS.includes(mode)) place();
  if (mode === 'open') unseen = null;
  else message = '';
  send();
  if (mode === 'rest' && waiting.length) setTimeout(nextAlert, 600);
}

// ---- Alerts
function addAlert(alert) {
  if (alert.kind === 'done' || alert.kind === 'needs') {
    // While the notch is open you can already see it.
    if (mode === 'open') return send();
    unseen = alert.kind;
  }
  waiting = waiting.filter((w) => w.kind !== alert.kind);
  waiting.push(alert);
  nextAlert();
}
function nextAlert() {
  if (mode !== 'rest' || !waiting.length || !win.isVisible()) return send();
  waiting = waiting.filter((w) => w.kind !== 'meeting' || w.start > Date.now() - 10 * 60000);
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
function notchBox() {
  const [x, y] = win.getPosition(), [width, height] = SIZES[mode];
  return { x: x + (WIN.width - width) / 2, y, width, height };
}
function place() {
  if (!win || win.isDestroyed()) return;
  const area = screen.getPrimaryDisplay().bounds;
  const box = { x: windowX(area, WIN.width, store.position), y: area.y, ...WIN };
  win.setBounds(box);
  panel?.setBounds({ ...box, height: (SIZES[PANELS.includes(mode) ? mode : 'note'])[1] + 12 });
}
function watchMouse() {
  if (!win || win.isDestroyed() || !win.isVisible() || busy) return;
  if (mode === 'alert' || PANELS.includes(mode)) return; // they stay still, so you can click and type
  const over = inside(screen.getCursorScreenPoint(), notchBox());
  if (mode === 'open' && !over && Date.now() < pinnedUntil) return;
  const open = hover.next(mode === 'open', over, Date.now());
  if (open && mode === 'rest') setMode('open');
  if (!open && mode === 'open') setMode('rest');
}

// ---- Claude Code
let lastRead = '';
function readUsage() {
  let text;
  try { text = fs.readFileSync(file('usage.json'), 'utf8').replace(/^\uFEFF/, ''); } catch { return; }
  if (text === lastRead) return;
  lastRead = text;
  try {
    store.known = usage.merge(store.known, JSON.parse(text));
    const { session } = usage.view(store.known, Date.now() / 1000), told = limitAlert(session, store.toldLimit);
    if (told) store.toldLimit = told;
    save();
    send();
    if (told) addAlert({ kind: 'limit', left: session.left, resetsAt: session.resetsAt });
  } catch (error) { log('usage: ' + error.message); }
}
function readEvents() {
  let names;
  try { names = fs.readdirSync(file('events')).filter((n) => n.endsWith('.json')).sort(); } catch { return; }
  if (!names.length) return;
  const found = [];
  for (const name of names) {
    const full = path.join(file('events'), name);
    try {
      const event = JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, ''));
      const result = activity.apply(store.sessions, event, Date.now());
      store.sessions = result.sessions;
      if (result.alert) found.push(result.alert);
    } catch (error) { log('event: ' + error.message); }
    try { fs.unlinkSync(full); } catch (error) { log('event file: ' + error.message); }
  }
  save();
  send();
  if (alerts === 'on') found.forEach(addAlert);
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
  connected: 'Connected. Open Claude Code in a terminal and send a message.',
  taken: 'Claude Code already has a status line, so Notch did not change it.',
  unreadable: 'Notch could not read the Claude Code settings, so it changed nothing.',
  failed: 'Notch could not connect. Send me notch.log and I can look.'
};
function refresh() {
  connection = claude.status(claudeSettings);
  alerts = claude.alertStatus(claudeSettings);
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
  setMode('open');
  message = words[result];
  refresh();
}
function alertsOn() {
  const result = attempt('alerts', () => claude.alertsOn(claudeSettings, dir));
  if (result !== 'on') { message = words[result]; pinnedUntil = Date.now() + 7000; setMode('open'); }
  refresh();
}
function alertsOff() {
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
  if (!PANELS.includes(mode)) typingIn = from || foreground.current();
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
  if (ok) setTimeout(() => { if (mode === 'note') setMode('rest'); }, 1100);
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
  const now = Date.now();
  return calendar.meetings(text, { from: now - 3600000, to: now + 8 * 86400000, me: id === 'google' ? calendar.ownerOf(link) : '' });
}
const why = (error) => (error.message === 'link' ? 'The link does not work. Copy it again.' : error.message === 'not a calendar' ? 'This link has no calendar.' : 'Could not read it. Check the internet connection.');
async function readCalendars() {
  for (const id of Object.keys(calendar.SOURCES)) {
    if (!store.calendars[id]) continue;
    try {
      const { result } = await safeStorage.decryptStringAsync(Buffer.from(store.calendars[id], 'base64'));
      const found = await readCalendar(id, result);
      if (!store.calendars[id]) continue; // removed while it was loading
      meetings[id] = found;
      calendarInfo[id] = { count: found.length, readAt: Date.now() };
    } catch (error) {
      if (!calendarInfo[id]?.problem) log(`calendar ${id}: ${/^(link|not a calendar|too big|code \d+)$/.test(error.message) ? error.message : error.name}`);
      calendarInfo[id] = { ...calendarInfo[id], problem: why(error) };
    }
  }
  send();
  meetingAlert();
}
async function connectCalendar(id, text) {
  if (!calendar.SOURCES[id]) return;
  const link = calendar.cleanLink(id, text);
  if (!link) { calendarInfo[id] = { problem: `This is not a ${calendar.SOURCES[id].name} calendar link. It must end with .ics` }; return send(); }
  calendarInfo[id] = { loading: true }; send();
  try {
    const found = await readCalendar(id, link);
    store.calendars = { ...store.calendars, [id]: (await safeStorage.encryptStringAsync(link)).toString('base64') };
    meetings[id] = found;
    calendarInfo[id] = { count: found.length, readAt: Date.now() };
    save(); log(`calendar ${id}: connected`);
  } catch (error) { calendarInfo[id] = { problem: why(error) }; log(`calendar ${id}: not connected, ${error.name}`); }
  send(); meetingAlert();
}
function removeCalendar(id) {
  if (!calendar.SOURCES[id]) return;
  store.calendars = { ...store.calendars }; delete store.calendars[id];
  meetings[id] = null; calendarInfo[id] = {};
  save(); send();
}
function meetingAlert() {
  const list = calendar.join([meetings.google || [], meetings.outlook || []]), m = calendar.soon(list, toldMeetings, Date.now());
  if (!m) return;
  toldMeetings.add(`${m.start}|${m.title}`);
  addAlert({ kind: 'meeting', title: m.title, start: m.start, join: m.join });
}
function joinMeeting(link) {
  if (!calendar.isJoin(link)) return;
  shell.openExternal(link);
  setMode('rest');
}

// ---- Ask Claude
const askFolder = () => file('ask');
async function ask(question) {
  question = String(question).trim().slice(0, 20000);
  if (!question || talk.running) return;
  const job = claudeAsk.ask(question, { session: talk.session, folder: askFolder() });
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
function askHeight(height) {
  const next = Math.round(Math.min(480, Math.max(168, Number(height) || 168)));
  if (SIZES.ask[1] === next) return;
  SIZES.ask = [620, next];
  if (mode === 'ask') place();
}

// ---- Updates
function updateChanged(info) {
  send();
  drawTray();
  if (info.state === 'ready' && updateTold !== info.version) { updateTold = info.version; addAlert({ kind: 'update', version: info.version }); }
}
function checkNow() {
  pinnedUntil = Date.now() + 6000;
  setMode('open');
  updater.check(true);
}

// ---- Settings menu
// The installed app, not the files for developers, can start with Windows.
const canAutoStart = () => process.platform === 'win32' && app.isPackaged;

function menu() {
  const change = (values) => { Object.assign(store, values); save(); place(); for (const w of [win, panel]) w.setContentProtection(store.hideFromShare); send(); drawTray(); };
  const folders = [...new Set([...notes.vaults(obsidianFile), store.notesFolder].filter(Boolean))];
  return Menu.buildFromTemplate([
    connection === 'connected' ? { label: 'Disconnect Claude Code', click: disconnect } : { label: 'Connect Claude Code', click: connect },
    { label: 'Claude alerts', type: 'checkbox', checked: alerts === 'on', click: () => (alerts === 'on' ? alertsOff() : alertsOn()) },
    { type: 'separator' },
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
  win.setIgnoreMouseEvents(true);
  panel = makeWindow('panel.html', { height: SIZES.note[1] + 12 });
  // You clicked another app. The text stays in the box for next time.
  // The calendar box stays open, because you copy the links from the browser.
  panel.on('blur', () => { if (PANELS.includes(mode) && mode !== 'calendar' && panel.isVisible() && !busy) setMode('rest'); });
  panel.on('close', (event) => { if (!quitting) { event.preventDefault(); setMode('rest'); } });
  place();
}

// The uninstaller runs this.
if (process.argv.includes('--clean-up')) {
  attempt('clean-up', () => claude.alertsOff(claudeSettings));
  attempt('clean-up', () => claude.disconnect(claudeSettings));
  if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: false });
  app.exit(0);
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.showInactive(); pinnedUntil = Date.now() + 4000; setMode('open'); drawTray(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); talk.running?.stop(); });

  ipcMain.on('ready', () => {
    win.showInactive();
    send();
    if (store.version !== app.getVersion()) {
      const updated = Boolean(store.version);
      store.version = app.getVersion();
      save();
      if (updated) addAlert({ kind: 'updated', version: store.version });
    }
    if (firstRun) { firstRun = false; pinnedUntil = Date.now() + 9000; setMode('open'); }
  });
  ipcMain.on('battery', (_event, value) => {
    battery = value;
    if (value && batteryAlert.next(value)) addAlert({ kind: 'battery', level: value.level });
    else send();
  });
  ipcMain.on('connect', connect);
  ipcMain.on('alerts-on', alertsOn);
  ipcMain.on('close-alert', () => setMode('rest'));
  ipcMain.on('install-update', () => updater?.install());
  ipcMain.on('close-panel', () => { if (PANELS.includes(mode)) setMode('rest'); });
  ipcMain.on('open-panel', (_event, name) => { if (PANELS.includes(name)) openPanel(name); });
  ipcMain.on('ask', (_event, text) => ask(text));
  ipcMain.on('ask-stop', () => talk.running?.stop());
  ipcMain.on('ask-new', newTalk);
  ipcMain.on('ask-height', (_event, height) => askHeight(height));
  ipcMain.on('ask-copy', () => clipboard.writeText(talk.answer));
  ipcMain.on('ask-terminal', async () => { if (await claudeAsk.terminal(talk.session, app.getPath('home'))) setMode('rest'); });
  ipcMain.on('calendar-connect', (_event, { id, link }) => connectCalendar(id, link));
  ipcMain.on('calendar-remove', (_event, id) => removeCalendar(id));
  ipcMain.on('calendar-help', (_event, id) => { if (HELP[id]) shell.openExternal(HELP[id]); });
  ipcMain.on('join', (_event, link) => joinMeeting(link));
  ipcMain.on('save-note', (_event, text) => saveNote(String(text).slice(0, 4000)));
  ipcMain.on('choose-folder', chooseFolder);
  ipcMain.on('menu', () => {
    busy = true;
    beforeMenu = foreground.current();
    menu().popup({ window: win, callback: () => { busy = false; setTimeout(() => { beforeMenu = null; }, 500); } });
  });

  app.whenReady().then(() => {
    fs.mkdirSync(dir, { recursive: true });
    firstRun = load();
    if (firstRun) save();
    log(`start ${app.getVersion()} on ${os.release()}, focus ${foreground.ready ? 'ready' : 'off ' + (foreground.error || '')}`);
    connection = claude.status(claudeSettings);
    alerts = claude.alertStatus(claudeSettings);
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
    setInterval(readEvents, 400);
    setInterval(readUsage, 2000);
    setInterval(send, 15000);
    setInterval(meetingAlert, 15000);
    setInterval(readCalendars, 5 * 60000);
    readCalendars();
    // Other windows that stay on top can cover the notch. This puts it back.
    setInterval(() => { if (win.isVisible() && !busy && !PANELS.includes(mode)) win.moveTop(); }, 3000);
    for (const name of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(name, place);
    powerMonitor.on('resume', () => { place(); send(); setTimeout(readCalendars, 8000); });
  });
}
