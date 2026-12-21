param(
  [int]$IntervalMinutes = 20,
  [switch]$Promote,
  [switch]$Remove,
  [string]$TaskName = "JBMS-Qashier-Auto-Sync"
)

$ErrorActionPreference = "Stop"

if ($Remove) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Removed scheduled task '$TaskName'." -ForegroundColor Yellow
  } else {
    Write-Host "Task '$TaskName' was not found." -ForegroundColor Gray
  }
  exit 0
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ScriptPath = Join-Path $RepoRoot "scripts\qashier-auto-sync.mjs"
$NodeExe = (Get-Command node -ErrorAction Stop).Source

$SyncArgs = "`"$ScriptPath`" --days=2"
if ($Promote) {
  $SyncArgs = "$SyncArgs --promote"
}

$Action = New-ScheduledTaskAction -Execute $NodeExe -Argument $SyncArgs -WorkingDirectory $RepoRoot
$Trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).Date.AddHours(8)) `
  -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
  -RepetitionDuration (New-TimeSpan -Days 3650)

$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "Read-only JBMS ERP sync from QashierHQ Firestore into Supabase staging tables (ignores Qashier's broken drawer balance)." `
  -Force | Out-Null

Write-Host "Scheduled task '$TaskName' registered!" -ForegroundColor Green
Write-Host "  Command:  $NodeExe $SyncArgs"
Write-Host "  Interval: Every $IntervalMinutes minutes"
Write-Host "  To test:  Start-ScheduledTask -TaskName '$TaskName'"
Write-Host "  To undo:  .\scripts\setup-qashier-sync-schedule.ps1 -Remove"
