// A small real media app for the Windows test. It plays silence and tells Windows a song name, like Spotify does.
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs'), path = require('node:path'), out = process.env.NOTCH_OUT;
app.setPath('userData', path.join(out, 'player'));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 300, height: 200, x: 0, y: 500, show: false }); w.showInactive();
  w.webContents.on('console-message', (e) => fs.appendFileSync(path.join(out, 'player.txt'), (e.message ?? '') + '\n'));
  const cover = nativeImage.createFromBitmap(Buffer.alloc(64 * 64 * 4, 200), { width: 64, height: 64 }).toDataURL();
  fs.writeFileSync(path.join(out, 'player.html'), `<title>player</title><script>
    const rate = 8000, n = rate * 60, b = new DataView(new ArrayBuffer(44 + n * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.sin(i / 3) * 300, true);
    const a = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); a.loop = true;
    const song = (title) => { navigator.mediaSession.metadata = new MediaMetadata({ title, artist: 'The Quiet Lamps', artwork: [{ src: '${cover}', sizes: '64x64', type: 'image/png' }] }); };
    a.onplay = () => console.log('play'); a.onpause = () => console.log('pause');
    navigator.mediaSession.setActionHandler('nexttrack', () => { console.log('next'); song('Second song'); });
    navigator.mediaSession.setActionHandler('previoustrack', () => { console.log('back'); song('Morning light'); });
    song('Morning light'); a.play().catch((e) => console.log('problem ' + e));
  </script>`);
  w.loadFile(path.join(out, 'player.html'));
  const flag = path.join(out, 'next-song'), timer = setInterval(() => { if (fs.existsSync(flag)) { clearInterval(timer); w.webContents.executeJavaScript("song('Third song')"); } }, 200);
});
