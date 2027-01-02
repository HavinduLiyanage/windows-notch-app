# Installs the app on a test computer, uses it with a real mouse and keyboard, and takes pictures.
$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force out | Out-Null
$report = @(); $failed = 0
function Say($text) { $script:report += $text; Write-Host $text }
function Check($name, $ok, $more = '') { if ($ok) { Say "PASS  $name" } else { $script:failed++; Say "FAIL  $name  $more"; Write-Host "::error::$name  $more" } }
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class W {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(IntPtr h, out uint a);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; }
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  public static string At(int x, int y) { var h = GetAncestor(WindowFromPoint(new P { X = x, Y = y }), 2); return Title(h) + " style " + GetWindowLong(h, -20).ToString("X"); }
  public static string Title(IntPtr h) { var s = new StringBuilder(200); GetWindowText(h, s, 200); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static List<IntPtr> Visible() { var l = new List<IntPtr>(); EnumWindows((h, p) => { if (IsWindowVisible(h)) l.Add(h); return true; }, IntPtr.Zero); return l; }
}
"@
[W]::SetProcessDPIAware() | Out-Null
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
Say "Windows $([Environment]::OSVersion.Version), screen $($screen.Width)x$($screen.Height), PowerShell $($PSVersionTable.PSVersion)"
$mid = [int]($screen.Width / 2)
function Shot($name) {
  $b = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
  $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(0, 0, 0, 0, $b.Size); $g.Dispose()
  $b.Save("$PWD\out\$name.png"); $b.Dispose()
}
function Pixel($x, $y) { $b = New-Object System.Drawing.Bitmap 1, 1; $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($x, $y, 0, 0, $b.Size); $c = $b.GetPixel(0, 0); $g.Dispose(); $b.Dispose(); $c }
function Dark($x, $y) { $c = Pixel $x $y; ($c.R + $c.G + $c.B) -lt 60 }
function Mouse($x, $y, [switch]$click) { [W]::SetCursorPos($x, $y) | Out-Null; Start-Sleep -Milliseconds 250; if ($click) { [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) } }
function Keys($list) { foreach ($k in $list) { [W]::keybd_event($k, 0, 0, [UIntPtr]::Zero) }; Start-Sleep -Milliseconds 60; [array]::Reverse($list); foreach ($k in $list) { [W]::keybd_event($k, 0, 2, [UIntPtr]::Zero) } }
function NotchWindows { $ids = @(Get-Process Notch -ErrorAction SilentlyContinue | ForEach-Object Id); [W]::Visible() | Where-Object { $ids -contains [int][W]::Pid($_) } }
function Until($seconds, [scriptblock]$test) { $end = (Get-Date).AddSeconds($seconds); while ((Get-Date) -lt $end) { if (& $test) { return $true }; Start-Sleep -Milliseconds 300 }; return $false }
# The example app tells where its buttons are (test/find.js). The installed app does not have this.
function Web($query) { try { $w = New-Object Net.WebClient; $w.Encoding = [Text.Encoding]::UTF8; $w.DownloadString("http://127.0.0.1:9555/?$query") } catch { '' } }
function Words { (Web 'text') -replace '\s+', ' ' }
function Press($name) { $p = Web "name=$([uri]::EscapeDataString($name))"; if (-not $p) { Say "no button: $name, on the screen: $(Words)"; return }; $x, $y = $p -split ' '; Mouse ([int]$x) ([int]$y) -click; Start-Sleep 1; $script:last = [W]::At([int]$x, [int]$y) }
function Seen($when) { Say "--- $when, window at the last click: $($script:last)"; (Web 'seen') -split "`n" | ForEach-Object { Say "    $_" } }

$data = "$env:APPDATA\Notch"; $app = "$env:LOCALAPPDATA\Programs\notch\Notch.exe"; $settings = "$HOME\.claude\settings.json"
$vault = "$HOME\Documents\Test Vault"
New-Item -ItemType Directory -Force $data, $vault, "$HOME\.claude", "$env:APPDATA\obsidian" | Out-Null
$before = '{"model":"opus","hooks":{"Stop":[{"hooks":[{"type":"command","command":"mine"}]}]}}'
[IO.File]::WriteAllText($settings, $before)
[IO.File]::WriteAllText("$env:APPDATA\obsidian\obsidian.json", (@{ vaults = @{ a = @{ path = $vault; ts = 1; open = $true } } } | ConvertTo-Json -Depth 5))
[IO.File]::WriteAllText("$data\settings.json", '{"hideFromShare":false,"version":"1.0.0"}')

$setup = Get-ChildItem dist\Notch-Setup-*.exe | Select-Object -First 1
Start-Process $setup.FullName -ArgumentList '/S' -Wait
Check 'installs' (Test-Path $app)
# The update test uses a server on this computer.
[IO.File]::WriteAllText("$env:LOCALAPPDATA\Programs\notch\resources\app-update.yml", "provider: generic`nurl: http://127.0.0.1:8123/`nupdaterCacheDirName: notch-updater`n")

# A big editor window behind the notch, with the keyboard in it
$form = Start-Process powershell -PassThru -ArgumentList '-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object Windows.Forms.Form; `$f.Text = 'Editor'; `$f.WindowState = 'Maximized'; `$t = New-Object Windows.Forms.TextBox; `$t.Multiline = `$true; `$t.Dock = 'Fill'; `$t.Font = New-Object Drawing.Font 'Segoe UI', 16; `$t.Add_TextChanged({ [IO.File]::WriteAllText('$PWD\out\editor.txt', `$t.Text) }); `$f.Controls.Add(`$t); [Windows.Forms.Application]::Run(`$f)"
$editor = [IntPtr]::Zero
Until 20 { $script:editor = [W]::Visible() | Where-Object { [W]::Title($_) -eq 'Editor' } | Select-Object -First 1; $null -ne $script:editor } | Out-Null
Mouse $mid 500 -click; Start-Sleep 1

$env:ELECTRON_ENABLE_LOGGING = '1'
Start-Process $app
Check 'notch is on the screen' (Until 40 { (NotchWindows).Count -ge 1 })
Start-Sleep 3; Shot '1-updated'
Check 'the editor keeps the keyboard at start' ([W]::GetForegroundWindow() -eq $editor) ([W]::Title([W]::GetForegroundWindow()))
Start-Sleep 7; Shot '2-small'

Mouse $mid 10; Start-Sleep 2; Shot '3-open'
Check 'opens under the mouse' (Dark ($mid - 266) 90)
Mouse ($mid + 125) 180; Start-Sleep -Milliseconds 300; Mouse ($mid + 125) 204 -click; Start-Sleep 2; Shot '4-connected'
Check 'connect button works' ((Get-Content $settings -Raw) -match 'notch-usage' -and (Get-Content $settings -Raw) -match 'notch-event') (Get-Content $settings -Raw)
Mouse $mid 600 -click; Start-Sleep 2
Check 'a click in the editor closes the notch' (-not (Dark ($mid - 266) 90))

# Run the commands exactly as Claude Code would
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); $s = Get-Content $settings -Raw | ConvertFrom-Json
$shells = @{ powershell = { param($c, $in) $in | powershell -NoProfile -Command $c } }
$bash = "$env:ProgramFiles\Git\bin\bash.exe"
$line = $s.statusLine.command; $hook = ($s.hooks.UserPromptSubmit | Select-Object -First 1).hooks[0].command
$usage = @{ session_id = 's1'; cost = @{ total_api_duration_ms = 5 }; rate_limits = @{ five_hour = @{ used_percentage = 38; resets_at = $now + 8040 }; seven_day = @{ used_percentage = 19; resets_at = $now + 340000 } } } | ConvertTo-Json -Compress -Depth 5
function AsClaude($command, $json) { [IO.File]::WriteAllText("$PWD\out\in.json", $json); & $bash -c "$command < out/in.json" }
Say "status line says: $(AsClaude $line $usage)"
AsClaude $hook '{"session_id":"s1","cwd":"C:\\x\\client-website","hook_event_name":"UserPromptSubmit"}'
Start-Sleep 3
AsClaude $hook '{"session_id":"s1","cwd":"C:\\x\\client-website","hook_event_name":"Notification","notification_type":"permission_prompt"}'
Start-Sleep 2; Shot '5-needs-you'
Check 'alert shows' (Dark ($mid - 54) 56)
Start-Sleep 14; Shot '6-dot'
Mouse $mid 10; Start-Sleep 2; Shot '7-open-usage'; Mouse $mid 500; Start-Sleep 1

# Quick note: the keyboard must go to the note and back to the editor
Mouse $mid 500 -click; Start-Sleep 1
[System.Windows.Forms.SendKeys]::SendWait('before '); Start-Sleep 1
Keys @(0x11, 0x12, 0x4E); Start-Sleep 2; Shot '8-note'
Check 'the note gets the keyboard' ([W]::GetForegroundWindow() -ne $editor)
[System.Windows.Forms.SendKeys]::SendWait('An idea from the test'); Start-Sleep -Milliseconds 500; Shot '9-note-typed'
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 3; Shot '10-after-note'
Check 'the keyboard goes back to the editor' ([W]::GetForegroundWindow() -eq $editor) ([W]::Title([W]::GetForegroundWindow()))
[System.Windows.Forms.SendKeys]::SendWait('after'); Start-Sleep 1
$inbox = Get-Content "$vault\Inbox.md" -Raw -ErrorAction SilentlyContinue; $typed = Get-Content out\editor.txt -Raw -ErrorAction SilentlyContinue
Check 'note is saved' ($inbox -match '^- \d{4}-\d\d-\d\d \d\d:\d\d An idea from the test') $inbox
Check 'typing continues in the editor' ($typed -eq 'before after') $typed
# The same from the button
Mouse $mid 10; Start-Sleep 2; Mouse $mid 265 -click; Start-Sleep 2; Shot '11-note-button'
[System.Windows.Forms.SendKeys]::SendWait('two{ESC}'); Start-Sleep 1; Shot '11-after-esc'; Mouse $mid 600 -click; Start-Sleep 1
Check 'after Esc and a click, the editor has the keyboard' ([W]::GetForegroundWindow() -eq $editor) ([W]::Title([W]::GetForegroundWindow()))

# The real Claude Code is installed here but not signed in. So it must start, accept the options, and say that it needs a login.
$claude = (Get-Command claude -ErrorAction SilentlyContinue).Source; Say "Claude Code: $claude $(& claude --version 2>$null)"
Keys @(0x11, 0x12, 0x41); Start-Sleep 2; Shot '12-ask'
[System.Windows.Forms.SendKeys]::SendWait('Hello{ENTER}'); $said = Until 90 { (Get-Content "$data\notch.log" -Raw) -match 'ask: ' }; Start-Sleep 2; Shot '13-ask-real'
$line = (Get-Content "$data\notch.log" | Select-String 'ask: ' | Select-Object -Last 1).Line; Say $line
Check 'the real Claude Code starts and accepts the options' ($said -and $line -match 'code \d+ success') $line
$line = (Get-Content "$data\notch.log" | Select-String 'limits: ' | Select-Object -Last 1).Line
Check 'the real Claude Code answers the question about the plan limits' ($line -match 'limits: signed-out') $line
[System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 2
Check 'the keyboard goes back after Ask' ([W]::GetForegroundWindow() -eq $editor) ([W]::Title([W]::GetForegroundWindow()))
Check 'a question from the notch makes no alert of its own' (-not (Get-ChildItem "$data\events" -Filter *.json -ErrorAction SilentlyContinue))

# Hidden when you share the screen
Get-Process Notch | Stop-Process -Force; Start-Sleep 2
$j = Get-Content "$data\settings.json" -Raw | ConvertFrom-Json; $j.hideFromShare = $true; [IO.File]::WriteAllText("$data\settings.json", ($j | ConvertTo-Json -Depth 8))
$server = Start-Process node -PassThru -WindowStyle Hidden -ArgumentList 'test/serve.js', 'dist-next'
Start-Process $app; Until 40 { (NotchWindows).Count -ge 1 } | Out-Null; Start-Sleep 4
$a = [uint32]0; $all = @(NotchWindows | ForEach-Object { [W]::GetWindowDisplayAffinity($_, [ref]$a) | Out-Null; $a })
Say "capture setting of the windows: $($all -join ', ') (17 means hidden)"
Check 'hidden from screen capture' ($all -contains 17); Shot '14-hidden'

# A real update from one version to the next
$ready = Until 150 { (Get-Content "$data\notch.log" -Raw) -match 'update 99.0.0 is ready' }
Check 'finds and downloads the update' $ready ((Get-Content "$data\notch.log" -Tail 5) -join ' | ')
Start-Sleep 2; Shot '14-update'; Mouse ($mid + 95) 32 -click
$new = Until 120 { (Get-Content "$data\notch.log" -Raw) -match 'start 99.0.0' }
Check 'one click installs it and starts it again' $new ((Get-Content "$data\notch.log" -Tail 5) -join ' | ')
$j = Get-Content $settings -Raw; Check 'the update keeps the Claude Code connection' ($j -match 'notch-usage' -and $j -match 'notch-event')
Stop-Process $server.Id -Force; Start-Sleep 3

Get-Process Notch -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2
$un = Get-ChildItem "$env:LOCALAPPDATA\Programs\notch\Uninstall*.exe" | Select-Object -First 1
Start-Process $un.FullName -ArgumentList '/S' -Wait; Until 60 { -not (Test-Path $app) } | Out-Null
Check 'uninstalls' (-not (Test-Path $app))
$after = (Get-Content $settings -Raw | ConvertFrom-Json | ConvertTo-Json -Compress -Depth 8)
Check 'Claude Code settings are as before' ($after -eq $before) $after

# Calendars and answers, with example data instead of the real services
$env:NOTCH_OUT = "$PWD\out"; $env:PATH = "$PWD\test\fake;$env:PATH"; $log3 = "$PWD\out\example\notch.log"
Start-Process node_modules\electron\dist\electron.exe -ArgumentList 'test/example.js'
Until 40 { (Get-Content $log3 -Raw -ErrorAction SilentlyContinue) -match 'start' } | Out-Null; Start-Sleep 5
Mouse $mid 10; Start-Sleep 2; Press 'Connect your calendars'
function Paste($text) { Set-Clipboard $text; [System.Windows.Forms.SendKeys]::SendWait('^v{ENTER}'); Start-Sleep 2 }
Paste 'https://calendar.google.com/calendar/ical/me/private-abc123/basic.ics'
[System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1
Press 'Quick note'; Press 'noteText'; [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1; Press 'Today'; $t = Words; Check 'buttons work after a click in a typing box' ($t -match 'End the day') $t
Press 'Home'
# The second calendar comes from the right-click menu
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Mouse $mid 10; Start-Sleep 2; Mouse ($mid - 18) 54; [W]::mouse_event(8, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(16, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep 2; Shot '15-menu'
$named = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'Calendars...')
$item = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $named)
if ($item) { $r = $item.Current.BoundingRectangle; Say "menu item at $r"; Mouse ([int]($r.X + 40)) ([int]($r.Y + $r.Height / 2)) -click } else { Say 'menu item not found by name' }
Start-Sleep 2; Shot '15-from-menu'; Press 'outlook'
Paste 'https://outlook.office365.com/owa/calendar/a/b/calendar.ics'; Shot '15-calendars'
$l = Get-Content $log3 -Raw; Check 'both calendars connect' ($l -match 'google: connected' -and $l -match 'outlook: connected') $l
$kept = Get-Content out\example\settings.json -Raw; Check 'the private links are encrypted' ($kept -match '"google"' -and $kept -notmatch 'private-abc123|office365' -and $l -notmatch 'private-abc123|office365')
[System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1; Shot '16-home'; Press 'Join'; if (-not (Test-Path out\opened.txt)) { Seen 'after Join' }
Check 'Join opens the meeting' ((Get-Content out\opened.txt -Raw -ErrorAction SilentlyContinue) -match 'teams.microsoft.com/l/meetup-join') (Get-Content out\opened.txt -Raw -ErrorAction SilentlyContinue)

# A task with steps, from the calendar
Mouse $mid 10; Start-Sleep 2; Press 'Today'; Shot '17-today'; $t = Words
Check 'the day shows every event' ($t -match 'Call with designer' -and $t -match 'Client proposal' -and $t -match 'Monthly site review') $t
Press 'Client proposal'; $t = Words; Check 'the plan shows the goal and the steps' ($t -match 'Send it by 16:00' -and $t -match 'Collect facts' -and $t -match 'Write draft') $t
Press 'Start'; Shot '18-map'; Press 'Step done'; $t = Words; Check 'a step can be finished' ($t -match 'Step 1 of 2 is done') $t
Press 'Go on'; Press 'I am stuck'; Press 'Where do I start?'; $ok = Until 15 { (Words) -match 'Do that' }; Shot '19-help'; Check 'Claude helps with a step' $ok (Words)
Press 'Do that'; Press 'Take a break'; Shot '20-break'; Check 'the break starts' ((Words) -match 'Take a breather') (Words)
Press 'Back to work'; Press 'Step done'; $t = Words; Check 'the task can be finished' ($t -match 'Task is done') $t
Mouse $mid 600 -click; Start-Sleep 2

# The plan of Claude Code
$work = Join-Path (Split-Path $settings) 'projects\test'; New-Item -ItemType Directory $work -Force | Out-Null
[IO.File]::WriteAllText("$work\s2.jsonl", '{"type":"user","message":{"role":"user","content":"Fix the menu"}}' + "`n" + '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":"C:/x/menu.js"}}]}}' + "`n")
$before = Get-Content $settings -Raw | ConvertFrom-Json | ConvertTo-Json -Compress -Depth 8
Mouse $mid 10; Start-Sleep 2; Set-Content out\used.txt '38'; Press 'Connect Claude Code'; $ok = Until 15 { (Words) -match '62% left now' }; Shot '21-usage'; Check 'the usage comes without a terminal' ($ok -and (Words) -match '80% left this week') (Words); Set-Content out\used.txt '51'; Press 'Settings'; Press '100%'; $big = Dark ($mid - 295) 100; Press '90%'; Start-Sleep 1; Check 'the size can be changed' ($big -and -not (Dark ($mid - 295) 100) -and (Dark ($mid - 266) 90)); Press 'Show the plan of Claude Code'; Shot '21-settings'
$s = Get-Content $settings -Raw | ConvertFrom-Json; $plan = $s.hooks.PostToolUse[0].hooks[0].command
Check 'the plan of Claude Code can be turned on' ($plan -match 'notch-plan' -and $s.env.CLAUDE_CODE_ENABLE_TODO_TOOLS -eq '1') (Get-Content $settings -Raw)
AsClaude $plan '{"session_id":"s2","cwd":"C:\\x\\client-website","hook_event_name":"UserPromptSubmit","prompt":"Fix the menu"}'
AsClaude $plan '{"session_id":"s2","cwd":"C:\\x\\client-website","hook_event_name":"PostToolUse","tool_name":"TaskCreate","tool_input":{"subject":"Find the problem"},"tool_response":{"task":{"id":"1"}}}'
AsClaude $plan '{"session_id":"s2","cwd":"C:\\x\\client-website","hook_event_name":"PostToolUse","tool_name":"TaskCreate","tool_input":{"subject":"Repair the menu"},"tool_response":{"task":{"id":"2"}}}'
AsClaude $plan '{"session_id":"s2","cwd":"C:\\x\\client-website","hook_event_name":"PostToolUse","tool_name":"TaskUpdate","tool_input":{"taskId":"1","status":"completed"},"tool_response":{}}'
AsClaude (@($s.hooks.UserPromptSubmit | ForEach-Object { $_.hooks } | Where-Object { $_.command -match 'notch-event' })[0].command) (@{ session_id = 's2'; cwd = 'C:\x\client-website'; hook_event_name = 'UserPromptSubmit'; transcript_path = "$work\s2.jsonl" } | ConvertTo-Json -Compress)
Start-Sleep 3; Press 'Home'; $t = Words; Check 'the notch shows what Claude works on' ($t -match 'Fix the menu' -and $t -match 'Editing menu.js') $t
Press 'Fix the menu'; Shot '22-claude'; $t = Words
Check 'the plan of Claude shows' ($t -match 'Fix the menu' -and $t -match 'Find the problem' -and $t -match 'Repair the menu') $t
Press 'Settings'; Press 'Show the plan of Claude Code'; $j = Get-Content $settings -Raw
Check 'the plan can be turned off' ($j -notmatch 'notch-plan|TODO_TOOLS' -and $j -match 'notch-event') $j
Mouse $mid 600 -click

Start-Sleep 2; $seen = Until 300 { (Words) -match 'Monthly site review.*(Join|Close)' -and (Dark ($mid - 54) 56) }; Shot '23-meeting-alert'; Check 'meeting alert shows' $seen (Words); Start-Sleep 22
Mouse $mid 600 -click; Start-Sleep 1; Mouse $mid 10; Start-Sleep 2; $ok = Until 15 { (Words) -match '49%' }; Check 'the usage keeps updating' $ok (Words); Mouse $mid 600 -click
Keys @(0x11, 0x12, 0x41); Start-Sleep 2; [System.Windows.Forms.SendKeys]::SendWait('What is a hook?{ENTER}'); Start-Sleep 6; Shot '24-answer'
Press 'Open in terminal'; $term = Until 20 { Test-Path out\terminal.txt }
Check 'Open in terminal continues the talk' ($term -and (Get-Content out\terminal.txt -Raw) -match '^--resume 0f8fad5b-d9cb-469f-a165-70867728950e\s*$') (Get-Content out\terminal.txt -Raw -ErrorAction SilentlyContinue)
# A real media app. The notch must show its song and press its buttons through Windows.
Mouse $mid 600 -click; Start-Process node_modules\electron\dist\electron.exe -ArgumentList 'test/player.js'; Start-Sleep 8; Mouse $mid 600 -click; Start-Sleep 1; Mouse $mid 10; Start-Sleep 2
$ok = Until 30 { (Words) -match 'Morning light' }; Shot '25-music'
function Player { (Get-Content out\player.txt -Raw -ErrorAction SilentlyContinue) -replace '\s+', ' ' }
Check 'the song of a real media app shows' $ok "$(Words) / player: $(Player) / log: $((Get-Content $log3 | Select-Object -Last 4) -join ' ')"
Mouse $mid 10; Start-Sleep 1; Press 'Pause the music'; $ok = Until 8 { (Player) -match 'pause' }; Check 'the notch can pause the music' $ok (Player)
Press 'Next song'; $ok = Until 8 { (Words) -match 'Second song' }; Shot '25-next'; Check 'the notch can go to the next song' $ok "$(Words) / $(Player)"
# A new song while the notch is small: its name for 4 seconds, then small again. The player changes the song when this file exists.
# The small notch is 10% see-through, so it is not full black.
function Sum($x, $y) { $c = Pixel $x $y; $c.R + $c.G + $c.B }
# First the work of Claude ends, because it stays in front of the song.
Press 'Play the music'; $null = Until 8 { (Player) -match 'pause.* play' }; Mouse $mid 600 -click; Start-Sleep 1
$s = Get-Content $settings -Raw | ConvertFrom-Json
AsClaude (@($s.hooks.Stop | ForEach-Object { $_.hooks } | Where-Object { $_.command -match 'notch-event' })[0].command) (@{ session_id = 's2'; cwd = 'C:\x\client-website'; hook_event_name = 'Stop'; transcript_path = "$work\s2.jsonl" } | ConvertTo-Json -Compress)
Start-Sleep 2; $null = Until 30 { (Words) -notmatch 'finished|Editing|working' }; Start-Sleep 1; $before = Words; $free = Sum ($mid - 150) 20
New-Item out\next-song -ItemType File -Force | Out-Null; $ok = Until 8 { (Words) -match 'Third song' }; Start-Sleep -Milliseconds 700; $dark = Sum ($mid - 150) 20; $wide = $dark -lt 200 -and $free -gt 300; $sizes = (Web 'seen') -split "`n" | Where-Object { $_ -match 'size rest' } | Select-Object -Last 1; Shot '26-look'
Mouse ($mid - 150) 10; Start-Sleep 1; $still = (Words) -notmatch 'Quick note'; Mouse $mid 600
Check 'the small notch shows a new song' ($ok -and $wide -and $sizes -match ' 330x32' -and $still -and $before -notmatch 'song') "before: $before / ok $ok, wide $wide, colour $free then $dark, $sizes, not open under the mouse $still / $(Words) / $(Player)"
$ok = Until 8 { (Words) -notmatch 'Third song' }; Start-Sleep 1; $wide = (Sum ($mid - 150) 20) -lt 200; $sizes = (Web 'seen') -split "`n" | Where-Object { $_ -match 'size rest' } | Select-Object -Last 1; Shot '27-calm'; Check 'the notch is small again after the new song' ($ok -and -not $wide -and $sizes -match ' 188x32') "$(Words) / wide $wide, $sizes"
$ms = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'notch-music' }; Say "music script: $($ms.Count) running, $([math]::Round(($ms | Measure-Object WorkingSetSize -Sum).Sum / 1MB)) MB, processor $([math]::Round(($ms | ForEach-Object { ($_.UserModeTime + $_.KernelModeTime) / 1e7 } | Measure-Object -Sum).Sum, 1)) s"
Get-Process electron -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 5
$left = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'notch-music' }); Check 'the music script stops with the notch' ($left.Count -eq 0)
Get-Process electron -ErrorAction SilentlyContinue | Stop-Process -Force
Say '--- example log'; Get-Content $log3 | ForEach-Object { Say $_ }; Remove-Item out\example -Recurse -Force -ErrorAction SilentlyContinue

Say '--- notch.log'; Get-Content "$data\notch.log" -ErrorAction SilentlyContinue | ForEach-Object { Say $_ }
$form | Stop-Process -Force -ErrorAction SilentlyContinue
[IO.File]::WriteAllLines("$PWD\out\report.txt", [string[]]$report)
Remove-Item out\in.json -ErrorAction SilentlyContinue
if ($failed) { exit 1 }
