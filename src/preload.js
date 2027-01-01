const { contextBridge, ipcRenderer } = require('electron');

const send = (channel) => (value) => ipcRenderer.send(channel, value);
const names = ['ready', 'battery', 'connect', 'alerts-on', 'menu', 'close-alert', 'install-update', 'open-panel', 'close-panel', 'save-note', 'choose-folder',
  'ask', 'ask-stop', 'ask-new', 'ask-height', 'ask-copy', 'ask-terminal', 'calendar-connect', 'calendar-remove', 'calendar-help', 'join'];
const camel = (name) => name.replace(/-(.)/g, (_all, letter) => letter.toUpperCase());

contextBridge.exposeInMainWorld('notch', {
  ...Object.fromEntries(names.map((name) => [camel(name), send(name)])),
  onState: (fn) => ipcRenderer.on('state', (_event, state) => fn(state)),
  onNoteResult: (fn) => ipcRenderer.on('note-result', (_event, ok) => fn(ok))
});
