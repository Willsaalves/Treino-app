# Publica o app (front) no Expo (EAS Update). Depois, no iPhone, é só abrir pelo Expo Go:
# não precisa mais rodar o Expo no PC, só o servidor (tarefa "Treino Servidor").
# Uso:  .\publicar-app.ps1                 -> publica com a mensagem padrão
#       .\publicar-app.ps1 "mudei a dieta" -> publica com uma descrição
param([string]$Mensagem = "Atualização $(Get-Date -Format 'dd/MM HH:mm')")

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$app  = Join-Path $root "app"

# Endereço fixo do servidor, lido de server\.env: PUBLIC_URL (servidor na nuvem) ou NGROK_DOMAIN (servidor no PC)
$envText = Get-Content (Join-Path $root "server\.env")
$value = { param($k) ([string](($envText | Where-Object { $_ -match "^$k=" } | Select-Object -First 1) -replace "^$k=", '')).Trim() -replace '^https?://', '' -replace '/+$', '' }
$domain = & $value "PUBLIC_URL"
if (-not $domain) { $domain = & $value "NGROK_DOMAIN" }
if (-not $domain) {
  throw "Falta PUBLIC_URL ou NGROK_DOMAIN em server\.env (veja server\.env.example). Sem ele o app publicado não acha o servidor no 4G/5G."
}
$env:EXPO_PUBLIC_SERVER_URL = "https://$domain"

# Confere se o servidor está acessível pela internet (só avisa; publica mesmo assim)
try {
  $ok = (Invoke-RestMethod "https://$domain/api/health" -Headers @{ "ngrok-skip-browser-warning" = "1" } -TimeoutSec 10).ok
  Write-Host "Servidor acessível em https://$domain" -ForegroundColor Green
} catch {
  Write-Host "Aviso: https://$domain não respondeu agora. O servidor está rodando com NGROK_AUTHTOKEN/NGROK_DOMAIN no .env?" -ForegroundColor Yellow
}

Set-Location $app
if (-not (Test-Path "node_modules")) { npm install }
$ErrorActionPreference = "Continue"  # avisos do npm no stderr não são erro; o resultado vem do código de saída
npx eas-cli update --branch main --platform ios --message $Mensagem --environment production --non-interactive
if ($LASTEXITCODE -ne 0) { throw "A publicação falhou (veja a mensagem acima). Se pedir login: npx eas-cli login" }

Write-Host ""
Write-Host "==================================================" -ForegroundColor Green
Write-Host " Publicado! No iPhone:" -ForegroundColor Green
Write-Host "  Abra este link no iPhone (Safari) - ele abre no Expo Go, sempre na versão mais recente:" -ForegroundColor Cyan
Write-Host "  exp://u.expo.dev/c8591880-6963-4dce-ae76-16d573141442?channel-name=main&runtime-version=exposdk%3A58.0.0" -ForegroundColor Cyan
Write-Host "  (no Expo Go ele fica em 'Recentes'; para pegar uma versão nova, feche e abra o app 2 vezes)" -ForegroundColor DarkGray
Write-Host " Endereço do servidor embutido no app: https://$domain" -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Green
