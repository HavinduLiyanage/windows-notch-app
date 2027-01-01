'use strict';
// What both windows share: small drawing helpers, the top row, and the numbers that change each second.
const $ = (q) => document.querySelector(q);
let S = null; // the last state from the main program
const clean = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const two = (n) => String(n).padStart(2, '0');
const clock = (time) => { const d = new Date(time), h = d.getHours(); return S.prefs.clock24 ? `${two(h)}:${two(d.getMinutes())}` : `${h % 12 || 12}:${two(d.getMinutes())}`; };
const count = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600); return (h ? h + ':' : '') + `${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
const length = (min) => (min >= 60 ? Math.floor(min / 60) + 'h ' : '') + (min % 60 || !min ? min % 60 + 'm' : '');
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const when = (time) => (sameDay(time, Date.now()) ? '' : new Date(time).toLocaleDateString('en-US', { weekday: 'short' }) + ' ') + clock(time);
const span = (ms) => { const m = Math.max(1, Math.ceil(ms / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m} min`; };

const ico = (name, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${name === 'Play' || name === 'Pause' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
const btn = (act, label, cls = 'soft', more = '') => `<button type="button" class="${cls}" data-act="${clean(act)}" ${more}>${label}</button>`;
const ib = (act, icon, label) => btn(act, ico(icon), 'icon', `aria-label="${label}" title="${label}"`);
const img = '<img alt="" draggable="false" src="assets/momo.webp">';
function momo(nap) {
  const star = (c) => `<svg aria-hidden="true" viewBox="0 0 20 20" class="twinkle ${c}"><path fill="currentColor" d="M10 0Q11 9 20 10 11 11 10 20 9 11 0 10 9 9 10 0"/></svg>`;
  return btn('pet', img + star('') + star('second') + star('third'), 'momo' + (nap ? ' nap' : ''), 'aria-label="Say hi to Momo" title="Momo"');
}
const claudeMark = `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24">${Array.from({ length: 13 }, (_, i) => `<path fill="currentColor" transform="rotate(${i * 360 / 13} 12 12)" d="M10.7 12 11 ${i % 3 ? 1 : 0}l2.4 .4L13 12Z"/>`).join('')}</svg>`;
const left = (w) => (w.state === 'live' ? w.left : null);
function rings(size = 21) {
  const { session, week } = S.usage, low = session.state === 'live' && session.left <= 20;
  const one = (r, value, tone) => `<circle cx="50" cy="50" r="${r}" stroke="#373738"/>${value ? `<circle cx="50" cy="50" r="${r}" stroke="${tone}" pathLength="100" stroke-dasharray="${value} 100"/>` : ''}`;
  return `<svg aria-hidden="true" class="rings" width="${size}" height="${size}" viewBox="0 0 100 100"><g transform="rotate(-90,50,50)" fill="none" stroke-width="11" stroke-linecap="round">${one(42, left(session), low ? '#ff7a6b' : '#ffb08a')}${one(26, left(week), '#8fa6ff')}</g>${size > 40 ? `<text x="50" y="56" fill="white" font-size="${session.state === 'live' ? 16 : 12}" text-anchor="middle">${session.state === 'live' ? session.left : session.state === 'reset' ? 'New' : '-'}</text>` : ''}</svg>`;
}
const percent = () => ({ live: `${S.usage.session.left}%`, reset: 'New' }[S.usage.session.state] || '-');
function power() {
  const b = S.battery;
  if (!b) return '';
  const low = b.level <= 20 && !b.charging;
  return `<span class="row power" style="gap:6px" title="Battery${b.charging ? ', charging' : ''}"><svg width="23" height="13" viewBox="0 0 25 13" fill="none"><rect x=".7" y=".7" width="21" height="11.6" rx="3" stroke="#99999e" stroke-width="1.3"/><rect x="3" y="3" rx="1.2" width="${Math.max(1.5, 16 * b.level / 100)}" height="7" fill="${low ? '#ff7a6b' : b.charging ? '#7fdcae' : '#efefef'}"/><path d="M24 5v3" stroke="#99999e" stroke-width="1.8" stroke-linecap="round"/></svg>${b.level}%</span><span class="vertical"></span>`;
}
const line = '<span class="vertical"></span>';
function header(page) {
  const typing = ['note', 'ask', 'calendar', 'add'].includes(page), quick = ['map', 'claude'].includes(page);
  return `<header class="between top"><div class="clock">${page === 'home' ? '' : ib('home', 'House', 'Home') + line}<span class="time" data-clock></span>${line}<span data-date></span></div>
    <div class="row tools">${quick ? `<span class="quick">${ib('today', 'CalendarDays', 'Today')}${ib('openNote', 'SquarePen', 'Quick note')}${ib('openAsk', 'Sparkles', 'Ask Claude')}</span>` : ''}${btn('usage', rings() + percent(), 'chip', 'title="Claude usage" aria-label="Claude usage"')}${line}${power()}${ib('settings', 'Settings', 'Settings')}${typing ? ib('closePanel', 'X', 'Close') : ib('collapse', 'ChevronUp', 'Close')}</div></header>`;
}
const heading = (title, more = '', back = '') => `<div class="between heading"><div class="row grow">${back ? ib(back, 'ChevronLeft', 'Back') : ''}<h2 class="grow two">${title}</h2></div>${more}</div>`;

// The numbers that change each second.
function put(q, text) { for (const el of document.querySelectorAll(q)) if (el.textContent !== text) el.textContent = text; }
const spent = (now) => S.work.spent + (S.work.since ? now - S.work.since : 0);
function tick() {
  if (!S) return;
  const now = Date.now(), w = S.work, step = w.task?.steps[w.task.at];
  put('[data-clock]', clock(now));
  put('[data-date]', new Date(now).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }));
  put('[data-timer]', w.mode === 'break' ? count(Math.max(0, w.due - now + 999)) : count(spent(now)));
  const over = step ? spent(now) - step.min * 60000 : 0;
  if (step) put('[data-budget]', w.mode === 'paused' ? 'Paused' : over >= 60000 ? `${Math.floor(over / 60000)} min over` : `of ${step.min} min`);
  $('#notch')?.classList.toggle('over', w.mode !== 'break' && w.mode !== 'idle' && over >= 60000);
  for (const el of document.querySelectorAll('[data-since]')) { const text = count(now - Number(el.dataset.since)); if (el.textContent !== text) el.textContent = text; }
}
(function everySecond() { tick(); setTimeout(everySecond, 1000 - Date.now() % 1000 + 5); })();

// Each button has a name, and sometimes a value: data-act="start" data-value="id".
document.addEventListener('click', (event) => {
  const b = event.target.closest('[data-act]');
  if (!b || b.disabled) return;
  if (b.dataset.act === 'pet') { b.classList.remove('bop'); void b.offsetWidth; b.classList.add('bop'); }
  window.notch.act(b.dataset.act, b.dataset.value ?? null);
});
addEventListener('contextmenu', (event) => { if (!event.target.closest('input,textarea,.answer')) { event.preventDefault(); window.notch.act('menu'); } });
function notice() { const n = $('#notice'), text = S.notice || ''; if (n.textContent !== text) n.textContent = text; }

// Tells the main program how big the black shape is, so that clicks beside it go to the app behind it.
let told = '';
function fit(width, mode) {
  const { zoom } = S.prefs;
  document.body.style.zoom = zoom;
  document.documentElement.style.setProperty('--zoom', zoom);
  const height = Math.min(580, $('#content').offsetHeight);
  $('#shell').style.height = height + 'px';
  document.documentElement.style.setProperty('--height', height + 'px');
  const now = `${mode}|${width}|${height}|${zoom}`;
  if (now !== told) { told = now; window.notch.size({ width: mode === 'rest' ? width : width * zoom, height: height * zoom, mode }); }
}
