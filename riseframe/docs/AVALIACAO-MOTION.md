# Avaliação de motion e interações do editor (v1.113 → v1.122)

## O que o editor já tinha

| Área | Recursos |
|---|---|
| Mídias (imagens, vídeos, stickers) | quadros-chave de posição/escala/rotação/opacidade com Linear, Bezier, Ease In/Out e Manter; 18 movimentos contínuos; entradas animadas; chroma key |
| Vídeo principal | Transformar com quadros-chave, zooms de câmera nos momentos, velocidade, congelar quadro |
| Textos e formas | entrada e saída (0,35 s fixos), animações por letra/palavra, máquina de escrever, contador, revelação de forma por um lado |
| Biblioteca | Títulos, Transições, Componentes gráficos, Fontes animadas, Sons e efeitos de vídeo, com prévia ao passar o mouse, favoritos e arrastar para a timeline |
| Motion automático | cenas de motion por prompt, motion explicativo, kinetic, texto atrás da pessoa |

## Lacunas encontradas

1. **Textos e formas não tinham quadros-chave.** É onde está quase todo o motion (títulos,
   componentes, chamadas), mas só as mídias animavam posição/escala/rotação/opacidade.
2. **Sem movimento contínuo em textos e formas** (flutuar, pulsar, balançar…), que já existia
   para os stickers.
3. **Duração da entrada/saída fixa em 0,35 s** para todo texto e forma.
4. **Modelos de várias camadas soltos:** um título da biblioteca virava 3–4 camadas que
   precisavam ser movidas uma a uma (na prévia e na timeline).
5. **Prévia dos textos aos pulos ao tocar:** o tempo dos textos andava ~4 vezes por segundo
   (as mídias já seguiam o relógio do vídeo a cada quadro).

## O que foi feito

- `shared/textMotion.js`: quadros-chave (mesmas interpolações das mídias, valor absoluto da
  propriedade), movimento contínuo (os 18 das mídias, com velocidade e intensidade) e duração da
  entrada/saída — contas únicas para prévia e render.
- Render (`server/src/pipeline/texts.js`): texto/forma com motion é desenhado em fatias de 1/15 s,
  cada uma com a pose interpolada (`\move`, `\t`, `\fade`, `\org`). Entrada/saída, letras,
  palavras, máquina de escrever, sombra, caixa, revelação e câmera das formas continuam funcionando
  junto. Testes conferem pelos pixels do vídeo final: posição, escala, opacidade, giro e duração.
- Propriedades do texto e da forma: cronômetro (◆) em Posição/Escala/Rotação/Opacidade — mexer no
  valor ou arrastar na prévia grava o quadro no playhead; seção **Movimento** (contínuo,
  velocidade, intensidade, entrada e saída em segundos, desagrupar).
- Biblioteca: categoria **Movimentos** — aplica no texto/forma/mídia selecionado (ou cria um texto).
- Modelos da biblioteca entram **agrupados**: arrastar na prévia ou na timeline move o grupo.
- Timeline: blocos de texto mostram os quadros-chave (◆), o movimento (∿) e o grupo (⧉).
- Prévia dos textos segue o relógio do vídeo a cada quadro.

## Próximos passos — feitos na v1.114

| # | Passo | Como ficou |
|---|---|---|
| 1 | Faixa de quadros-chave dos textos na timeline | Os ◆ do bloco de texto/forma podem ser **arrastados no tempo** (todos os quadros daquele instante andam juntos); clique vai até o quadro; **botão direito** escolhe a suavização (Linear, Bezier, Ease In/Out, Manter) ou apaga. |
| 2 | Caminho de movimento na prévia | Texto/forma selecionado com 2+ quadros de posição mostra a **trajetória tracejada** (com as curvas de cada trecho) e os pontos dos quadros; arrastar um ponto muda aquele quadro. |
| 3 | Animações completas + Meus movimentos | Biblioteca → Movimentos ganhou 10 **animações completas** (entrada + movimento + saída com durações) num clique; na seção Movimento, **★ Salvar como meu movimento** guarda a combinação do texto (fica no topo da categoria, com ✕ para apagar). |
| 4 | Seleção múltipla e alinhamento | **Shift+clique** na prévia ou na timeline põe/tira camadas da seleção; arrastar uma move todas (na tela e no tempo). As Propriedades mostram a barra: mesma coluna, mesma linha, centralizar o conjunto e distribuir (3+). Com quadros-chave de posição, o alinhamento grava um quadro no playhead. |
| 5 | Sincronizar com a fala/batida | Seção Movimento → **No ritmo**: *Pulsar nas palavras* (quadros de escala no começo de cada palavra falada dentro do texto) e *Pulsar na batida* (nos picos do áudio). Até 160 quadros por texto. |
| 6 | Aparar a ponta esquerda | Os quadros-chave do texto ficam no mesmo instante do vídeo ao aparar o começo (`shiftKf`), como nas mídias. |

Contas novas em `shared/textMotion.js` (`ANIM_PRESETS`, `animPatch`, `beatTimes`, `pulseScaleKeys`,
`alignLayers`, `motionPath`), com testes em `server/test/textMotion.test.js`.

## Ideias para depois — feitas na v1.115

| Ideia | Como ficou |
|---|---|
| Laço na prévia | Com **Shift apertado, arrastar no vazio da prévia** desenha um retângulo; as camadas tocadas entram na seleção (somam às que já estavam). Sem Shift a prévia continua igual. |
| Alças de curva no caminho | **Duplo clique** num ponto do caminho liga/desliga a curva (no meio, alças suaves na direção anterior → próximo; na ponta, uma alça inclinada). Arrastar a alça curva o caminho; a do outro lado espelha (com **Alt**, só aquele lado, fazendo quina). O render segue a mesma Bezier (`kfValue`) — conferido pelos pixels. |
| Editar várias juntas | Com várias selecionadas, mudar cor, fonte, tamanho, estilo ou movimento nas Propriedades vale para todas **do mesmo tipo** (texto ou forma). Posição, texto, tempo e quadros-chave continuam de cada uma (`sharedPatch`). |

Também: um clique numa camada da prévia já a seleciona (antes só arrastando).

## Ideias para depois — feitas na v1.116

| Ideia | Como ficou |
|---|---|
| Caminho curvo nas mídias | Imagens e vídeos sobrepostos (PiP) com 2+ quadros de posição mostram o mesmo caminho na prévia, com pontos e alças. O render faz a curva na expressão do FFmpeg (`kfExpr`: Bezier cúbica como polinômio em q, sem aninhar mais) — conferido avaliando a expressão contra a prévia e pelos pixels de um vídeo renderizado. |
| Laço na timeline | Arrastar no vazio **só dentro da faixa TEXTOS** seleciona os blocos tocados (troca a seleção; com Shift soma). Uma caixa que pega outras faixas continua escolhendo um trecho de tempo, como antes. |

## Ideias para depois — feitas na v1.117

| Ideia | Como ficou |
|---|---|
| Gráfico de velocidade | Botão direito num ◆ (blocos de texto na timeline ou faixas de quadros das mídias no Controle de efeitos) → **Gráfico de velocidade…**: curva de valor com duas alças, gráfico da velocidade embaixo, bolinha mostrando o ritmo e curvas prontas (Constante, Suave, Acelera, Freia, Forte, Passa e volta, Recua e vai). Vale para o trecho que sai do quadro. Guardada como `cb` ([x1, y1, x2, y2], como o cubic-bezier do CSS); prévia e render de textos usam `speedCurveAt`; nas mídias, a expressão do FFmpeg soma 16 retas (sem aninhar) — conferido contra a prévia e pelos pixels. |
| Seleção mista (mídias + textos) | Shift+clique em imagens/vídeos (prévia ou timeline) entra na mesma seleção dos textos/formas; o laço da prévia também pega mídias livres. Arrastar uma move todas na tela (as outras seguem o deslocamento a partir de onde estavam) e no tempo; alinhar/distribuir vale para todas. |

Também: o ◆ no começo de um bloco de texto ficava embaixo da alça de aparar e não dava para clicar — agora fica por cima.

## Ideias para depois — feitas na v1.118

| Ideia | Como ficou |
|---|---|
| Editar várias mídias juntas | Com várias imagens/vídeos selecionados, mudar giro, escala, opacidade, mistura, cor, volume, movimento ou entrada/saída nas Propriedades vale para todos (`sharedMediaPatch` deixa de fora posição, tempo, recorte e arquivo). |
| Copiar e colar animação | Botão direito num bloco de texto/forma ou de mídia (ou os botões **Copiar animação** / **Colar animação** nas Propriedades). Vão os quadros-chave com as curvas de velocidade e as alças do caminho, o movimento contínuo e — entre camadas do mesmo tipo — a entrada/saída. Colar é **relativo**: o caminho fica em volta de onde a camada de destino está parada, a escala vira proporção da dela e o giro soma ao dela; quadros além do fim são cortados com um quadro no fim. Com seleção múltipla, cola em todas. A animação copiada fica guardada no navegador (`shared/animClip.js`). |

Também: botão direito num bloco da timeline não muda mais a seleção no clique (antes, com uma mídia selecionada, a barra dela sumia, a timeline subia e o menu abria para o bloco de baixo).

## Ideias para depois — feitas na v1.119

| Ideia | Como ficou |
|---|---|
| Atalhos de animação | **Ctrl+Alt+C** copia e **Ctrl+Alt+V** cola a animação da camada selecionada (texto, forma ou mídia; com seleção múltipla, cola em todas). Usa o código da tecla, então funciona também no teclado ABNT (onde Ctrl+Alt é o AltGr). Aparecem nos menus e na lista de atalhos. |
| Biblioteca de animações | **◆ Salvar animação** (Propriedades do texto/forma e da mídia, ou botão direito no bloco) guarda a animação inteira com um nome em **Efeitos › Minhas animações**. O cartão mostra o caminho e, ao passar o mouse, um "Aa" fazendo a animação. Clicar/arrastar aplica na camada selecionada (colar relativo) ou cria um texto novo com ela; ✕ apaga. Fica no navegador (`rf_my_anims`). |

## Ideias para depois — feitas na v1.120

| Ideia | Como ficou |
|---|---|
| Biblioteca na conta | "Minhas animações" e "Meus movimentos" ficam na conta (`GET/PUT /api/motion-library`, `data/motionlib.json`, copiado na nuvem com as contas). Ao abrir o editor, a biblioteca da conta é mesclada com a do navegador: a conta manda; o que foi criado sem conexão entra; o que foi apagado em outro computador não volta. Cada mudança é gravada na conta (o navegador guarda uma cópia para quando estiver sem conexão). Limpeza igual no navegador e no servidor (`shared/motionLibrary.js`). |
| Exportar/importar | Em Efeitos › Minhas animações (e Movimentos): **Exportar biblioteca** baixa um `.json` com tudo; **Importar…** junta um arquivo exportado — o que já existe igual não repete, id repetido ganha id novo e arquivo errado dá um aviso claro. |

## Ideias para depois — feitas na v1.121

| Ideia | Como ficou |
|---|---|
| Biblioteca da equipe | Efeitos › **Da equipe**: **Criar biblioteca da equipe** dá um código de convite (XXXXX-XXXXX, sem letras que confundem); quem **Entra com código** vê, usa e adiciona animações e movimentos. Compartilhar: **⇪ equipe** nos cartões de Minhas animações/Movimentos ou botão direito num bloco → Compartilhar animação. Os cartões mostram quem compartilhou; apaga quem adicionou ou quem criou a equipe. Quem criou troca o código (o antigo para de valer); se sair, a equipe passa para quem entrou primeiro. Uma equipe por pessoa, até 50 pessoas; no máximo 20 tentativas de código a cada 10 min. `data/teamlibs.json`, copiado na nuvem. |
| Prévia na camada selecionada | Passar o mouse num cartão de animação/movimento (Movimentos, Minhas animações, Da equipe) toca a animação no texto/forma ou mídia selecionado, na própria prévia ("Prévia: nome"), sem mudar nada; tirando o mouse, volta ao normal. |

## Ideias para depois — feitas na v1.122

| Ideia | Como ficou |
|---|---|
| Aviso de novidades da equipe | De minuto em minuto (com a aba à vista) o editor busca a biblioteca da equipe; quando outra pessoa compartilha algo, aparece o aviso "Fulano compartilhou …" e a categoria **Da equipe** ganha o selo "N novas". Ao abrir a categoria, as novidades viram vistas (guardado no navegador, por equipe) e os cartões novos ficam marcados com **NOVA**. As suas próprias não contam. |
| Pastas (etiquetas) | Botão **🏷** nos cartões de Minhas animações, Meus movimentos e Da equipe: etiquetas separadas por vírgula (até 8, ex.: "Entradas, Chamadas, Marca X"). A categoria mostra a barra **Pastas** (Todas · Entradas · 3 …) para filtrar, e a busca também procura nas etiquetas. Vão junto ao compartilhar com a equipe e no arquivo exportado. Na equipe, etiqueta quem adicionou ou quem criou a equipe. |

## Ideias para depois

- Ordenar a biblioteca (mais usadas, mais recentes, A–Z) e contar quantas vezes cada animação foi usada.
- Renomear itens da biblioteca (hoje é preciso salvar de novo).
