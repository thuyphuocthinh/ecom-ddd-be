$ports = @(4000, 4001, 4002, 4003)
$dir = "E:\Career\Software_Engineer\Projects\Ecom\backend\ecom-api"

foreach ($port in $ports) {
    $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if ($conn) {
        Write-Host "Port ${port} is already running (PID: $($conn.OwningProcess))" -ForegroundColor Green
        continue
    }
    
    Write-Host "Starting instance on port ${port}..." -ForegroundColor Cyan
    Start-Process node -ArgumentList "test/load/run-instance.js $port" -WorkingDirectory $dir -WindowStyle Hidden
    Start-Sleep -Milliseconds 500
}
