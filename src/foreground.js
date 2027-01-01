// Remembers the app you were typing in, and gives the keyboard back to it. Also sees a click in another app.
let user32 = null;
try {
  if (process.platform === 'win32') {
    const lib = require('koffi').load('user32.dll');
    user32 = { get: lib.func('intptr_t GetForegroundWindow()'), set: lib.func('bool SetForegroundWindow(intptr_t window)'),
      exists: lib.func('bool IsWindow(intptr_t window)'), small: lib.func('bool IsIconic(intptr_t window)'), show: lib.func('bool ShowWindow(intptr_t window, int how)'),
      key: lib.func('int16_t GetAsyncKeyState(int key)') };
  }
} catch (error) { module.exports.error = error.message; }

module.exports.ready = Boolean(user32);
module.exports.current = () => { try { return user32 ? user32.get() : null; } catch { return null; } };
module.exports.back = (handle) => { try { return Boolean(user32 && handle && user32.set(handle)); } catch { return false; } };
// Brings the window of Claude Code to the front.
module.exports.open = (handle) => { try { if (!user32 || !handle || !user32.exists(handle)) return false; if (user32.small(handle)) user32.show(handle, 9); return Boolean(user32.set(handle)); } catch { return false; } };
// True when a mouse button is down, or was down since the last look.
module.exports.pressed = () => { try { return Boolean(user32 && [1, 2].filter((button) => user32.key(button) !== 0).length); } catch { return false; } };
