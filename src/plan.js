// The plan of Claude Code: its steps, and what it does right now.
const fs = require('node:fs');
const path = require('node:path');

const short = (text, size) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > size ? t.slice(0, size - 1).trimEnd() + '\u2026' : t; };
const open = (steps) => (steps || []).some((s) => s.state !== 'completed');
const STATES = ['pending', 'in_progress', 'completed'];

// Adds one event of the plan script to what is known about a session.
function apply(old, event) {
  const plan = { goal: '', steps: [], path: '', ...old }, at = Number(event.time), input = event.input || {};
  if (event.path) plan.path = String(event.path);
  if (!event.tool) {
    // A short "yes, go on" must not replace the goal of work that is still open.
    if (!open(plan.steps)) { plan.goal = short(event.prompt, 160); plan.steps = []; }
    return plan;
  }
  let steps = plan.steps.map((s) => ({ ...s }));
  if (event.tool === 'TodoWrite' && Array.isArray(input.todos)) {
    steps = input.todos.slice(0, 40).map((t, i) => {
      const state = STATES.includes(t?.status) ? t.status : 'pending', text = short(t?.content, 60), before = steps[i];
      return { id: String(i + 1), name: text, doing: short(t?.activeForm, 90), state, since: before?.name === text && before.state === state ? before.since : at };
    });
  }
  if (event.tool === 'TaskCreate') {
    const id = idOf(event.response), text = short(input.subject, 60);
    if (id && text && !steps.some((s) => s.id === id)) {
      if (steps.length && !open(steps)) steps = [];
      if (steps.length < 40) steps.push({ id, name: text, doing: short(input.activeForm ?? input.active_form, 90), state: 'pending', since: at });
    }
  }
  if (event.tool === 'TaskUpdate') {
    const id = String(input.taskId ?? input.id ?? input.task_id ?? ''), step = steps.find((s) => s.id === id);
    if (step) {
      if (input.status === 'deleted') steps = steps.filter((s) => s !== step);
      else if (STATES.includes(input.status) && input.status !== step.state) { step.state = input.status; step.since = at; }
      if (input.subject) step.name = short(input.subject, 60);
      if (input.activeForm ?? input.active_form) step.doing = short(input.activeForm ?? input.active_form, 90);
    }
  }
  plan.steps = steps;
  return plan;
}
function idOf(response) {
  if (response?.task?.id != null) return String(response.task.id);
  return /#(\d+)/.exec(typeof response === 'string' ? response : JSON.stringify(response ?? ''))?.[1] || null;
}
// The step that Claude is in. With no step in progress, it is the first one that is still open. -1 when all are done.
function current(steps) {
  const list = steps || [], now = list.findIndex((s) => s.state === 'in_progress');
  return now >= 0 ? now : list.findIndex((s) => s.state !== 'completed');
}

// What Claude does now comes from the last lines of its own session file on this computer.
// The form of that file can change, so "nothing found" is normal here.
const nameOf = (file) => short(String(file || '').split(/[\\/]/).pop(), 40) || 'a file';
function words(tool, input) {
  if (/^(Edit|MultiEdit|NotebookEdit)$/.test(tool)) return `Editing ${nameOf(input.file_path || input.notebook_path)}`;
  if (tool === 'Write') return `Writing ${nameOf(input.file_path)}`;
  if (tool === 'Read') return `Reading ${nameOf(input.file_path)}`;
  if (/^(Bash|PowerShell)$/.test(tool)) return short(input.description, 70) || 'Running a command';
  if (/^(Grep|Glob)$/.test(tool)) return 'Searching the files';
  if (tool === 'WebSearch') return 'Searching the web';
  if (tool === 'WebFetch') return 'Reading a web page';
  if (/^(Task|Agent)$/.test(tool)) return short(input.description ? `Helper: ${input.description}` : 'A helper is working', 70);
  if (/^mcp__/.test(tool)) return 'Using a connected app';
  return null;
}
function lastAction(text) {
  for (const line of String(text).split('\n').reverse()) {
    if (!line.includes('"assistant"')) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (entry?.type !== 'assistant' || entry.isSidechain || !Array.isArray(entry.message?.content)) continue;
    for (const part of [...entry.message.content].reverse()) {
      if (part?.type === 'tool_use') { const say = words(String(part.name), part.input || {}); if (say) return say; }
      if (part?.type === 'text' && String(part.text).trim()) return 'Writing to you';
    }
  }
  return null;
}
// Only a session file of Claude Code, never another file.
function sessionFile(file, home) {
  const full = path.resolve(String(file || ''));
  return /\.jsonl$/i.test(full) && full.toLowerCase().startsWith(path.resolve(home).toLowerCase() + path.sep) ? full : null;
}
// When the session file changed last, in ms. Claude Code writes it in the terminal and in the Claude app.
function changed(file, home) {
  const full = sessionFile(file, home);
  try { return full ? fs.statSync(full).mtimeMs : 0; } catch { return 0; }
}
const seen = new Map();
function doing(file, home) {
  try {
    const full = sessionFile(file, home);
    if (!full) return null;
    const { mtimeMs, size } = fs.statSync(full), key = mtimeMs + '|' + size, old = seen.get(full);
    if (old?.key === key) return old.text;
    const length = Math.min(size, 131072), part = Buffer.alloc(length), handle = fs.openSync(full, 'r');
    try { fs.readSync(handle, part, 0, length, size - length); } finally { fs.closeSync(handle); }
    const text = lastAction(part.toString('utf8'));
    if (seen.size > 40) seen.clear();
    seen.set(full, { key, text });
    return text;
  } catch { return null; }
}

module.exports = { changed, apply, current, lastAction, doing };
