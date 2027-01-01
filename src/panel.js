'use strict';
// The typing window: quick note, Ask Claude, new task and calendars. It has its own window, because the notch never takes the keyboard.
const PAGES = ['note', 'ask', 'add', 'calendar'];
let saved = '', lastPage = '', lastHead = '', lastAnswer = '';
const FIRST = { note: '#noteText', ask: '#askText', add: '#addTitle' };
$('#addBack').innerHTML = ico('ChevronLeft');

function draw() {
  if (!S) return;
  const page = PAGES.includes(S.mode) ? S.mode : '', fresh = page !== lastPage;
  $('#notch').classList.toggle('away', !page);
  lastPage = page;
  if (!page) { told = ''; return; }
  const head = header(page);
  if (head !== lastHead) { $('#head').innerHTML = head; lastHead = head; }
  $('#content').classList.toggle('fresh', fresh);
  for (const el of document.querySelectorAll('.page')) el.classList.toggle('on', el.id === page);
  if (fresh && page === 'note') saved = '';
  if (fresh && page === 'add') { const d = new Date(); $('#addTitle').value = ''; $('#addTime').value = `${two(d.getHours())}:${two(d.getMinutes())}`; }
  drawNote(); drawAsk(); drawCalendars();
  tick(); notice(); fit(620, page);
  if (fresh) focusFirst();
}
function focusFirst() {
  const el = FIRST[S?.mode] ? $(FIRST[S.mode]) : S?.mode === 'calendar' ? [...document.querySelectorAll('.source input')].find((i) => !i.hidden) : null;
  el?.focus({ preventScroll: true });
  if (S?.mode === 'note') el.select();
}

// ---- Quick note
function drawNote() {
  const { notes } = S;
  $('#noteHelp').textContent = saved === 'ok' ? 'Saved' : saved === 'bad' ? 'Not saved. Your text is still here. Check the notes folder.' : notes ? `Enter saves it to ${notes.file} in ${notes.folder}` : 'Notch did not find Obsidian';
  $('#noteHelp').className = saved;
  $('#chooseFolder').hidden = Boolean(notes) && saved !== 'bad';
  $('#noteSave').disabled = !notes;
}
function save() { if (S?.notes && saved !== 'ok' && $('#noteText').value.trim()) window.notch.act('saveNote', $('#noteText').value); }
window.notch.onNoteResult((ok) => { saved = ok ? 'ok' : 'bad'; if (ok) $('#noteText').value = ''; draw(); });
$('#note').addEventListener('submit', (event) => { event.preventDefault(); save(); });
$('#noteText').addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); save(); } });
$('#noteText').addEventListener('input', () => { if (saved) { saved = ''; draw(); } });

// ---- Ask Claude
function drawAsk() {
  const { talk } = S, seconds = Math.round((Date.now() - talk.since) / 1000);
  $('#talk').hidden = !talk.question;
  $('#askHelp').hidden = $('#askIdeas').hidden = Boolean(talk.question);
  $('#question').textContent = talk.question;
  $('#answer').classList.toggle('bad', !talk.ok);
  $('#answer').classList.toggle('thinking', talk.running);
  const text = talk.running ? `Claude is thinking${seconds > 3 ? `, ${seconds} s` : ''}` : talk.answer;
  if (text !== lastAnswer) { $('#answer').textContent = text; if (!talk.running) $('#answer').scrollTop = 0; lastAnswer = text; }
  $('#askButtons').hidden = talk.running || !talk.answer;
  $('#askTerminal').hidden = !talk.canContinue;
  $('#askCopy').hidden = !talk.ok;
  const send = talk.running ? 'Stop' : ico('ArrowUp');
  if ($('#askSend').dataset.now !== String(talk.running)) { $('#askSend').innerHTML = send; $('#askSend').dataset.now = String(talk.running); }
  $('#askText').placeholder = talk.canContinue ? 'Ask more about this' : 'Ask a question';
}
$('#ask').addEventListener('submit', (event) => {
  event.preventDefault();
  if (S.talk.running) return window.notch.act('askStop');
  const text = $('#askText').value.trim();
  if (!text) return;
  $('#askText').value = '';
  window.notch.act('askText', text);
});
for (const b of document.querySelectorAll('[data-ask]')) b.addEventListener('click', () => { window.notch.act('askText', b.dataset.ask); $('#askText').focus({ preventScroll: true }); });
$('#askNew').addEventListener('click', () => $('#askText').focus({ preventScroll: true }));
setInterval(() => { if (S?.mode === 'ask' && S.talk.running) drawAsk(); }, 1000);

// ---- New task
$('#add').addEventListener('submit', (event) => {
  event.preventDefault();
  const title = $('#addTitle').value.trim(), min = Number($('#addMin').value);
  if (!title) return $('#addTitle').focus();
  if (!(min >= 1 && min <= 480)) return $('#addMin').focus();
  window.notch.act('addTask', { title, time: $('#addTime').value, min });
});

// ---- Calendars
function drawCalendars() {
  for (const form of document.querySelectorAll('.source')) {
    const c = S.calendars[form.dataset.id], [input, go, how, text] = ['input', '.go', '.how', 'p'].map((q) => form.querySelector(q));
    input.hidden = how.hidden = c.connected;
    if (c.connected) input.value = '';
    go.textContent = c.connected ? 'Remove' : c.loading ? 'Reading' : 'Connect';
    go.disabled = Boolean(c.loading);
    text.className = c.problem ? 'bad' : c.connected ? 'ok' : '';
    text.textContent = c.problem || (c.connected ? `Connected. ${c.count ?? 0} event${c.count === 1 ? '' : 's'} in the next 7 days.` : '');
  }
}
for (const form of document.querySelectorAll('.source')) {
  const { id } = form.dataset;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (S.calendars[id].connected) window.notch.act('calendarRemove', id);
    else if (form.querySelector('input').value.trim()) window.notch.act('calendarConnect', { id, link: form.querySelector('input').value });
  });
  form.querySelector('.how').addEventListener('click', () => window.notch.act('calendarHelp', id));
}

window.notch.onState((next) => { S = next; draw(); });
new ResizeObserver(() => { if (S && PAGES.includes(S.mode)) fit(620, S.mode); }).observe($('#content'));
addEventListener('focus', () => { if (document.activeElement === document.body) focusFirst(); });
addEventListener('keydown', (event) => { if (event.key === 'Escape') window.notch.act('closePanel'); });
