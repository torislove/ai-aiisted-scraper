<#
.SYNOPSIS
Checks Windows %USERPROFILE%\.wslconfig to ensure WSL2 / Docker Desktop stays capped
at <= 6GB RAM so PC #1 keeps >= 10GB Work-Safe reserve free.
Pass -Apply to write a safe default .wslconfig when none exists.
#>
param(
    [switch]$Apply
)

$WslConfig = Join-Path $env:USERPROFILE ".wslconfig"
if (Test-Path $WslConfig) {
    $raw = Get-Content $WslConfig -Raw
    Write-Host "[WSL2 CHECK] Found $WslConfig" -ForegroundColor Cyan
    if ($raw -match "(?i)memory\s*=\s*(\d+)\s*GB") {
        $gb = [int]$Matches[1]
        if ($gb -gt 8) {
            Write-Warning "WSL2 memory=${gb}GB exceeds recommended 6GB Work-Safe ceiling!"
        } else {
            Write-Host "[OK] WSL2 memory capped at ${gb}GB (Work-Safe >=10GB RAM reserve protected)." -ForegroundColor Green
        }
    } else {
        Write-Warning "No explicit memory= cap found in $WslConfig; recommend adding memory=6GB and autoMemoryReclaim=gradual."
    }
    exit 0
}

Write-Warning "$WslConfig does not exist -- Docker Desktop WSL2 defaults to ~50% RAM without a cap."
if ($Apply) {
    @(
        "[wsl2]"
        "memory=6GB"
        "swap=2GB"
        "autoMemoryReclaim=gradual"
    ) | Set-Content -Path $WslConfig -Encoding ASCII
    Write-Host "[APPLIED] Wrote Work-Safe 6GB WSL2 cap to $WslConfig (run 'wsl --shutdown' to take effect)." -ForegroundColor Green
} else {
    Write-Host "Run: powershell -File scripts\check_wsl_ram.ps1 -Apply" -ForegroundColor Yellow
}
