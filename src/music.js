// Shows the song of the Spotify app on this computer, with play, pause, next and back.
// Windows itself knows what every media app plays, so this needs no Spotify login, no key and no internet.
const fs = require('node:fs'), path = require('node:path');
const { spawn } = require('node:child_process');

const SCRIPT = 'notch-music.ps1';
const text = `# Made by the Notch app. It asks Windows which song the Spotify app plays, and tells the notch. It sends nothing to the internet.
param([string]$app = 'spotify')
$ErrorActionPreference = 'Stop'
$out = New-Object IO.StreamWriter([Console]::OpenStandardOutput(), (New-Object Text.UTF8Encoding($false))); $out.AutoFlush = $true
$in = New-Object IO.StreamReader([Console]::OpenStandardInput())
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$ManagerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$PropsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$StreamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
function Wait($work, $type) { $task = $asTask.MakeGenericMethod($type).Invoke($null, @($work)); if (-not $task.Wait(4000)) { throw 'no answer' }; $task.Result }
$manager = Wait ($ManagerType::RequestAsync()) $ManagerType
$last = ''; $song = ''; $cover = ''; $tries = 0
$read = $in.ReadLineAsync()
while ($true) {
  $session = $null; $state = @{ open = $false }
  try {
    $session = $manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -match $app } | Select-Object -First 1
    if ($session) {
      $p = Wait ($session.TryGetMediaPropertiesAsync()) $PropsType
      $now = [string]$p.Title + '|' + [string]$p.Artist
      if ($now -ne $song) { $song = $now; $cover = ''; $tries = 0 }
      # The picture can come a little later than the name of the song. Until then Windows can give no picture, or the old one. So look 4 times.
      if ($tries -lt 4 -and $p.Title) {
        $tries++
        try {
          if ($p.Thumbnail) {
            $s = Wait ($p.Thumbnail.OpenReadAsync()) $StreamType
            if ($s.Size -gt 0 -and $s.Size -lt 3000000) { $m = New-Object IO.MemoryStream; $r = [IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($s); $r.CopyTo($m); $cover = [Convert]::ToBase64String($m.ToArray()); $r.Dispose() }
          }
        } catch { }
      }
      $state = @{ open = $true; title = [string]$p.Title; artist = [string]$p.Artist; playing = ($session.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'); cover = $cover }
    }
  } catch { $state.problem = $_.Exception.Message }
  $json = $state | ConvertTo-Json -Compress
  if ($json -ne $last) { $last = $json; $out.WriteLine($json) }
  if ($read.Wait($(if ($session) { 1000 } else { 3000 }))) {
    $line = $read.Result
    if ($null -eq $line) { exit 0 }  # the notch is closed
    $read = $in.ReadLineAsync()
    if ($session) {
      try {
        switch ($line) {
          'toggle' { $null = Wait ($session.TryTogglePlayPauseAsync()) ([bool]) }
          'next' { $null = Wait ($session.TrySkipNextAsync()) ([bool]) }
          'back' { $null = Wait ($session.TrySkipPreviousAsync()) ([bool]) }
        }
      } catch { }
      Start-Sleep -Milliseconds 250
    }
  }
}
`;

const short = (value, size) => { const t = String(value ?? '').replace(/\s+/g, ' ').trim(); return t.length > size ? t.slice(0, size - 1) + '\u2026' : t; };

class Music {
  // dir: where the script goes. onChange: a new song or state. picture: makes a small safe image from the bytes.
  constructor({ dir, onChange, log = () => {}, picture = () => '' }) { Object.assign(this, { dir, onChange, log, picture }); this.song = null; this.child = null; this.fails = 0; this.raw = null; this.image = ''; }
  command() {
    if (process.platform !== 'win32') return null;
    fs.writeFileSync(path.join(this.dir, SCRIPT), '\uFEFF' + text);
    return ['powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', path.join(this.dir, SCRIPT), '-app', module.exports.app]];
  }
  start() {
    if (this.child) return;
    this.wanted = true;
    let child;
    try { const c = this.command(); if (!c) return; child = spawn(c[0], c[1], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (error) { return this.log(error.message); }
    this.child = child;
    let out = '', problem = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; const lines = out.split('\n'); out = lines.pop(); for (const line of lines) this.read(line); });
    child.stderr.on('data', (d) => { if (problem.length < 400) problem += d; });
    child.stdin.on('error', () => {});
    child.on('error', (error) => { problem = error.message; });
    child.on('close', (code) => {
      if (this.child !== child) return;
      this.child = null; this.set(null);
      if (!this.wanted) return;
      this.log(`closed ${code} ${problem.replace(/\s+/g, ' ').trim().slice(0, 300)}`);
      if (++this.fails <= 3) this.timer = setTimeout(() => this.start(), 20000 * this.fails);
    });
  }
  read(line) {
    let s; try { s = JSON.parse(line); } catch { return; }
    if (s.problem) this.log(short(s.problem, 200));
    if (!s.open || !short(s.title, 120)) return this.set(null);
    this.fails = 0;
    if (s.cover !== this.raw) { this.raw = s.cover; try { this.image = s.cover ? this.picture(Buffer.from(String(s.cover), 'base64')) : ''; } catch { this.image = ''; } }
    this.set({ title: short(s.title, 120), artist: short(s.artist, 120), playing: Boolean(s.playing), cover: this.image });
  }
  set(song) { if (JSON.stringify(song) === JSON.stringify(this.song)) return; this.song = song; this.onChange(song); }
  press(name) {
    if (!this.child || !this.song || !['toggle', 'next', 'back'].includes(name)) return;
    this.child.stdin.write(name + '\n');
    if (name === 'toggle') this.set({ ...this.song, playing: !this.song.playing });
  }
  stop() { this.wanted = false; clearTimeout(this.timer); const child = this.child; this.child = null; if (child) { child.stdin.end(); setTimeout(() => { if (child.exitCode === null) child.kill(); }, 2000).unref?.(); } this.set(null); }
}

// Says when the small notch must show the name: one time for each new song that plays. Not when you pause and go on.
class Look {
  constructor() { this.title = null; }
  next(song) { if (!song?.playing || song.title === this.title) return false; this.title = song.title; return true; }
}

module.exports = { Music, Look, text, SCRIPT, app: 'spotify' };
