// Remembers the app you were typing in, and gives the keyboard back to it.
let user32 = null;
try {
  if (process.platform === 'win32') {
    const lib = require('koffi').load('user32.dll');
    user32 = { get: lib.func('intptr_t GetForegroundWindow()'), set: lib.func('bool SetForegroundWindow(intptr_t window)') };
  }
} catch (error) { module.exports.error = error.message; }

module.exports.ready = Boolean(user32);
module.exports.current = () => { try { return user32 ? user32.get() : null; } catch { return null; } };
module.exports.back = (handle) => { try { return Boolean(user32 && handle && user32.set(handle)); } catch { return false; } };
