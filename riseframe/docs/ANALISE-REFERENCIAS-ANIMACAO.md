# Análise das referências de animação (estilos minimalista e cinético)

Feita a partir de quadros (um por quadro de vídeo, em grades de miniaturas), das diferenças
entre quadros (para achar o instante de cada animação) e de uma transcrição palavra por palavra
com reconhecimento offline (`pocketsphinx`, modelo em inglês: a precisão é baixa, mas o **tempo**
de cada palavra é o que importa para sincronizar). Na produção o app usa o Whisper.

## 1. Onde as animações entram em relação ao roteiro

| Referência | Ritmo das palavras | Quando algo muda |
|---|---|---|
| Minimalista (3 vídeos: "Faith-filled", "Meal prep", "Fresh mood") | ~0,27 s por palavra | a cada frase; cartão/lista a cada 2–3 frases |
| Cinético "cooking/editing" (vertical, 14 s) | ~0,10 s por letra (máquina de escrever) | troca de cena a cada ~2 s; transição diagonal |
| Cinético "NEW ENERGY" (6 s) | ~0,10 s por letra (deslize) | panorâmica a cada palavra |
| Cinético "Creative" (15 s) | ~0,5 s por palavra; câmera a cada ~3 s | troca de fundo (cor) a cada ~3 s |
| Imagem "Make it you|" | letra a letra com cursor piscando | — |

Regra geral: **a animação começa no instante da palavra falada** (margem de ~0,03–0,05 s antes),
nunca no início da frase.

## 2. Composição do design

- **Tipografia:** grotesca bold (Inter 700/900), sem serifa; itálico só como acento.
- **Pílula / caixa colorida** atrás da palavra-chave (azul no minimalista, verde-teal no cinético).
- **Cartões** brancos com cantos arredondados, sombra suave, inclinação de 0,08 rad que assenta.
- **Fundo:** navy com manchas suaves (minimalista); cor sólida que muda a cada cena — claro,
  verde-teal, laranja, preto e gradiente roxo→teal (cinético).
- **Detalhes:** colchetes finos nos cantos, barras de código, objeto 3D/recorte do assunto.

## 3. Lógica das animações (duração e sensação)

| Animação | Duração | Sensação |
|---|---|---|
| Palavra sobe com desfoque (`rise`) | 0,30 s | limpa, editorial |
| Letra sobe (`rise`), intervalo entre letras | 0,30 s; 0,045 s | ritmo de título |
| Letra desliza de lado com rastro (`slide`) | 0,28 s; 0,03 s | energia, velocidade |
| Máquina de escrever com cursor (`type`) | 0,09 s por letra | "escrita ao vivo", tutorial |
| Estoura (`pop`) | 0,30 s (overshoot) | brincalhão, destaque |
| Caixa atrás da palavra-chave | 0,25 s | ênfase |
| Cartão sobe e assenta | 0,50 s (overshoot) | objeto físico, premium |
| Contador + barras | 0,9 s | recompensa, dado |
| Panorâmica (`whip`) | 0,32 s, com desfoque | transição rápida |
| Zoom de aproximação (`push`) | cena inteira, 1,00→1,09 | foco crescente |
| Zoom de saída (`pull`) | cena inteira, 1,09→1,00 | respiro |
| Tremor leve (`shake`) | contínuo, ~3 Hz | vida, instabilidade controlada |
| Faixa diagonal (transição) | 0,40 s | corte gráfico |

## 4. Sons

Os sons deste estilo são **sintetizados** (sem arquivos de terceiros) e separados por kit:

- **Minimalista** (`mi-*`): tique de vidro (palavra da lista), pop de vidro (pílula), ar leve
  (cartão/lista), subida (contador), sino (resultado), brilho (botão final).
- **Cinético** (`cn-*`): tecla seca (cada palavra digitada), panorâmica (ar de baixa frequência),
  pop de letra, impacto grave (entrada e revelação), varredura (caixa e faixa).

Regra: um som por ação visível; nada que não corresponda a um movimento.

## 5. Como o app recria isso

- `shared/motionStyles.js`: estilos `minimalista` e `cinetico`; função `fxLine` (letras),
  `cnBlock` (quebra em linhas), `camFor` (câmera), `cnBg` (fundo que muda).
- `server/src/pipeline/sfx.js`: kits `mi-*` e `cn-*`.
- Testes: `server/test/motionEngine.test.js` (batidas, sons existentes, desenho sem erro).

## Limites

- A transcrição offline erra muitas palavras; os tempos são confiáveis, o texto não.
- As referências usam fotos recortadas e vídeos; o app usa os objetos 3D e recortes da biblioteca.

---

# Atualização v1.86 — quatro referências novas

Quatro vídeos de referência analisados por quadros (contact sheets de 1 quadro a cada 0,3 s) e
pelos tempos das palavras. Cada um virou um estilo do app.

| Referência | Formato | Ideia principal | Estilo no app |
|---|---|---|---|
| w1 — "tablescape" / "GAIN AGAIN" | 16:9, 10 s | palavras enormes, bloco laranja sobre a palavra-chave, repetição em faixas, cortes em tiras | `bloco` |
| w2 — "MOTION" repetido | 1:1, 7 s | a mesma palavra repetida em colunas que se multiplicam, inversão de cor, fatias com falha | `bloco` |
| w3 — marca "SoftwareWOW" | 9:16, 22 s | fundo lilás, cartão inclinado com objeto, barras que crescem, letra-fantasma gigante, logo em degradê | `marca` |
| w4 — contador em grade | 1:1, 15 s | grade de botões cinza cujos números rolam até o valor final | `rolagem` |

## 1. Onde entra no roteiro

- Cada frase vira uma batida. A palavra-chave (a de maior peso) é a que ganha o bloco, a faixa ou a
  caixa. Em w1 e w2 a palavra-chave aparece repetida; no app ela aparece repetida só no eco (`bl-echo`).
- O contador (`rolagem`) só usa a grade quando a frase tem número. Frase sem número vira texto
  (`rl-text`), para não inventar um valor.
- w3 abre com a letra-fantasma e fecha com a logo, como na referência.

## 2. Composição

- **Bloco (w1/w2):** fundo chapado (preto, branco ou laranja); texto grande; a palavra-chave dentro
  de um bloco da cor de destaque; no eco, a palavra repetida em 7 linhas com opacidade baixa.
- **Marca (w3):** fundo lilás ou branco; cartão de 800×1040 com cantos arredondados e inclinação
  de perspectiva; barras brancas com altura crescente; a logo final em degradê.
- **Contador (w4):** fundo cinza claro; uma caixa só (pílula) com sombra suave; o número sobe de 0
  até o valor lido da própria frase; a frase entra embaixo.

## 3. Lógica das animações

| Movimento | Duração | Sensação |
|---|---|---|
| Bloco que cai (`pop`) | ~0,3 s, com overshoot | impacto |
| Faixa que varre (`slide`) | 0,35 s | corte gráfico |
| Eco de palavra | 0,6 s | repetição, ritmo |
| Fatias que sobem e descem | 0,35 s por tira, defasadas | glitch controlado |
| Cartão que assenta | 0,5 s (overshoot) | objeto físico |
| Barras que crescem | 0,5 s por barra, defasadas 0,12 s | dado, progresso |
| Número que sobe de 0 ao valor | 0,8 s ou 70% da batida, freando no fim | recompensa |
| Câmera | `push`, `pull`, `whip`, `shake`, `drift` | igual aos estilos anteriores |

## 4. Sons (sintetizados, kits `bk-*`, `mk-*`, `rl-*`)

- **Bloco (`bk-*`):** `bk-hit` impacto grave ao cair o bloco; `bk-slice` tique de corte (uma por tira
  e uma por repetição do eco); `bk-swipe` varredura na faixa e na caixa.
- **Marca (`mk-*`):** `mk-card` ar de cartão deslizando; `mk-chime` sino de logo com eco.
- **Contador (`rl-tick`):** tique mecânico de odômetro, até 24 tiques espaçados como o número sobe
  (rápido no começo, freando no fim). Só na frase com número.

Regra mantida: um som por ação visível.

## 5. Como o app recria isso

- `shared/motionStyles.js`: `BLO_DRAW`, `MRC_DRAW`, `RLG_DRAW`; `STYLE_BEATS` com `bloco`, `marca`,
  `rolagem`; `CAM_STYLES` (câmera nos estilos de câmera); `flatBg` (fundo chapado).
- `server/src/pipeline/sfx.js`: kits `bk-*`, `mk-*`, `rl-tick`.
- `shared/kinetic.js`: três novos temas no seletor (Blocos e repetição, Marca, Contador em grade).
- Testes: `server/test/motionEngine.test.js` (batidas, sons existentes, desenho de todos os tipos,
  grade só com número).

## Limites

- As referências usam telas de celular e fotos reais. Aqui o cartão mostra o objeto do app
  (carrinho, foguete, etc.) em vez de uma captura de tela.
- A logo final é só texto em degradê; não há logotipo da marca original.
- Os tempos são os da transcrição offline, que erra palavras. Os quadros e a lógica de movimento são
  confiáveis; o texto exato não.

---

# Atualização v1.87 — pasta "MOTIONS REFE." e recortes 3D

## Referências analisadas

Pasta do Drive com 21 vídeos novos, 7 imagens e a imagem "Viral Motion Graphics" (6 vídeos já
tinham sido analisados antes). Folhas de 8 quadros por vídeo.

| Padrão nas referências | Onde aparece | Como o app recria |
|---|---|---|
| Objeto 3D no lugar de uma letra ("br🧠ins") e palavra-chave em vermelho embaixo | imagem "Viral Motion Graphics" | `cg-letter`: o objeto entra na palavra do assunto ("cé🧠bro"), na vogal mais perto do meio |
| Caixa de seleção tracejada com alças nos cantos e cursor que clica | v04, v07, v13, v14 | `cg-select`: caixa se desenha, cursor 3D entra pelo canto e clica na palavra |
| Círculo colorido com objeto e palavra serifada circulada à mão, ondas finas | v05 ("Cortex Frontal") | `cg-circle`: círculo verde com objeto, palavra em Garamond com elipse desenhada |
| Número gigante (3 → 6, contador) | v06, v14 | `cg-number`: número sobe de 0 ao valor da frase, objeto apagado atrás |
| Fundo cinza claro com luz de janela, pontinhos e código de barras | v04, v05, v07, v13 | `cgBg` |
| Manchas pretas orgânicas entrando pelos cantos | v04, v13 | `cgBlobs`, 0,5 s em cada troca de frase |
| Mistura de sans pesada com serifa itálica | v05, v07, i06, i07 | Inter 900 + Garamond 400i/700 |

Não recriado (fora do escopo de motion de fala): animações de ícone de interface (v01, v02,
v03, v16), fundos em tela verde (v08, v18), ilustrações chapadas (v17), anúncios com marcas e
logotipos de terceiros (v07, v09), fundos em loop (v20, v21).

## Sons

Kit `cg-*` do pacote do app (família "cinema"): varrida nas manchas, pop do objeto, clique de
vidro no cursor, traço de caneta na elipse, sino quando o número chega ao valor.

## Recortes 3D

27 recortes novos da pasta "3D PNG" (a boca saiu: tinha marca d'água de banco de imagens) e 5 imagens enviadas no chat (homem de corda, Franklin, duas estátuas, astronauta) em `server/assets/elements/real/` (recortados, até 768 px),
ligados aos assuntos em `shared/sceneElements.js` (`REAL_OBJECTS`). Assuntos novos: sorte,
clique, alegria, desconto, emoção e vídeo. Quatro arquivos eram iguais a recortes que já
existiam e ficaram de fora. Arquivos de 2k acima de ~6 MB não passam pelo conector do Drive.

# Atualização v1.91 — estilo "Premium" (câmera, ícones e contadores)

Os vídeos que tinham ficado de fora na v1.87 (ícones de interface, tela verde, ilustração) viraram
o estilo **Premium**. A regra de todos: item ancorado (na mão, no cartão, na barra), na escala do
quadro, e a câmera conduz o olhar.

| Referência | O que acontece | Como o app recria (`pm-*`) |
|---|---|---|
| Contador "$ 24.561 → $ 1.000.000" (v06) | número grande, limpo, fundo quase preto | `pm-count`: sobe do valor falado (R$ quando é dinheiro, "50 mil", "1 milhão"), algarismos de largura fixa (não dançam), clareia e pulsa no fim |
| Empresário de terno com relógio e dinheiro nas mãos (v08) | plano geral → close no relógio → passa para o dinheiro → plano geral | `pm-stage`: silhueta com luz de contorno segura os recortes 3D nas palmas; a câmera entra no item na hora em que a palavra é falada, com desfoque de movimento, e mostra a etiqueta ("TEMPO", "DINHEIRO") |
| Calendário virando 1 → 31 (v02) | folhas viram, sombra macia, some no fim | `pm-calendar`: folha dividida no meio vira até o número de dias ("30 dias", "uma semana" = 7, "3 meses" = 90), desenho próprio |
| Saco de dinheiro na mão com moeda caindo (v03) | ícone de traço branco sobre degradê, laço curto | `pm-icon`: 6 ícones de traço animados (saco + moeda, relógio, coração batendo, lâmpada, alvo com flecha, gráfico subindo), cor por assunto |
| Barra de busca com lupa (v01) | lupa varre os resultados | `pm-search`: digita o que vem depois de "pesquisar/buscar" ("google"), resultados entram e a lupa (com lente que aumenta) para no escolhido |
| Botão upload → barra 3%…100% → check (v16) | clique, morfose, etiqueta de % | `pm-progress`: cursor clica no botão com a palavra-chave, vira bolinha, vira barra com a etiqueta, termina no check verde |

Ilustração chapada de pessoas (v17) e cursor em tela verde (v18) continuam fora: pedem desenhos
de personagem que não dá para gerar com qualidade no Canvas.

Sons: pacote do app (tique na contagem, folha virando, varrida da câmera, tecla, clique de vidro,
subida e sino de sucesso, moeda).

# Atualização v1.148 — 15 referências novas da pasta do Drive (dez/2026) e o "Premium — todas as referências"

Folhas de 24 quadros por vídeo (os 15 enviados em 18/12; os "Klickpin", o "podcats" e os recortes
3D já tinham sido analisados nas versões 1.86, 1.87, 1.91 e 1.141).

| Família (vídeos) | O que acontece | Como o app recria |
|---|---|---|
| Editorial monocromático (Porsche r02; cérebro r06) | cinza claro com vinheta, estrelas pretas de 4 pontas entrando pelos cantos, traço curvo; disco com o objeto P&B; **holofote** (feixe escuro) que varre até o disco com o texto dentro; **número gigante com a foto dentro dos algarismos**; frases em caixas de seleção tracejadas com alças; painéis altos fatiados; objeto no meio com palavras em volta | estilo **Monocromo editorial**: `mo-spot`, `mo-number` (padrão de preenchimento com a foto do assunto), `mo-select`, `mo-panels`, `mo-pair` |
| Linhas de velocidade (relógio r03) | moldura de linhas radiais de quadrinho fechando sobre a cena | `mo-burst` (frase de urgência: "rápido", "tempo", "agora") |
| Neon de vidro (r04, r10, r11, r13) | fundo quase preto, ícone de traço em círculo de vidro com borda de neon, rede de nós em órbita, lista de ícones ligada por uma curva, esfera que brilha com círculos vazados | estilo **Neon escuro**: `ne-icon`, `ne-orbit`, `ne-list`, `ne-orb` |
| Dados neon (trading r08; branding r09) | cartões empilhados com borda de neon, gráfico de velas, contador; **verde quando é bom, vermelho quando é ruim** | `ne-chart` + a cor de todo o estilo pelo sentido da frase (`phraseMood`) |
| Editorial claro (r12) | bege com **luz de janela** em faixas diagonais, **palavra gigante desfocada atrás**, serifa fina + sans pesada, ✦✦✦, recortes; cena escura com anel desfocado | estilo **Editorial claro**: `fa-ghost`, `fa-object`, `fa-dark` |
| Colagem retrô (r14) | vinho com vinheta e retícula, recortes P&B em retícula com papel rasgado, X e ? vermelhos, serifa caixa alta, etiqueta circulada com seta | estilo **Colagem retrô**: `rt-title`, `rt-circle` |
| Legenda sobre a pessoa (r01, r07, r15) | sans branca + palavra em script vermelho; verde com brilho; anel no rosto, palavra riscada, avisos | já cobertos: legenda **Klickpin**, **Neon** e o motion **Criador** (anel, risco, alertas) |
| Só B-roll gerado (r05) | multidão com luz | sem motion para recriar |

Não recriado: personagens ilustrados e telas de aplicativo em 3D (r13), marcas e logotipos de
terceiros (Porsche, Apple, ExecutionFX). As estrelas, o holofote, os ícones e as colagens são
desenhos próprios do app; os objetos vêm dos recortes 3D que já estão no app.

## Premium — todas as referências

Tema **⭐ Premium — todas as referências (automático)** (primeiro do seletor) e cartão **"Estilo
premium no vídeo pronto"** no assistente de criação: cada trecho do vídeo vira uma cena no estilo que
mais combina com a fala, entre os 13 estilos desenhados tirados das referências (`mixStyleFor`):
valor ou dias falados → contador do Premium; número → número com foto (Monocromo) ou gráfico neon;
objetos → Colagem, Monocromo, Editorial claro; três ou mais palavras fortes → lista neon ou
Minimalista; bom/ruim → Neon verde/vermelho; conselho ("você precisa", "disciplina", "vida") →
Editorial claro; pergunta → VOX ou Cinético. Cenas seguidas nunca repetem o mesmo visual.
