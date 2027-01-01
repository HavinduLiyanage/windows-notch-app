// A pretend Claude Code for the tests.
const fs = require('node:fs'), path = require('node:path'), list = process.argv.slice(2);
if (!list.includes('-p')) { fs.writeFileSync(path.join(process.env.NOTCH_OUT, 'terminal.txt'), list.join(' ')); process.exit(); }
if (list.includes('--input-format')) { // the question about the plan limits
  process.stdin.on('data', (d) => {
    const used = Number(fs.readFileSync(path.join(process.env.NOTCH_OUT, 'used.txt'), 'utf8')), at = (h) => new Date(Date.now() + h * 3600000).toISOString();
    console.log(JSON.stringify({ type: 'system', subtype: 'init' }));
    console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: JSON.parse(d).request_id, response: { subscription_type: 'pro', rate_limits_available: true, rate_limits: { five_hour: { utilization: used, resets_at: at(2) }, seven_day: { utilization: 20, resets_at: at(50) } } } } }));
  }).on('end', () => process.exit());
  return;
}
let q = '';
process.stdin.on('data', (d) => { q += d; }).on('end', () => {
  if (process.env.NOTCH_OUT) fs.writeFileSync(path.join(process.env.NOTCH_OUT, 'question.txt'), q);
  setTimeout(() => console.log(JSON.stringify({
    type: 'result', is_error: false, session_id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    result: /My question/.test(q) ? 'A hook is a small command that Claude Code runs at a certain moment, for example when it finishes a task.\n\nNotch uses hooks to show your alerts.' : 'Open the last email from the client and copy the prices into one list.'
  })), 1500);
});
