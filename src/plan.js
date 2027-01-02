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
// Your last message in the session. Commands, results of tools and notes of Claude Code itself are not messages.
function request(entry) {
  if (entry?.type === 'last-prompt') return wordsOf(entry.lastPrompt);
  if (entry?.type !== 'user' || entry.isMeta || entry.isSidechain || entry.toolUseResult) return null;
  const c = entry.message?.content;
  return wordsOf(typeof c === 'string' ? c : Array.isArray(c) && !c.some((p) => p?.type === 'tool_result') ? c.filter((p) => p?.type === 'text').map((p) => p.text).join(' ') : '');
}
function wordsOf(text) {
  const t = String(text || '').replace(/<(system-reminder|ide_[a-z_]+)>[\s\S]*?<\/\1>/g, ' ').trim();
  return !t || /^(<|\[Request interrupted|Caveat:|This session is being continued)/.test(t) ? null : short(t, 160);
}
// What you asked, and what Claude does now. It reads only the new end of the file, keeps it only in memory and saves nothing.
const FIRST = 2 * 1048576, seen = new Map();
function look(file, home) {
  const nothing = { request: null, doing: null };
  try {
    const full = sessionFile(file, home);
    if (!full) return nothing;
    const { size } = fs.statSync(full);
    let old = seen.get(full);
    if (old && size < old.end) old = null; // a new file with the same name
    if (old && size === old.end) return old;
    const from = Math.max(old ? old.end : 0, size - FIRST), part = Buffer.alloc(size - from), handle = fs.openSync(full, 'r');
    try { fs.readSync(handle, part, 0, part.length, from); } finally { fs.closeSync(handle); }
    const cut = part.lastIndexOf(10) + 1, next = { request: old?.request || null, doing: old?.doing || null, end: from + cut };
    for (const line of part.toString('utf8', 0, cut).split('\n')) {
      if (!/"(assistant|user|last-prompt)"/.test(line)) continue;
      let entry; try { entry = JSON.parse(line); } catch { continue; }
      const asked = request(entry);
      if (asked && asked !== next.request) { next.request = asked; next.doing = null; } // new work: no action yet
      else if (entry.type === 'assistant') next.doing = lastAction(line) || next.doing;
    }
    if (seen.size > 40) seen.clear();
    seen.set(full, next);
    return next;
  } catch { return nothing; }
}
const doing = (file, home) => look(file, home).doing;

module.exports = { changed, look, apply, current, lastAction, doing };
