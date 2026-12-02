
<#
.SYNOPSIS
  Fresh Installation for BCA x CitraLand Marathon 2026.

  - Auto-detect Oracle MySQL installation and Windows service.
  - Supports MySQL 8.x and 9.x.
  - Creates citraland_marathon database.
  - Creates least-privilege marathon_app user.
  - Creates application directories.
  - Generates central_server\.env.
  - No SQLite migration or snapshot dependency.
#>

[CmdletBinding()]
param(
    [string]$MysqlExe,
    [string]$MysqlServiceName,

    [string]$DataDir = "C:\ProgramData\GrandBibDraw\data",
    [string]$BackupDir = "C:\ProgramData\GrandBibDraw\backups",
    [string]$LogDir = "C:\ProgramData\GrandBibDraw\logs"
)

$ErrorActionPreference = "Stop"

# ============================================================
# 1. RESOLVE PACKAGE DIRECTORIES
# ============================================================

$ScriptRoot = $PSScriptRoot

if ([string]::IsNullOrWhiteSpace($ScriptRoot)) {
    $ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
}

if ([string]::IsNullOrWhiteSpace($ScriptRoot)) {
    throw "Unable to determine install_mysql.ps1 directory."
}

$ScriptRoot = (Resolve-Path -LiteralPath $ScriptRoot).Path

$CentralServerDir = Join-Path $ScriptRoot "central_server"

if (-not (Test-Path -LiteralPath $CentralServerDir -PathType Container)) {
    throw "Central server directory not found: $CentralServerDir"
}

$ProgramDataRoot = Join-Path $env:ProgramData "GrandBibDraw"

if ([string]::IsNullOrWhiteSpace($env:APPDATA)) {
    $AppDataRoot = Join-Path $env:USERPROFILE "AppData\Roaming"
}
else {
    $AppDataRoot = $env:APPDATA
}

$UserAppDir = Join-Path $AppDataRoot "com.drawing.app"

Write-Host ""
Write-Host "============================================"
Write-Host " BCA x CITRALAND MYSQL FRESH INSTALLATION"
Write-Host "============================================"
Write-Host ""
Write-Host "Package directory: $ScriptRoot"
Write-Host "Central server   : $CentralServerDir"
Write-Host ""

# ============================================================
# 2. DETECT MYSQL WINDOWS SERVICE
# ============================================================

Write-Host "[1/7] Detecting MySQL installation..."

$allServices = @(Get-CimInstance -ClassName Win32_Service)

$mysqlServices = @(
    $allServices | Where-Object {
        $_.PathName -match '(?i)mysqld\.exe' -and
        "$($_.Name) $($_.DisplayName) $($_.PathName)" -notmatch '(?i)mariadb|percona'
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
        throw "No Oracle MySQL Windows service detected. Install MySQL Server first."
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
            Write-Host ("{0}. {1} [{2}]" -f `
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
# 3. DETECT MYSQL EXECUTABLE
# ============================================================

Write-Host ""
Write-Host "Detecting MySQL executable..."

$exeMatch = [regex]::Match(
    $serviceInfo.PathName,
    '^\s*"(?<exe>[^"]*mysqld\.exe)"',
    [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
)

if (-not $exeMatch.Success) {

    $exeMatch = [regex]::Match(
        $serviceInfo.PathName,
        '^\s*(?<exe>[^\s"]*mysqld\.exe)',
        [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
    )

}

if (-not $exeMatch.Success) {
    throw "Unable to extract mysqld.exe from Windows service configuration."
}

$mysqldExe = [Environment]::ExpandEnvironmentVariables(
    $exeMatch.Groups["exe"].Value
)

if (-not (Test-Path -LiteralPath $mysqldExe -PathType Leaf)) {
    throw "Detected mysqld.exe does not exist: $mysqldExe"
}

$mysqlBinDir = Split-Path -Parent $mysqldExe

if ([string]::IsNullOrWhiteSpace($MysqlExe)) {

    $candidate = Join-Path $mysqlBinDir "mysql.exe"

    if (Test-Path -LiteralPath $candidate -PathType Leaf) {
        $MysqlExe = $candidate
    }

}

# Search Windows PATH if necessary.

if ([string]::IsNullOrWhiteSpace($MysqlExe)) {

    $mysqlCommand = Get-Command "mysql.exe" `
        -CommandType Application `
        -ErrorAction SilentlyContinue |
        Select-Object -First 1

    if ($mysqlCommand) {
        $MysqlExe = $mysqlCommand.Source
    }

}

# Search common installation directories.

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

Write-Host "MySQL Server: $mysqldExe"
Write-Host "MySQL Client: $MysqlExe"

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

try {

    $rootPass = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstrRoot)
    $appPass = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstrApp)

}
finally {

    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstrRoot)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstrApp)

}

if ([string]::IsNullOrWhiteSpace($appPass)) {
    throw "Application database password cannot be blank."
}

if ($appPass -match '[\x00-\x1F\x7F]') {
    throw "Application password must not contain control characters or newlines."
}

# ============================================================
# 6. DETECT AND VALIDATE MYSQL VERSION
# ============================================================

Write-Host ""
Write-Host "[4/7] Validating MySQL server version..."

$versionArgs = @(
    "--protocol=TCP",
    "--host=127.0.0.1",
    "--port=3307",
    "--user=root",
    "--batch",
    "--skip-column-names",
    "--execute=SELECT VERSION();"
)

$env:MYSQL_PWD = $rootPass

try {

    $versionOutput = & $MysqlExe @versionArgs 2>&1
    $versionExitCode = $LASTEXITCODE

}
finally {

    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue

}

if ($versionExitCode -ne 0) {

    $details = ($versionOutput | Out-String).Trim()

    throw "Unable to connect to MySQL at 127.0.0.1:3306. Details: $details"

}

$serverVersion = (
    $versionOutput |
    Where-Object { "$_" -match '^\s*\d+\.\d+\.\d+' } |
    Select-Object -First 1
).ToString().Trim()

if ([string]::IsNullOrWhiteSpace($serverVersion)) {
    throw "Unable to identify MySQL server version."
}

if ($serverVersion -match '(?i)mariadb|percona') {
    throw "This installer requires Oracle MySQL, not MariaDB or Percona."
}

$versionMatch = [regex]::Match(
    $serverVersion,
    '(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)'
)

if (-not $versionMatch.Success) {
    throw "Invalid MySQL version: $serverVersion"
}

$majorVersion = [int]$versionMatch.Groups["major"].Value

if (@(8, 9) -notcontains $majorVersion) {

    throw @"
Unsupported MySQL version: $serverVersion

Currently accepted versions:
- Oracle MySQL 8.x
- Oracle MySQL 9.x

MySQL 5.x and unvalidated future major versions are not accepted.
"@

}

Write-Host "MySQL version: $serverVersion"
Write-Host "Version validation successful."

# ============================================================
# 7. PROVISION DATABASE AND APPLICATION USER
# ============================================================

Write-Host ""
Write-Host "[5/7] Provisioning database..."

$escapedAppPass = $appPass.Replace('\', '\\').Replace("'", "''")

$sqlProv = @"
CREATE DATABASE IF NOT EXISTS citraland_marathon
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'marathon_app'@'127.0.0.1'
IDENTIFIED BY '$escapedAppPass';

CREATE USER IF NOT EXISTS 'marathon_app'@'localhost'
IDENTIFIED BY '$escapedAppPass';

ALTER USER 'marathon_app'@'127.0.0.1'
IDENTIFIED BY '$escapedAppPass';

ALTER USER 'marathon_app'@'localhost'
IDENTIFIED BY '$escapedAppPass';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES
ON citraland_marathon.* TO 'marathon_app'@'127.0.0.1';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES
ON citraland_marathon.* TO 'marathon_app'@'localhost';

FLUSH PRIVILEGES;
"@

$env:MYSQL_PWD = $rootPass

try {

    $sqlProv | & $MysqlExe `
        --protocol=TCP `
        --host=127.0.0.1 `
        --port=3307 `
        --user=root

    if ($LASTEXITCODE -ne 0) {
        throw "MySQL database provisioning failed."
    }

}
finally {

    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
    $rootPass = $null

}

Write-Host "Database provisioning completed."

# ============================================================
# 8. VERIFY APPLICATION DATABASE CONNECTION
# ============================================================

Write-Host ""
Write-Host "Verifying marathon_app database connection..."

$env:MYSQL_PWD = $appPass

try {

    $testOutput = & $MysqlExe `
        --protocol=TCP `
        --host=127.0.0.1 `
        --port=3307 `
        --user=marathon_app `
        --database=citraland_marathon `
        --batch `
        --skip-column-names `
        --execute="SELECT 1;" 2>&1

    $testExitCode = $LASTEXITCODE

    if ($testExitCode -ne 0) {
        throw "Application database connection test failed: $($testOutput -join ' ')"
    }

}
finally {

    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue

}

Write-Host "Application database connection successful."

# ============================================================
# 9. CREATE APPLICATION DIRECTORIES
# ============================================================

Write-Host ""
Write-Host "[6/7] Preparing application directories..."

$requiredDirectories = @(
    $DataDir,
    $BackupDir,
    $LogDir,
    $ProgramDataRoot,
    $UserAppDir
)

foreach ($directory in $requiredDirectories) {

    if (-not (Test-Path -LiteralPath $directory -PathType Container)) {

        New-Item `
            -ItemType Directory `
            -Path $directory `
            -Force |
            Out-Null

    }

}

Write-Host "Application directories created."

# ============================================================
# 10. GENERATE CENTRAL SERVER ENVIRONMENT
# ============================================================

Write-Host ""
Write-Host "[7/7] Generating application configuration..."

$staticDir = Join-Path $CentralServerDir "dist"

$envBody = @"
DB_HOST=127.0.0.1
DB_PORT=3307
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
GBD_STATIC_DIR=$staticDir
GBD_BACKUP_INTERVAL_SECS=600
"@

$envDestinations = @(
    (Join-Path $CentralServerDir ".env"),
    (Join-Path $ProgramDataRoot ".env"),
    (Join-Path $UserAppDir ".env")
)

foreach ($envDest in $envDestinations) {

    $parentDir = Split-Path -Parent $envDest

    if (-not (Test-Path -LiteralPath $parentDir)) {

        New-Item `
            -ItemType Directory `
            -Path $parentDir `
            -Force |
            Out-Null

    }

    [System.IO.File]::WriteAllText($envDest, $envBody)

    Write-Host "Generated: $envDest"

}

# ============================================================
# 11. CLEAN UP CREDENTIAL VARIABLES
# ============================================================

Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue

$rootPass = $null
$appPass = $null
$escapedAppPass = $null
$envBody = $null

# ============================================================
# COMPLETED
# ============================================================

Write-Host ""
Write-Host "============================================"
Write-Host " MYSQL FRESH INSTALLATION COMPLETED"
Write-Host "============================================"
Write-Host ""
Write-Host "MySQL version : $serverVersion"
Write-Host "MySQL service : $DetectedServiceName"
Write-Host "Database      : citraland_marathon"
Write-Host "DB user       : marathon_app"
Write-Host "DB address    : 127.0.0.1:3306"
Write-Host ""
Write-Host "SQLite migration: DISABLED"
Write-Host "Migration tool  : NOT REQUIRED"
Write-Host ""
Write-Host "Environment files generated successfully."
Write-Host ""
Write-Host "Next step: configure_firewall.ps1"
Write-Host "Then start: central_server\central_server.exe"
Write-Host ""
