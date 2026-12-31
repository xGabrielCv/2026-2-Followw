<#
.SYNOPSIS
    Encerra o que o run.ps1 deixou ligado quando a janela dele é fechada.

.DESCRIPTION
    Fechar a aba mata o run.ps1 sem passar pelo encerramento dele, e a API, o site e o acesso por
    outros aparelhos continuariam no ar sem dono. O run.ps1 abre este vigia ao subir; ele só age se
    ainda houver processo filho vivo depois que o run.ps1 termina.
#>
param([Parameter(Mandatory)][int]$Owner, [switch]$StopDatabase)

$ErrorActionPreference = 'SilentlyContinue'
$Root = Split-Path -Parent $PSScriptRoot
$Local = Join-Path $Root '.local'

$process = Get-Process -Id $Owner
# Com o processo aberto aqui, o Windows não reaproveita o número dele para outro programa.
if ($process) { $null = $process.Handle; $process.WaitForExit() }

# Só o que é do app: o navegador aberto pelo run.ps1 também nasce como filho dele.
$children = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$Owner" |
    Where-Object { $_.Name -in 'uv.exe', 'bun.exe' -or $_.CommandLine -match 'cloudbeaver-service\.ps1' })
if (-not $children) { exit 0 }
foreach ($child in $children) { taskkill /PID $child.ProcessId /T /F 2>$null | Out-Null }

# No modo 24/7 o supervisor vivo sobe tudo de novo: o banco e o acesso ficam para ele. Fechada a
# aba, ele também morreu, e o banco é parado mesmo que esta execução já o tenha achado ligado.
$supervisor = Join-Path $Local 'runtime\supervisor.json'
if ($env:FOLLOWW_RUN_MODE -eq 'infinito' -and (Test-Path $supervisor)) {
    if (Get-Process -Id ((Get-Content $supervisor -Raw | ConvertFrom-Json).pid)) { exit 0 }
    Remove-Item -LiteralPath $supervisor
    $StopDatabase = $true
}
if (Test-Path (Join-Path $Local 'conexao.json')) {
    Push-Location (Join-Path $Root 'apps\api')
    uv run --no-sync python -m api.remote_access suspend | Out-Null
    Pop-Location
}
$pgData = Join-Path $Local 'pgdata'
if ($StopDatabase -and (Test-Path (Join-Path $pgData 'postmaster.pid'))) {
    & (Join-Path $Local 'pgsql\bin\pg_ctl') -D $pgData stop -m fast | Out-Null
}
