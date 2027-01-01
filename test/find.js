// For the tests: tells where a button is on the screen, so that a real mouse can click it.
// GET /?name=Step%20done gives "x y". GET /?text gives all visible words.
const http = require('node:http'), { app, BrowserWindow, ipcMain } = require('electron');
const seen = [], note = (text) => { seen.push(`${new Date().toISOString().slice(17, 23)} ${text}`); if (seen.length > 40) seen.shift(); };
const ignore = BrowserWindow.prototype.setIgnoreMouseEvents;
BrowserWindow.prototype.setIgnoreMouseEvents = function (on, more) { note(`${this.webContents.getTitle()} lets clicks ${on ? 'pass' : 'in'}`); return ignore.call(this, on, more); };
let after = -1;
const top = () => BrowserWindow.getAllWindows().find((w) => w.webContents.getTitle() === 'Notch');
ipcMain.on('act', (_event, a) => { note(`act ${a?.name}`); if (a?.name === 'closePanel' && after >= 0) setTimeout(() => top().reload(), after); });
app.on('web-contents-created', (_event, w) => w.on('did-finish-load', () => note(`${w.getTitle()} loaded`)));
ipcMain.on('size', (_event, a) => note(`size ${a?.mode} ${a?.width}x${a?.height}`));
app.on('web-contents-created', (_event, w) => w.on('input-event', (_e, input) => { if (/Down|Up|Context/.test(input.type)) note(`${w.getTitle()} ${input.type} ${input.button || ''} ${input.x},${input.y}`); }));
http.createServer(async (request, answer) => {
  const url = new URL(request.url, 'http://x'), name = url.searchParams.get('name');
  let out = '';
  const fix = url.searchParams.get('fix');
  if (fix) {
    const all = BrowserWindow.getAllWindows(), panel = all.find((w) => w.webContents.getTitle() === 'Notch panel'), { Menu } = require('electron');
    if (/^after/.test(fix)) after = Number(fix.slice(5));
    if (fix === 'reload') { top().reload(); await new Promise((ok) => setTimeout(ok, 1500)); }
    if (fix === 'winmenu') Menu.buildFromTemplate([{ label: 'Plain one' }, { label: 'Two' }]).popup({ window: top() });
    if (fix === 'panelmenu') { panel.showInactive(); Menu.buildFromTemplate([{ label: 'Plain one' }, { label: 'Two' }]).popup({ window: panel, callback: () => panel.hide() }); }
    return answer.end('done');
  }
  if (url.search === '?seen') return answer.end(seen.join('\n') + '\n' + BrowserWindow.getAllWindows().map((w) => `${w.getTitle()} visible ${w.isVisible()} ${JSON.stringify(w.getBounds())}`).join('\n'));
  for (const w of BrowserWindow.getAllWindows()) {
    if (out || !/^Notch( panel)?$/.test(w.webContents.getTitle())) continue;
    const r = await w.webContents.executeJavaScript(`(() => {
      if (document.querySelector('#notch').classList.contains('away')) return null;
      if (${name === null}) return document.querySelector('#content').innerText;
      const shown = [...document.querySelectorAll('button,input,textarea')].filter((e) => e.getClientRects().length);
      const e = shown.find((b) => [b.getAttribute('aria-label'), b.id, b.innerText.trim()].includes(${JSON.stringify(name)})) || shown.find((b) => b.innerText.includes(${JSON.stringify(name)}));
      if (!e) return null;
      const box = e.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2];
    })()`);
    if (Array.isArray(r)) { const [x, y] = w.getPosition(); out = `${Math.round(x + r[0])} ${Math.round(y + r[1])}`; } else if (r) out = r;
  }
  answer.end(out);
}).listen(9555, '127.0.0.1');
