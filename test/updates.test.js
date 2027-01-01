const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { start } = require('../src/updates');

function setup(result = () => Promise.resolve()) {
  const updater = Object.assign(new EventEmitter(), { calls: 0, installed: null, checkForUpdates() { this.calls++; return result(); }, quitAndInstall(...a) { this.installed = a; } });
  const app = new EventEmitter(), states = [];
  const u = start({ app, log() {}, updater, changed: (i) => states.push(i.state) });
  return { updater, app, states, u };
}
test('updates: finds, downloads, and installs only after a click', () => {
  const { updater, app, states, u } = setup();
  u.install(); assert.equal(updater.installed, null);
  u.check(true); updater.emit('update-available', { version: '9.0.0' }); u.check();
  assert.equal(updater.calls, 1);
  updater.emit('update-downloaded', { version: '9.0.0' });
  updater.emit('error', new Error('later problem'));
  assert.deepEqual(states, ['checking', 'loading', 'ready']); assert.equal(u.info.version, '9.0.0');
  u.install(); assert.deepEqual(updater.installed, [true, true]);
  app.emit('will-quit');
});
test('updates: no internet is not a crash, and it can try again', async () => {
  const { updater, app, u } = setup(() => Promise.reject(new Error('offline')));
  u.check(); await new Promise(setImmediate);
  assert.equal(u.info.state, 'failed'); u.check(); assert.equal(updater.calls, 2);
  app.emit('will-quit');
});
