# Inicia o servidor do Treino e o Expo (para abrir no Expo Go).
# Uso:  .\iniciar.ps1            -> funciona em qualquer rede (Wi-Fi ou 4G/5G): usa o túnel do Expo
#       .\iniciar.ps1 -Local     -> só Wi-Fi de casa (celular e PC na mesma rede; mais rápido)
#       .\iniciar.ps1 -Tailscale -> usa o IP do Tailscale
param([switch]$Local, [switch]$Tailscale)

$ErrorActionPreference = "Stop"
$root   = $PSScriptRoot
$server = Join-Path $root "server"
$app    = Join-Path $root "app"

# 1. Dependências (só na primeira vez)
if (-not (Test-Path "$server\node_modules")) { Push-Location $server; npm install; Pop-Location }
if (-not (Test-Path "$app\node_modules"))    { Push-Location $app;    npm install; Pop-Location }

# 2. .env do servidor
if (-not (Test-Path "$server\.env")) {
  $tok = node -e "console.log(require('crypto').randomBytes(9).toString('base64url'))"
  (Get-Content "$server\.env.example") -replace '^APP_TOKEN=.*', "APP_TOKEN=$tok" | Set-Content "$server\.env" -Encoding utf8
  Write-Host "Criado server\.env. Coloque sua ANTHROPIC_API_KEY ou PERPLEXITY_API_KEY nele para usar o Coach." -ForegroundColor Yellow
}
$envText = Get-Content "$server\.env"
$token = (($envText | Where-Object { $_ -match '^APP_TOKEN=' }) -replace '^APP_TOKEN=', '').Trim()
$port  = (($envText | Where-Object { $_ -match '^PORT=' }) -replace '^PORT=', '').Trim()
if (-not $port) { $port = "3333" }
if (-not ($envText | Where-Object { $_ -match '^(ANTHROPIC|PERPLEXITY)_API_KEY=.+' })) {
  Write-Host "Aviso: sem ANTHROPIC_API_KEY nem PERPLEXITY_API_KEY em server\.env. O app funciona, mas o Coach não responde." -ForegroundColor Yellow
}

# 3. Descobre o IP que o celular vai usar
$internet = -not ($Local -or $Tailscale)
if ($Tailscale) {
  $ip = (tailscale ip -4 | Select-Object -First 1).Trim()
} else {
  $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq "Up" } |
         Select-Object -First 1).IPv4Address.IPAddress
}
if (-not $ip) { throw "Não consegui descobrir o IP da rede. Verifique o Wi-Fi/Tailscale." }

# 4. Libera a porta no firewall (pede admin uma vez; ignora se negar)
if (-not (Get-NetFirewallRule -DisplayName "Treino server $port" -ErrorAction SilentlyContinue)) {
  try {
    Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile -Command New-NetFirewallRule -DisplayName 'Treino server $port' -Direction Inbound -Protocol TCP -LocalPort $port,8081 -Action Allow -Profile Private"
  } catch { Write-Host "Firewall não configurado (sem admin). Se o celular não conectar, libere as portas $port e 8081." -ForegroundColor Yellow }
}

# 5. Servidor em outra janela (se já estiver rodando, por exemplo pela tarefa "Treino Servidor", não abre outro)
$running = $false
try { $running = (Invoke-RestMethod "http://localhost:$port/api/health" -TimeoutSec 2).ok } catch {}
if ($running) {
  Write-Host "Servidor já está rodando." -ForegroundColor Green
} else {
  Start-Process powershell -WorkingDirectory $server -ArgumentList "-NoExit", "-Command", "`$host.UI.RawUI.WindowTitle='Treino - servidor'; npm run dev"
}

# 6. Endereço do servidor que o celular vai usar.
# Modo internet: o túnel do Expo leva ao Metro, que repassa /treino-servidor para o servidor (app\metro.config.js).
# O endereço do túnel muda a cada vez; no Expo Go o app descobre sozinho, não precisa digitar.
$serverUrl = if ($internet) { "(automático: o app usa o túnel do Expo)" } else { "http://${ip}:$port" }

Write-Host ""
Write-Host "==================================================" -ForegroundColor Green
if ($internet) { Write-Host " Modo internet: funciona no Wi-Fi e no 4G/5G." -ForegroundColor Green }
Write-Host " No app, na primeira tela, use:" -ForegroundColor Green
Write-Host "   Endereço do servidor: $serverUrl" -ForegroundColor Cyan
Write-Host "   Código de convite:    $token  (pedido ao criar conta)" -ForegroundColor Cyan
Write-Host " Depois escaneie o QR code abaixo com o Expo Go." -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Green
Write-Host ""

# 7. Enquanto esta janela estiver aberta: o PC não suspende, não desliga a tela e não bloqueia por inatividade.
#    Ao fechar a janela, tudo volta ao normal sozinho.
Add-Type -Namespace Treino -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
[void][Treino.Power]::SetThreadExecutionState([uint32]2147483651)   # 0x80000003 = ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
Write-Host "PC acordado enquanto esta janela estiver aberta (não suspende nem bloqueia)." -ForegroundColor Green

# 8. Expo (QR code nesta janela)
$env:TREINO_SERVER_PORT = $port
Set-Location $app
if ($internet) {
  npx expo start --tunnel
} else {
  $env:REACT_NATIVE_PACKAGER_HOSTNAME = $ip
  npx expo start
}
