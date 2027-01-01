const { contextBridge, ipcRenderer } = require('electron');

const send = (channel) => (value) => ipcRenderer.send(channel, value);
contextBridge.exposeInMainWorld('notch', {
  ready: send('ready'), battery: send('battery'), size: send('size'),
  act: (name, value) => ipcRenderer.send('act', { name: String(name), value: value ?? null }),
  onState: (fn) => ipcRenderer.on('state', (_event, state) => fn(state)),
  onNoteResult: (fn) => ipcRenderer.on('note-result', (_event, ok) => fn(ok))
});
