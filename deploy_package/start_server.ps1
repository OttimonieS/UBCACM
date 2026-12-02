<#
.SYNOPSIS
  Starts central_server\central_server.exe with version-independent MySQL service preflight, duplicate protection, daily logs, and crash restart.
#>
[CmdletBinding()]
param(
  [string]$CentralServerExe = "",
  [string]$StaticDir        = "",
  [string]$DataDir          = "C:\ProgramData\GrandBibDraw\data",
  [string]$BackupDir        = "C:\ProgramData\GrandBibDraw\backups",
  [string]$LogDir           = "C:\ProgramData\GrandBibDraw\logs",
  [string]$LocalEnv         = "",
  [string]$ProgramDataEnv   = "C:\ProgramData\GrandBibDraw\.env",
  [string]$MySqlServiceName = "",
  [int]$Port                = 8787,
  [int]$MaxRestartBackoff   = 15
)

$ErrorActionPreference = "Stop"

$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if ([string]::IsNullOrWhiteSpace($ScriptRoot))       { $ScriptRoot       = (Get-Location).Path }
if ([string]::IsNullOrWhiteSpace($CentralServerExe)) { $CentralServerExe = Join-Path $ScriptRoot "central_server\central_server.exe" }
if ([string]::IsNullOrWhiteSpace($StaticDir))        { $StaticDir        = Join-Path $ScriptRoot "central_server\dist" }
if ([string]::IsNullOrWhiteSpace($LocalEnv))         { $LocalEnv         = Join-Path $ScriptRoot "central_server\.env" }

foreach ($dir in @($DataDir, $BackupDir, $LogDir)) {
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
}

if (-not (Test-Path $CentralServerExe)) {
  throw "central_server.exe not found at $CentralServerExe"
}

$existingProc = Get-Process -Name "central_server" -ErrorAction SilentlyContinue
if ($existingProc) {
  throw "central_server is already running (PID: $($existingProc.Id -join ', ')). Stop it before starting watchdog."
}

$svc = if (-not [string]::IsNullOrWhiteSpace($MySqlServiceName)) {
  Get-Service -Name $MySqlServiceName -ErrorAction SilentlyContinue
} else {
  Get-Service -ErrorAction SilentlyContinue | Where-Object {
    $_.Name -match '^(MySQL|MariaDB)' -or $_.DisplayName -match '(MySQL|MariaDB)'
  } | Sort-Object @{Expression = { $_.Status -eq 'Running' }; Descending = $true }, @{Expression = { $_.Name }; Descending = $true } | Select-Object -First 1
}

if ($svc -and $svc.Status -ne "Running") {
  Write-Host "[$(Get-Date -Format s)] Starting Windows MySQL service '$($svc.Name)'..."
  Start-Service -Name $svc.Name
  $svc.WaitForStatus("Running", [TimeSpan]::FromSeconds(30))
}

$envToUse = if (Test-Path $LocalEnv) { $LocalEnv } elseif (Test-Path $ProgramDataEnv) { $ProgramDataEnv } else { $null }
if (-not $envToUse) {
  throw "Missing .env configuration. Run .\install_mysql.ps1 first to generate central_server\.env."
}

$restartCount = 0
while ($true) {
  $stamp = Get-Date -Format "yyyyMMdd"
  $stdoutLog = Join-Path $LogDir "central_server_watchdog_$stamp.out.log"
  $stderrLog = Join-Path $LogDir "central_server_watchdog_$stamp.err.log"

  $args = @(
    "--host", "0.0.0.0",
    "--port", "$Port",
    "--data-dir", $DataDir,
    "--backup-dir", $BackupDir,
    "--log-dir", $LogDir,
    "--static-dir", $StaticDir,
    "--config", $envToUse
  )

  Write-Host "[$(Get-Date -Format s)] Starting central_server.exe on 0.0.0.0:$Port (attempt #$($restartCount + 1))..."
  $proc = Start-Process -FilePath $CentralServerExe `
    -ArgumentList $args `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog `
    -NoNewWindow `
    -PassThru

  $proc.WaitForExit()
  $code = $proc.ExitCode
  Write-Warning "[$(Get-Date -Format s)] central_server.exe exited with code $code."

  if ($code -eq 0) {
    Write-Host "[$(Get-Date -Format s)] Clean shutdown (exitCode=0). Exiting watchdog."
    break
  }

  $restartCount++
  $waitSecs = [Math]::Min($MaxRestartBackoff, 2 * $restartCount)
  Write-Host "[$(Get-Date -Format s)] Restarting in $waitSecs second(s)..."
  Start-Sleep -Seconds $waitSecs
}
