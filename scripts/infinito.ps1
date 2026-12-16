<#
.SYNOPSIS
    Modo 24/7 no Windows: mantém o Followw no ar e sobe tudo de novo se algo cair.

.DESCRIPTION
    Roda o run.ps1 em primeiro plano e, se ele terminar sem pedido de parada, espera (5 s, dobrando
    até 1 min) e sobe de novo, com o mesmo banco e os mesmos dados. Para com .\scripts\stop.ps1, com
    o botão "Parar o Followw" do painel ou com Ctrl+C. Na VPS Linux, use scripts/linux/infinito.sh.

.EXAMPLE
    .\scripts\infinito.ps1 -NoBrowser
#>
param([switch]$NoBrowser, [switch]$SkipDataUpdate, [switch]$SkipCloudBeaver)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$Runtime = Join-Path $Root '.local\runtime'
$State = Join-Path $Runtime 'supervisor.json'
$Flag = Join-Path $Runtime 'parar'
New-Item -ItemType Directory -Force $Runtime | Out-Null
Remove-Item -LiteralPath $Flag -ErrorAction SilentlyContinue

$info = [ordered]@{ pid = $PID; mode = 'infinito'; platform = 'windows'; started_at = (Get-Date).ToUniversalTime().ToString('s') + 'Z'; restarts = 0; last_exit_code = $null; last_restart_at = $null }
function Save-State { $info | ConvertTo-Json -Compress | Set-Content -Encoding utf8 $State }
$env:FOLLOWW_RUN_MODE = 'infinito'
Save-State

# Entre aspas: a pasta do projeto pode ter espaços no caminho.
$arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f (Join-Path $Root 'scripts\run.ps1')))
if ($NoBrowser) { $arguments += '-NoBrowser' }
if ($SkipDataUpdate) { $arguments += '-SkipDataUpdate' }
if ($SkipCloudBeaver) { $arguments += '-SkipCloudBeaver' }
$delay = 5
try {
    while ($true) {
        $began = Get-Date
        $child = Start-Process powershell -ArgumentList $arguments -NoNewWindow -PassThru
        while (-not $child.HasExited) {
            if (Test-Path $Flag) { break }
            Start-Sleep -Seconds 1
        }
        if (Test-Path $Flag) { break }
        if (((Get-Date) - $began).TotalMinutes -gt 10) { $delay = 5 }
        $info.restarts++
        $info.last_exit_code = $child.ExitCode
        $info.last_restart_at = (Get-Date).ToUniversalTime().ToString('s') + 'Z'
        Save-State
        Write-Host "[infinito] encerrou com código $($child.ExitCode); subindo de novo em ${delay}s (reinício nº $($info.restarts))." -ForegroundColor Yellow
        for ($i = 0; $i -lt $delay -and -not (Test-Path $Flag); $i++) { Start-Sleep -Seconds 1 }
        if (Test-Path $Flag) { break }
        $delay = [Math]::Min(60, $delay * 2)
    }
} finally {
    # Pedido de parada (painel ou stop.ps1) ou Ctrl+C: encerra tudo e não sobe de novo.
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root 'scripts\stop.ps1') | Out-Null
    Remove-Item -LiteralPath $State, $Flag -ErrorAction SilentlyContinue
    Write-Host '[infinito] parado por pedido.' -ForegroundColor Green
}
