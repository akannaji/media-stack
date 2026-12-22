<#
.SYNOPSIS
    Syncs local media-stack code to the NAS and optionally rebuilds containers.

.DESCRIPTION
    Copies application/config files from this local repo to Z:\automation\media-stack
    WITHOUT touching .env, backup/, satisfactory/, or runtime data on the NAS.

.PARAMETER DryRun
    Preview what would be copied without modifying the NAS.

.PARAMETER Rebuild
    Rebuild and restart the specified Docker Compose services on the NAS after syncing.

.PARAMETER Services
    Services to rebuild when -Rebuild is set. Defaults to media-backend and media-frontend.

.EXAMPLE
    .\deploy.ps1 -DryRun
    .\deploy.ps1 -Rebuild
    .\deploy.ps1 -Rebuild -Services media-frontend
#>
param(
    [switch]$DryRun,
    [switch]$Rebuild,
    [string[]]$Services = @('media-backend', 'media-frontend')
)

$ErrorActionPreference = 'Stop'

$Source = $PSScriptRoot
$Target = 'Z:\automation\media-stack'
$NasPath = '/volume1/plex/automation/media-stack'

if (-not (Test-Path $Target)) {
    throw "NAS share path not found: $Target (is Z: mounted?)"
}

$excludeDirs = @(
    '.git',
    'node_modules',
    'dist',
    'build',
    'backup',
    'src.backup',
    'satisfactory',
    '.vscode',
    '.idea'
)

$excludeFiles = @(
    '.env',
    '.env.local',
    '*.db',
    '*.db-journal',
    '*.db-shm',
    '*.db-wal',
    '*.zip',
    '*.tar.gz',
    '*.bak',
    '*.log',
    '.gitignore',
    'deploy.ps1',
    'Thumbs.db',
    '.DS_Store',
    'desktop.ini'
)

$robocopyArgs = @(
    $Source,
    $Target,
    '/E',       # Copy subdirectories (never /MIR or /PURGE so NAS-only files are safe)
    '/R:2',
    '/W:2',
    '/NP',
    '/NJH',
    '/NJS',
    '/XD'
) + $excludeDirs + @('/XF') + $excludeFiles

if ($DryRun) {
    Write-Host "[deploy] DRY RUN — previewing changes to $Target" -ForegroundColor Yellow
    $robocopyArgs += '/L'
} else {
    Write-Host "[deploy] Syncing $Source -> $Target" -ForegroundColor Cyan
}

& robocopy @robocopyArgs
$rc = $LASTEXITCODE
if ($rc -ge 8) {
    throw "robocopy failed with exit code $rc"
}

Write-Host "[deploy] Sync complete (robocopy exit code $rc)." -ForegroundColor Green

if ($Rebuild) {
    $svcList = $Services -join ' '
    if ($DryRun) {
        Write-Host "[deploy] DRY RUN — would run on nas:" -ForegroundColor Yellow
        Write-Host "  cd $NasPath && sudo docker compose build $svcList && sudo docker compose up -d $svcList"
    } else {
        Write-Host "[deploy] Rebuilding on nas: $svcList" -ForegroundColor Cyan
        ssh -t nas "cd $NasPath && sudo docker compose build $svcList && sudo docker compose up -d $svcList"
        if ($LASTEXITCODE -ne 0) {
            throw "Remote docker compose rebuild failed with exit code $LASTEXITCODE"
        }
        Write-Host "[deploy] Rebuild complete." -ForegroundColor Green
    }
}
