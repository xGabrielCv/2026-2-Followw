<#
.SYNOPSIS
    Para o Followw por completo: front, API, atualização em segundo plano e o PostgreSQL local.

.EXAMPLE
    .\scripts\stop.ps1            # ou stop.cmd com duplo clique
#>
param(
    [int]$WebPort = 3000,
    [int]$ApiPort = 8000
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$PgBin = Join-Path $Root '.local\pgsql\bin'
$PgData = Join-Path $Root '.local\pgdata'

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "    ok  $text" -ForegroundColor Green }
# Uma única leitura da lista de processos (cada consulta CIM custa ~0,5 s).
$processes = @{}
foreach ($item in Get-CimInstance Win32_Process -ErrorAction SilentlyContinue) { $processes[[int]$item.ProcessId] = $item }
function Test-ProjectProcess([int]$ProcessId) {
    for ($depth=0; $depth -lt 8 -and $ProcessId -gt 0; $depth++) {
        $process = $processes[$ProcessId]
        if (-not $process) { return $false }
        if (($process.ExecutablePath -and $process.ExecutablePath.StartsWith($Root+'\', [StringComparison]::OrdinalIgnoreCase)) -or ($process.CommandLine -and $process.CommandLine.Contains($Root))) { return $true }
        $ProcessId = $process.ParentProcessId
    }
    return $false
}

Step 'Parando o Followw'
# Tira a publicação para outros aparelhos (fica marcada para voltar quando o app subir).
if (Test-Path (Join-Path $Root '.local\conexao.json')) {
    Push-Location (Join-Path $Root 'apps\api')
    uv run --no-sync python -m api.remote_access suspend | Out-Null
    Pop-Location
}
# Avisa o supervisor 24/7 (infinito.ps1), se houver, para não subir tudo de novo.
$Runtime = Join-Path $Root '.local\runtime'
New-Item -ItemType Directory -Force $Runtime | Out-Null
Set-Content -Encoding ascii (Join-Path $Runtime 'parar') ((Get-Date).ToUniversalTime().ToString('s') + 'Z')
$stopped = 0
# Primeiro os processos deste projeto pela linha de comando: supervisores, API, front, CloudBeaver.
$escaped = [Regex]::Escape($Root)
$processes.Values |
    Where-Object {
        $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine -match $escaped -and
        $_.CommandLine -match 'uvicorn|update_data\.py|vite|bun(\.exe)?"? (run )?dev|run\.ps1|run-guard\.ps1|cloudbeaver-service\.ps1|cloudbeaver' -and
        $_.CommandLine -notmatch 'stop\.ps1|restart\.ps1'
    } |
    ForEach-Object { taskkill /PID $_.ProcessId /T /F 2>$null | Out-Null; $stopped++ }
# Depois quem ainda escuta nas portas do app (filho órfão que perdeu o pai, por exemplo).
foreach ($port in $WebPort, $ApiPort, 8010, 8978) {
    $owners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($id in $owners) {
        if (-not (Test-ProjectProcess $id)) { Write-Warning "Porta $port pertence a outro projeto; processo preservado."; continue }
        if ($id -gt 0) { taskkill /PID $id /T /F 2>$null | Out-Null; $stopped++ }
        # Filho órfão do uvicorn (o pai já morreu e o soquete continua preso à porta): acha pelo parent_pid.
        $processes.Values |
            Where-Object { $_.CommandLine -match "spawn_main\(parent_pid=$id[,)]" } |
            ForEach-Object { taskkill /PID $_.ProcessId /T /F 2>$null | Out-Null; $stopped++ }
    }
}
Ok "processos do app encerrados ($stopped)"

if (Test-Path (Join-Path $PgData 'postmaster.pid')) {
    & (Join-Path $PgBin 'pg_ctl.exe') -D $PgData stop -m fast 2>$null | Out-Null
    Ok 'banco de dados parado'
} else {
    Ok 'banco de dados já estava parado'
}
# Sem supervisor vivo, o aviso já cumpriu o papel.
$supervisorFile = Join-Path $Runtime 'supervisor.json'
$supervisorAlive = $false
if (Test-Path $supervisorFile) {
    try { $supervisorAlive = [bool](Get-Process -Id ((Get-Content $supervisorFile -Raw | ConvertFrom-Json).pid) -ErrorAction Stop) } catch { $supervisorAlive = $false }
}
if (-not $supervisorAlive) { Remove-Item -LiteralPath (Join-Path $Runtime 'parar'), $supervisorFile -ErrorAction SilentlyContinue }
Write-Host "`n    Followw parado. Para subir de novo: .\scripts\run.ps1 (ou .\scripts\restart.ps1)`n" -ForegroundColor Green
