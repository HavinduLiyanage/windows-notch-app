# After a release: an old version must find, download and install the new one from GitHub.
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$app = "$env:LOCALAPPDATA\Programs\notch\Notch.exe"; $log = "$env:APPDATA\Notch\notch.log"
Remove-Item "$env:APPDATA\Notch", "$env:LOCALAPPDATA\notch-updater" -Recurse -Force -ErrorAction SilentlyContinue
Start-Process (Get-ChildItem dist-old\Notch-Setup-*.exe | Select-Object -First 1).FullName -ArgumentList '/S' -Wait
Start-Process $app
function Until($seconds, $text) { $end = (Get-Date).AddSeconds($seconds); while ((Get-Date) -lt $end) { if ((Get-Content $log -Raw -ErrorAction SilentlyContinue) -match [regex]::Escape($text)) { return $true }; Start-Sleep 1 }; return $false }
$ready = Until 240 "update $version is ready"
# Click Restart in the alert.
Add-Type -AssemblyName System.Windows.Forms
Add-Type 'using System; using System.Runtime.InteropServices; public static class M { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[M]::SetProcessDPIAware() | Out-Null; $mid = [int]([System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Width / 2)
Start-Sleep 2; [M]::SetCursorPos($mid + 105, 36) | Out-Null; Start-Sleep -Milliseconds 300
[M]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [M]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
$started = Until 120 "start $version"
Get-Content $log
Write-Host "found on GitHub: $ready, installed: $started"
if (-not ($ready -and $started)) { Write-Host "::error::found on GitHub: $ready, installed: $started"; exit 1 }
Write-Host "::notice::An old version found $version on GitHub and updated itself."
