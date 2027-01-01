// For the tests: tells where a button is on the screen, so that a real mouse can click it.
// GET /?name=Step%20done gives "x y". GET /?text gives all visible words.
const http = require('node:http'), { BrowserWindow } = require('electron');
http.createServer(async (request, answer) => {
  const url = new URL(request.url, 'http://x'), name = url.searchParams.get('name');
  let out = '';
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
