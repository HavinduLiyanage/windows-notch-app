// Asks one question through the Claude Code that is installed on this computer.
// Claude can search the web here. It gets no tool that can open or change files.
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const WAIT = 4 * 60000;
const STYLE = 'You answer inside a very small window on the desktop. Answer in plain text without Markdown. Keep it short: a few sentences, or a short list with hyphens. Use simple words. You cannot open or change files here. If the person asks for work on files or code, say that they can use the Open in terminal button.';

const STUCK = 'You help a person who is stuck in one step of a task. Use the plan that they give you. Answer with one short sentence in simple words, without Markdown and without quotation marks. Do not ask a question back.';

const args = (session, { web = true, style = STYLE } = {}) => [
  '-p', '--output-format', 'json', '--tools', web ? 'WebSearch' : '', ...(web ? ['--allowedTools', 'WebSearch'] : []), '--permission-mode', 'dontAsk',
  '--strict-mcp-config', '--max-turns', '8', '--append-system-prompt', style, ...(session ? ['--resume', session] : [])
];
const isSession = (id) => /^[0-9a-f-]{20,40}$/i.test(id || '');

function find() {
  return new Promise((done) => {
    const home = path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
    const look = process.platform === 'win32' ? 'where.exe' : 'which';
    execFile(look, ['claude'], { windowsHide: true }, (_error, out) => {
      const all = String(out || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const works = process.platform === 'win32' ? [...all.filter((f) => /\.exe$/i.test(f)), ...all.filter((f) => /\.cmd$/i.test(f))] : all;
      done(works[0] || (fs.existsSync(home) ? home : null));
    });
  });
}

const quote = (s) => `"${String(s).replaceAll('"', '')}"`;
function open(bin, list, options) {
  // A .cmd file needs the Windows command line. The question never goes there: it goes in through stdin.
  if (/\.cmd$/i.test(bin)) return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[bin, ...list].map(quote).join(' ')}"`], { ...options, windowsVerbatimArguments: true });
  return spawn(bin, list, options);
}

function read(out) {
  const text = String(out).trim();
  for (const part of [text, text.split(/\r?\n/).pop()]) {
    try {
      const all = JSON.parse(part), result = Array.isArray(all) ? all.filter((m) => m.type === 'result').pop() : all;
      if (result && typeof result === 'object') return result;
    } catch { /* try the next part */ }
  }
  return null;
}

// Gives { ok, text, session }. stop() ends it.
function ask(question, { session, folder, bin, stuck }) {
  let child, stopped = false;
  const answer = (async () => {
    const program = bin || await find();
    if (!program) return { ok: false, text: 'Claude Code was not found on this computer. Install it, then try again.' };
    if (stopped) return { ok: false, stopped: true };
    fs.mkdirSync(folder, { recursive: true });
    return new Promise((done) => {
      let out = '', problem = '';
      child = open(program, args(isSession(session) ? session : null, stuck ? { web: false, style: STUCK } : {}), { cwd: folder, windowsHide: true, env: { ...process.env, NOTCH_ASK: '1' } });
      const timer = setTimeout(() => { problem = 'This took too long, so Notch stopped it.'; end(child); }, WAIT);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { if (problem.length < 2000) problem += d; });
      child.on('error', (error) => { clearTimeout(timer); done({ ok: false, text: 'Claude Code did not start.', log: error.code }); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (stopped) return done({ ok: false, stopped: true });
        const result = read(out), text = String(result?.result || '').trim();
        if (result && !result.is_error && text) return done({ ok: true, text, session: isSession(result.session_id) ? result.session_id : null });
        done({ ok: false, text: text || problem.trim().slice(0, 400) || 'Claude gave no answer. Try again.', log: `code ${code} ${result?.subtype || ''}` });
      });
      child.stdin.on('error', () => {});
      child.stdin.end(question);
    });
  })();
  return { answer, stop: () => { stopped = true; if (child) end(child); } };
}
function end(child) {
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else child.kill();
}

// Continues the same talk in a normal terminal, where Claude Code has all its tools and asks for permission.
async function terminal(session, folder) {
  const bin = await find();
  if (!bin || !isSession(session) || process.platform !== 'win32') return false;
  const env = { ...process.env }; delete env.NOTCH_ASK;
  spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"start "Claude" cmd.exe /k "${quote(bin)} --resume ${session}""`], { cwd: folder, env, windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: 'ignore' }).unref();
  return true;
}

module.exports = { ask, terminal, find, read, args, open, end };
