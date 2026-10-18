param (
    [ValidateSet("start", "stop", "status", "restart")]
    [string]$Action = "status"
)

$ports = @(4000, 4001, 4002, 4003)
$baseDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$logDir = Join-Path $baseDir "logs"

if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Path $logDir | Out-Null
}

function Stop-Instances {
    Write-Host "Stopping any running instances on ports $($ports -join ', ')..." -ForegroundColor Yellow
    foreach ($port in $ports) {
        $conns = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
        if ($conns) {
            foreach ($conn in $conns) {
                $pidToKill = $conn.OwningProcess
                if ($pidToKill -and $pidToKill -ne 0) {
                    Write-Host "Killing process $pidToKill on port $port..." -ForegroundColor Red
                    Stop-Process -Id $pidToKill -Force -ErrorAction SilentlyContinue
                }
            }
        }
    }
    Start-Sleep -Seconds 1
}

function Start-Instances {
    Stop-Instances
    Write-Host "Starting 4 backend instances (ports $($ports -join ', '))..." -ForegroundColor Cyan
    
    foreach ($port in $ports) {
        $outLog = Join-Path $logDir "instance-$port.log"
        $errLog = Join-Path $logDir "instance-$port.err.log"
        
        Write-Host "Starting instance on port $port -> $outLog" -ForegroundColor Green
        
        $startInfo = New-Object System.Diagnostics.ProcessStartInfo
        $startInfo.FileName = "node"
        $startInfo.Arguments = "dist/main.js"
        $startInfo.WorkingDirectory = $baseDir
        $startInfo.UseShellExecute = $false
        $startInfo.RedirectStandardOutput = $true
        $startInfo.RedirectStandardError = $true
        $startInfo.EnvironmentVariables["PORT"] = "$port"
        
        $proc = [System.Diagnostics.Process]::Start($startInfo)
        
        # Async stream logging
        Register-ObjectEvent -InputObject $proc -EventName OutputDataReceived -Action {
            if ($EventArgs.Data) { Add-Content -Path $using:outLog -Value $EventArgs.Data }
        } | Out-Null
        Register-ObjectEvent -InputObject $proc -EventName ErrorDataReceived -Action {
            if ($EventArgs.Data) { Add-Content -Path $using:errLog -Value $EventArgs.Data }
        } | Out-Null
        
        $proc.BeginOutputReadLine()
        $proc.BeginErrorReadLine()
    }
    
    Write-Host "`nWaiting for instances to initialize..." -ForegroundColor Yellow
    Start-Sleep -Seconds 4
    Get-Instances-Status
}

function Get-Instances-Status {
    Write-Host "`n=== CLUSTER INSTANCES STATUS ===" -ForegroundColor Cyan
    foreach ($port in $ports) {
        $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
        if ($conn) {
            Write-Host "Port $port : LISTENING (PID: $($conn.OwningProcess))" -ForegroundColor Green
        } else {
            Write-Host "Port $port : NOT RUNNING" -ForegroundColor Red
        }
    }
}

switch ($Action) {
    "start" { Start-Instances }
    "stop" { Stop-Instances; Get-Instances-Status }
    "status" { Get-Instances-Status }
    "restart" { Start-Instances }
}
