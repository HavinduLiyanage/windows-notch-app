'use strict';
const $ = (id) => document.getElementById(id);
let state = null, result = '', lastMode = '';

function draw() {
  if (!state) return;
  const { mode, notes } = state, open = mode === 'note';
  if (open && lastMode !== 'note') { result = ''; $('noteText').focus(); $('noteText').select(); }
  lastMode = mode;
  $('shell').dataset.mode = open ? 'note' : 'rest';
  $('noteHelp').textContent = result === 'ok' ? 'Saved' : result === 'bad' ? 'Not saved. Your text is still here. Check the notes folder.' :
    notes ? `Enter saves it to ${notes.file} in ${notes.folder}. Esc closes.` : 'Notch did not find Obsidian.';
  $('noteHelp').parentElement.className = 'help ' + result;
  $('chooseFolder').hidden = Boolean(notes) && result !== 'bad';
  $('noteSave').disabled = !notes;
  const now = new Date(), h = now.getHours();
  $('noteTime').textContent = `${state.clock24 ? String(h).padStart(2, '0') : h % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}`;
}

window.notch.onState((next) => { state = next; draw(); });
window.notch.onNoteResult((ok) => {
  result = ok ? 'ok' : 'bad';
  if (ok) $('noteText').value = '';
  draw();
});
$('noteForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (state?.notes && result !== 'ok' && $('noteText').value.trim()) window.notch.saveNote($('noteText').value);
});
$('noteText').addEventListener('input', () => { if (result) { result = ''; draw(); } });
$('chooseFolder').addEventListener('click', () => window.notch.chooseFolder());
addEventListener('focus', () => $('noteText').focus());
addEventListener('keydown', (event) => { if (event.key === 'Escape') window.notch.closeNote(); });
