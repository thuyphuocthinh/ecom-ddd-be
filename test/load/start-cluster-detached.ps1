$ports = @(4000, 4001, 4002, 4003)
$dir = "E:\Career\Software_Engineer\Projects\Ecom\backend\ecom-api"

foreach ($port in $ports) {
    $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if ($conn) {
        Write-Host "Port ${port} is already running (PID: $($conn.OwningProcess))" -ForegroundColor Green
        continue
    }
    
    Write-Host "Starting instance on port ${port}..." -ForegroundColor Cyan
    Start-Process cmd -ArgumentList "/c set PORT=$port && node dist/main.js" -WorkingDirectory $dir -WindowStyle Hidden
}
