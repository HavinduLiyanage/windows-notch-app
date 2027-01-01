// Adds (or removes) the small Claude Code status line that saves the usage numbers for the notch.
const fs = require('node:fs');
const path = require('node:path');

const SCRIPT = 'notch-usage.ps1';

const scriptText = `# Made by the Notch app. Claude Code runs this and sends its session data to it.
# It saves only the usage limits, next to this file. It sends nothing to the internet.
if ($env:NOTCH_ASK) { exit 0 }  # a question from the notch itself
$text = $input | Out-String
try {
  $data = $text | ConvertFrom-Json
  $limits = $data.rate_limits
  if ($null -eq $limits) { exit 0 }

  # An idle session can repeat old numbers. Save only when this session has a new answer from Claude.
  $id = ([string]$data.session_id) -replace '[^A-Za-z0-9-]', ''
  $seen = Join-Path $PSScriptRoot "seen-$id.txt"
  $key = [string]$data.cost.total_api_duration_ms + '|' + ($limits | ConvertTo-Json -Compress -Depth 5)
  $old = ''
  if (Test-Path -LiteralPath $seen) { $old = [IO.File]::ReadAllText($seen) }
  if ($old -ne $key) {
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $json = @{ saved_at = $now; rate_limits = $limits } | ConvertTo-Json -Compress -Depth 5
    $temp = Join-Path $PSScriptRoot "usage-$PID.tmp"
    [IO.File]::WriteAllText($temp, $json)
    Move-Item -LiteralPath $temp -Destination (Join-Path $PSScriptRoot 'usage.json') -Force
    [IO.File]::WriteAllText($seen, $key)
  }

  $parts = @()
  if ($null -ne $limits.five_hour) { $parts += ('5-hour limit: {0}% left' -f [math]::Round(100 - $limits.five_hour.used_percentage)) }
  if ($null -ne $limits.seven_day) { $parts += ('week: {0}% left' -f [math]::Round(100 - $limits.seven_day.used_percentage)) }
  Write-Output ($parts -join ', ')
} catch { exit 0 }
`;

const EVENTS = 'notch-event.ps1';

const eventText = `# Made by the Notch app. Claude Code runs this when a task starts, stops or needs you.
# It saves a small file next to this one. The notch reads it and deletes it. It sends nothing to the internet.
if ($env:NOTCH_ASK) { exit 0 }  # a question from the notch itself
$text = $input | Out-String
try {
  $data = $text | ConvertFrom-Json
  $time = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $folder = ''
  if ($data.cwd) { $folder = ([string]$data.cwd -split '[\\\\/]' | Where-Object { $_ } | Select-Object -Last 1) }
  $json = @{
    time = $time
    event = [string]$data.hook_event_name
    type = [string]$data.notification_type
    session = ([string]$data.session_id) -replace '[^A-Za-z0-9-]', ''
    folder = [string]$folder
    path = [string]$data.transcript_path
  } | ConvertTo-Json -Compress
  $dir = Join-Path $PSScriptRoot 'events'
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $temp = Join-Path $dir "$time-$PID.tmp"
  [IO.File]::WriteAllText($temp, $json)
  Move-Item -LiteralPath $temp -Destination (Join-Path $dir "$time-$PID.json") -Force
} catch { }
exit 0
`;

const PLAN = 'notch-plan.ps1', PLAN_MARK = 'plan-setting.txt', PLAN_SETTING = 'CLAUDE_CODE_ENABLE_TODO_TOOLS';

const planText = `# Made by the Notch app. Claude Code runs this when you send a message and when Claude changes its plan.
# It saves the start of your message and the steps of the plan, next to this file. It sends nothing to the internet.
if ($env:NOTCH_ASK) { exit 0 }  # a question from the notch itself
$text = $input | Out-String
try {
  $data = $text | ConvertFrom-Json
  if ($data.agent_id) { exit 0 }  # a helper of Claude has its own steps
  $time = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $prompt = [string]$data.prompt
  if ($prompt.Length -gt 300) { $prompt = $prompt.Substring(0, 300) }
  $json = @{
    time = $time
    event = 'Plan'
    session = ([string]$data.session_id) -replace '[^A-Za-z0-9-]', ''
    prompt = $prompt
    tool = [string]$data.tool_name
    input = $data.tool_input
    response = $data.tool_response
    path = [string]$data.transcript_path
  } | ConvertTo-Json -Compress -Depth 8
  $dir = Join-Path $PSScriptRoot 'events'
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $temp = Join-Path $dir "$time-$PID-plan.tmp"
  [IO.File]::WriteAllText($temp, $json)
  Move-Item -LiteralPath $temp -Destination (Join-Path $dir "$time-$PID-plan.json") -Force
} catch { }
exit 0
`;
const SCRIPTS = [[SCRIPT, scriptText], [EVENTS, eventText], [PLAN, planText]];

const commandFor = (dir, script = SCRIPT) =>
  `powershell -NoProfile -ExecutionPolicy RemoteSigned -File "${path.join(dir, script).replace(/\\/g, '/')}"`;

// Only events that Claude Code has had for a long time. An unknown name could make an older version refuse the file.
const HOOKS = [
  ['UserPromptSubmit'],
  ['Stop'],
  ['Notification', 'permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input|idle_prompt'],
  ['PreToolUse', 'AskUserQuestion']
];
const PLAN_HOOKS = [['UserPromptSubmit'], ['PostToolUse', 'TaskCreate|TaskUpdate|TodoWrite']];
const isOurHook = (hook, script) => String(hook?.command || '').includes(script);

function withoutHooks(settings, script = EVENTS) {
  if (!settings.hooks) return settings;
  const hooks = {};
  for (const [event, groups] of Object.entries(settings.hooks)) {
    if (!Array.isArray(groups)) { hooks[event] = groups; continue; }
    const left = groups
      .map((group) => Array.isArray(group?.hooks) && group.hooks.some((h) => isOurHook(h, script)) ? { ...group, hooks: group.hooks.filter((h) => !isOurHook(h, script)) } : group)
      .filter((group, i) => group === groups[i] || group.hooks.length);
    if (left.length || !groups.length) hooks[event] = left;
  }
  const next = { ...settings, hooks };
  if (!Object.keys(hooks).length && Object.keys(settings.hooks).length) delete next.hooks;
  return next;
}
function withHooks(settings, dir, script = EVENTS, list = HOOKS) {
  const next = withoutHooks(settings, script), hooks = { ...(next.hooks || {}) };
  for (const [event, matcher] of list) {
    const group = { hooks: [{ type: 'command', command: commandFor(dir, script), async: true }] };
    hooks[event] = [...(hooks[event] || []), matcher ? { matcher, ...group } : group];
  }
  return { ...next, hooks };
}
const hasHooks = (settings, script = EVENTS, list = HOOKS) => list.every(([event]) => Array.isArray(settings.hooks?.[event]) && settings.hooks[event].some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => isOurHook(h, script))));
const hasAnyHook = (settings, script = EVENTS) => JSON.stringify(settings.hooks || {}).includes(script);

function readSettings(file) {
  if (!fs.existsSync(file)) return { settings: {}, raw: null };
  const raw = fs.readFileSync(file, 'utf8');
  const body = raw.replace(/^\uFEFF/, '');
  const settings = body.trim() ? JSON.parse(body) : {};
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('settings.json is not an object');
  const { hooks } = settings;
  if (hooks !== undefined && (!hooks || typeof hooks !== 'object' || Array.isArray(hooks) || Object.values(hooks).some((v) => !Array.isArray(v)))) throw new Error('hooks have an unknown form');
  return { settings, raw };
}

const isOurs = (settings) => String(settings.statusLine?.command || '').includes(SCRIPT);

function save(file, settings) {
  const temp = file + '.notch-tmp';
  fs.writeFileSync(temp, JSON.stringify(settings, null, 2) + '\n');
  fs.renameSync(temp, file);
}

function status(file) {
  try {
    const { settings } = readSettings(file);
    return isOurs(settings) ? 'connected' : settings.statusLine ? 'taken' : 'free';
  } catch { return 'unreadable'; }
}

function alertStatus(file) {
  try { return hasHooks(readSettings(file).settings) ? 'on' : 'off'; } catch { return 'unreadable'; }
}

// Keeps a copy of the settings as they were before Notch changed them.
function change(file, dir, edit) {
  const { settings, raw } = readSettings(file);
  const next = edit(settings);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of SCRIPTS) fs.writeFileSync(path.join(dir, name), text);
  if (JSON.stringify(next) === JSON.stringify(settings)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (raw !== null && !isOurs(settings) && !hasAnyHook(settings) && !hasAnyHook(settings, PLAN)) fs.writeFileSync(file + '.before-notch', raw);
  save(file, next);
}

function connect(file, dir) {
  const now = status(file);
  if (now === 'taken' || now === 'unreadable') return now;
  change(file, dir, (settings) => ({ ...settings, statusLine: { type: 'command', command: commandFor(dir) } }));
  return 'connected';
}

function alertsOn(file, dir) {
  if (alertStatus(file) === 'unreadable') return 'unreadable';
  change(file, dir, (settings) => withHooks(settings, dir));
  return 'on';
}

function alertsOff(file) {
  const { settings } = readSettings(file);
  if (hasAnyHook(settings)) save(file, withoutHooks(settings));
  return 'off';
}

// The plan: newer models of Claude write their steps down only when this setting is on.
const planStatus = (file) => { try { return hasHooks(readSettings(file).settings, PLAN, PLAN_HOOKS) ? 'on' : 'off'; } catch { return 'unreadable'; } };
function planOn(file, dir) {
  if (planStatus(file) === 'unreadable') return 'unreadable';
  const { settings } = readSettings(file), { env } = settings;
  if (env !== undefined && (!env || typeof env !== 'object' || Array.isArray(env))) return 'unreadable';
  const add = env?.[PLAN_SETTING] === undefined;
  change(file, dir, (s) => ({ ...withHooks(s, dir, PLAN, PLAN_HOOKS), ...(add ? { env: { ...s.env, [PLAN_SETTING]: '1' } } : {}) }));
  if (add) fs.writeFileSync(path.join(dir, PLAN_MARK), env ? 'setting' : 'group');
  return 'on';
}
function planOff(file, dir) {
  const mark = path.join(dir, PLAN_MARK), { settings } = readSettings(file), next = withoutHooks(settings, PLAN);
  // The setting goes away only when Notch added it.
  const added = fs.existsSync(mark) && fs.readFileSync(mark, 'utf8');
  if (added && next.env?.[PLAN_SETTING] === '1') {
    next.env = { ...next.env };
    delete next.env[PLAN_SETTING];
    if (added === 'group' && !Object.keys(next.env).length) delete next.env;
  }
  if (JSON.stringify(next) !== JSON.stringify(settings)) save(file, next);
  if (added) fs.unlinkSync(mark);
  return 'off';
}

// After an update, the scripts on this computer must be the new ones.
function refresh(dir) {
  for (const [name, text] of SCRIPTS) {
    const full = path.join(dir, name);
    if (fs.existsSync(full) && fs.readFileSync(full, 'utf8') !== text) fs.writeFileSync(full, text);
  }
}

function disconnect(file) {
  const now = status(file);
  if (now !== 'connected') return now;
  const { settings } = readSettings(file);
  delete settings.statusLine;
  save(file, settings);
  return 'free';
}

module.exports = { planOn, planOff, planStatus, planText, PLAN, PLAN_SETTING, connect, disconnect, refresh, status, alertsOn, alertsOff, alertStatus, scriptText, eventText, commandFor, SCRIPT, EVENTS };
