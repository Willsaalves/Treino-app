# Como publicar o Treino na App Store

O código já está pronto para a loja: exclusão de conta, consentimento da IA, política de privacidade, configuração do iOS
(`app/app.json`) e dos builds (`app/eas.json`). Falta o que depende das suas contas. Siga na ordem.

## 1. Antes de tudo

1. **Assine o Apple Developer Program** (US$ 99/ano): https://developer.apple.com/programs/ (pode ser pessoa física).
2. **Política de privacidade:** já preenchida em `PRIVACIDADE.md` (responsável e contato). O link público é:
   `https://github.com/Willsaalves/Treino-app/blob/main/PRIVACIDADE.md`
3. **Servidor sempre no ar:** a Apple testa o app durante a revisão. Ou deixe o PC ligado com a tarefa
   (`servidor-sempre-ligado.bat`) ou, melhor, suba o servidor na nuvem (seção 7).
4. **Identificador do app:** está como `com.willsaalves.treino` em `app/app.json`. Se quiser outro, troque **antes** do
   primeiro build: depois de publicado não dá para mudar.

## 2. Gerar o app e mandar para o TestFlight

No PowerShell, na pasta do projeto:

```powershell
cd app
npx eas-cli build --platform ios --profile production --auto-submit
```

- Na primeira vez ele pede o login da Apple (Apple ID + código de 2 fatores) e cria sozinho os certificados e o app no
  App Store Connect. Aceite as opções sugeridas.
- O build roda na nuvem da Expo (plano grátis: fica numa fila, pode levar de 15 min a 1 h).
- No fim ele envia para o **TestFlight**. A Apple processa em ~10–30 min e manda um e-mail.

## 3. Testar pelo TestFlight

1. Instale o app **TestFlight** no iPhone.
2. No App Store Connect → seu app → **TestFlight** → *Internal Testing* → adicione seu e-mail.
3. Abra o convite no iPhone e instale o **Treino** (agora sem Expo Go: notificações aparecem com o nome Treino).

Para amigos (até 10 mil pessoas): *External Testing* → crie um grupo e um link público. O primeiro build externo passa por
uma revisão rápida da Apple (~1 dia).

> **Atualizações:** o `publicar-app.bat` atualiza o Expo Go **e** o app do TestFlight/App Store (mesmo canal `main`),
> sem novo build. Só precisa de build novo quando mudar algo nativo (nova biblioteca nativa, permissões, ícone, `app.json`).

## 3.1 App Saúde e Apple Watch

O app pede a permissão do Saúde na tela **Perfil → App Saúde e relógio** (só no app instalado; no Expo Go aparece
"Disponível no app instalado"). Teste no TestFlight: conectar, sincronizar, finalizar um treino e ver se ele aparece no
app Saúde e nos anéis do Apple Watch. Relógios Garmin, Polar, Amazfit etc. entram ativando, no app do relógio, a
sincronização com o Apple Saúde.

A permissão do HealthKit é adicionada sozinha no build (plugin `@kingstinct/react-native-healthkit` no `app.json`).
Na revisão, a Apple confere que o app usa os dados do Saúde para uma função clara e que a política fala deles (já fala).

## 4. Ficha da loja (App Store Connect → seu app → *Distribution*)

- **Nome:** "Treino" provavelmente já existe na loja. Sugestões: *Treino: Coach de Academia*, *Treino IA – Academia e Dieta*.
- **Subtítulo:** Treino, dieta e evolução com IA
- **Categoria:** Saúde e fitness (secundária: Estilo de vida)
- **Palavras-chave:** academia,treino,musculação,dieta,hipertrofia,personal,coach,evolução,carga,proteína
- **URL de suporte:** https://github.com/Willsaalves/Treino-app
- **URL da política de privacidade:** a do item 1.2
- **Descrição:**

```
Seu treino de academia, sua dieta e sua evolução num lugar só, com um coach de IA que conhece seus números.

TREINO
• Divisão montada a partir de um questionário (objetivo, dias, experiência)
• Registro de séries com carga, repetições e RIR
• Sugestão automática de carga (progressão dupla)
• Descanso com aviso sonoro e vibração, ajustável por exercício
• Funciona sem internet na academia: as séries são enviadas quando o sinal volta
• Histórico, recordes e volume semanal por grupo muscular

EVOLUÇÃO
• Peso e cintura com médias semanais
• Fotos semanais (frente, lado, costas) com lembrete no melhor horário
• Análise das fotos com IA comparando com semanas anteriores

DIETA
• Metas de calorias, proteína, água e sono
• Estime calorias de uma refeição por texto ou foto

COACH COM IA
• Tire dúvidas de treino e dieta com base nos seus dados
• Relatório semanal com as 3 prioridades da próxima semana

APP SAÚDE E APPLE WATCH
• Importa peso, passos, calorias, frequência cardíaca, sono e treinos do Apple Watch ou do seu relógio (via app Saúde)
• Seus treinos de musculação contam nos anéis do Apple Watch

Os recursos de IA só funcionam com a sua autorização. Você pode excluir sua conta e todos os dados pelo app.
O Treino dá orientações gerais e não substitui médico, nutricionista ou profissional de educação física.
```

- **Capturas de tela:** obrigatórias para iPhone de 6,9" (1320 × 2868). Tire num iPhone Pro Max (ou num simulador) das
  telas Treino, Histórico, Evolução, Dieta e Coach. Como o app é só para iPhone, não precisa de iPad.
- **Classificação etária:** responda o questionário; marque "Informações médicas/de tratamento: pouco frequente".
  O app é para maiores de 18 anos (está na política).

## 5. Privacidade do app (App Store Connect → *App Privacy*)

- **Rastreamento:** Não (o app não rastreia entre apps nem tem anúncios).
- **Dados coletados** (todos **vinculados à identidade**, finalidade **Funcionalidade do app**, sem rastreamento):

| Tipo na Apple | O que é no Treino |
|---|---|
| Informações de contato → Nome, E-mail | conta |
| Saúde e condicionamento físico → Saúde, Condicionamento físico | peso, cintura, idade/sexo/altura, treinos, sono, água, alimentação; do app Saúde: passos, calorias ativas, frequência cardíaca, sono e treinos do relógio |
| Conteúdo do usuário → Fotos ou vídeos | fotos de evolução |
| Conteúdo do usuário → Outro conteúdo do usuário | mensagens ao Coach, refeições registradas |
| Identificadores → ID do usuário | identificação da conta no servidor |

## 6. Informações para a revisão (*App Review Information*)

- **Conta de teste:** o e-mail, a senha e o código de convite estão em `server/data/conta-revisor-apple.txt`
  (esse arquivo fica só no seu PC, fora do GitHub). O mesmo arquivo tem o texto em inglês para o campo *Notes*.
- Envie para revisão: *Add for Review* → *Submit*. A resposta costuma vir em 1–3 dias.

## 7. Servidor na nuvem (recomendado para a loja)

O `Dockerfile` na raiz roda o servidor em qualquer provedor com Docker (Railway, Render, Fly.io, VPS). Precisa de um
**volume persistente montado em `/data`** (banco, fotos, logs) e das variáveis do `server/.env` (sem as do ngrok).

1. Crie o serviço apontando para este repositório e o `Dockerfile`; monte o volume em `/data`; copie as variáveis do `.env`.
2. Para levar seus dados: pare o servidor do PC e copie `server/data/treino.db` e `server/data/photos/` para o volume.
3. Troque o endereço do app:
   ```powershell
   cd app
   npx eas-cli env:update --name EXPO_PUBLIC_SERVER_URL --value https://SEU-ENDERECO --environment production
   ```
   coloque `PUBLIC_URL=SEU-ENDERECO` no `server\.env` deste PC (o `publicar-app.bat` usa ele no lugar do ngrok) e rode o
   `publicar-app.bat`.
4. Backup: na nuvem o `BACKUP_DIR` do OneDrive não existe; use os snapshots de volume do provedor.
