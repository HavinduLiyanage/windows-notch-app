// Quick notes: finds the Obsidian vaults, and adds one line to Inbox.md.
const fs = require('node:fs');
const path = require('node:path');

const FILE = 'Inbox.md';

// The open vault comes first, then the one used last.
function vaults(obsidianFile) {
  try {
    const all = Object.values(JSON.parse(fs.readFileSync(obsidianFile, 'utf8').replace(/^\uFEFF/, '')).vaults || {});
    return all.filter((v) => typeof v?.path === 'string' && fs.existsSync(v.path))
      .sort((a, b) => Number(Boolean(b.open)) - Number(Boolean(a.open)) || Number(b.ts || 0) - Number(a.ts || 0))
      .map((v) => v.path);
  } catch { return []; }
}

const two = (n) => String(n).padStart(2, '0');
function line(text, d) {
  const words = String(text).replace(/\s+/g, ' ').trim();
  return words && `- ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())} ${words}`;
}

// Only adds to the end. It never changes what is already in the file.
function add(folder, text, date = new Date()) {
  const next = line(text, date);
  if (!next) return false;
  if (!fs.existsSync(folder)) throw new Error('the notes folder is missing');
  const file = path.join(folder, FILE);
  let start = '';
  if (fs.existsSync(file)) {
    const size = fs.statSync(file).size;
    if (size) {
      const handle = fs.openSync(file, 'r'), last = Buffer.alloc(1);
      try { fs.readSync(handle, last, 0, 1, size - 1); } finally { fs.closeSync(handle); }
      if (last[0] !== 10) start = '\n';
    }
  }
  fs.appendFileSync(file, start + next + '\n');
  return true;
}

module.exports = { vaults, line, add, FILE };
