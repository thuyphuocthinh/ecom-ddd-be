# ==============================================================================
# Real-Time Telemetry Monitor for Load Testing
# Continuously inspects Docker container resources, PostgreSQL pools, and Redis ops
# ==============================================================================

Write-Host "Starting Real-Time Telemetry Monitor (Press Ctrl+C to stop)..." -ForegroundColor Cyan
Start-Sleep -Seconds 1

while ($true) {
    Clear-Host
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    Write-Host "[$timestamp] === DOCKER CONTAINER RESOURCE CONSUMPTION ===" -ForegroundColor Cyan
    docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}"
    
    Write-Host "`n=== POSTGRESQL ACTIVE CONNECTION POOL ===" -ForegroundColor Yellow
    docker exec ecom_postgres psql -U root -d ecom_db -c "SELECT count(*) AS total_connections, state FROM pg_stat_activity GROUP BY state;" 2>$null

    Write-Host "`n=== PGBOUNCER CONNECTION POOL STATS ===" -ForegroundColor DarkYellow
    docker exec -e PGPASSWORD=rootpassword ecom_pgbouncer psql -h 127.0.0.1 -p 6432 -U root -d pgbouncer -c "SHOW POOLS;" 2>$null

    Write-Host "`n=== REDIS INSTANTANEOUS STATS ===" -ForegroundColor Green
    $redisStats = docker exec ecom_redis redis-cli INFO stats 2>$null
    $redisStats | Select-String "instantaneous_ops_per_sec|total_connections_received"
    
    $redisMem = docker exec ecom_redis redis-cli INFO memory 2>$null
    $redisMem | Select-String "used_memory_human|used_memory_peak_human"

    Write-Host "`n=== BACKEND INSTANCES (4000, 4001, 4002, 4003) ===" -ForegroundColor Cyan
    Get-NetTCPConnection -LocalPort 4000, 4001, 4002, 4003 -State Listen -ErrorAction SilentlyContinue | Select-Object LocalPort, State, OwningProcess | Format-Table -AutoSize

    Write-Host "`n=== NGINX REVERSE PROXY LOGS (LAST 5 REQUESTS) ===" -ForegroundColor Magenta
    docker logs --tail 5 ecom_nginx 2>$null

    Start-Sleep -Seconds 2
}
