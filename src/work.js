// Your tasks: which one runs, which step you are in, the time of each step, and breaks. No screen code, so it can be tested.
const NEXT = 8000;              // the next step starts by itself after this time
const KEEP = 60 * 86400000;
const two = (n) => String(n).padStart(2, '0');
const dayOf = (time) => { const d = new Date(time); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const MODES = ['idle', 'run', 'paused', 'next', 'break'];

class Work {
  constructor(saved) {
    const s = saved && typeof saved === 'object' ? saved : {};
    Object.assign(this, { items: {}, own: [], task: null, mode: 'idle', since: 0, due: 0, days: {} }, s);
    if (!MODES.includes(this.mode) || (this.mode !== 'idle' && this.mode !== 'break' && !this.task?.steps?.length)) Object.assign(this, { mode: 'idle', since: 0, due: 0 });
    this.events = []; this.told = false;
  }
  data() { const { items, own, task, mode, since, due, days } = this; return { items, own, task, mode, since, due, days }; }
  // After sleep or a closed app, the time of a running step must not grow by hours.
  sleep(now) { if (this.mode === 'next') this.settle(now); if (this.mode === 'run') { this.stop(now); this.mode = 'paused'; } }

  // ---- Tasks of a day: calendar events that have steps, and tasks that you add in the notch.
  setEvents(list) {
    this.events = list.filter((e) => e.plan && !e.allDay).map((e) => ({ id: e.id, title: e.title, start: e.start, goal: e.plan.goal, steps: e.plan.steps }));
    const same = this.task && this.events.find((t) => t.id === this.task.id);
    if (same && same.steps.length > this.at(same)) this.task = same;
  }
  today(now) {
    const day = dayOf(now), list = [...this.events, ...this.own].filter((t) => dayOf(t.start) === day);
    if (this.task && this.mode !== 'idle' && !list.some((t) => t.id === this.task.id)) list.push(this.task);
    return list.sort((a, b) => a.start - b.start);
  }
  find(id, now) { return this.today(now).find((t) => t.id === id) || null; }
  item(id) { return (this.items[id] ||= { at: 0, times: [], used: Date.now() }); }
  at(task) { return Math.min(this.items[task.id]?.at || 0, task.steps.length); }
  isOpen(task) { return this.at(task) < task.steps.length; }
  next(now) { const list = this.today(now); return (this.task && list.find((t) => t.id === this.task.id && this.isOpen(t))) || list.find((t) => this.isOpen(t)) || null; }
  get active() { return ['run', 'paused', 'next'].includes(this.mode); }
  add({ title, start, min }, now) {
    title = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    min = Math.round(Number(min));
    if (!title || !(min >= 1 && min <= 480) || !Number.isFinite(start)) return null;
    const task = { id: 'own-' + now, title, start, goal: '', steps: [{ name: title.slice(0, 48), min, how: '' }] };
    this.own = [...this.own.filter((t) => now - t.start < KEEP), task];
    return task;
  }
  remove(id) { if (this.task?.id === id && this.mode !== 'idle') return; this.own = this.own.filter((t) => t.id !== id); }

  // ---- Time
  spent(now) { return this.mode === 'idle' || !this.task ? 0 : (this.item(this.task.id).times[this.at(this.task)] || 0) + (this.since ? Math.max(0, now - this.since) : 0); }
  day(now) { return (this.days[dayOf(now)] ||= { ms: 0, done: [] }); }
  stop(now) {
    if (!this.since || !this.task) { this.since = 0; return; }
    const it = this.item(this.task.id), more = Math.max(0, now - this.since), at = this.at(this.task);
    it.times[at] = (it.times[at] || 0) + more; it.used = now;
    this.day(now).ms += more;
    this.since = 0;
  }
  start(id, now) {
    const task = this.find(id, now);
    if (!task || !this.isOpen(task)) return false;
    if (this.mode === 'run' && this.task?.id === id) return true;
    this.stop(now);
    Object.assign(this, { task, mode: 'run', since: now, due: 0 });
    return true;
  }
  pause(now) { if (this.mode === 'run') { this.stop(now); this.mode = 'paused'; } else if (this.mode === 'paused') { this.mode = 'run'; this.since = now; } }
  done(now) {
    if (!this.task || !['run', 'paused'].includes(this.mode)) return null;
    this.stop(now);
    const it = this.item(this.task.id);
    it.at = this.at(this.task) + 1; it.used = now;
    if (this.isOpen(this.task)) { this.mode = 'next'; this.due = now + NEXT; return 'step'; }
    this.mode = 'idle'; this.due = 0;
    const { done } = this.day(now);
    if (!done.some((d) => d.id === this.task.id)) done.push({ id: this.task.id, title: this.task.title });
    return 'task';
  }
  goBack(at, now) {
    if (!this.task || !(at >= 0 && at < this.item(this.task.id).at)) return false;
    this.stop(now);
    const it = this.item(this.task.id); it.at = at; it.used = now;
    this.day(now).done = this.day(now).done.filter((d) => d.id !== this.task.id);
    Object.assign(this, { mode: 'run', since: now, due: 0 });
    return true;
  }
  undo(now) { return this.task ? this.goBack(this.item(this.task.id).at - 1, now) : false; }
  settle(now) { if (this.mode === 'next') { this.mode = 'run'; this.since = Math.min(now, this.due); this.due = 0; } }
  rest(minutes, now) { this.stop(now); this.mode = 'break'; this.due = now + minutes * 60000; this.told = false; }
  resume(now) { const task = this.next(now); this.due = 0; if (task) return this.start(task.id, now); this.mode = 'idle'; return false; }
  tip(text) { if (this.task && this.isOpen(this.task)) (this.item(this.task.id).tips ||= {})[this.at(this.task)] = String(text).slice(0, 300); }
  closeDay(now) { this.stop(now); this.mode = 'idle'; this.due = 0; this.day(now).open = this.today(now).filter((t) => this.isOpen(t)).map((t) => t.title); }
  // What changed by itself: "step" when the next step starts, "break" when a break is over.
  tick(now) {
    if (this.mode === 'next' && now >= this.due) { this.settle(now); return 'step'; }
    if (this.mode === 'break' && now >= this.due && !this.told) { this.told = true; return 'break'; }
    return null;
  }
  clean(now) {
    for (const [id, it] of Object.entries(this.items)) if (!(now - it.used < KEEP)) delete this.items[id];
    for (const day of Object.keys(this.days)) if (day < dayOf(now - KEEP)) delete this.days[day];
  }

  // ---- For the screen
  view(now) {
    const show = (t) => ({ id: t.id, title: t.title, start: t.start, goal: t.goal, steps: t.steps, at: this.at(t), own: this.own.includes(t) });
    const busy = this.mode !== 'idle', live = busy && this.task, today = this.today(now);
    return {
      mode: this.mode, due: this.due, since: this.since, over: this.mode === 'break' && now >= this.due,
      task: this.task && show(this.task), next: this.next(now)?.id || null, list: today.map(show),
      spent: live ? this.item(this.task.id).times[this.at(this.task)] || 0 : 0, tip: live ? this.item(this.task.id).tips?.[this.at(this.task)] || '' : '',
      focus: this.day(now).ms + (this.since ? Math.max(0, now - this.since) : 0), total: today.length, done: today.filter((t) => !this.isOpen(t)).length
    };
  }
  // The last 7 days as text, for the next plan on Sunday.
  week(now) {
    const lines = [];
    for (let i = 6; i >= 0; i--) {
      const time = now - i * 86400000, day = this.days[dayOf(time)];
      if (!day || (!day.ms && !day.done.length && !day.open?.length)) continue;
      const min = Math.round(day.ms / 60000);
      lines.push(`${new Date(time).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}: ${Math.floor(min / 60)} h ${min % 60} min of focused work`);
      for (const d of day.done) lines.push(`- Done: ${d.title}`);
      for (const t of day.open || []) lines.push(`- Still open: ${t}`);
    }
    return lines.join('\n') || 'No focused work in the last 7 days.';
  }
}
module.exports = { Work, dayOf, NEXT };
