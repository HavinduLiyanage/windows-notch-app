const { contextBridge, ipcRenderer } = require('electron');

const send = (channel) => (value) => ipcRenderer.send(channel, value);
contextBridge.exposeInMainWorld('notch', {
  onState: (fn) => ipcRenderer.on('state', (_event, state) => fn(state)),
  onNoteResult: (fn) => ipcRenderer.on('note-result', (_event, ok) => fn(ok)),
  ready: send('ready'),
  battery: send('battery'),
  connect: send('connect'),
  alertsOn: send('alerts-on'),
  menu: send('menu'),
  closeAlert: send('close-alert'),
  installUpdate: send('install-update'),
  openNote: send('open-note'),
  closeNote: send('close-note'),
  saveNote: send('save-note'),
  chooseFolder: send('choose-folder')
});
