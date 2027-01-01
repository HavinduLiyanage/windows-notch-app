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

# A big editor window behind the notch, with the keyboard in it
$form = Start-Process powershell -PassThru -ArgumentList '-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object Windows.Forms.Form; `$f.Text = 'Editor'; `$f.WindowState = 'Maximized'; `$t = New-Object Windows.Forms.TextBox; `$t.Multiline = `$true; `$t.Dock = 'Fill'; `$t.Font = New-Object Drawing.Font 'Segoe UI', 16; `$t.Add_TextChanged({ [IO.File]::WriteAllText('$PWD\out\editor.txt', `$t.Text) }); `$f.Controls.Add(`$t); [Windows.Forms.Application]::Run(`$f)"
$editor = [IntPtr]::Zero
Until 20 { $script:editor = [W]::Visible() | Where-Object { [W]::Title($_) -eq 'Editor' } | Select-Object -First 1; $null -ne $script:editor } | Out-Null
Mouse $mid 500 -click; Start-Sleep 1

$env:NOTCH_OUT = "$PWD\out"; $env:PATH = "$PWD\test\fake;$env:PATH"; $log3 = "$PWD\out\example\notch.log"
Start-Process node_modules\electron\dist\electron.exe -ArgumentList 'test/example.js'
Until 40 { (Get-Content $log3 -Raw -ErrorAction SilentlyContinue) -match 'start' } | Out-Null; Start-Sleep 5
Mouse $mid 10; Start-Sleep 2; Mouse $mid 600 -click; Start-Sleep 1
function Case($name, $how, $first) {
  Web "way=$how" | Out-Null; Mouse $mid 10; Start-Sleep 1; & $first; Start-Sleep 2; Press 'Today'; $w = (Words) -match 'End the day'
  Write-Host "::warning::TRY $name works: $w"; if (-not $w) { Seen $name }; Web 'way=cure' | Out-Null; Mouse $mid 600 -click; Start-Sleep 1 }
function Esc { [System.Windows.Forms.SendKeys]::SendWait('{ESC}') }
Case '1 no click in the box' '' { Press 'Quick note'; Esc }
$click = { Press 'Quick note'; Press 'noteText'; Esc }
Case '2 click in the box, Esc' '' $click
Case '3 click in the box, close button' '' { Press 'Quick note'; Press 'noteText'; Press 'Close' }
foreach ($h in 'panelreload', 'webfocus', 'blurfirst', 'early', 'earlyup', 'reload0') { Case "4 $h" $h $click }
Get-Process electron | Stop-Process -Force; exit 1
