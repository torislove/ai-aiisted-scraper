<#
.SYNOPSIS
Builds a clean portable Windows distribution archive (dist\ScraperCyberCommand_Portable.zip)
containing all cluster scripts, 1-click installer, desktop launcher, and J.A.R.V.I.S. UI.
#>
$ErrorActionPreference = "Stop"
$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$DistDir = Join-Path $AppDir "dist"
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null
$ZipPath = Join-Path $DistDir "ScraperCyberCommand_Portable.zip"
if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }

$StageDir = Join-Path $DistDir "ScraperCyberCommand"
if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

$CopyItems = @(
  "*.py", "*.js", "*.bat", "*.ps1", "*.txt", "*.md", ".env.example"
)
foreach ($pat in $CopyItems) {
  Copy-Item (Join-Path $AppDir $pat) -Destination $StageDir -ErrorAction SilentlyContinue
}
Copy-Item (Join-Path $AppDir "static") -Destination (Join-Path $StageDir "static") -Recurse -Force
$PinFile = Join-Path $AppDir "data\india_pincodes_full.csv.gz"
if (Test-Path $PinFile) {
  $StageDataDir = Join-Path $StageDir "data"
  New-Item -ItemType Directory -Force -Path $StageDataDir | Out-Null
  Copy-Item $PinFile -Destination $StageDataDir -Force
}

Compress-Archive -Path $StageDir -DestinationPath $ZipPath -Force
Remove-Item $StageDir -Recurse -Force
Write-Host "Built portable Windows app bundle: $ZipPath" -ForegroundColor Green
