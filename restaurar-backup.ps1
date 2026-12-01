# Restaura o banco e as fotos de um backup (pasta BACKUP_DIR do server\.env).
# Uso:  .\restaurar-backup.ps1               -> lista os backups e pergunta qual usar
#       .\restaurar-backup.ps1 2026-12-01    -> restaura o backup desse dia
param([string]$Data)

$ErrorActionPreference = "Stop"
$server = Join-Path $PSScriptRoot "server"
$envText = Get-Content (Join-Path $server ".env")
$dir = (($envText | Where-Object { $_ -match '^BACKUP_DIR=' }) -replace '^BACKUP_DIR=', '').Trim()
if (-not $dir -or -not (Test-Path $dir)) { throw "Pasta de backup não encontrada. Confira BACKUP_DIR em server\.env." }

$backups = Get-ChildItem $dir -Filter "treino-*.db" | Sort-Object Name -Descending
if (-not $backups) { throw "Nenhum backup em $dir." }
if (-not $Data) {
  Write-Host "Backups disponíveis:" -ForegroundColor Cyan
  $backups | Select-Object -First 15 | ForEach-Object { Write-Host "  $($_.Name.Substring(7, 10))" }
  $Data = Read-Host "Digite a data para restaurar (AAAA-MM-DD)"
}
$file = Join-Path $dir "treino-$Data.db"
if (-not (Test-Path $file)) { throw "Não existe backup de $Data." }

Write-Host "Isto substitui os dados atuais pelos de $Data (os atuais ficam guardados em server\data\antes-da-restauracao)." -ForegroundColor Yellow
if ((Read-Host "Continuar? (s/n)") -ne "s") { exit }

# Para o servidor (tarefa ou janela) para liberar o arquivo do banco
Stop-ScheduledTask -TaskName "Treino Servidor" -ErrorAction SilentlyContinue
Get-NetTCPConnection -LocalPort 3333 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

$data = Join-Path $server "data"
$safe = Join-Path $data "antes-da-restauracao\$(Get-Date -Format 'yyyy-MM-dd_HH-mm')"
New-Item -ItemType Directory -Force $safe | Out-Null
Get-ChildItem $data -Filter "treino.db*" | Move-Item -Destination $safe
Copy-Item $file (Join-Path $data "treino.db")

# Fotos: traz de volta as que estiverem faltando
$photos = Join-Path $data "photos"
New-Item -ItemType Directory -Force $photos | Out-Null
Get-ChildItem (Join-Path $dir "photos") -File -ErrorAction SilentlyContinue | ForEach-Object {
  $dst = Join-Path $photos $_.Name
  if (-not (Test-Path $dst)) { Copy-Item $_.FullName $dst }
}

Start-ScheduledTask -TaskName "Treino Servidor" -ErrorAction SilentlyContinue
Write-Host "Restaurado o backup de $Data. Se o servidor não religar sozinho, rode o servidor-sempre-ligado.bat ou 'npm run dev' na pasta server." -ForegroundColor Green
Read-Host "Enter para fechar"
