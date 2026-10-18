param (
    [ValidateSet("smoke", "stress")]
    [string]$Type = "smoke"
)

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# Enable k6 Native Web Dashboard
$env:K6_WEB_DASHBOARD = "true"
$env:K6_WEB_DASHBOARD_PORT = "5665"
$env:K6_WEB_DASHBOARD_OPEN = "true"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  E-Commerce Backend Load Testing Suite (k6)              " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "Target API Gateway : http://localhost/api/v1 (via Nginx)" -ForegroundColor Yellow
Write-Host "Web Dashboard Port : http://localhost:5665" -ForegroundColor Yellow
Write-Host "Test Type Selected : $Type" -ForegroundColor Green
Write-Host "==========================================================`n"

if ($Type -eq "smoke") {
    $targetScript = Join-Path $scriptDir "quick-smoke-test.js"
    Write-Host "Running Quick Smoke Test (20s, 10 VUs)..." -ForegroundColor Green
    k6 run $targetScript
} else {
    $targetScript = Join-Path $scriptDir "breakpoint-stress-test.js"
    Write-Host "Running Breakpoint Saturation Stress Test (Stepped Ramp-up to 2,000+ RPS)..." -ForegroundColor Green
    k6 run $targetScript
}
