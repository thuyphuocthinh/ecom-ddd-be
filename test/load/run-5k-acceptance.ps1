$reportsDir = "E:\Career\Software_Engineer\Projects\Ecom\backend\ecom-api\test\load\reports"
if (-not (Test-Path $reportsDir)) { New-Item -ItemType Directory -Path $reportsDir | Out-Null }
$reportLog = Join-Path $reportsDir "run-3-5k-acceptance.log"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " RUN 3 FINAL ACCEPTANCE TEST: 5,000 CCU CONCURRENT LOAD   " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

Write-Host "`n--- PRE-TEST SNAPSHOT ---" -ForegroundColor Yellow
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}"
docker exec ecom_postgres psql -U root -d ecom_db -c "SELECT count(*) AS total_connections, state FROM pg_stat_activity GROUP BY state;" 2>$null
docker exec -e PGPASSWORD=rootpassword ecom_pgbouncer psql -h 127.0.0.1 -p 6432 -U root -d pgbouncer -c "SHOW POOLS;" 2>$null

Write-Host "`n--- EXECUTING 5,000 CCU TEST ---" -ForegroundColor Green
& k6 run E:\Career\Software_Engineer\Projects\Ecom\backend\ecom-api\test\load\ccu-test.js | Tee-Object -FilePath $reportLog

Write-Host "`n--- POST-TEST SNAPSHOT ---" -ForegroundColor Yellow
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}"
docker exec ecom_postgres psql -U root -d ecom_db -c "SELECT count(*) AS total_connections, state FROM pg_stat_activity GROUP BY state;" 2>$null
docker exec -e PGPASSWORD=rootpassword ecom_pgbouncer psql -h 127.0.0.1 -p 6432 -U root -d pgbouncer -c "SHOW POOLS;" 2>$null
docker exec -e PGPASSWORD=rootpassword ecom_pgbouncer psql -h 127.0.0.1 -p 6432 -U root -d pgbouncer -c "SHOW STATS;" 2>$null
docker exec ecom_redis redis-cli INFO stats | Select-String "instantaneous_ops_per_sec|total_connections_received"
docker exec ecom_redis redis-cli INFO memory | Select-String "used_memory_human|used_memory_peak_human"
