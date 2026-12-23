# Cortes de podcast: análise das referências (quadro a quadro)

Base da nova habilidade **Corte de podcast** do editor. Fonte: pasta `REFERENCE PODCAST` do dono
(Drive). Cada vídeo foi:

- **transcrito** com o tempo de cada palavra (Whisper medium);
- olhado **quadro a quadro** em folhas de contato de 2 quadros/s, e de 10 quadros/s nos ganchos e
  nas transições;
- medido em **cortes de câmera** (detecção de cena do FFmpeg, cruzada com as frases) e em **som**
  (volume de fala × pausas, picos fora da fala, LUFS).

> **Analisados: 11 de 11.** Os 5 primeiros na v1.141; os 6 de entrevista (que o Drive não entregava)
> chegaram depois e estão em **"As 6 entrevistas (v1.150)"**, no fim.

## Resumo em números

| Vídeo | Duração | Planos | s/plano | Fala (pal/s) | Volume | Fundo nas pausas |
|---|---|---|---|---|---|---|
| 01 Conteúdo com emoção (pt-BR) | 18,4 s | 4 | 4,1 | 3,4 | −14,2 LUFS | −39 dB → trilha quase inaudível |
| 02 Quality over quantity | 26,4 s | 13 | 2,0 | 3,7 | −17,1 LUFS | −19 dB → trilha alta + efeitos o tempo todo |
| 03 A carta do irmão | 40,4 s | 7 | 5,5 | 4,4 | −16,1 LUFS | −62 dB → **silêncio**, sem trilha |
| 04 Conselho ao eu mais novo | 11,5 s (loop) | 3 + CTA | ~3,3 | 4,0 | −14,6 LUFS | −20 dB → trilha ~6 dB abaixo da fala |
| 05 Prata (Kiyosaki) | 35 s + 2 s de créditos | 14 | 2,4 | 3,4 | −25,1 LUFS | −28 dB → trilha ~6 dB abaixo |

**Onde caem os cortes de câmera:**
- **No fim de uma frase**: em 25 de 34 cortes, até 0,35 s da fronteira; em geral até 0,1 s.
- **No meio de uma frase**: são as entradas e saídas de **B-roll ou gráfico**. Elas caem **na
  palavra que o gráfico mostra**, não no fim da frase.
- **Regra:** troca de câmera fica no fim da frase; inserção de imagem fica na palavra-chave.

---

## 01 — "Conflito e mudança" (pt-BR, uma pessoa)

Transcrição: *"Quando eu te pergunto, o que desperta as emoções nas pessoas? Conflito e mudança
é um princípio que faz a mente guardar aquele momento. Então, se você quer despertar emoção, se
você quer fazer o seu público engajar no seu conteúdo, ter um choque emocional, isso é criar
conteúdo com base em princípios."*

| Tempo | Imagem | Texto / som |
|---|---|---|
| 0,0–3,4 | close médio, câmera única | **gancho = pergunta direta ao espectador** ("Quando eu **te pergunto**…") |
| 3,9–5,9 | mesmo plano, reenquadres leves | **resposta seca**: "Conflito e mudança" |
| 5,9–7,9 | **B-roll gráfico**: cérebro 3D em fundo escuro com sombra de folhas; 1º quadro com flash vermelho | "faz a mente **guardar aquele momento**" (o cérebro ilustra a palavra *mente*) |
| 7,9–16,5 | volta ao rosto | **aplicação** ("se você quer despertar emoção…") |
| 16,5 | **transição de desfoque** (blur) num corte seco | — |
| 16,6–18,4 | rosto | **fecho = tese** ("criar conteúdo **com base em princípios**") |

**Legenda em dois níveis:**
- **palavra-ponte**: pequena, branca e fina, acima ("Quando eu", "as emoções", "guardar
  aquele");
- **palavra-chave**: GRANDE, **dourada**, bold ("Te pergunto", "mudança", "Momento",
  "conteúdo"). Entra apagada (cerca de 40%) e **acende** em cerca de 0,5 s;
- **palavras comuns**: uma por vez, brancas.
- **Posição**: 55% da altura, sobre o microfone.

**Estrutura:** pergunta → resposta curta → explicação → aplicação → tese. É o modelo
"**pergunta-resposta-princípio**".

## 02 — "Quality over quantity" (inglês, 2 pessoas, edição premium preto/vermelho)

| Tempo | Imagem | Texto / som |
|---|---|---|
| 0,0–1,6 | convidado A, close, fundo vermelho; **ícone 3D do YouTube** com brilho ao dizer "YouTube" | gancho: "Even with YouTube, it's not like you put out…" |
| 1,6–1,8 | **quadro de textura de filme riscado** (transição suja, ~0,15 s) | — |
| 1,8–2,9 | **colagem de B-roll**: blocos de vídeo entram um a um a cada ~0,1 s; título serifado vermelho "LOADS OF" + "CONTENT" com brilho e **sublinhado vermelho** | "loads of content" |
| 2,9–5,3 | volta ao A, com punch-in | "but it seems to be very much **High Quality**" (partículas na palavra) |
| 5,3–9,6 | **rosto da pessoa B num CÍRCULO** com borda vermelha + "~~Quality~~ → **Quantity**" em caixa vermelha | **ponto de vista em contraste**: a correção na tela mostra a opinião |
| 7,5–8,2 | relógio 3D + "wins every single **TIME**" (vermelho com brilho) | — |
| 9,6–11,6 | **cartão de apresentação**: foto recortada num card inclinado que endireita, nome "Luke Belmar", faixa diagonal vermelha, **grade (grid)** ao fundo | apresenta quem fala na 1ª fala dele |
| 11,6–15,6 | rosto B; **contador de seguidores** animado (3 → 303 → 3001 → 124 → 2817) num balão vermelho de notificação; "**GUY**", "**CHASING**" | ironia visual do "não quero correr atrás de likes" |
| 15,6–17,9 | **B-roll em CARD arredondado** (caneta e caderno) sobre grid + faixa vermelha | "I want to **INCORPORATE** this" |
| 17,9–21,8 | rosto; **legenda ao lado da cabeça** ("into my **LIFE**") | a legenda muda de lugar para não cobrir o rosto |
| 21,8–25,3 | **B-roll card**: mãos quebrando corrente com partículas | "Not a slave to **YOUTUBE** or **INSTAGRAM**" (cor de cada marca) |
| 25,3–26,1 | rosto + "every single time" com sublinhado vermelho; **glitch** de linha | fecha repetindo a frase do meio: **eco** |

- **Legenda:** **serifada fina** (estilo didone) branca para a frase; **sans bold vermelha com
  brilho** para a palavra-chave; palavra destacada numa **caixa branca** com texto vermelho.
- **Ritmo:** algo novo na tela a cada 1,5–2 s.
- **Visual:** paleta fixa (preto, vermelho, branco), grid em todos os B-rolls, B-roll sempre
  dentro de **card** com cantos arredondados (nunca em tela cheia).
- **Som:** a trilha fica no nível da fala durante as pausas (cama sonora densa, com efeitos nas
  transições).

## 03 — "A carta do irmão" (inglês, entrevista estilo cinema)

| Tempo | Imagem | Texto |
|---|---|---|
| 0,0–1,7 | **plano aberto do entrevistador** | gancho = **pergunta pessoal**: "You're an older brother of three." |
| 1,7–3,3 | **close de perfil do entrevistador** | "What role do you think you've played in their lives?" |
| 3,3–7,7 | convidado, plano médio frontal | "…celebrity… a whole different set of pressures" |
| 7,7–13,0 | **close lateral mais apertado** do convidado | "particularly living in Dallas… it was tough on them" |
| 13,0–14,6 | entrevistador de perfil → plano com o **ENVELOPE** na mão | **virada**: "Bryan wrote you a letter" |
| 14,6–37,7 | **plano único de 23 s**: o convidado **lê a carta**, sem nenhum corte | "July 2005 is the lowest moment in my life… wanting to end it… I wouldn't be here today… 1200 miles from Pittsburgh… I love you" |
| 37,7–40,4 | **sem legenda**: o convidado olha para cima, aperta os lábios, sorri contido | **o clímax é a reação**, não a fala |

- **Formato:** o vídeo horizontal vira um quadro de cerca de 4:5 com **cantos arredondados**,
  centralizado numa tela 9:16 **preta**. Sem zoom e sem efeitos: estilo documentário.
- **Legenda:** **serifada pequena** (estilo Garamond), 1–2 palavras, no terço de baixo **do
  quadro**. A **cor mostra quem fala**: dourado = entrevistador, branco = convidado.
- **Cortes:** todos no fim da frase (6 de 6, até 0,35 s). Na troca de assunto, a câmera vai do
  plano aberto para o close.
- **Som:** **sem trilha** (as pausas ficam a −62 dB). O silêncio é a escolha de edição.
- **Estrutura:**
  - **pergunta** que planta a relação (irmão);
  - **contexto** (fama pesa na família);
  - **objeto da virada** (a carta);
  - **revelação** (tentou tirar a própria vida);
  - **gratidão** e **reação muda**.
  Termina na emoção, sem chamada para ação.

## 04 — "Conselho ao eu mais novo" (inglês, reel de 11,5 s gravado da tela, tocando 2 vezes)

| Tempo (no ciclo) | Imagem | Texto |
|---|---|---|
| 0,0–1,0 | **plano médio-aberto** (braços na mesa, fundo azul) | "if I could **go back**" |
| 1,0–2,0 | **B-roll de clima**: vista de cima, pessoa sozinha na faixa de pedestres, luz fria azul | "I'd tell me **younger**" (azul itálico, **cor da palavra = cor do B-roll**) |
| 2,0–10,0 | **CLOSE EXTREMO** (testa cortada, olhos no topo, boca no centro) | conselho em 3 frases |
| 10,0–11,5 | **tela preta de chamada para ação** (CTA) ("@editwithden / Follow + "PODCAST" for a Collab!") | — |

- **Legenda em bloco empilhado:**
  - as palavras da frase se acumulam em 2–4 linhas, com **tamanhos diferentes por peso** (pequenas
    "you're / to / do", grandes "going / pretty / need / always");
  - cada palavra entra com mola;
  - quando a frase termina, o bloco some.
- **Cor por sentido:**
  - dourado = positivo ("great things", "**be yourself**" em itálico sublinhado);
  - vermelho = negação ("do not", "great" riscado);
  - branco itálico sublinhado = palavra final ("**enough**").
- **Ponto de vista em 3 tempos:** promessa ("you're going to do some pretty great things") →
  **negação** ("but you do not need to be great") → **resolução** ("all you have to do is be
  yourself, that will always be enough").
- **Câmera:** do plano aberto para o close extremo exatamente quando começa o conselho
  (intimidade).

## 05 — "A melhor aplicação é a prata" (inglês, Kiyosaki + apresentador)

| Tempo | Imagem | Texto |
|---|---|---|
| 0,0–2,8 | close com **moeda de prata na mão**, **aproximação lenta** (~1,0 → 1,15 em 2 s) | gancho = **superlativo**: "the **best** investment in the world **today**" |
| 2,8–5,6 | **gráfico de comparação** em fundo azul com grid: casa na mão, barris, botijões, cada um entrando pela direita | "better than real estate, better than **oil**, better than **gas**" (cor de cada objeto) |
| 5,6–6,3 | rosto + **gráfico de linha verde subindo** + barras de prata 3D | **resposta**: "is **silver**" |
| 6,3–7,3 | **reação do apresentador** (1 s) | "All right." |
| 7,3–13,9 | convidado, close lateral e punch-ins | "I'm giving you early **warning**" (serifado itálico **vermelho** = alerta) |
| 12,3–15,0 | **nota de dólar** na mão + "Down" vermelho 3D + **seta caindo**; corte para **plano aberto lateral** com o gráfico caindo por cima | "this is going **down**" |
| 15,0–20,3 | planos abertos alternando apresentador / convidado | "I hear you" / "the **Rupee** goes **down** with it" |
| 20,3–29,3 | close com a moeda + linha verde subindo | **chamada para ação da tese**: "get **silver today**… best investment of all… this is **$35 US**" |
| 29,3–32,9 | close do apresentador | "Do you have **life advice**?" |
| 32,9–34,3 | convidado: "**That's it.**" | **fecho com humor** (resposta seca = punchline) |
| 35–37 | tela preta "Edited by rida.visual" | — |

- **Legenda 3D grande no alto** (25–35% da altura):
  - sans pesada com **degradê branco → azul aço** e sombra;
  - empilhada, com tamanho por importância;
  - mistura **sans pesada + serifada itálica fina**: "Best / investment in the world /
    *Today*".
- **Câmeras:** 3 ângulos (close do convidado, close do apresentador, plano aberto lateral). O corte
  acontece na **troca de quem fala** ou na **troca de argumento**.
- **Objetos na mão** (moeda, nota): a edição usa o objeto como âncora e desenha gráfico ao redor
  dele.

---

## Padrões comuns (o que vira regra)

### 1. Gancho (0–3 s)

| Tipo | Exemplo | Quando usar |
|---|---|---|
| **Pergunta ao espectador** | "Quando eu te pergunto, o que desperta…?" (01) | ensinamento |
| **Pergunta pessoal do entrevistador** | "You're an older brother of three…" (03) | história e emoção |
| **Superlativo / afirmação forte** | "The best investment in the world today" (05) | opinião e venda |
| **Condicional de reflexão** | "If I could go back…" (04) | conselho |
| **Contradição** | "Even with YouTube, it's not like you put out loads…" (02) | opinião contrária |

- O gancho é sempre **a primeira frase do corte**, nunca uma vinheta. A primeira palavra de peso
  aparece **em até 0,3 s** (0,0 s em 01, 02 e 05).
- Quando a melhor frase está no meio da fala, o editor **começa por ela** e depois volta ao
  contexto (frase de abertura).

### 2. Como a história se desenrola

Há três arcos, e a habilidade escolhe pelo tipo de trecho:

1. **Pergunta → resposta curta → explicação → aplicação → tese** (01, 05). Para ensinamento,
   autoridade e venda.
2. **Promessa → negação → resolução** (02, 04). Contraste: o ponto de vista aparece pelo
   **"não é X, é Y"** ("~~Quality~~ → Quantity", "do not need to be great → be yourself"). Para
   opinião.
3. **Pergunta → contexto → objeto da virada → revelação → reação** (03). Para história e emoção.

O fim é sempre um de três:
- **tese repetida (eco)**: 01 "com base em princípios", 02 "every single time";
- **punchline**: 05 "That's it.";
- **reação muda**: 03.

CTA só em tela própria **depois** do fim (04, 05), nunca no meio.

### 3. Como o palestrante coloca o ponto de vista

- **Fala direta ao "você"**: te pergunto, se você quer, you're going to.
- **Contraste explícito**: but, not X but Y, better than… better than… is silver.
- **Prova na mão**: moeda, nota, carta. O corte mostra o objeto em close.
- **Repetição**: every single time, better than × 3.
- **A edição reforça o ponto de vista com:**
  - a palavra do contraste **riscada ou corrigida** na tela;
  - **cor por sentido** (dourado = positivo, vermelho = negação ou alerta);
  - **reação do outro** (1 s do apresentador concordando).

### 4. Câmeras

- **Troca de câmera no fim da frase**, até 0,1 s (25 de 34 cortes medidos). Nunca no meio de palavra,
  exceto na entrada de B-roll.
- **Duração do plano por estilo:**
  - 2,0–2,4 s nos cortes "dinâmicos" (02, 05);
  - 4–5,5 s nos "conversa / documentário" (01, 03).
  - Em momento de emoção o plano **segura** (23 s em 03).
- **Escala de intimidade:**
  - plano aberto para situar;
  - close na opinião;
  - **close extremo** no conselho ou na revelação (04, 03).
- **Quem não fala também aparece:** **reação de 1 s** do apresentador ("All right", "I hear you",
  "ok") a cada ~10 s. Dá respiro e validação.
- **Entrevistador na pergunta, convidado na resposta**, com a **cor da legenda** marcando quem fala
  (03).
- **Movimento:** aproximação lenta no gancho (05), punch-in leve nas trocas de frase (01, 02). Nos
  cortes dramáticos (03), nenhum movimento.

### 5. Legendas (4 famílias vistas)

| Família | Fonte | Posição | Destaque |
|---|---|---|---|
| **Dois níveis** (01) | sans fina + sans bold grande | 55% | palavra-chave dourada que "acende" |
| **Serifada premium** (02) | serifada didone fina + sans bold | 55–65%, ou ao lado da cabeça | vermelho com brilho, caixa branca, risco/correção |
| **Documentário** (03) | serifada pequena | terço de baixo do quadro | cor = quem fala (dourado / branco) |
| **Bloco empilhado** (04) | sans bold de tamanhos variados | sobre a boca/queixo | cor por sentido, itálico sublinhado no fim |
| **3D no alto** (05) | sans pesada com degradê + serifada itálica | 25–35% | cor do objeto citado |

Em todas, as palavras **entram uma a uma, no tempo da fala**, com 1–3 palavras novas por vez. A
palavra-chave ocupa de 2× a 3× o tamanho das outras.

### 6. B-roll e gráficos

- **Literal à palavra**: cérebro em "mente", relógio em "time", casa / óleo / gás, seta caindo em
  "down", contador de seguidores em "chasing follows".
- **Duração:** de 1,0 a 2,5 s. Entra e sai **na palavra**.
- **Formato:**
  - tela cheia em fundo escuro (01);
  - **card com cantos arredondados sobre grid** (02);
  - **gráfico sobre o próprio vídeo** (05: linha subindo/caindo, ícone ao lado do rosto).
- **Apresentação de pessoa:** cartão com foto e nome na 1ª fala dela (02), ou rosto num círculo
  (02).
- **Transições:**
  - corte seco (maioria);
  - flash de cor (01);
  - desfoque (01);
  - textura de filme / glitch de 0,1–0,2 s (02).

### 7. Som

| Estilo | Trilha | Efeitos |
|---|---|---|
| Dinâmico premium (02) | alta, cama constante | em todas as entradas de gráfico |
| Conversa / conselho (04, 05) | ~6 dB abaixo da fala | poucos |
| Ensinamento (01) | quase inaudível (−39 dB nas pausas) | raros |
| Documentário / emoção (03) | **nenhuma** | nenhum: o silêncio é a edição |

Volume final entre −14 e −17 LUFS. A exceção é o 05 (−25 LUFS), baixo demais.

### 8. Final

- **Eco da tese**, **punchline** ou **reação muda**.
- A tela de CTA ou créditos é **separada** (preta, 2–3 s), depois do fim.
- Os cortes "loopáveis" (04) terminam na mesma energia do começo.

---

## O que o Riseframe já tem × o que falta

| Padrão | Hoje no Riseframe | Falta para a habilidade |
|---|---|---|
| Escolher o trecho (gancho, história, opinião, ensinamento) | `clipSelect.js` (IA + regras, objetivo, contexto) | escolher o **arco** (pergunta-resposta, contraste, revelação) e **puxar a frase-gancho para o começo** |
| Trocar para quem fala | `reframe.js` (2 pessoas, corte seco na troca) | cortar **só no fim da frase**; **reação de 1 s** do outro; escala aberto → close → close extremo por momento |
| Ritmo de corte por referência | `refAnalyze.js` (mede cortes e câmera das referências) | usar as 5 medidas acima como **perfis prontos** (dinâmico 2 s, conversa 4–5 s, documentário segura) |
| Legenda com palavra-chave | `captionKeyword.js`, `kinetic.js`, estilos | **dois níveis** (ponte pequena + chave grande que acende); **bloco empilhado** com tamanho por peso; **cor por sentido** (positivo / negação / alerta); **cor por quem fala** |
| B-roll literal | `broll.js` + bancos de imagem | **card arredondado sobre grid**; **gráfico de linha subindo/caindo**; **comparação em carrossel**; **cartão com nome** da pessoa; **contador animado** |
| Transições | `transitions.js` | **textura de filme / glitch curto**, **flash de cor**, desfoque já existe |
| Trilha e efeitos | trilha gerada / acervo, sons reais | **trilha por estilo** (densa, −6 dB, quase muda, nenhuma) |
| Formato documentário | — | quadro **4:5 com cantos arredondados** em tela preta |
| CTA/créditos | textos | **tela final separada** de 2–3 s |

## Proposta da habilidade "Corte de podcast"

Uma opção nova no assistente e em **Podcast / Cortes**. O usuário escolhe **o estilo** e a
habilidade monta o corte:

1. **Seleção com arco:** acha os trechos e classifica o arco (pergunta-resposta, contraste ou
   revelação). A melhor frase vira o gancho dos 0–3 s; a fala anterior entra depois, se precisar
   de contexto.
2. **Plano de câmeras:**
   - corte no fim da frase;
   - quem fala na tela;
   - reação de 1 s do outro a cada ~10 s;
   - aberto na pergunta, close na opinião, close extremo no conselho ou na revelação;
   - aproximação lenta no gancho;
   - no momento emocional, o plano segura (sem corte e sem efeito).
3. **Legenda do estilo:** dois níveis, serifada premium, documentário, bloco empilhado ou 3D no
   alto, com cor por sentido e cor por quem fala.
4. **Gráficos na palavra:**
   - ícone ou B-roll literal de 1–2,5 s (card sobre grid ou tela cheia);
   - gráfico subindo/caindo para números e mercado;
   - comparação em carrossel para "melhor que X";
   - risco/correção para "não é X, é Y";
   - cartão com o nome na 1ª fala de cada pessoa.
5. **Som do estilo:** cama densa com efeitos, −6 dB, quase muda ou silêncio.
6. **Fim:** eco da tese, punchline ou reação muda. Tela de CTA separada (opcional).

**Estilos prontos, tirados das referências:**
- **Dinâmico premium** (02);
- **Autoridade 3D** (05);
- **Ensinamento dourado** (01);
- **Conselho íntimo** (04);
- **Documentário** (03).

## O que entrou (v1.141)

A habilidade **🎙️ Corte de podcast** (`shared/podcastCut.js`), com os 5 estilos acima, no
assistente (Motion tipográfico → Corte de podcast → estilo) e no editor (Gráficos → Motion
tipográfico). Junto, o **B-roll coerente com a fala** (`shared/brollAnchor.js`): a imagem entra na
palavra, vira cena filmável e fica de fora em relato sensível. Testes em
`server/test/podcastCut.test.js` (contas, os trechos reais das referências e o vídeo final pelos
pixels). Fica para quando chegarem os 6 vídeos que faltam: cartão com o nome da pessoa (precisa do
nome), reação do outro participante (precisa de duas câmeras/pessoas no quadro) e contador animado.

---

## As 6 entrevistas (v1.150)

Cinco são da mesma escola de edição (Nvidia, Luck, America, Katt Williams, Zelenskyy). A do desafio
dos $5 é outra: explicativa.

| Vídeo | Duração | Planos | s/plano | Fala (pal/s) | Apresentador fala | Volume |
|---|---|---|---|---|---|---|
| 06 Spy into Nvidia (3 pessoas) | 94 s | 41 | 2,2 | 3,4 | 29% | −20,0 LUFS |
| 07 Make your own luck | 106 s | 51 | 2,1 | 3,6 | 23% | −16,7 LUFS |
| 08 Can America be fixed | 92 s | 51 | 1,8 | 4,0 | 20% | −17,5 LUFS |
| 09 Katt Williams | 100 s | 46 | 2,1 | 3,1 | 22% | −17,4 LUFS |
| 10 $5 change your life | 97 s | 16 | 6,1 | 3,6 | 15% | −18,4 LUFS |
| 11 Zelenskyy | 119 s | 28 | 4,1 | 2,5 | 16% | −14,2 LUFS |

128 de 227 cortes (56%) caem a até 0,35 s do fim de uma frase; os outros são entradas de B-roll,
gráfico ou reação no meio da fala.

### O que se repete (medido quadro a quadro)

1. **Legenda que ACUMULA em escada.** Não troca palavra: cada uma entra no instante da fala (do
   desfoque ao nítido, ~0,2 s; no Zelenskyy ~0,35 s) e fica até o fim da frase, quando o bloco some
   inteiro. 3 a 5 linhas quase encostadas, de 57% a 78% da altura. A 1ª linha encosta na esquerda, a
   última na direita. Palavras de ligação finas; a palavra forte grande, alternando grossa larga,
   itálica e serifa Garamond. Alterna blocos em MAIÚSCULAS justificadas e em minúsculas em escada; no
   relato (Zelenskyy) quase só minúsculas.
2. **Cor = quem fala.** Apresentador sempre amarelo (#FFC64A); convidado branco; com 3 pessoas, cada
   uma tem a sua. Por cima disso, vermelho na dor/negação ("sickness", "impossible", "war", "death") e
   verde no bem ("luckier", "help", "economy").
3. **Duas legendas.** Com a pessoa na tela, a empilhada. Com B-roll, gráfico ou cartão, uma legenda
   pequena de 2 linhas a ~75%, na cor de quem fala.
4. **Gancho em caixa** nos primeiros 2,3–2,9 s: 2–3 linhas da mesma largura, a palavra forte
   colorida, muitas vezes sobre a tela dividida das duas pessoas com uma linha de luz.
5. **Cartão de nome** na 1ª fala longa: a câmera empurra a pessoa para o lado, o nome acende em neon
   no espaço vazio (inclinado, em escada) e a função é **datilografada** com cursor.
6. **Degradê preto** embaixo o tempo todo (de ~42% da altura até quase preto).
7. **Reação de quem ouve**: ~1 s, calado, a cada 9–20 s.
8. **B-roll escurecido e dessaturado** (preto e branco no relato); data/lugar em neon datilografado
   ("KYIV, UKRAINE 24/02/2022").
9. **Explicativo ($5)**: título em caixa branca por 5 s, legenda de até 2 palavras no centro, clarão
   de luz na virada e um **painel escuro** que mostra cada número quando é dito (14 TEAMS → $5 → 2
   HOURS → 3 MINUTES) com as etapas se acendendo embaixo.

### O que entrou no editor

| Referência | Virou |
|---|---|
| 06–09 | Estilo **Entrevista cinematográfica** |
| 11 | Estilo **Relato íntimo** |
| 10 | Estilo **Explicação em etapas** |

Módulos: `shared/podcastStack.js` (peças), `shared/podcastCut.js` (estilos e plano),
`server/src/pipeline/speakers.js` + `speaker_embed.py` (quem fala), `withReactions` em `reframe.js`.

**Quem fala, pela voz.** Impressão da voz de cada fala (CAM++ do WeSpeaker, Apache-2.0, 29 MB, baixado
na 1ª vez e conferido por SHA-256) e agrupamento em 1 a 3 pessoas. O gabarito foi a cor da legenda das
próprias referências: **95,2%** do tempo na cor certa nos vídeos inteiros e **96,3%** em trechos de 30 s;
a 2ª voz passou despercebida em 2 de 62 trechos e nenhuma pessoa foi inventada em 6 trechos de uma
voz só. O apresentador (quem fala menos e pergunta mais) saiu certo nos 6. Uma primeira versão só com
MFCC, sem o modelo, acertava 56–85% e foi descartada. Sem Python ou sem o modelo, a edição segue com
uma cor só; dá para trocar apresentador ⇄ convidado no editor.

**Diferenças em relação às referências:** o nome fica na frente da pessoa (lá ele é encaixado no
cenário); a tela dividida do gancho e as colagens/ilustrações sob medida não são geradas; a reação de
quem ouve só entra quando o vídeo aberto mostra as duas pessoas.

## Vários cortes, cada um no modelo (v1.151)

O formato **Podcast / Cortes** escolhia os trechos, mas entregava cada um só com legenda, cor e
enquadramento. Agora cada corte passa pela edição completa do estilo (o mesmo pipeline do vídeo único).

- **Tela só de cortes:** modelo de edição, quantos cortes (1, 3, 5, 8 ou o vídeo inteiro), duração
  (curto, médio, longo: as referências têm de 92 a 119 s), nomes, trilha e chamada final.
- **Automático** (`pickClipStyle`): 3 ou mais números em sequência → Explicação em etapas; história
  pesada → Relato íntimo; conselho → Conselho íntimo; dinheiro e mercado → Autoridade 3D; ensinamento →
  Ensinamento dourado; o resto → Entrevista cinematográfica.
- **Quem fala** é achado uma vez só, nos trechos escolhidos: a pessoa tem a mesma cor em todos os cortes.
- **Título próprio** em cada corte: o da IA ou a frase mais forte. Só com frases compridas, vale o fecho
  forte ("…love to talk about is the $5 challenge" → "THE $5 CHALLENGE").
- **Relato e Documentário** guardam as pausas (só sai silêncio acima de 1,1 s).
- **Editar** abre o corte na timeline já com o mesmo modelo, em camadas.
- Se o modelo falhar num corte, ele sai só com legenda e cor, com aviso no cartão.
