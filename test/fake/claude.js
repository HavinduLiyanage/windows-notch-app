// A pretend Claude Code for the tests.
const fs = require('node:fs'), path = require('node:path'), list = process.argv.slice(2);
if (!list.includes('-p')) { fs.writeFileSync(path.join(process.env.NOTCH_OUT, 'terminal.txt'), list.join(' ')); process.exit(); }
let q = '';
process.stdin.on('data', (d) => { q += d; }).on('end', () => setTimeout(() => console.log(JSON.stringify({
  type: 'result', is_error: false, session_id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  result: 'A hook is a small command that Claude Code runs at a certain moment, for example when it finishes a task.\n\nNotch uses hooks to show your alerts.'
})), 1500));
