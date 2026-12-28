# Análise do App da Meta — roteiro do RiseFlow

**Objetivo:** liberar para **qualquer** cliente do RiseFlow (não só contas com papel no app):
Messenger, Instagram Direct, "Comente e receba" (comentários → Direct) e Lead Ads.

App: **RiseFlow** · ID `1364052592361578` · hoje em **modo de desenvolvimento**.
Painel: developers.facebook.com → Meus apps → RiseFlow.

> Enquanto o app estiver em desenvolvimento, só quem tem papel no app (admin, desenvolvedor,
> testador) consegue conectar a Página e disparar webhooks. A aprovação libera o "Acesso avançado".
>
> **Confirmado em 15/12/2026:** a Graph responde `#200 / 2534048` ("O app não tem acesso avançado à permissão
> instagram_manage_messages") ao pedir a conversa de uma pessoa sem papel no app; a listagem geral só devolve
> "Timeout". Por isso o Direct não importa nem recebe de clientes. O CRM detecta e avisa (`checkAccess` em `server/metaSync.js`).

---

## 0. Situação hoje (02/12/2026)

| Item | Situação |
|---|---|
| Webhooks (page: messages, postbacks, referrals, leadgen, **feed**; instagram: messages, postbacks, **comments**) apontando para a VM | ✅ pronto |
| Página de privacidade e de exclusão de dados no ar | ⚠️ existem, mas com `[PREENCHER]` (razão social/CNPJ, e-mail, cidade) |
| Política cobre **comentários** e **formulários do Lead Ads** | ✅ atualizada (também hospedagem e provedores de IA atuais) |
| URL da política no domínio do site (`riseflow-app.pages.dev/privacidade`) | ✅ redireciona para a política servida pela VM |
| Resposta pública em comentário do **Facebook** | ✅ `pages_manage_engagement` incluída no login (vale após reconectar o Facebook) |
| URI de redirecionamento do OAuth cadastrada | ⚠️ pendente: `https://167-234-229-1.sslip.io/api/meta/oauth/callback` |
| Verificação da empresa (Business Verification) | ❓ conferir em business.facebook.com → Central de segurança |
| Conta de teste do RiseFlow para o revisor | ❌ criar (você cria; e-mail e senha vão só no formulário da Meta) |

---

## 1. Antes de enviar (fazer nesta ordem)

1. **Verificar a empresa** no Gerenciador de Negócios dono do app
   (business.facebook.com → Configurações → Central de segurança → Verificação da empresa).
   Precisa de CNPJ, documento com razão social e endereço, e um site/domínio ou e-mail com domínio.
   Sem isso a Meta não concede Acesso avançado.
2. **Preencher os dados legais** (eu configuro na VM se você me passar os três valores):
   `LEGAL_ORG_NAME` (Razão social + CNPJ), `LEGAL_CONTACT_EMAIL`, `LEGAL_JURISDICTION` (Cidade/UF).
3. **Atualizar a política de privacidade** para citar (posso fazer):
   - comentários públicos dos seus posts (texto, nome de usuário, ID) — usados para enviar a
     mensagem automática no Direct quando o comentário tem a palavra-chave;
   - respostas de formulários do Lead Ads (nome, telefone, e-mail e campos do formulário) —
     salvas como contato no CRM da conta que conectou a Página.
4. **Política no domínio do site:** fazer `riseflow-app.pages.dev/privacidade` e
   `/exclusao-de-dados` redirecionarem para a página da VM (posso fazer com `_redirects` do Cloudflare).
   O ideal a médio prazo é um domínio próprio (ex.: `riseflow.com.br`) — a Meta e os clientes
   confiam mais do que em `sslip.io`.
5. **Configurações básicas do app** (Configurações do app → Básico):
   - Ícone 1024×1024, categoria "Negócios e páginas" (ou "Mensagens"), e-mail de contato;
   - URL da Política de Privacidade e URL de Instruções de exclusão de dados (as do item 4);
   - Domínios do app: `riseflow-app.pages.dev` e `167-234-229-1.sslip.io`;
   - Plataforma "Site": `https://riseflow-app.pages.dev/`.
6. **Login do Facebook → Configurações:** em "URIs de redirecionamento do OAuth válidos" adicionar
   `https://167-234-229-1.sslip.io/api/meta/oauth/callback`.
7. **Acrescentar `pages_manage_engagement`** ao login (posso fazer) — sem ela a resposta pública
   "Te chamei no Direct" falha no Facebook. Se preferir não pedir, desligue a resposta pública nos
   gatilhos do Facebook e não peça a permissão.
8. **Criar a conta de teste do revisor** no RiseFlow (e-mail próprio para isso, senha forte).
   Deixe nela: uma Página do Facebook de teste com Instagram profissional vinculado, um gatilho
   "QUERO" criado e o Agente de Qualificação desligado (para o revisor ver exatamente o Direct do gatilho).
9. **Gravar os vídeos** (seção 4) e **enviar** (seção 5).

---

## 2. Permissões a pedir — em dois envios

Pedir só o que é usado. Permissão sem demonstração no vídeo é motivo nº 1 de reprovação.

**Envio 1 — mensagens e comentários (o que vende o produto):**

| Permissão | Para que o RiseFlow usa | Onde aparece no vídeo |
|---|---|---|
| `pages_show_list` | Listar as Páginas do usuário para ele escolher qual conectar | Tela de escolha da Página após o login |
| `pages_manage_metadata` | Assinar a Página nos webhooks (mensagens, comentários, leads) | Status "Conectado" em Integrações |
| `pages_messaging` | Receber e responder mensagens do Messenger no Chat; enviar a resposta privada a comentários da Página | Mensagem chegando e sendo respondida no Chat |
| `pages_read_engagement` | Ler comentários da Página (webhook `feed`) e listar posts para escolher o gatilho | "Escolher post" no Comente e receba |
| `pages_manage_engagement` *(se adicionada)* | Responder publicamente ao comentário ("Te chamei no Direct") | Resposta aparecendo embaixo do comentário |
| `instagram_basic` | Identificar a conta do Instagram vinculada e listar os posts | Nome do Instagram em Integrações; grade de posts |
| `instagram_manage_messages` | Receber e responder o Instagram Direct no Chat; enviar a resposta privada | Direct chegando e sendo respondido no Chat |
| `instagram_manage_comments` | Receber comentários (webhook `comments`) e responder em público | Comentário "QUERO" → Direct automático |

**Envio 2 — Lead Ads (depois que o 1 for aprovado):**

| Permissão | Para que o RiseFlow usa | Onde aparece no vídeo |
|---|---|---|
| `leads_retrieval` | Buscar as respostas do formulário de anúncio e criar o contato no CRM | Lead de teste entrando em Clientes |
| `pages_manage_ads` | Necessária junto com `leads_retrieval` para assinar `leadgen` na Página | Mesma cena |

Use a "Ferramenta de teste de anúncios de cadastro" da Meta (developers.facebook.com/tools/lead-ads-testing)
para gerar o lead de teste no vídeo.

---

## 3. Textos prontos para o formulário (em inglês — a revisão é feita em inglês)

**Descrição geral do app (App Review → "Tell us about your app"):**
> RiseFlow is a CRM and customer-service platform for small local businesses in Brazil
> (clinics, salons, gyms, real-estate agents). A business owner connects their Facebook Page and
> Instagram professional account so that customer messages from Messenger and Instagram Direct
> arrive in one shared inbox, where the team replies and organizes leads in a sales pipeline.
> The business can also create "comment keyword" triggers: when someone comments a keyword
> (e.g., "QUERO", meaning "I want it") on the business's own post, RiseFlow sends one private
> reply to that comment with the requested information. We only access Pages and Instagram
> accounts that the business explicitly connects, and only act on their own posts and conversations.

**`pages_show_list`**
> After Facebook Login, we list the Pages the user manages so they can choose which Page to
> connect to RiseFlow. Only the selected Page is stored.

**`pages_manage_metadata`**
> We subscribe the connected Page to our webhook (messages, messaging_postbacks, feed, leadgen) so
> that new messages, comments and leads reach the business's RiseFlow inbox in real time.

**`pages_messaging`**
> Messages sent to the business's Page on Messenger appear in the RiseFlow inbox, and the business's
> agents reply from there within the 24-hour standard messaging window. We also use it to send one
> private reply to a comment on the Page's own post when the comment contains the keyword configured
> by the business.

**`pages_read_engagement`**
> We receive comments on the connected Page's posts (feed webhook) to detect the business's keyword,
> and we read the Page's recent posts so the business can choose which post a keyword trigger applies to.

**`pages_manage_engagement`** *(se pedir)*
> After sending the private reply, we optionally post a short public reply under the same comment
> (e.g., "Check your inbox!"), with text written by the business.

**`instagram_basic`**
> We read the connected Instagram professional account's id and username to show the connection
> status, and list its recent media so the business can choose which post a keyword trigger applies to.

**`instagram_manage_messages`**
> Instagram Direct messages sent to the business arrive in the RiseFlow inbox and are answered by the
> business's agents within the 24-hour window. We also send one private reply to a comment on the
> business's own post when the comment contains the business's keyword. The reply has a button; only after
> the person taps it do we send the requested content, checking whether they follow the business
> (is_user_follow_business) when the business chose to offer it to followers only.

**`instagram_manage_comments`**
> We receive comments on the business's own Instagram posts (comments webhook) to detect the keyword
> the business configured, and optionally reply publicly to that comment with text written by the business.

**`leads_retrieval`** / **`pages_manage_ads`** (envio 2)
> When someone submits a Lead Ad form on the business's Page, we retrieve the lead (name, phone, email
> and form answers) and create the contact in the business's RiseFlow CRM so the team can follow up.
> pages_manage_ads is required to subscribe the Page to the leadgen webhook.

---

## 4. Roteiro do vídeo (gravação de tela)

Regras que evitam reprovação:
- Grave **o fluxo inteiro**, sem cortes nos pontos-chave: login no RiseFlow → "Conectar" → janela da
  Meta pedindo as permissões → aceitar → uso de cada permissão.
- Mostre o **lado do cliente final** também (celular ou outra janela com Instagram/Messenger).
- A tela do RiseFlow é em português: **coloque legendas em inglês** (ou narração) explicando cada passo.
- 1080p, cursor visível, sem senhas na tela (digite a senha com o campo oculto).
- Um vídeo por envio está ok, desde que cada permissão apareça; anote os minutos no formulário.

**Vídeo do envio 1 (~4–6 min):**

| Tempo | Cena | Legenda sugerida |
|---|---|---|
| 0:00 | Abrir `riseflow-app.pages.dev`, entrar com a conta de teste | "Business owner logs in to RiseFlow" |
| 0:20 | Integrações → Facebook → **Conectar** | "Connecting the business's Facebook Page" |
| 0:30 | Janela da Meta: escolher a Página, mostrar a lista de permissões, **Continuar** | "pages_show_list, pages_messaging, pages_manage_metadata, pages_read_engagement requested" |
| 1:00 | Integrações mostra "Conectado (nome da Página)" | "Page connected and subscribed to webhooks (pages_manage_metadata)" |
| 1:10 | Repetir para o Instagram | "instagram_basic, instagram_manage_messages, instagram_manage_comments" |
| 1:40 | No celular, mandar mensagem para a Página no Messenger → aparece no **Chat** → responder → resposta chega no celular | "Messenger message received and answered (pages_messaging)" |
| 2:20 | Mesmo teste no Instagram Direct | "Instagram Direct received and answered (instagram_manage_messages)" |
| 3:00 | **Comente e receba** → Novo gatilho → palavra QUERO → **Escolher post** (grade de posts) → Salvar | "Business creates a keyword trigger; recent posts listed (instagram_basic / pages_read_engagement)" |
| 3:40 | No celular, comentar "QUERO" no post → o Direct chega na hora com o botão → tocar no botão → confere se segue o perfil → recebe o link → a resposta pública aparece no comentário | "Comment detected (instagram_manage_comments) → one private reply sent" |
| 4:20 | Repetir o comentário na Página do Facebook | "Page comment (feed) → private reply via Messenger (pages_messaging, pages_manage_engagement)" |
| 4:50 | Voltar ao RiseFlow: funil "Comentários → Directs → Responderam" atualizado; conversa no Chat | "Results shown to the business" |

**Vídeo do envio 2 (~2 min):** login → Integrações (Página já conectada) → ferramenta de teste de
Lead Ads da Meta → enviar lead de teste → o lead aparece em **Clientes** com nome/telefone/e-mail.

---

## 5. Instruções para o revisor (campo "Testing instructions")

> 1. Open https://riseflow-app.pages.dev and sign in with the test account:
>    email: `<e-mail da conta de teste>` / password: `<senha>`  *(preencha só no formulário da Meta)*
> 2. Go to "Integrações" (Integrations) in the left menu and click "Conectar" on Facebook, then on
>    Instagram. Log in with your Facebook test user and select a Page you manage (with an Instagram
>    professional account linked).
> 3. Send a message to that Page on Messenger / Instagram Direct. It appears in "Chat"; reply from there.
> 4. Open "Comente e receba" (Automação → Comente e receba), click "Novo gatilho", keep the keyword
>    "QUERO", click "Escolher post" to pick a post, and save.
> 5. Comment "QUERO" on that post from another account: a private reply arrives in Direct/Messenger
>    within seconds, and the counters on the page update.
> The interface is in Portuguese; the screencast has English captions for every step.

---

## 6. Depois da aprovação

1. Painel do app → alternar de **Desenvolvimento** para **Ao vivo**.
2. Reconectar Facebook e Instagram em Integrações (o token passa a ter o acesso avançado).
3. Testar com uma conta **sem** papel no app: comentar "QUERO" e conferir o Direct.
4. Responder à **Avaliação de proteção de dados** quando a Meta pedir (anual para Acesso avançado)
   e manter política/URLs no ar — a Meta revalida periodicamente.

## 7. Motivos comuns de reprovação (e como evitar)

- **Permissão não demonstrada no vídeo** → cada linha da tabela da seção 2 precisa de uma cena.
- **Revisor não consegue entrar ou testar** → conta de teste funcionando, sem 2FA, com instruções claras.
- **Política de privacidade incompleta** (placeholders, não cita os dados usados) → itens 2 e 3 da seção 1.
- **Pedir permissão "por garantia"** → pedir só as da tabela; Lead Ads em envio separado.
- **Mensagem promocional fora da janela de 24 h** → o RiseFlow já bloqueia; não mostrar envio em massa no vídeo.
