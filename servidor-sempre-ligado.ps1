# Deixa o servidor do Treino sempre ligado neste PC.
#   .\servidor-sempre-ligado.ps1            -> configura (pede permissão de administrador uma vez)
#   .\servidor-sempre-ligado.ps1 -Desfazer  -> remove a tarefa e volta a energia ao padrão
#
# O que faz:
#  1. Energia (só na TOMADA): nunca suspender, nunca hibernar, fechar a tampa não faz nada.
#     Na bateria nada muda (o notebook ainda suspende para poupar bateria).
#  2. Cria a tarefa "Treino Servidor": liga o servidor quando o Windows inicia (mesmo antes do login)
#     e reinicia sozinha se o servidor cair. Em modo "watch": mudanças no código entram sem reiniciar.
#     O log fica em server\data\server.log.
param([switch]$Desfazer)

$ErrorActionPreference = "Stop"
$TaskName = "Treino Servidor"
$server = Join-Path $PSScriptRoot "server"

# Precisa de administrador: reabre a si mesmo elevado
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
  if ($Desfazer) { $argList += "-Desfazer" }
  Start-Process powershell -Verb RunAs -ArgumentList $argList -Wait
  exit
}

function Stop-Port3333 {
  Get-NetTCPConnection -LocalPort 3333 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}

if ($Desfazer) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Stop-Port3333
  powercfg /change hibernate-timeout-ac 720           # padrão anterior: 12 h
  powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 1   # tampa: suspender
  powercfg /setactive SCHEME_CURRENT
  Write-Host "Desfeito: tarefa removida e energia de volta ao padrão." -ForegroundColor Green
  Read-Host "Enter para fechar"
  exit
}

# 1. Energia na tomada
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0      # tampa fechada: não fazer nada
powercfg /setactive SCHEME_CURRENT
Write-Host "Energia: na tomada o PC não suspende, não hiberna e pode ficar com a tampa fechada." -ForegroundColor Green

# 2. Tarefa agendada (conta SYSTEM: roda sem ninguém logado)
$node = (Get-Command node).Source
$cmd = "cd /d `"$server`" && `"$node`" node_modules\tsx\dist\cli.mjs watch src\index.ts >> data\server.log 2>&1"
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c $cmd" -WorkingDirectory $server
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null

# Para o servidor que estiver aberto numa janela e liga pela tarefa
Stop-Port3333
Start-Sleep -Seconds 1
Start-ScheduledTask -TaskName $TaskName

$ok = $false
for ($i = 0; $i -lt 20 -and -not $ok; $i++) {
  Start-Sleep -Seconds 1
  try { $ok = (Invoke-RestMethod "http://localhost:3333/api/health" -TimeoutSec 2).ok } catch {}
}
if ($ok) {
  Write-Host "Servidor rodando pela tarefa '$TaskName'. Ele liga sozinho quando o PC ligar." -ForegroundColor Green
} else {
  Write-Host "A tarefa foi criada, mas o servidor não respondeu. Veja server\data\server.log." -ForegroundColor Yellow
}
Read-Host "Enter para fechar"
