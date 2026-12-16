# JuriFlow Cadastro (Android)

App de campo para o mesmo cadastro de cliente do Juriflow. O formulário fica no aparelho e sobe pela fila quando há internet.

## Rodar

```bash
cd mobile
cp .env.example .env
npm start
```

No celular físico, `EXPO_PUBLIC_API_URL` precisa ser o IP do computador na rede, por exemplo `http://192.168.0.10:3001`. `localhost` só alcança o próprio aparelho.

O backend precisa da migration `clientRequestId` (`npx prisma migrate deploy` na pasta `back`). Esse id evita criar o mesmo cliente duas vezes se a resposta do envio se perder.

## Fila

Cada cadastro fica no SQLite do app, com status pendente, sincronizando, sincronizado ou com erro. Anexos ficam na pasta privada do app até o upload. A sincronização começa sozinha ao voltar a internet e também pelo botão Sincronizar. Um erro pode ser tentado de novo sem recriar o cliente.

O mesmo CPF não pode ser cadastrado outra vez neste aparelho. Um rascunho pendente ou com erro pode ser excluído da fila.

O token fica no armazenamento seguro do Android. A senha Gov.br fica só no banco local do app, na área privada do aplicativo.

## Versão e APK

O APK sai no GitHub Actions e fica na Release da tag. A versão é a de `app.json` (`expo.version`). Cada release também publica um `version.json`. O app instalado consulta o arquivo da última release e, se a versão for maior, pede para baixar o APK.

Para publicar, suba a tag igual à versão do app:

```bash
git tag v1.0.0
git push origin v1.0.0
```

Também dá para abrir a aba Actions, escolher Android APK e clicar em Run workflow. O resultado fica em Releases, no arquivo `juriflow-cadastro.apk`.

O repositório precisa ser público para o celular baixar o APK pelo link da release. Antes de distribuir para o campo, crie uma chave Android e salve estes secrets no repositório: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` e `ANDROID_KEY_PASSWORD`. Sem eles, o APK usa a chave de debug.

## Testes

```bash
npm test
npm run test:unit
npm run test:e2e
npm run test:integration   # jest-expo + API local (Multer)
```

Os unitários cobrem máscara, validação, payload e versão. O e2e cobre a fila: offline, envio, resposta perdida, anexo pela metade e cadastro de outro usuário. A integração cobre `createClientApi`, `syncById` e o formato de anexo no perfil Hermes (sem `Blob`).

### E2E como app instalado (Android)

Para testar **o mesmo APK do campo** (pacote `com.juriflow.cadastro`), não o Expo Go:

1. **Android SDK** com `adb` no PATH e um AVD (ex.: `Pixel_7a_API_35` no Device Manager).
2. **Maestro**: [instalação](https://maestro.mobile.dev/docs/getting-started/installation).
3. **Credenciais de teste** — copie `.env.e2e.example` para `.env.e2e` (gitignore) e preencha. Os scripts `e2e:*` carregam esse arquivo automaticamente.

```powershell
Copy-Item .env.e2e.example .env.e2e
# edite .env.e2e com TEST_EMAIL e TEST_PASSWORD
```

**Maestro** (Windows): o instalador oficial é o `maestro.zip` do GitHub; após extrair, o binário fica em `%LOCALAPPDATA%\maestro-cli\maestro\bin` (já adicionado ao PATH do usuário se você rodou o setup pelo agente).

4. **Subir ambiente** (emulador + instalar APK da release + PDF no Download):

```powershell
cd mobile
npm run e2e:env
```

O script baixa o APK da release GitHub (`v` + versão de `app.json`) ou usa `E2E_APK_PATH` se você já tiver o arquivo local.

5. **Rodar a suíte completa** (integração + smoke API + Maestro):

```powershell
npm run e2e:device
```

Só Maestro no aparelho já preparado:

```powershell
maestro test .maestro/cadastro-com-anexo.yaml -e TEST_EMAIL=$env:TEST_EMAIL -e TEST_PASSWORD=$env:TEST_PASSWORD
```

6. **Celular físico** (USB + depuração): `npm run e2e:env:usb` instala o APK e envia o PDF; depois rode o Maestro como acima.

Se o kanban de teste tiver **campos obrigatórios extras**, edite `.maestro/cadastro-preencher-obrigatorios.yaml`.

Cadastros de teste usam o nome `TESTE MAESTRO E2E` — apague depois no Juriflow/Histórico.

**Expo Go** (`host.exp.exponent`) serve para desenvolvimento com Metro; o E2E de confiança para anexos e SQLite é sempre no **APK instalado**.

**Dicas Maestro (Windows + emulador):**

- Rode `.\scripts\wake-e2e-device.ps1` antes do fluxo (tela bloqueada parece “splash” infinito).
- Evite `hideKeyboard` entre campos — o BACK pode mandar o app para a home.
- Com sessão salva, o fluxo espera `Novo cadastro` (login condicional em `.maestro/login.yaml`).
- No APK **1.0.12+**, use `id: cadastro_name` / `cadastro_cpf` e `field_*` nos demais campos do formulário (mais estável que texto com acento no Maestro).
