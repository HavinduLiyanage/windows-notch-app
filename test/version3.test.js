process.env.TZ = 'Asia/Colombo';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const cal = require('../src/calendar'), asker = require('../src/ask'), claude = require('../src/connect');

const H = 3600000, now = Date.parse('2027-01-04T06:00:00Z'); // Monday 11:30 in Colombo
const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:test',
  'BEGIN:VTIMEZONE', 'TZID:Sri Lanka Standard Time', 'BEGIN:STANDARD', 'DTSTART:16010101T000000', 'TZOFFSETFROM:+0530', 'TZOFFSETTO:+0530', 'END:STANDARD', 'END:VTIMEZONE',
  'BEGIN:VTIMEZONE', 'TZID:Europe/London', 'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0000', 'TZOFFSETTO:+0100', 'DTSTART:19700329T010000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT', 'BEGIN:STANDARD', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0000', 'DTSTART:19701025T020000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD', 'END:VTIMEZONE',
  ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');
const read = (text, more = {}) => cal.meetings(text, { from: now - H, to: now + 8 * 24 * H, ...more }).map((m) => [m.title, new Date(m.start).toISOString().slice(5, 16)]);

test('calendar: time zones from Google and Outlook', () => {
  assert.deepEqual(read(ics(
    ['UID:1', 'SUMMARY:Utc', 'DTSTART:20270104T070000Z', 'DTEND:20270104T073000Z'],
    ['UID:2', 'SUMMARY:Outlook', 'DTSTART;TZID=Sri Lanka Standard Time:20270104T140000', 'DTEND;TZID=Sri Lanka Standard Time:20270104T150000'],
    ['UID:3', 'SUMMARY:London', 'DTSTART;TZID=Europe/London:20270104T090000', 'DTEND;TZID=Europe/London:20270104T093000']
  )), [['Utc', '01-04T07:00'], ['Outlook', '01-04T08:30'], ['London', '01-04T09:00']]);
});
test('calendar: repeating meetings, with skipped, moved and cancelled days', () => {
  const tz = ';TZID=Sri Lanka Standard Time:';
  const list = read(ics(
    ['UID:r', 'SUMMARY:Standup', `DTSTART${tz}20240101T090000`, `DTEND${tz}20240101T091500`, 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', `EXDATE${tz}20270106T090000`],
    ['UID:r', 'SUMMARY:Standup moved', `RECURRENCE-ID${tz}20270107T090000`, `DTSTART${tz}20270107T160000`, `DTEND${tz}20270107T161500`],
    ['UID:r', 'SUMMARY:Standup', 'STATUS:CANCELLED', `RECURRENCE-ID${tz}20270108T090000`, `DTSTART${tz}20270108T090000`, `DTEND${tz}20270108T091500`],
    ['UID:old', 'SUMMARY:Ended', 'DTSTART:20200101T090000Z', 'DTEND:20200101T100000Z', 'RRULE:FREQ=DAILY;UNTIL=20200201T000000Z']
  ));
  assert.deepEqual(list, [['Standup', '01-05T03:30'], ['Standup moved', '01-07T10:30'], ['Standup', '01-11T03:30'], ['Standup', '01-12T03:30']]);
});
test('calendar: leaves out all-day, free, cancelled and declined', () => {
  const at = ['DTSTART:20270104T080000Z', 'DTEND:20270104T090000Z'];
  assert.deepEqual(read(ics(['UID:1', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20270104', 'DTEND;VALUE=DATE:20270105'], ['UID:2', 'SUMMARY:Free', 'TRANSP:TRANSPARENT', ...at],
    ['UID:3', 'SUMMARY:Canceled: Review', ...at], ['UID:4', 'SUMMARY:No', 'ATTENDEE;PARTSTAT=DECLINED:mailto:Me@x.com', ...at], ['UID:5', 'SUMMARY:Broken', 'DTSTART:nonsense'], ['UID:6', 'SUMMARY:Yes', 'ATTENDEE;PARTSTAT=ACCEPTED:mailto:me@x.com', ...at]), { me: 'me@x.com' }), [['Yes', '01-04T08:00']]);
  assert.throws(() => cal.meetings('<html>sign in</html>', { from: 0, to: 1 }), /not a calendar/);
});
test('calendar: finds only real meeting links', () => {
  const teams = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=1';
  assert.equal(cal.joinLink([null, 'Room 4', `Join here <${teams}>, now`]), teams);
  assert.equal(cal.joinLink([`https://eur03.safelinks.protection.outlook.com/?url=${encodeURIComponent(teams)}&data=1`]), teams);
  assert.equal(cal.joinLink(['https://meet.google.com/abc-defg-hij']), 'https://meet.google.com/abc-defg-hij');
  for (const bad of ['https://evil.com/teams.microsoft.com/x', 'https://teams.microsoft.com.evil.com/x', 'http://meet.google.com/a', 'https://notzoom.us/j/1', 'file:///c:/x', 'https://meet.google.com/'])
    { assert.equal(cal.joinLink([bad]), null, bad); assert.equal(cal.isJoin(bad), false); }
  assert.ok(cal.isJoin('https://us02web.zoom.us/j/123?pwd=x'));
});
test('calendar: accepts only Google and Outlook links', () => {
  const g = 'https://calendar.google.com/calendar/ical/me%40x.com/private-123/basic.ics', o = 'https://outlook.office365.com/owa/calendar/a@b.com/c/calendar.ics';
  assert.equal(cal.cleanLink('google', `  ${g}\n`), g); assert.equal(cal.cleanLink('outlook', o.replace('https', 'webcal')), o); assert.equal(cal.ownerOf(g), 'me@x.com');
  for (const [id, bad] of [['google', o], ['outlook', g], ['google', g.replace('https', 'http')], ['google', 'https://evil.com/a.ics'], ['google', 'https://calendar.google.com/calendar/u/0/r'], ['outlook', o.replace('.ics', '.html')], ['google', ''], ['x', g]])
    assert.equal(cal.cleanLink(id, bad), null, bad);
});
test('calendar: both calendars together, next meeting and one alert', () => {
  const m = (title, min, length = 30, join = null) => ({ title, start: now + min * 60000, end: now + (min + length) * 60000, join });
  const list = cal.join([[m('Review', 4)], [m('review', 4, 30, 'https://meet.google.com/a'), m('Later', 90), m('Long', -40, 120)]]);
  assert.equal(list.length, 3);
  assert.equal(cal.next(list, now).join, 'https://meet.google.com/a');
  assert.equal(cal.next(list, now + 13 * 60000).title, 'review'); assert.equal(cal.next(list, now + 15 * 60000).title, 'Later');
  assert.equal(cal.next([], now), null);
  const told = new Set(), s = cal.soon(list, told, now); assert.equal(s.title, 'review');
  told.add(`${s.start}|${s.title}`); assert.equal(cal.soon(list, told, now), null); assert.equal(cal.soon(list, told, now + 86 * 60000).title, 'Later');
});
test('calendar: a very big calendar is fast', () => {
  const many = Array.from({ length: 12000 }, (_, i) => [`UID:${i}`, `SUMMARY:Old ${i}`, 'DTSTART:20220101T090000Z', 'DTEND:20220101T100000Z', 'DESCRIPTION:' + 'x'.repeat(300)]);
  const text = ics(...many, ['UID:n', 'SUMMARY:New', 'DTSTART:20270104T080000Z', 'DTEND:20270104T090000Z']), t = Date.now();
  assert.deepEqual(read(text), [['New', '01-04T08:00']]); assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});

// A pretend Claude Code that answers with what it received
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'notch ask ')), win = process.platform === 'win32';
fs.writeFileSync(path.join(folder, 'fake.js'), `let q='';process.stdin.on('data',d=>q+=d).on('end',()=>{if(q==='slow')return setTimeout(()=>{},60000);
  if(q==='limit')return console.log(JSON.stringify({type:'result',is_error:true,subtype:'success',result:'Limit reached'}));if(q==='crash'){console.error('bad flag');process.exit(1)}
  console.log(JSON.stringify({type:'result',is_error:false,result:JSON.stringify({q,args:process.argv.slice(2),env:process.env.NOTCH_ASK,cwd:process.cwd()}),session_id:'0f8fad5b-d9cb-469f-a165-70867728950e'}))})`);
const bin = path.join(folder, win ? 'claude.cmd' : 'claude');
fs.writeFileSync(bin, win ? '@node "%~dp0fake.js" %*\r\n' : '#!/bin/sh\nexec node "$(dirname "$0")/fake.js" "$@"\n', { mode: 0o755 });
const go = (q, session) => asker.ask(q, { bin, session, folder: path.join(folder, 'work') });
test('ask: the question is safe, and Claude gets only web search', async () => {
  const q = 'Is "50%" & more > less? `$(x)` %PATH% අදහස\nline two', r = await go(q).answer, got = JSON.parse(r.text);
  assert.equal(got.q, q); assert.equal(got.env, '1'); assert.ok(got.cwd.endsWith('work'));
  assert.deepEqual(got.args, asker.args(null)); assert.equal(got.args[got.args.indexOf('--tools') + 1], 'WebSearch');
  assert.equal(r.session, '0f8fad5b-d9cb-469f-a165-70867728950e');
  const more = JSON.parse((await go('more', r.session).answer).text).args; assert.deepEqual(more.slice(-2), ['--resume', r.session]);
  assert.ok(!JSON.parse((await go('x', '1 & calc').answer).text).args.includes('--resume'));
});
test('ask: problems are shown, and Stop works', async () => {
  assert.deepEqual((({ ok, text }) => ({ ok, text }))(await go('limit').answer), { ok: false, text: 'Limit reached' });
  assert.match((await go('crash').answer).text, /bad flag/);
  const slow = go('slow'), t = Date.now(); setTimeout(slow.stop, 400);
  assert.equal((await slow.answer).stopped, true); assert.ok(Date.now() - t < 15000);
});
test('update: old scripts on the computer are replaced', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'notch three ')); fs.writeFileSync(path.join(d, claude.SCRIPT), 'old');
  claude.refresh(d); assert.match(fs.readFileSync(path.join(d, claude.SCRIPT), 'utf8'), /NOTCH_ASK/); assert.ok(!fs.existsSync(path.join(d, claude.EVENTS)));
});
