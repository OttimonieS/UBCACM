param(
  [string]$ServerHost = "127.0.0.1",
  [int]$ServerPort = 8787
)
$url = "http://${ServerHost}:${ServerPort}/stage"
Invoke-RestMethod -Uri "http://${ServerHost}:${ServerPort}/api/health" -TimeoutSec 5 | Out-Null
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (Test-Path $edge) {
  Start-Process $edge -ArgumentList @("--kiosk", $url, "--edge-kiosk-type=fullscreen")
} else {
  Start-Process $url
}
