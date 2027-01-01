// What Claude Code is doing in each session, and when that needs an alert.
const plan = require('./plan');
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
  // The plan has its own script, so its events can come a little before or after the others.
  if (event.event === 'Plan') {
    next[id] = { folder, started: null, state: 'quiet', at, ...old, plan: plan.apply(old?.plan, event) };
    return { sessions: next, alert: null };
  }
  if (old && at < old.at) return { sessions: next, alert: null };
  const set = (state, more) => { next[id] = { folder, started: old?.started || null, ...(old?.plan ? { plan: old.plan } : {}), path: event.path || old?.path || '', ...more, state, at }; };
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
function jobs(sessions, signs, now) {
  const order = { needs: 0, working: 1, done: 2 };
  const list = Object.entries(sessions || {}).map(([id, s]) => {
    const sign = Number(signs?.[id] || 0);
    let state = s.state, at = s.at;
    if (state === 'needs' && sign > s.at + 1000) { state = 'working'; at = s.started || s.at; }
    if (state === 'needs' && now - at > 3600000) state = 'quiet';
    if (state === 'working' && now - Math.max(s.at, sign) > QUIET) { state = 'quiet'; at = Math.max(s.at, sign); }
    return { id, folder: s.folder, state, at, started: s.started, goal: s.plan?.goal || '', steps: s.plan?.steps || [], path: s.path || s.plan?.path || '' };
  });
  return list.sort((a, b) => (order[a.state] ?? 3) - (order[b.state] ?? 3) || b.at - a.at);
}
function summary(sessions, signs, now) {
  const list = jobs(sessions, signs, now);
  if (!list.length) return null;
  const { folder, state, at } = list[0];
  return { folder, state, at, others: list.filter((s, i) => i && (s.state === 'needs' || s.state === 'working')).length };
}

module.exports = { apply, jobs, summary };
