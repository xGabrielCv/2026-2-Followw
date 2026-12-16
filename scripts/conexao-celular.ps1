<#
.SYNOPSIS
    Abre o Followw local no celular, tablet ou outro computador, pela sua rede Tailscale.
.DESCRIPTION
    Publica o front local em HTTPS somente para os aparelhos da sua conta do Tailscale (não vai
    para a internet). Precisa do Tailscale conectado aqui e no aparelho, com HTTPS habilitado no
    console do Tailscale. O mesmo controle existe no painel, em "Outros aparelhos".
.EXAMPLE
    .\scripts\conexao-celular.ps1            # liga e mostra o endereço
    .\scripts\conexao-celular.ps1 -Desligar
    .\scripts\conexao-celular.ps1 -Status
#>
param(
    [switch]$Desligar,
    [switch]$Status,
    [int]$WebPort = 3000
)

$ErrorActionPreference = 'Stop'
$action = if ($Desligar) { 'off' } elseif ($Status) { 'status' } else { 'on' }
$env:WEB_PORT = "$WebPort"
$env:PYTHONIOENCODING = 'utf-8'
Push-Location (Join-Path $PSScriptRoot '..\apps\api')
try {
    uv run --no-sync python -m api.remote_access $action
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
