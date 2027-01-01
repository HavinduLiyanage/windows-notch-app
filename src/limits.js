// Asks the installed Claude Code how much of your plan is used. Claude Code asks no model for this, so it costs nothing.
// The plan limit is shared, so the answer includes the Claude app, the website and the phone.
// Notch never reads your sign-in. Claude Code does the question with its own sign-in.
const fs = require('node:fs'), path = require('node:path');
const { find, open, end } = require('./ask');

const WAIT = 40000;
const EVERY = 5 * 60000;      // the normal time between two questions
const SOON = 60000;           // the shortest time, when you open the notch or Claude finishes
const ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--tools', ''];
const QUESTION = JSON.stringify({ type: 'control_request', request_id: 'notch', request: { subtype: 'get_usage', skip_behaviors: true } }) + '\n';

// The answer of Claude Code in the same form as the numbers from the status line.
function convert(answer, now) {
  if (!answer || typeof answer !== 'object') return null;
  const limits = {};
  for (const name of ['five_hour', 'seven_day']) {
    const win = answer.rate_limits?.[name];
    if (!win || win.utilization == null || !Number.isFinite(Number(win.utilization))) continue;
    const time = Date.parse(win.resets_at || '') / 1000;
    // No reset time and nothing used: this limit has not started yet.
    if (Number.isFinite(time)) limits[name] = { used_percentage: Number(win.utilization_precise ?? win.utilization), resets_at: Math.round(time) };
    else if (Number(win.utilization) === 0) limits[name] = { used_percentage: 0, resets_at: now };
  }
  return Object.keys(limits).length ? { saved_at: now, rate_limits: limits } : null;
}

// Gives { state, numbers }. state: ok, missing (no Claude Code), signed-out, failed.
async function read(folder, { bin } = {}) {
  const program = bin || await find();
  if (!program) return { state: 'missing' };
  fs.mkdirSync(folder, { recursive: true });
  // Your own hooks must not run for this question.
  const settings = path.join(folder, 'no-hooks.json');
  fs.writeFileSync(settings, '{"disableAllHooks":true}');
  return new Promise((done) => {
    const child = open(program, [...ARGS, '--settings', settings], { cwd: folder, windowsHide: true, env: { ...process.env, NOTCH_ASK: '1' } });
    let out = '', problem = '', over = false;
    const finish = (result) => { if (over) return; over = true; clearTimeout(timer); child.stdin.end(); setTimeout(() => { if (child.exitCode === null) end(child); }, 1500); done(result); };
    const timer = setTimeout(() => finish({ state: 'failed', log: 'no answer in time' }), WAIT);
    child.stdout.on('data', (d) => {
      out += d;
      const lines = out.split('\n'); out = lines.pop();
      for (const line of lines) {
        let message; try { message = JSON.parse(line); } catch { continue; }
        if (message.type !== 'control_response' || message.response?.request_id !== 'notch') continue;
        if (message.response.subtype !== 'success') return finish({ state: 'failed', log: String(message.response.error || '').slice(0, 200) });
        const answer = message.response.response, numbers = convert(answer, Math.floor(Date.now() / 1000));
        return finish(numbers ? { state: 'ok', numbers } : { state: answer?.rate_limits_available === false && !answer.subscription_type ? 'signed-out' : 'failed', log: 'no limits in the answer' });
      }
    });
    child.stderr.on('data', (d) => { if (problem.length < 300) problem += d; });
    child.stdin.on('error', () => {});
    child.on('error', (error) => finish({ state: 'failed', log: error.code }));
    child.on('close', (code) => finish({ state: 'failed', log: `code ${code} ${problem.trim().slice(0, 200)}` }));
    child.stdin.write(QUESTION);
  });
}

// When to ask next. After a problem it waits longer and longer, up to 30 minutes.
class Timing {
  constructor() { this.last = -Infinity; this.fails = 0; this.busy = false; this.soon = false; }
  due(now, soon = false) {
    if (this.busy) return false;
    return now - this.last >= (this.fails ? Math.min(30 * 60000, EVERY * 2 ** (this.fails - 1)) * (soon ? 0.4 : 1) : soon ? SOON : EVERY);
  }
  start(now) { this.busy = true; this.last = now; }
  stop(ok) { this.busy = false; this.fails = ok ? 0 : this.fails + 1; }
}

module.exports = { read, convert, Timing };
