// Small rules with no screen code, so they can be tested.

const inside = (p, r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;

// Opens only after the mouse rests on the notch for a moment, so a quick pass does not open it.
class Hover {
  constructor({ openAfter = 130, closeAfter = 260 } = {}) { Object.assign(this, { openAfter, closeAfter, since: null }); }
  next(isOpen, isInside, now) {
    if (isOpen === isInside) { this.since = null; return isOpen; }
    if (this.since === null) this.since = now;
    if (now - this.since < (isOpen ? this.closeAfter : this.openAfter)) return isOpen;
    this.since = null;
    return !isOpen;
  }
}

// One alert at 20%, one at 10%. They can come again only after you charge.
class BatteryAlert {
  constructor() { this.told = 101; }
  next({ level, charging }) {
    if (charging) { this.told = 101; return false; }
    const step = level <= 10 ? 10 : level <= 20 ? 20 : null;
    if (step === null || step >= this.told) return false;
    this.told = step;
    return true;
  }
}

// One alert for each limit when 20% or less is left. "told" is the reset time of the last limit it told you about.
function limitAlert(session, told) {
  return session?.state === 'live' && session.left <= 20 && session.resetsAt !== told ? session.resetsAt : null;
}

// Left and right positions leave space for the window buttons and for the open notch.
function windowX(area, width, position) {
  const centre = { left: 0.25, centre: 0.5, right: 0.73 }[position] ?? 0.5;
  const x = area.x + area.width * centre - width / 2;
  return Math.round(Math.min(area.x + area.width - width, Math.max(area.x, x)));
}

module.exports = { inside, Hover, BatteryAlert, limitAlert, windowX };
