<#
.SYNOPSIS
Builds BOTH:
  1) release-artifacts\ScraperCyberCommand_Portable.zip (self-contained windows-cluster + server\src engines + India 19k PIN DB)
  2) release-artifacts\ScraperCyberCommand_Setup.exe (standalone Windows 1-Click Installer)
  3) release-artifacts\SHA256SUMS.txt
#>
$ErrorActionPreference = "Stop"
$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoDir = Split-Path -Parent $AppDir
$DistDir = Join-Path $RepoDir "release-artifacts"
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

$ZipPath = Join-Path $DistDir "ScraperCyberCommand_Portable.zip"
$ExePath = Join-Path $DistDir "ScraperCyberCommand_Setup.exe"
if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }
if (Test-Path $ExePath) { Remove-Item $ExePath -Force }

$StageRoot = Join-Path $DistDir "_stage_pkg"
if (Test-Path $StageRoot) { Remove-Item $StageRoot -Recurse -Force }
$StageCluster = Join-Path $StageRoot "windows-cluster"
$StageServer = Join-Path $StageRoot "server"
New-Item -ItemType Directory -Force -Path $StageCluster | Out-Null
New-Item -ItemType Directory -Force -Path $StageServer | Out-Null

$CopyItems = @("*.py", "*.js", "*.bat", "*.ps1", "*.txt", "*.md", ".env.example")
foreach ($pat in $CopyItems) {
  Copy-Item (Join-Path $AppDir $pat) -Destination $StageCluster -ErrorAction SilentlyContinue
}
Copy-Item (Join-Path $AppDir "static") -Destination (Join-Path $StageCluster "static") -Recurse -Force
$PinFile = Join-Path $AppDir "data\india_pincodes_full.csv.gz"
if (Test-Path $PinFile) {
  $StageDataDir = Join-Path $StageCluster "data"
  New-Item -ItemType Directory -Force -Path $StageDataDir | Out-Null
  Copy-Item $PinFile -Destination $StageDataDir -Force
}

# Include server engines & atlas data so Setup.exe / Zip runs standalone on any blank Windows PC
$SrcServer = Join-Path $RepoDir "server"
if (Test-Path (Join-Path $SrcServer "src")) {
  Copy-Item (Join-Path $SrcServer "src") -Destination (Join-Path $StageServer "src") -Recurse -Force
  if (Test-Path (Join-Path $SrcServer "data")) {
    Copy-Item (Join-Path $SrcServer "data") -Destination (Join-Path $StageServer "data") -Recurse -Force
  }
  if (Test-Path (Join-Path $SrcServer "package.json")) {
    Copy-Item (Join-Path $SrcServer "package.json") -Destination $StageServer -Force
  }
}

Compress-Archive -Path "$StageRoot\*" -DestinationPath $ZipPath -Force
Remove-Item $StageRoot -Recurse -Force
Write-Host "Built portable Windows app bundle: $ZipPath ($([math]::Round((Get-Item $ZipPath).Length/1MB,2)) MB)" -ForegroundColor Green

# Build standalone Windows Setup.exe via built-in .NET csc.exe (zero GUI hangs, embeds Portable.zip cleanly)
$Csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (Test-Path $Csc) {
  $CsDir = Join-Path $DistDir "_sfx_tmp"
  if (Test-Path $CsDir) { Remove-Item $CsDir -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $CsDir | Out-Null

  $ProgCs = Join-Path $CsDir "SetupLauncher.cs"
  @'
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;

class SetupLauncher {
    static int Main(string[] args) {
        Console.Title = "J.A.R.V.I.S. Scraper Cyber Command Setup";
        string stage = Path.Combine(Path.GetTempPath(), "ScraperCyberCommand_Setup");
        try {
            if (Directory.Exists(stage)) Directory.Delete(stage, true);
            Directory.CreateDirectory(stage);
            string zipOut = Path.Combine(stage, "bundle.zip");
            using (Stream res = Assembly.GetExecutingAssembly().GetManifestResourceStream("bundle.zip"))
            using (FileStream fs = File.Create(zipOut)) {
                res.CopyTo(fs);
            }
            string unpacked = Path.Combine(stage, "unpacked");
            Console.WriteLine("[SETUP] Extracting J.A.R.V.I.S. Scraper Cyber Command...");
            ZipFile.ExtractToDirectory(zipOut, unpacked);
            string installer = Path.Combine(unpacked, "windows-cluster", "Install_Windows_App.ps1");
            string fwdArgs = args.Length > 0 ? string.Join(" ", args) : "-RegisterBootTask -LaunchApp";
            var psi = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -File \"" + installer + "\" " + fwdArgs);
            psi.UseShellExecute = false;
            psi.WorkingDirectory = Path.Combine(unpacked, "windows-cluster");
            var proc = Process.Start(psi);
            proc.WaitForExit();
            return proc.ExitCode;
        } catch (Exception ex) {
            Console.Error.WriteLine("[SETUP ERROR] " + ex.Message);
            return 1;
        }
    }
}
'@ | Set-Content -Path $ProgCs -Encoding UTF8

  $ManifestPath = Join-Path $CsDir "Setup.manifest"
  @'
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="2.1.0.0" processorArchitecture="*" name="Torislove.ScraperCyberCommand.Setup" type="win32"/>
  <description>J.A.R.V.I.S. Scraper Cyber Command All-Permissions Installer</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="requireAdministrator" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
</assembly>
'@ | Set-Content -Path $ManifestPath -Encoding UTF8

  $ZipRes = Join-Path $CsDir "bundle.zip"
  Copy-Item $ZipPath -Destination $ZipRes -Force
  $SysComp = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\System.IO.Compression.FileSystem.dll"
  & $Csc /nologo /target:exe /optimize+ /win32manifest:"$ManifestPath" /reference:"$SysComp" /resource:"$ZipRes,bundle.zip" /out:"$ExePath" "$ProgCs"
  Remove-Item $CsDir -Recurse -Force -ErrorAction SilentlyContinue
  if (Test-Path $ExePath) {
    Write-Host "Built standalone Windows Installer EXE: $ExePath ($([math]::Round((Get-Item $ExePath).Length/1MB,2)) MB)" -ForegroundColor Green
  }
}

$SumsFile = Join-Path $DistDir "SHA256SUMS.txt"
$HashLines = @()
foreach ($art in @($ZipPath, $ExePath)) {
  if (Test-Path $art) {
    $h = (Get-FileHash -Path $art -Algorithm SHA256).Hash.ToLowerInvariant()
    $HashLines += ("{0}  {1}" -f $h, (Split-Path -Leaf $art))
  }
}
$HashLines | Set-Content -Path $SumsFile -Encoding ASCII
Write-Host "Wrote SHA256 checksums: $SumsFile" -ForegroundColor Cyan
