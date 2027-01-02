// Starts the notch with example calendars, for the Windows test.
const { app, session, shell } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const out = process.env.NOTCH_OUT;
app.setPath('userData', path.join(out, 'example')); app.setPath('appData', path.join(out, 'example'));
fs.mkdirSync(path.join(out, 'example'), { recursive: true });
fs.writeFileSync(path.join(out, 'example', 'settings.json'), '{"hideFromShare":false,"version":"45.8.3"}');
shell.openExternal = async (url) => fs.appendFileSync(path.join(out, 'opened.txt'), url + '\n');
const utc = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
const started = Date.now();
const event = (id, title, minutes, length, more = '') => `BEGIN:VEVENT\r\nUID:${id}\r\nSUMMARY:${title}\r\nDTSTART:${utc(started + minutes * 6e4)}\r\nDTEND:${utc(started + (minutes + length) * 6e4)}\r\n${more}END:VEVENT\r\n`;
const review = event('2', 'Monthly site review', 10, 45, 'LOCATION:Microsoft Teams Meeting\r\nDESCRIPTION:Join https://teams.microsoft.com/l/meetup-join/19%3aabc/0\r\n');
app.whenReady().then(() => session.fromPartition('calendars').protocol.handle('https', (request) => new Response(
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${request.url.includes('google') ? event('1', 'Call with designer', 190, 30) + event('3', 'Client proposal', 60, 50, 'DESCRIPTION:Goal: Send it by 16:00\\n- Collect facts (20 min): Find the prices\\n- Write draft (30 min)\r\n') : review}END:VCALENDAR\r\n`)));
require('../src/music').app = 'electron'; // the test has no Spotify, but a small media app of its own
require('./find.js');
require('../src/main.js');
