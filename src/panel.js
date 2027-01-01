'use strict';
const $ = (id) => document.getElementById(id);
let state = null, saved = '', lastMode = '', lastAnswer = '';
const first = { note: 'noteText', ask: 'askText' };

function draw() {
  if (!state) return;
  const { mode } = state, fresh = mode !== lastMode;
  $('shell').dataset.mode = ['note', 'ask', 'calendar'].includes(mode) ? mode : 'rest';
  if (fresh && mode === 'note') saved = '';
  const now = new Date(), h = now.getHours();
  for (const el of document.querySelectorAll('.time')) el.textContent = `${state.clock24 ? String(h).padStart(2, '0') : h % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}`;
  drawNote(); drawAsk(); drawCalendars();
  lastMode = mode;
  if (fresh) focusFirst();
}
function focusFirst() {
  const el = first[state?.mode] ? $(first[state.mode]) : state?.mode === 'calendar' ? [...document.querySelectorAll('.source input')].find((i) => !i.hidden) : null;
  el?.focus({ preventScroll: true });
  if (state?.mode === 'note') el.select();
}

// ---- Quick note
function drawNote() {
  const { notes } = state;
  $('noteHelp').textContent = saved === 'ok' ? 'Saved' : saved === 'bad' ? 'Not saved. Your text is still here. Check the notes folder.' :
    notes ? `Enter saves it to ${notes.file} in ${notes.folder}. Esc closes.` : 'Notch did not find Obsidian.';
  $('noteHelp').parentElement.className = 'help ' + saved;
  $('chooseFolder').hidden = Boolean(notes) && saved !== 'bad';
  $('noteSave').disabled = !notes;
}
window.notch.onNoteResult((ok) => { saved = ok ? 'ok' : 'bad'; if (ok) $('noteText').value = ''; draw(); });
$('noteForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (state?.notes && saved !== 'ok' && $('noteText').value.trim()) window.notch.saveNote($('noteText').value);
});
$('noteText').addEventListener('input', () => { if (saved) { saved = ''; draw(); } });
$('chooseFolder').addEventListener('click', () => window.notch.chooseFolder());

// ---- Ask Claude
function drawAsk() {
  const { talk } = state, seconds = Math.round((Date.now() - talk.since) / 1000);
  $('talk').hidden = !talk.question;
  $('question').textContent = talk.question;
  $('answer').classList.toggle('bad', !talk.ok);
  $('answer').classList.toggle('thinking', talk.running);
  const text = talk.running ? `Claude is thinking${seconds > 3 ? `, ${seconds} s` : ''}` : talk.answer;
  if (text !== lastAnswer) { $('answer').textContent = text; if (!talk.running) $('answer').scrollTop = 0; lastAnswer = text; }
  $('answerButtons').hidden = talk.running || !talk.answer;
  $('askTerminal').hidden = !talk.canContinue;
  $('askCopy').hidden = !talk.ok;
  $('askSend').textContent = talk.running ? 'Stop' : 'Ask';
  $('askText').placeholder = talk.canContinue ? 'Ask more about this' : 'Ask a question';
}
$('askForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (state.talk.running) return window.notch.askStop();
  const text = $('askText').value.trim();
  if (!text) return;
  $('askText').value = '';
  window.notch.ask(text);
});
$('askCopy').addEventListener('click', () => { window.notch.askCopy(); $('askCopy').textContent = 'Copied'; setTimeout(() => { $('askCopy').textContent = 'Copy'; }, 1500); });
$('askTerminal').addEventListener('click', () => window.notch.askTerminal());
$('askNew').addEventListener('click', () => { window.notch.askNew(); $('askText').focus(); });
setInterval(() => { if (state?.talk.running) drawAsk(); }, 1000);
// The box grows with the answer.
new ResizeObserver(() => {
  const height = $('askAll').offsetHeight + 24;
  document.documentElement.style.setProperty('--ask', Math.min(480, Math.max(168, height)) + 'px');
  window.notch.askHeight(height);
}).observe($('askAll'));

// ---- Calendars
function drawCalendars() {
  for (const form of document.querySelectorAll('.source')) {
    const c = state.calendars[form.dataset.id], [input, go, how, text] = ['input', '.go', '.how', 'p'].map((q) => form.querySelector(q));
    input.hidden = c.connected;
    how.hidden = c.connected;
    if (c.connected) input.value = '';
    go.textContent = c.connected ? 'Remove' : c.loading ? 'Reading' : 'Connect';
    go.disabled = Boolean(c.loading);
    text.className = c.problem ? 'bad' : c.connected ? 'ok' : '';
    text.textContent = c.problem || (c.connected ? `Connected. ${c.count ?? 0} meeting${c.count === 1 ? '' : 's'} in the next 8 days.` : '');
  }
}
for (const form of document.querySelectorAll('.source')) {
  const { id } = form.dataset;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.calendars[id].connected) window.notch.calendarRemove(id);
    else if (form.querySelector('input').value.trim()) window.notch.calendarConnect({ id, link: form.querySelector('input').value });
  });
  form.querySelector('.how').addEventListener('click', () => window.notch.calendarHelp(id));
}
$('calendarDone').addEventListener('click', () => window.notch.closePanel());

window.notch.onState((next) => { state = next; draw(); });
addEventListener('focus', () => { if (document.activeElement === document.body) focusFirst(); });
addEventListener('keydown', (event) => { if (event.key === 'Escape') window.notch.closePanel(); });
