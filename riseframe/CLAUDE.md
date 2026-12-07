# CLAUDE.md — Riseframe (editor de vídeo)

Orientações para o Claude Code ao trabalhar **dentro de `riseframe/`**.

## Riseframe NÃO é o RiseFlow

Este repositório tem **dois produtos independentes**:

| Pasta | Produto | O que é |
|---|---|---|
| `riseframe/` | **Riseframe** | editor de vídeo com IA (este documento) |
| raiz (`src/`, `server/`, `supabase/`, `whatsapp-server/`) | **RiseFlow** | CRM/automação (atendimento, WhatsApp, fluxos) |

Ao trabalhar no Riseframe:

- **Ignore o `CLAUDE.md` da raiz** — ele descreve o CRM (agentes/atendentes, equipe,
  conversas, flow engine, Baileys, tabelas do Supabase do CRM). Nada disso vale aqui.
- **Não leia nem use código, dados ou agentes do CRM**: nada de `src/`, `server/`,
  `supabase/` da raiz, tabelas `team_members`/`conversations`/`flows`, Socket.io ou
  atendente de IA do RiseFlow. O Riseframe tem as próprias contas, bibliotecas e API.
- **O editor não tem equipe, membros, agentes nem atendentes.** É uma ferramenta individual:
  cada conta tem a própria biblioteca (Minhas animações / Meus movimentos), e para passar
  animações a outra pessoa usa-se **Exportar/Importar arquivo**. Não crie recursos de equipe,
  convites ou listas de pessoas no editor — isso é coisa do CRM.
- **Não há nenhuma ligação com o RiseFlow.** Avisos aos clientes saem só por e-mail; WhatsApp
  é manual (links wa.me no painel do admin). Não ligue o editor ao servidor Baileys, à API ou
  ao Supabase do CRM.

## Estrutura

```
riseframe/
  web/       React + Vite (porta 5174). Editor principal: web/src/components/TimelineEditor.jsx
  server/    Express (porta 4000): API /api, fila de jobs e pipeline FFmpeg/libass (server/src/pipeline/)
  shared/    módulos PUROS usados pela prévia (web) e pelo render (server) — mesmas contas nos dois
  electron/  app de computador (empacota web + server)
  data/      dados locais (contas, planos, bibliotecas, uploads, renders) — fora do git
  docs/      arquitetura, roadmap e avaliações (ex.: docs/AVALIACAO-MOTION.md)
  deploy/    exemplos de .env e guias de hospedagem
```

- **Paridade prévia × render**: toda conta de animação/motion fica em `shared/` (ex.:
  `layerKeys.js`, `textMotion.js`, `animClip.js`) e é usada pela prévia e pelo render. Mudou
  a prévia, confira o render (e vice-versa).
- **Dados por usuário** em `data/*.json` (`users`, `billing`, `settings`, `templates`,
  `motionlib`), copiados para o Supabase **Storage** (bucket próprio
  `riseframe-data`, `server/src/cloudSync.js`) quando configurado. Não são tabelas do CRM.

## Comandos (rodar dentro de `riseframe/`)

```bash
npm install          # workspaces server + web
npm run dev          # server (:4000) + web (:5174)
npm test             # node --test em server/test (inclui testes de render pelos pixels)
npm run build        # build do web (vite)
```

## Convenções

- Interface, comentários e mensagens em **português do Brasil**.
- Cada entrega sobe a versão em `riseframe/package.json` (`1.x.0`) e o commit começa com
  `Riseframe 1.x.0: …`.
- Recursos novos de motion/animação vêm com testes em `server/test/` (contas puras e, quando
  afeta o vídeo final, conferência pelos pixels do render).
- Deploy próprio: `riseframe/render.yaml` (Root Directory `riseframe`, Docker) — separado do
  `render.yaml` da raiz, que é do CRM.
