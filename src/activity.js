// What Claude Code is doing in each session, and when that needs an alert.
const LONG_TASK = 20000;          // a shorter task gets no "finished" alert
const QUIET = 15 * 60000;         // no sign of life for this long: do not say "working"
const FORGET = 12 * 3600000;
const LATE = 60000;               // the notch was closed when it happened

function apply(sessions, event, now) {
  const next = {};
  for (const [id, s] of Object.entries(sessions || {})) if (now - s.at < FORGET) next[id] = s;
  const id = event?.session, at = Number(event?.time);
  if (!id || !(at > 0)) return { sessions: next, alert: null };
  const old = next[id], folder = event.folder || old?.folder || 'Claude Code';
  if (old && at < old.at) return { sessions: next, alert: null };
  const set = (state, more) => { next[id] = { folder, started: old?.started || null, ...more, state, at }; };
  let kind = null;

  if (event.event === 'UserPromptSubmit') set('working', { started: at });
  else if (event.event === 'Stop') {
    if (old?.started && old.state !== 'done' && at - old.started >= LONG_TASK) kind = 'done';
    set('done', { started: null });
  } else if (event.event === 'Notification' && event.type === 'idle_prompt') {
    if (old?.state === 'working' || old?.state === 'needs') set('done', { started: null });
  } else if (event.event === 'Notification' || event.event === 'PreToolUse') {
    if (old?.state !== 'needs') kind = 'needs';
    set('needs');
  }
  return { sessions: next, alert: kind && now - at < LATE ? { kind, folder } : null };
}

// signs: session id -> time of its last answer. An answer after the question means that you have replied.
function summary(sessions, signs, now) {
  const order = { needs: 0, working: 1, done: 2 };
  const list = Object.entries(sessions || {}).map(([id, s]) => {
    const sign = Number(signs?.[id] || 0);
    let state = s.state, at = s.at;
    if (state === 'needs' && sign > s.at + 1000) { state = 'working'; at = s.started || s.at; }
    if (state === 'needs' && now - at > 3600000) state = 'quiet';
    if (state === 'working' && now - Math.max(s.at, sign) > QUIET) { state = 'quiet'; at = Math.max(s.at, sign); }
    return { folder: s.folder, state, at };
  }).sort((a, b) => (order[a.state] ?? 3) - (order[b.state] ?? 3) || b.at - a.at);
  if (!list.length) return null;
  return { ...list[0], others: list.filter((s, i) => i && (s.state === 'needs' || s.state === 'working')).length };
}

module.exports = { apply, summary };
