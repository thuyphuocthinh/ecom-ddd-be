# Writes one line every few seconds with how busy each layer is, so that the report can say WHICH layer broke first.
# Run it in a second window before the test and stop it (Ctrl+C) after:
#
#   powershell -File load-test/ccu/sample-resources.ps1 -Out load-test/ccu/results/resources.csv
#
# Columns: containers (CPU %), each backend (CPU % of ONE core, so 100 = a full core), PgBouncer clients that wait,
# Postgres connections and transactions per second (about the queries per second: one query outside a transaction is
# one transaction), Redis commands per second and hit rate, messages waiting in RabbitMQ (and parked on purpose), events
# waiting in the outbox. One line takes 10 to 15 seconds: every docker call costs a second or two.
param(
  [string]$Out = "test/load-test/ccu/results/resources.csv",
  [int[]]$ApiPorts = @(4000, 4001, 4002, 4003),
  [string]$Database = "ecom_load",
  [string]$Postgres = "ecom_postgres",
  [string]$PgBouncer = "ecom_pgbouncer_load",
  [int]$PgBouncerPort = 6434,
  [string]$PgBouncerPassword = "rootpassword",
  [string]$Redis = "ecom_redis",
  [string]$RedisDb = "2",
  [string]$RabbitMq = "ecom_rabbitmq",
  [string]$Vhost = "load",
  [string[]]$Containers = @("ecom_nginx", "ecom_pgbouncer_load", "ecom_postgres", "ecom_redis", "ecom_rabbitmq"),
  [int]$EverySeconds = 5
)

if ($Database -eq "ecom_db") { throw "Refusing to sample ecom_db: use the copy of the database the test runs on" }
New-Item -ItemType Directory -Force (Split-Path -Parent $Out) | Out-Null

$header = @("time") + ($Containers | ForEach-Object { "cpu_$_" }) + ($ApiPorts | ForEach-Object { "node_$_" }) +
  @("pgbouncer_clients_waiting", "pgbouncer_clients_active", "pg_connections", "pg_transactions_per_s", "redis_ops_per_s", "redis_hit_rate_pct", "rabbitmq_waiting", "rabbitmq_delayed", "outbox_waiting")
($header -join ",") | Out-File $Out -Encoding ascii

$cpuBefore = @{}
$last = $null
Write-Host "Sampling every $EverySeconds s into $Out (Ctrl+C to stop)"
while ($true) {
  $now = Get-Date
  $row = @($now.ToString("HH:mm:ss"))

  $stats = @{}
  docker stats --no-stream --format "{{.Name}},{{.CPUPerc}}" | ForEach-Object { $p = $_.Split(","); $stats[$p[0]] = $p[1].TrimEnd("%") }
  foreach ($name in $Containers) { $row += $stats[$name] }

  # a backend's CPU is the change of its processor time since the last sample, as a share of one core
  foreach ($port in $ApiPorts) {
    $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    $value = ""
    if ($listener) {
      $proc = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
      if ($proc) {
        $key = "$port"
        if ($cpuBefore.ContainsKey($key) -and $cpuBefore[$key].pid -eq $proc.Id) {
          $seconds = ($now - $cpuBefore[$key].at).TotalSeconds
          $value = [math]::Round(($proc.CPU - $cpuBefore[$key].cpu) / $seconds * 100, 0)
        }
        $cpuBefore[$key] = @{ pid = $proc.Id; cpu = $proc.CPU; at = $now }
      }
    }
    $row += $value
  }

  # PgBouncer: SHOW POOLS has a header line, so the columns are found by name
  $pools = docker exec -e PGPASSWORD=$PgBouncerPassword $PgBouncer psql -h 127.0.0.1 -p $PgBouncerPort -U root -d pgbouncer -A -F "," -c "SHOW POOLS" 2>$null
  $waiting = ""; $active = ""
  if ($pools) {
    $names = $pools[0].Split(",")
    $mine = $pools | Where-Object { $_ -like "$Database,*" } | Select-Object -First 1
    if ($mine) { $cells = $mine.Split(","); $waiting = $cells[[array]::IndexOf($names, "cl_waiting")]; $active = $cells[[array]::IndexOf($names, "cl_active")] }
  }
  $row += $waiting; $row += $active

  # Postgres: connections now and the change of the transaction counter since the last sample
  $pg = docker exec $Postgres psql -U root -d postgres -tA -F "," -c "SELECT (SELECT count(*) FROM pg_stat_activity WHERE datname = '$Database'), (SELECT xact_commit + xact_rollback FROM pg_stat_database WHERE datname = '$Database')" 2>$null
  $connections = ""; $tps = ""
  if ($pg) {
    $cells = $pg.Split(",")
    $connections = $cells[0]
    if ($last) { $tps = [math]::Round(([double]$cells[1] - $last.xacts) / ($now - $last.at).TotalSeconds, 0) }
  }
  $row += $connections; $row += $tps

  # Redis: commands per second right now, and the hit rate over the sampling interval
  $info = docker exec $Redis redis-cli INFO stats 2>$null
  $ops = ""; $hitRate = ""
  if ($info) {
    $text = $info -join "`n"
    if ($text -match "instantaneous_ops_per_sec:(\d+)") { $ops = $Matches[1] }
    $hits = if ($text -match "keyspace_hits:(\d+)") { [double]$Matches[1] } else { 0 }
    $misses = if ($text -match "keyspace_misses:(\d+)") { [double]$Matches[1] } else { 0 }
    if ($last -and (($hits - $last.hits) + ($misses - $last.misses)) -gt 0) { $hitRate = [math]::Round(($hits - $last.hits) / (($hits - $last.hits) + ($misses - $last.misses)) * 100, 1) }
  }
  $row += $ops; $row += $hitRate

  # RabbitMQ: messages waiting for a worker (a backlog) apart from messages parked on purpose in the delay and retry
  # queues (the 15-minute hold of every order lands there, so that number simply grows with the orders)
  $queues = docker exec $RabbitMq rabbitmqctl list_queues -p $Vhost name messages -q 2>$null
  $waitingNow = 0; $parked = 0
  foreach ($line in $queues) {
    $cells = ($line -split '\s+') | Where-Object { $_ }
    if ($cells.Count -lt 2 -or $cells[1] -notmatch '^\d+$') { continue } # the header line has "messages" in the number's place
    if ($cells[0] -match '\.(delay|retry)\.') { $parked += [int]$cells[1] } else { $waitingNow += [int]$cells[1] }
  }
  $row += $waitingNow; $row += $parked
  # the SQL goes in through stdin: Windows PowerShell removes the double quotes of an argument given to a program
  $outbox = 'SELECT count(*) FROM "OutboxEvent" WHERE "publishedAt" IS NULL' | docker exec -i $Postgres psql -U root -d $Database -tA 2>$null
  $row += "$outbox".Trim()

  ($row -join ",") | Out-File $Out -Append -Encoding ascii
  $last = @{ at = $now; xacts = if ($pg) { [double]$pg.Split(",")[1] } else { 0 }; hits = if ($info) { $hits } else { 0 }; misses = if ($info) { $misses } else { 0 } }

  $wait = $EverySeconds - ((Get-Date) - $now).TotalSeconds
  if ($wait -gt 0) { Start-Sleep -Seconds $wait }
}
