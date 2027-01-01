// Claude usage: joins new numbers with the last known ones, and turns them into what the ring shows.
const WINDOWS = ['five_hour', 'seven_day'];

function clean(win) {
  if (!win) return null;
  const used = Number(win.used_percentage), resetsAt = Number(win.resets_at);
  if (win.used_percentage == null || !Number.isFinite(used) || !Number.isFinite(resetsAt) || resetsAt <= 0) return null;
  return { used: Math.min(100, Math.max(0, used)), resetsAt };
}

// Claude Code can leave out one limit. Then the last known value stays.
function merge(known, file) {
  const next = { ...(known || {}) };
  if (!file || !file.rate_limits || !(Number(file.saved_at) > 0)) return next;
  if (Number(file.saved_at) < Number(next.savedAt || 0)) return next;
  let found = false;
  for (const name of WINDOWS) {
    const win = clean(file.rate_limits[name]);
    if (win) { next[name] = win; found = true; }
  }
  if (found) next.savedAt = Number(file.saved_at);
  return next;
}

// none: no number yet. live: a real number. reset: the limit has started again, and no new number has come.
function view(known, nowSeconds) {
  const one = (win) => {
    if (!win) return { state: 'none' };
    if (nowSeconds >= win.resetsAt) return { state: 'reset', resetsAt: win.resetsAt };
    return { state: 'live', left: Math.round(100 - win.used), resetsAt: win.resetsAt };
  };
  const k = known || {};
  return { session: one(k.five_hour), week: one(k.seven_day), savedAt: k.savedAt || null };
}

module.exports = { merge, view };
