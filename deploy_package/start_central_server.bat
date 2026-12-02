
<#
.SYNOPSIS
  Interactive first-run setup for BCA x CitraLand Marathon 2026.
  Auto-detects Oracle MySQL installation and service.
  Supports MySQL 8.x and 9.x compatibility targets.
  Provisions citraland_marathon and marathon_app.
  Performs optional SQLite migration.
  Generates central_server\.env.
#>

[CmdletBinding()]
param(
    [string]$MysqlExe,
    [string]$MysqlServiceName,

    [string]$SnapshotSqlite,
    [string]$SnapshotSecret,
    [string]$MigratorExe,

    [string]$DataDir   = "C:\ProgramData\GrandBibDraw\data",
    [string]$BackupDir = "C:\ProgramData\GrandBibDraw\backups",
    [string]$LogDir    = "C:\ProgramData\GrandBibDraw\logs"
)

$ErrorActionPreference = "Stop"

# ============================================================
# 1. RESOLVE PACKAGE PATHS
# ============================================================

$ScriptRoot = $PSScriptRoot

if ([string]::IsNullOrWhiteSpace($ScriptRoot)) {
    $ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
}

if ([string]::IsNullOrWhiteSpace($ScriptRoot)) {
    throw "Cannot determine install_mysql.ps1 directory."
}

$ScriptRoot = (Resolve-Path -LiteralPath $ScriptRoot).Path
$PackageRoot = Split-Path -Path $ScriptRoot -Parent

$CentralServerDir = Join-Path $ScriptRoot "central_server"

if (-not (Test-Path -LiteralPath $CentralServerDir -PathType Container)) {
    throw "Central server directory not found: $CentralServerDir"
}

if ([string]::IsNullOrWhiteSpace($SnapshotSqlite)) {
    $SnapshotSqlite = Join-Path $PackageRoot "migration_artifacts\sqlite_snapshot\grand_bib_draw_snapshot_20261116_040648_913.sqlite"
}

if ([string]::IsNullOrWhiteSpace($SnapshotSecret)) {
    $SnapshotSecret = Join-Path $PackageRoot "migration_artifacts\sqlite_snapshot\.server_secret.snapshot"
}

if ([string]::IsNullOrWhiteSpace($MigratorExe)) {
    $MigratorExe = Join-Path $PackageRoot "migration_tool\target\release\sqlite_to_mysql_migrator.exe"
}

Write-Host ""
Write-Host "============================================"
Write-Host " BCA x CITRALAND MYSQL INITIAL SETUP"
Write-Host "============================================"
Write-Host ""
Write-Host "Package root: $PackageRoot"
Write-Host "Script root : $ScriptRoot"
Write-Host ""

# ============================================================
# 2. AUTO-DETECT MYSQL WINDOWS SERVICE
# ============================================================

Write-Host "[1/7] Detecting MySQL installation..."

$allServices = @(Get-CimInstance -ClassName Win32_Service)

$mysqlServices = @(
    $allServices | Where-Object {
        $_.PathName -match '(?i)mysqld\.exe' -and
        ("$($_.Name) $($_.DisplayName) $($_.PathName)" -notmatch '(?i)mariadb')
    }
)

if (-not [string]::IsNullOrWhiteSpace($MysqlServiceName)) {

    $serviceInfo = $mysqlServices |
        Where-Object { $_.Name -eq $MysqlServiceName } |
        Select-Object -First 1

    if (-not $serviceInfo) {
        throw "MySQL service '$MysqlServiceName' was not found."
    }

}
else {

    if ($mysqlServices.Count -eq 0) {
        throw "No Oracle MySQL Windows service was detected. Install MySQL Server first."
    }

    $runningCandidates = @(
        $mysqlServices | Where-Object { $_.State -eq "Running" }
    )

    if ($runningCandidates.Count -eq 1) {

        $serviceInfo = $runningCandidates[0]

    }
    elseif ($mysqlServices.Count -eq 1) {

        $serviceInfo = $mysqlServices[0]

    }
    else {

        Write-Host ""
        Write-Host "Multiple MySQL services detected:"

        for ($i = 0; $i -lt $mysqlServices.Count; $i++) {
            Write-Host ("{0}. {1} | {2}" -f `
                ($i + 1),
                $mysqlServices[$i].Name,
                $mysqlServices[$i].State)
        }

        $choice = Read-Host "Select MySQL service number"

        $selectedIndex = 0

        if (
            -not [int]::TryParse($choice, [ref]$selectedIndex) -or
            $selectedIndex -lt 1 -or
            $selectedIndex -gt $mysqlServices.Count
        ) {
            throw "Invalid MySQL service selection."
        }

        $serviceInfo = $mysqlServices[$selectedIndex - 1]

    }
}

$DetectedServiceName = $serviceInfo.Name

Write-Host "Detected service: $DetectedServiceName"

# ============================================================
# 3. DETECT MYSQL EXECUTABLE LOCATION
# ============================================================

$exeMatch = [regex]::Match(
    $serviceInfo.PathName,
    '(?i)"(?<exe>[^"]*mysqld\.exe)"'
)

if (-not $exeMatch.Success) {

    $exeMatch = [regex]::Match(
        $serviceInfo.PathName,
        '(?i)(?<exe>[A-Za-z]:\\.*?mysqld\.exe)(?:\s|$)'
    )

}

if (-not $exeMatch.Success) {
    throw "Cannot extract mysqld.exe path from Windows service configuration."
}

$mysqldExe = [Environment]::ExpandEnvironmentVariables(
    $exeMatch.Groups["exe"].Value
)

if (-not (Test-Path -LiteralPath $mysqldExe -PathType Leaf)) {
    throw "Detected mysqld.exe does not exist: $mysqldExe"
}

$mysqlBinDir = Split-Path -Parent $mysqldExe

# Search for mysql.exe alongside mysqld.exe first.

if ([string]::IsNullOrWhiteSpace($MysqlExe)) {

    $candidate = Join-Path $mysqlBinDir "mysql.exe"

    if (Test-Path -LiteralPath $candidate -PathType Leaf) {
        $MysqlExe = $candidate
    }

}

# Fallback 1: Windows PATH.

if ([string]::IsNullOrWhiteSpace($MysqlExe)) {

    $mysqlCommand = Get-Command "mysql.exe" `
        -CommandType Application `
        -ErrorAction SilentlyContinue |
        Select-Object -First 1

    if ($mysqlCommand) {
        $MysqlExe = $mysqlCommand.Source
    }

}

# Fallback 2: Common MySQL installation directories.

if ([string]::IsNullOrWhiteSpace($MysqlExe)) {

    $searchRoots = @()

    if ($env:ProgramFiles) {
        $searchRoots += Join-Path $env:ProgramFiles "MySQL"
    }

    if (${env:ProgramFiles(x86)}) {
        $searchRoots += Join-Path ${env:ProgramFiles(x86)} "MySQL"
    }

    foreach ($root in $searchRoots) {

        if (Test-Path -LiteralPath $root) {

            $found = Get-ChildItem `
                -Path $root `
                -Filter "mysql.exe" `
                -File `
                -Recurse `
                -ErrorAction SilentlyContinue |
                Select-Object -First 1

            if ($found) {
                $MysqlExe = $found.FullName
                break
            }

        }

    }

}

if ([string]::IsNullOrWhiteSpace($MysqlExe)) {
    throw "mysql.exe was not found. Install the MySQL client."
}

if (-not (Test-Path -LiteralPath $MysqlExe -PathType Leaf)) {
    throw "MySQL client not found: $MysqlExe"
}

$MysqlExe = (Resolve-Path -LiteralPath $MysqlExe).Path

Write-Host "MySQL server executable: $mysqldExe"
Write-Host "MySQL client executable: $MysqlExe"

# ============================================================
# 4. START MYSQL SERVICE
# ============================================================

Write-Host ""
Write-Host "[2/7] Starting MySQL service..."

if ($serviceInfo.StartMode -ne "Auto") {

    Set-Service `
        -Name $DetectedServiceName `
        -StartupType Automatic

}

$svc = Get-Service -Name $DetectedServiceName

if ($svc.Status -ne "Running") {

    Start-Service -Name $DetectedServiceName

    $svc = Get-Service -Name $DetectedServiceName

    $svc.WaitForStatus(
        [System.ServiceProcess.ServiceControllerStatus]::Running,
        [TimeSpan]::FromSeconds(60)
    )

}

Write-Host "MySQL service is running."

# ============================================================
# 5. COLLECT DATABASE CREDENTIALS
# ============================================================

Write-Host ""
Write-Host "[3/7] Database authentication..."

$rootSec = Read-Host "Enter MySQL root@127.0.0.1 password" -AsSecureString

$appSec = Read-Host "Enter NEW password for marathon_app" -AsSecureString

$bstrRoot = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($rootSec)
$bstrApp = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($appSec)

$rootPass = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstrRoot)
$appPass = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstrApp)

[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstrRoot)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstrApp)

if ([string]::IsNullOrWhiteSpace($appPass)) {
    throw "Application database password cannot be blank."
}

# ============================================================
# 6. DETECT ACTUAL MYSQL SERVER VERSION
# ============================================================

Write-Host ""
Write-Host "[4/7] Checking MySQL server version..."

$versionArgs = @(
    "--protocol=TCP",
    "-h", "127.0.0.1",
    "-P", "3306",
    "-u", "root",
    "--batch",
    "--skip-column-names",
    "-e", "SELECT VERSION();"
)

$versionOutput = @()
$versionExitCode = 1

$env:MYSQL_PWD = $rootPass

try {

    for ($attempt = 1; $attempt -le 5; $attempt++) {

        $versionOutput = & $MysqlExe @versionArgs 2>&1
        $versionExitCode = $LASTEXITCODE

        if ($versionExitCode -eq 0) {
            break
        }

        if ($attempt -lt 5) {
            Start-Sleep -Seconds 2
        }

    }

}
finally {

    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue

}

$versionDetails = ($versionOutput | Out-String).Trim()

if ($versionExitCode -ne 0) {
    throw "Cannot connect to MySQL at 127.0.0.1:3306. Details: $versionDetails"
}

$serverVersion = (
    $versionDetails -split "`r?`n" |
    Select-Object -First 1
).Trim()

Write-Host "Detected server version: $serverVersion"

# Reject MariaDB and incompatible forks.

if ($serverVersion -match '(?i)mariadb') {
    throw "MariaDB detected. This installer requires Oracle MySQL."
}

# Parse semantic version.

$versionMatch = [regex]::Match(
    $serverVersion,
    '(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)'
)

if (-not $versionMatch.Success) {
    throw "Unable to identify MySQL server version: $serverVersion"
}

$majorVersion = [int]$versionMatch.Groups["major"].Value
$minorVersion = [int]$versionMatch.Groups["minor"].Value
$patchVersion = [int]$versionMatch.Groups["patch"].Value

# Supported compatibility targets.

$SupportedMajorVersions = @(8, 9)

if ($SupportedMajorVersions -notcontains $majorVersion) {

    throw @"
Unsupported MySQL version: $serverVersion

Currently accepted compatibility targets:
- Oracle MySQL 8.x
- Oracle MySQL 9.x

MySQL 5.x and unvalidated future major versions are not accepted.
"@

}

Write-Host ""
Write-Host "MySQL version validation successful."
Write-Host "Major  : $majorVersion"
Write-Host "Minor  : $minorVersion"
Write-Host "Patch  : $patchVersion"

# ============================================================
# 7. PROVISION DATABASE
# ============================================================

Write-Host ""
Write-Host "[5/7] Provisioning database..."

$escapedAppPass = $appPass.Replace("'", "''")

$sqlProv = @"
CREATE DATABASE IF NOT EXISTS ``citraland_marathon`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'marathon_app'@'127.0.0.1' IDENTIFIED BY '$escapedAppPass';
CREATE USER IF NOT EXISTS 'marathon_app'@'localhost' IDENTIFIED BY '$escapedAppPass';

ALTER USER 'marathon_app'@'127.0.0.1' IDENTIFIED BY '$escapedAppPass';
ALTER USER 'marathon_app'@'localhost' IDENTIFIED BY '$escapedAppPass';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES
ON ``citraland_marathon``.* TO 'marathon_app'@'127.0.0.1';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES
ON ``citraland_marathon``.* TO 'marathon_app'@'localhost';

FLUSH PRIVILEGES;
"@

$env:MYSQL_PWD = $rootPass

try {

    $sqlProv | & $MysqlExe `
        --protocol=TCP `
        -h 127.0.0.1 `
        -P 3306 `
        -u root

    if ($LASTEXITCODE -ne 0) {
        throw "MySQL provisioning failed (exitCode=$LASTEXITCODE)"
    }

}
finally {

    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
    $rootPass = $null

}

Write-Host "Database provisioning successful."

# ============================================================
# 8. CREATE APPLICATION DIRECTORIES
# ============================================================

Write-Host ""
Write-Host "[6/7] Preparing application directories..."

foreach ($d in @(
    $DataDir,
    $BackupDir,
    $LogDir,
    "$env:APPDATA\com.drawing.app"
)) {

    if (-not (Test-Path -LiteralPath $d)) {
        New-Item -ItemType Directory -Path $d -Force | Out-Null
    }

}

# ============================================================
# 9. RESTORE SERVER SECRET
# ============================================================

if ($SnapshotSecret -and (Test-Path -LiteralPath $SnapshotSecret)) {

    foreach ($secDest in @(
        (Join-Path $DataDir ".server_secret"),
        "$env:APPDATA\com.drawing.app\.server_secret"
    )) {

        if (-not (Test-Path -LiteralPath $secDest)) {
            Copy-Item -LiteralPath $SnapshotSecret -Destination $secDest -Force
        }

    }

}

# ============================================================
# 10. SQLITE MIGRATION
# ============================================================

Write-Host ""
Write-Host "Checking SQLite migration artifacts..."

$env:DB_HOST = "127.0.0.1"
$env:DB_PORT = "3306"
$env:DB_NAME = "citraland_marathon"
$env:DB_USER = "marathon_app"
$env:DB_PASSWORD = $appPass

try {

    if (
        (Test-Path -LiteralPath $SnapshotSqlite) -and
        (Test-Path -LiteralPath $MigratorExe)
    ) {

        Write-Host "SQLite snapshot detected."
        Write-Host "Starting production migration..."

        & $MigratorExe migrate `
            --snapshot $SnapshotSqlite `
            --apply-migrations `
            --verify `
            --report-out (Join-Path $LogDir "production_migration_report.json")

        if ($LASTEXITCODE -ne 0) {
            throw "SQLite migration failed (exitCode=$LASTEXITCODE)"
        }

        Write-Host "SQLite migration completed successfully."

    }
    elseif (Test-Path -LiteralPath $SnapshotSqlite) {

        throw "SQLite snapshot exists, but migration executable was not found: $MigratorExe"

    }
    else {

        Write-Host "No SQLite snapshot found. Skipping migration."

    }

}
finally {

    Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue

}

# ============================================================
# 11. GENERATE CENTRAL SERVER ENVIRONMENT
# ============================================================

Write-Host ""
Write-Host "[7/7] Generating application configuration..."

$envBody = @"
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=citraland_marathon
DB_USER=marathon_app
DB_PASSWORD=$appPass
DB_SSL_MODE=PREFERRED
DB_POOL_MIN=2
DB_POOL_MAX=16
DB_ACQUIRE_TIMEOUT_SECS=10
DB_WAIT_SECS=15
GBD_HOST=0.0.0.0
GBD_PORT=8787
GBD_DATA_DIR=$DataDir
GBD_BACKUP_DIR=$BackupDir
GBD_LOG_DIR=$LogDir
GBD_STATIC_DIR=$(Join-Path $ScriptRoot 'central_server\dist')
GBD_BACKUP_INTERVAL_SECS=600
"@

$envDestinations = @(
    (Join-Path $CentralServerDir ".env"),
    "C:\ProgramData\GrandBibDraw\.env",
    "$env:APPDATA\com.drawing.app\.env"
)

foreach ($envDest in $envDestinations) {

    $parentDir = Split-Path -Parent $envDest

    if (-not (Test-Path -LiteralPath $parentDir)) {
        New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
    }

    [System.IO.File]::WriteAllText($envDest, $envBody)

}

$appPass = $null
$escapedAppPass = $null

# ============================================================
# COMPLETED
# ============================================================

Write-Host ""
Write-Host "============================================"
Write-Host " MYSQL INITIAL SETUP COMPLETED SUCCESSFULLY"
Write-Host "============================================"
Write-Host ""
Write-Host "MySQL version : $serverVersion"
Write-Host "MySQL service : $DetectedServiceName"
Write-Host "MySQL client  : $MysqlExe"
Write-Host "Database      : citraland_marathon"
Write-Host "DB user       : marathon_app"
Write-Host "DB address    : 127.0.0.1:3306"
Write-Host ""
Write-Host "Environment files generated successfully."
Write-Host ""
Write-Host "Next: configure_firewall.ps1"
Write-Host "Then: central_server\central_server.exe"
Write-Host ""
