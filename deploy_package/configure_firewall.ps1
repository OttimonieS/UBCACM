<#
.SYNOPSIS
  Configures Windows Defender Firewall for Central Server TCP 8787 (LAN Allow) and TCP 3306 (LAN Block).
#>
[CmdletBinding()]
param(
  [int]$ApiPort = 8787
)

$ErrorActionPreference = "Stop"
$ruleApiName = "BCA Marathon 2026 - Central Server HTTP+WS ($ApiPort)"
$ruleMysqlBlock = "BCA Marathon 2026 - Block External MySQL 3306"

Write-Host "Applying Windows Defender Firewall rules (Admin elevated PowerShell required)..."

Get-NetFirewallRule -DisplayName $ruleApiName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule `
  -DisplayName $ruleApiName `
  -Direction Inbound `
  -Action Allow `
  -Protocol TCP `
  -LocalPort $ApiPort `
  -Profile Private,Domain `
  -Description "Allows venue LAN clients (Operator, Stage, Display) to reach Central Server HTTP & WebSocket on TCP $ApiPort." | Out-Null

Get-NetFirewallRule -DisplayName $ruleMysqlBlock -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule `
  -DisplayName $ruleMysqlBlock `
  -Direction Inbound `
  -Action Block `
  -Protocol TCP `
  -LocalPort 3306 `
  -RemoteAddress Any `
  -Profile Any `
  -Description "Prevents remote LAN hosts from accessing MySQL 3306 directly; loopback 127.0.0.1 remains unaffected." | Out-Null

Get-NetFirewallRule -DisplayName $ruleApiName, $ruleMysqlBlock | Format-Table DisplayName, Enabled, Direction, Action, Profile -AutoSize
