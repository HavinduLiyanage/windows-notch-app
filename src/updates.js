// Gets new versions from the GitHub page of this project. It sends none of your data.
const HOURS = 4 * 3600000;

// state: off | idle | checking | newest | loading | ready | failed
function start({ app, log, changed, updater = require('electron-updater').autoUpdater }) {
  const info = { state: 'idle', version: null, asked: false };
  const set = (values) => { Object.assign(info, values); changed(info); };
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.disableWebInstaller = true;
  updater.logger = { info() {}, debug() {}, warn: (m) => log('update: ' + m), error: (m) => log('update: ' + (m?.message || m)) };

  updater.on('update-available', (found) => set({ state: 'loading', version: found.version }));
  updater.on('update-not-available', () => set({ state: 'newest' }));
  updater.on('update-downloaded', (found) => { log(`update ${found.version} is ready`); set({ state: 'ready', version: found.version }); });
  updater.on('error', () => { if (info.state !== 'ready') set({ state: 'failed' }); });

  const check = (asked = false) => {
    if (['ready', 'loading', 'checking'].includes(info.state)) { if (asked) set({ asked }); return; }
    set({ state: 'checking', asked });
    Promise.resolve(updater.checkForUpdates()).catch(() => { if (info.state === 'checking') set({ state: 'failed' }); });
  };
  const timers = [setTimeout(check, 15000), setInterval(check, HOURS)];
  app.on('will-quit', () => timers.forEach(clearTimeout));
  return {
    info, check,
    install: () => { if (info.state === 'ready') { log(`installing ${info.version}`); updater.quitAndInstall(true, true); } }
  };
}

module.exports = { start };
