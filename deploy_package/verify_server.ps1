<#
.SYNOPSIS
  Verifies Central Server HTTP health, public stage endpoint, WebSocket handshake, LAN IPv4s, and displays.
#>
[CmdletBinding()]
param(
  [string]$ServerHost = "127.0.0.1",
  [int]$ServerPort = 8787
)

$ErrorActionPreference = "Stop"
$baseUrl = "http://${ServerHost}:${ServerPort}"
$wsUrl   = "ws://${ServerHost}:${ServerPort}/ws?role=probe&device_name=VenueDiagnostic"

Write-Host "=== BCA x CitraLand Marathon 2026 - Central Server Verification ==="
Write-Host "Target Central Server : $baseUrl"
Write-Host "Target WebSocket      : $wsUrl"

Write-Host "`n[1] Local Non-Loopback IPv4 Interfaces:"
Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.PrefixOrigin -ne 'WellKnown' } |
  Select-Object InterfaceAlias, IPAddress | Format-Table -AutoSize

Write-Host "[2] Testing HTTP Health ($baseUrl/api/health)..."
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$health = Invoke-RestMethod -Uri "$baseUrl/api/health" -TimeoutSec 5
$sw.Stop()
Write-Host "  HTTP OK ($($sw.ElapsedMilliseconds)ms) | db.ok=$($health.database.ok) | participants=$($health.database.participants_count) | prizes=$($health.database.prizes_count) | draws=$($health.database.draws_count) | clients=$($health.connected_clients_count)"

Write-Host "`n[3] Testing Public Stage Endpoint ($baseUrl/api/stage/public-data)..."
$pub = Invoke-RestMethod -Uri "$baseUrl/api/stage/public-data" -TimeoutSec 5
Write-Host "  Public Stage OK | confirmed_winners=$($pub.confirmed_winners.Count)"

Write-Host "`n[4] Testing WebSocket Upgrade & Welcome Handshake ($wsUrl)..."
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$cts = New-Object System.Threading.CancellationTokenSource([TimeSpan]::FromSeconds(5))
$wsSw = [System.Diagnostics.Stopwatch]::StartNew()
$ws.ConnectAsync([Uri]$wsUrl, $cts.Token).GetAwaiter().GetResult()
$buf = New-Object byte[] 8192
$seg = New-Object System.ArraySegment[byte](,$buf)
$recv = $ws.ReceiveAsync($seg, $cts.Token).GetAwaiter().GetResult()
$wsSw.Stop()
$welcomeJson = [System.Text.Encoding]::UTF8.GetString($buf, 0, $recv.Count) | ConvertFrom-Json
$ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "ok", [System.Threading.CancellationToken]::None).GetAwaiter().GetResult()
Write-Host "  WebSocket OK ($($wsSw.ElapsedMilliseconds)ms) | event=$($welcomeJson.event) | revision=$($welcomeJson.revision) | connected_clients=$($welcomeJson.data.connected_clients_count)"

Write-Host "`n[5] Connected Display Hardware Check:"
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Screen]::AllScreens | ForEach-Object -Begin { $idx = 0 } -Process {
  $w = $_.Bounds.Width; $h = $_.Bounds.Height
  $ratio = [Math]::Round($w / [Math]::Max(1, $h), 3)
  $is16x9 = [Math]::Abs($ratio - 1.778) -le 0.03
  Write-Host ("  Display {0}: {1}x{2} (Primary={3}, Aspect={4}, 16:9={5}, Device={6})" -f $idx, $w, $h, $_.Primary, $ratio, $is16x9, $_.DeviceName)
  $idx++
}

Write-Host "`nVERIFICATION COMPLETED CLEANLY."
