<div align="center">

<img src="img/profile/large_icon.png" alt="Ícone do Claude Rich Presence" width="96">

# Claude Rich Presence

*Sua sessão do Claude Code, ao vivo no perfil do Discord*

![Node.js 24+](https://img.shields.io/badge/Node.js-24+-3c873a?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Discord Rich Presence](https://img.shields.io/badge/Discord-Rich_Presence-5865f2?style=flat-square&logo=discord&logoColor=white)
![Windows e macOS](https://img.shields.io/badge/Plataforma-Windows%20%7C%20macOS-0078d4?style=flat-square)

[O que aparece](#o-que-aparece) • [Configuração](#configuração) • [Como funciona](#como-funciona) • [Desenvolvimento](#desenvolvimento) • [Problemas](#problemas)

</div>

Mostra no Discord o modelo, os tokens, o tempo decorrido, o contexto e os limites de uso da sessão do Claude Code. Roda TypeScript direto no Node, sem build e sem dependências em produção.

## O que aparece

<div align="center">
  <img src="img/demo_profile.png" alt="Status no Discord com o modelo, os tokens, os percentuais de uso e o tempo decorrido" width="265">
  <br>
  <em>Imagem ilustrativa de uso</em>
</div>

| Elemento | Conteúdo |
| --- | --- |
| Primeira linha | Modelo e total de tokens da sessão, incluindo subagentes |
| Segunda linha | Uso do contexto, do limite de 5 horas e do limite de 7 dias |
| Tempo | Decorrido desde o início da sessão |
| Ícone grande | Nome do modelo, ao passar o mouse |
| Ícone pequeno | Versão do Claude Code, ao passar o mouse |

Com várias sessões abertas, aparece a que teve a conversa mais recente.

Ao passar o mouse sobre os ícones:

<div align="center">
<table>
  <tr>
    <td align="center"><img src="img/large_icon.png" alt="Dica do ícone grande com o nome do modelo, Sonnet 5.6" width="276"><br><em>Ícone grande: modelo em uso</em></td>
    <td align="center"><img src="img/small_icon.png" alt="Dica do ícone pequeno com a versão, Claude Code v2.1.358" width="287"><br><em>Ícone pequeno: versão do Claude Code</em></td>
  </tr>
</table>
</div>

## Configuração

Você precisa do [Node.js 24+](https://nodejs.org), do Discord desktop aberto e do Claude Code no terminal.

### 1. Crie o aplicativo no Discord

Crie um aplicativo no [portal de desenvolvedores](https://discord.com/developers/applications). O nome dele vira o título do status.

### 2. Preencha o `config.json`

Copie o modelo e preencha com os seus dados. O `config.json` fica fora do Git.

```bash
cp config.example.json config.json
```

```json
{
  "clientId": "SEU_APPLICATION_ID",
  "largeImage": "https://exemplo.com/icone_grande.png",
  "smallImage": "https://exemplo.com/icone_pequeno.png"
}
```

| Campo | Valor |
| --- | --- |
| `clientId` | **Application ID** do aplicativo (obrigatório) |
| `largeImage` | Ícone grande: URL ou chave de asset |
| `smallImage` | Ícone pequeno: URL ou chave de asset |

> [!TIP]
> A chave de asset é o nome do arquivo enviado em **Rich Presence → Art Assets** no portal do Discord, sem a extensão: `cc` para `cc.png`.

Os ícones grande e pequeno usados no exemplo estão em [`img/profile/`](img/profile).

### 3. Conecte ao Claude Code

Se preferir, abra o Claude Code na pasta do projeto e peça:

```text
Conecte este projeto ao Claude Code: em ~/.claude/settings.json, aponte a statusLine
para src/statusline.ts (com refreshInterval 15) e os hooks SessionStart e SessionEnd
para src/hook.ts, usando node e o caminho absoluto desta pasta. Mantenha as demais
configurações e me avise antes de substituir uma statusLine existente.
```

Ou configure manualmente:

Em `~/.claude/settings.json`, adicione a statusline e os hooks, trocando `CAMINHO` pela pasta do projeto:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"CAMINHO/src/statusline.ts\"",
    "refreshInterval": 15
  },
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "node \"CAMINHO/src/hook.ts\"", "timeout": 10 }] }
    ],
    "SessionEnd": [
      { "hooks": [{ "type": "command", "command": "node \"CAMINHO/src/hook.ts\"", "timeout": 10 }] }
    ]
  }
}
```

> [!IMPORTANT]
> Mantenha o `refreshInterval`. Uma sessão sem atualização por 60 segundos é considerada encerrada e sai do Discord.

Abra uma nova sessão do Claude Code, e o status aparece em alguns segundos.

## Como funciona

```mermaid
flowchart LR
    CC[Claude Code] --> H[hook.ts]
    CC --> S[statusline.ts]
    H --> J[(Sessões em JSON)]
    S --> J
    J --> D[daemon.ts]
    T[(Transcripts)] --> D
    D -->|a cada 15 s| DC[Discord]
```

Os hooks e a statusline gravam o estado da sessão e iniciam o daemon, se ele ainda não estiver rodando. O daemon envia a atividade ao Discord e encerra sozinho quando não resta nenhuma sessão.

| Arquivo | Função |
| --- | --- |
| `src/statusline.ts` | Grava os dados da sessão e imprime a statusline |
| `src/hook.ts` | Registra o início e o fim da sessão |
| `src/daemon.ts` | Escolhe a sessão ativa e atualiza o Discord |
| `src/activity.ts` | Monta os textos e imagens da atividade |
| `src/tokens.ts` | Soma os tokens dos transcripts |
| `src/state.ts` | Lê e grava as sessões e inicia o daemon |
| `src/discord-ipc.ts` | Implementa o protocolo IPC do Discord |
| `src/models/` | Tipos compartilhados |

## Desenvolvimento

```bash
npm install        # tipos do Node, usados no typecheck
npm test
npm run typecheck  # requer o TypeScript global: npm install -g typescript
```

> [!NOTE]
> O daemon só lê o código e o `config.json` ao iniciar. Depois de alterá-los, encerre o processo `node` que roda `src/daemon.ts` (no macOS, `pkill -f src/daemon.ts`); a statusline inicia outro na próxima atualização.

## Problemas

O log fica em `~/.claude/rich-presence/daemon.log`.

| Sintoma ou mensagem | O que fazer |
| --- | --- |
| `Preencha clientId em config.json` | Informe o **Application ID** no `config.json` |
| `Discord não está aberto` | Abra o Discord desktop; o daemon tenta de novo a cada 15 s |
| Alteração não aparece no Discord | Reinicie o daemon |
