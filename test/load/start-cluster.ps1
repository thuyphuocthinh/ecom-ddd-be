$ports = @(4000, 4001, 4002, 4003)
$workDir = "E:\Career\Software_Engineer\Projects\Ecom\backend\ecom-api"

foreach ($port in $ports) {
    # Check if already running
    $conn = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
    if ($conn) {
        $conn.OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
    }
    
    Write-Host "Starting instance on port $port..." -ForegroundColor Cyan
    Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/c set PORT=$port && node dist/main.js" `
        -WorkingDirectory $workDir `
        -WindowStyle Hidden
}

Write-Host "Waiting 5 seconds for NestJS to initialize..."
Start-Sleep -Seconds 5

foreach ($port in $ports) {
    $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if ($conn) {
        Write-Host "Port $port : LISTENING (PID: $($conn.OwningProcess))" -ForegroundColor Green
    } else {
        Write-Host "Port $port : NOT LISTENING" -ForegroundColor Red
    }
}
