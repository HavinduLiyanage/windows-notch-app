// Reads the private calendar links (iCal format) and finds the next meetings. Read only.
const ICAL = require('ical.js');

const SOURCES = {
  google: { name: 'Google', hosts: /^calendar\.google\.com$/ },
  outlook: { name: 'Outlook', hosts: /^(outlook\.office365\.com|outlook\.office\.com|outlook\.live\.com)$/ }
};
const JOIN = /^(meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|([a-z0-9-]+\.)?zoom\.us|([a-z0-9-]+\.)?webex\.com)$/;
const DAY = 86400000;

// Accepts only the two calendar services, so a wrong paste does not go to another site.
function cleanLink(source, text) {
  let url;
  try { url = new URL(String(text).trim().replace(/^webcals?:/i, 'https:')); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.port || !SOURCES[source]?.hosts.test(url.hostname)) return null;
  if (!/\.ics$/i.test(url.pathname)) return null;
  return url.href;
}

function joinLink(texts) {
  for (const text of texts) {
    for (const found of String(text || '').match(/https:\/\/[^\s<>"'\\]+/g) || []) {
      try {
        let url = new URL(found.replace(/[).,;\]]+$/, ''));
        // Outlook can wrap a link in its own safety link.
        if (/\.safelinks\.protection\.outlook\.com$/.test(url.hostname)) url = new URL(url.searchParams.get('url'));
        if (url.protocol === 'https:' && JOIN.test(url.hostname) && url.pathname.length > 1) return url.href;
      } catch { /* not a link */ }
    }
  }
  return null;
}

// Big calendars have years of old events. This removes them before the slow part.
function withoutOld(text, from) {
  const limit = new Date(from - 2 * DAY).toISOString().slice(0, 10).replaceAll('-', '');
  return text.replace(/BEGIN:VEVENT\r?\n[\s\S]*?END:VEVENT\r?\n?/g, (event) => {
    if (/^RRULE|^RDATE|^RECURRENCE-ID/m.test(event)) return event;
    const start = /^DTSTART[^:\r\n]*:(\d{8})/m.exec(event), end = /^DTEND[^:\r\n]*:(\d{8})/m.exec(event);
    return start && (end ? end[1] : start[1]) < limit ? '' : event;
  });
}

const clip = (text, size) => { const t = String(text).replace(/\s+/g, ' ').trim(); return t.length > size ? t.slice(0, size - 1).trimEnd() + '\u2026' : t; };
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
function plain(text) {
  return String(text || '').replace(/<li[^>]*>/gi, '\n- ').replace(/<(br|\/p|\/li|\/div|p|div|ul|ol)\b[^>]*>/gi, '\n').replace(/<[^>]{1,2000}>/g, '')
    .replace(/&(?:#(\d{1,6})|(amp|lt|gt|quot|nbsp));/g, (_all, code, name) => (name ? ENTITY[name] : String.fromCodePoint(Math.min(0x10ffff, Number(code)))));
}

// An event is a task when its description has steps. Write one step in each line, with its minutes:
//   Goal: Send the proposal by 16:00
//   - Collect facts (20 min): Find the prices and the client email
function planOf(description) {
  let goal = '', listed = false;
  const steps = [];
  for (const raw of plain(String(description || '').slice(0, 20000)).split(/\r?\n/)) {
    const text = raw.trim(), head = /^(?:goal|finish line)\s*:\s*(.+)$/i.exec(text);
    if (head) { goal = clip(head[1], 160); continue; }
    if (/^steps\s*:?$/i.test(text)) { listed = true; continue; }
    const item = /^(?:[-*\u2022\u2013]|\d{1,2}[.)])\s*(?:\[[ xX]?\]\s*)?(\S.*)$/.exec(text);
    if (!item) continue;
    const timed = /^(.+?)[\s,(-]+(\d{1,3})\s*(?:min|mins|minutes)\b\)?\s*(?:[:|\u2013-]\s*(.+))?$/i.exec(item[1]);
    if (!timed && !listed && !goal) continue;
    const [name, how] = timed ? [timed[1], timed[3]] : item[1].split(/:\s+(.*)/);
    steps.push({ name: clip(name, 48), min: timed ? Math.min(480, Math.max(1, Number(timed[2]))) : 15, how: clip(how || '', 160) });
    if (steps.length === 12) break;
  }
  return steps.length ? { goal, steps } : null;
}

// Everything in the calendar: meetings, tasks, all-day events and free time. Only cancelled and declined events are left out.
function events(text, { from, to, me = '' }) {
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('not a calendar');
  const root = new ICAL.Component(ICAL.parse(withoutOld(text, from)));
  const zones = new Map(root.getAllSubcomponents('vtimezone').map((z) => { const zone = new ICAL.Timezone(z); return [zone.tzid, zone]; }));
  const list = [], all = root.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c, { strictExceptions: false, exceptions: [] }));

  const time = (value, component, name) => {
    const zone = zones.get(component.getFirstProperty(name)?.getParameter('tzid'));
    if (zone && !value.isDate) { value = value.clone(); value.zone = zone; }
    return value.toJSDate().getTime();
  };
  const changed = new Set(all.filter((e) => e.isRecurrenceException()).map((e) => `${e.uid}|${time(e.recurrenceId, e.component, 'recurrence-id')}`));

  for (const e of all) {
    try {
      const c = e.component, get = (name) => c.getFirstPropertyValue(name);
      if (!e.startDate) continue;
      const allDay = e.startDate.isDate;
      if (get('status') === 'CANCELLED' || /^cancell?ed:/i.test(e.summary || '')) continue;
      const free = get('transp') === 'TRANSPARENT' || get('x-microsoft-cdo-busystatus') === 'FREE';
      if (me && c.getAllProperties('attendee').some((a) => String(a.getFirstValue()).toLowerCase() === 'mailto:' + me && a.getParameter('partstat') === 'DECLINED')) continue;
      const start = time(e.startDate, c, 'dtstart'), length = Math.max(0, e.endDate ? time(e.endDate, c, c.getFirstProperty('dtend') ? 'dtend' : 'dtstart') - start : 0);
      const plan = planOf(e.description);
      const add = (at, turn) => {
        if (at + length <= from || at >= to) return;
        list.push({ id: turn ? `${e.uid}|${turn}` : String(e.uid), title: (e.summary || 'Busy').trim(), start: at, end: at + length, allDay, free, plan,
          join: joinLink([get('x-google-conference'), get('x-microsoft-skypeteamsmeetingurl'), get('url'), e.location, e.description]) });
      };
      if (e.isRecurrenceException()) { add(start, time(e.recurrenceId, c, 'recurrence-id')); continue; }
      if (!e.isRecurring()) { add(start); continue; }
      const until = get('rrule')?.until;
      if (until && until.toJSDate().getTime() < from - DAY && !c.getFirstProperty('rdate')) continue;
      const steps = e.iterator();
      for (let i = 0, next; i < 30000 && (next = steps.next()); i++) {
        const at = time(next, c, 'dtstart');
        if (at >= to) break;
        if (!changed.has(`${e.uid}|${at}`)) add(at, at);
      }
    } catch { /* one bad event must not hide the others */ }
  }
  return list.sort((a, b) => a.start - b.start);
}

// Only what you must attend: no all-day events and no free time.
const busy = (list) => list.filter((m) => !m.allDay && !m.free);
const meetings = (text, options) => busy(events(text, options)).map(({ title, start, end, join }) => ({ title, start, end, join }));

// The same meeting can be in both calendars.
function join(lists) {
  const all = new Map();
  for (const m of lists.flat()) {
    const key = `${m.start}|${m.title.toLowerCase()}`, old = all.get(key);
    if (!old) all.set(key, m);
    else if ((!old.join && m.join) || (!old.plan && m.plan)) all.set(key, { ...(old.join || !m.join ? old : m), ...(old.plan || m.plan ? { id: old.plan ? old.id : m.id, plan: old.plan || m.plan } : {}), join: old.join || m.join });
  }
  return [...all.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

// A meeting stays in view for 10 minutes after it starts. Then the next one shows.
function next(list, now) {
  return list.find((m) => m.end > now && m.start > now - 10 * 60000) || null;
}
// One alert, 5 minutes before.
function soon(list, told, now) {
  return list.find((m) => m.start > now - 60000 && m.start - now <= 5 * 60000 && !told.has(`${m.start}|${m.title}`)) || null;
}

const ownerOf = (link) => { try { return decodeURIComponent(/\/ical\/([^/]+)\//.exec(link)?.[1] || '').toLowerCase(); } catch { return ''; } };

module.exports = { SOURCES, cleanLink, joinLink, events, meetings, busy, planOf, join, next, soon, ownerOf, isJoin: (link) => joinLink([link]) === link };
