# Avaliação de motion e interações do editor (v1.113 → v1.161)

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

## Sons reais nos efeitos: Buscar → Encaixar → Escutar (v1.136)

- **01 Buscar (Openverse)**: com "Sons reais (Openverse)" ligado, cada efeito sintetizado
  (whoosh, impacto, batida grave, pop, clique, ding, subida, brilho) é trocado por uma gravação
  livre (CC0 / domínio público) achada no Openverse. As buscas ficam no cache por tipo.
- **02 Encaixar**: o servidor mede o envelope de cada gravação, acha o pico e corta o som em
  volta dele (pré/pós por tipo), com fades e o pico em −1 dBFS. O som entra adiantado pelo
  `lead` para o pico cair exatamente no instante do efeito (conferido no áudio do render:
  o pico mixado cai a menos de 80 ms do evento).
- **03 Escutar**: antes de usar, cada gravação passa por uma escuta (ataque, onde está o pico,
  crescimento, queda da cauda, silêncio): impacto tem de bater seco, whoosh tem de crescer e
  passar, subida tem de crescer até o fim; loops, ambiente e música são recusados. O que não
  passa fica com o som do catálogo.
- Earshot (opcional): com `EARSHOT_BIN` no servidor, quando o Openverse não dá nada o servidor
  gera o som pelo CLI do Earshot (MIT) e mede o pico do mesmo jeito.
- Editor: botões ▶ para ouvir as gravações de cada tipo; o resultado lista quantos efeitos
  usaram gravação real. Código: `shared/realSfx.js`, `server/src/pipeline/realSfx.js`.

## Motion Design premium (v1.137) — regras do pacote "Motion Design" do dono

Novo estilo do motion automático: **🎞️ Motion Design (cenas que se transformam)**
(`shared/designMotion.js`), com as regras de direção do pacote:

| Regra do pacote | Como entrou |
|---|---|
| Toda cena se transforma na seguinte (sem fusão) | disco no centro: antecipação (~8%), cresce até cobrir o quadro na cor da marca, a cena seguinte entra por baixo |
| A próxima cena entra a 93% → 100% | por baixo do disco a câmera volta para 1,0 e empurra até ~1,1 |
| Câmera contínua, nunca recua | um empurrão por cena, rápido no começo e devagar depois (ease-out exponencial); o recuo só acontece escondido pelo disco; o rosto fica no lugar |
| Sempre algo se movendo | o empurrão dura a cena inteira |
| O que importa no centro | textos centralizados, chamada final no centro, sem a câmera derivar no último plano |
| Texto: caixa de frase, linhas curtas, palavra a palavra do desfoque ao nítido | nova animação **Palavras em foco** (`palavras-foco`, sem escala nem pulo, 0,075 s entre palavras), ponto final, até 2 linhas |
| Chamada para ação clara | caixa de busca no centro que digita a chamada (com cursor) quando a fala final pede (link, comenta, segue…) |
| Som: whoosh só no movimento, batida suave na transformação, repetições nunca iguais | clique tonal que sobe de tom (0,9 → 1,3) e muda de volume; batida suave em cada transformação; subida terminando no momento final + batida grave |

Novo no motor de som: **tom** (`pitch`, 0,5–2) por efeito sonoro, igual na prévia
(`playbackRate`) e no render (`asetrate`). Conferido pelos pixels: no instante da
transformação o centro do quadro é a cor do disco; antes, o vídeo aparece.

Fora por enquanto (o pacote é para anúncios de produto em 3D no navegador): painéis de UI
em 3D, modelos GLB e o render 4K por página — o Riseframe aplica as regras sobre o vídeo.

## Narração com IA pelo VoiceStudio (v1.138)

- Cartão **🎙️ Narração com IA** na aba Áudio do editor: texto → voz salva no VoiceStudio (ou
  clonar a voz do próprio vídeo, 15 s a partir do cursor, só com a confirmação de permissão do
  dono da voz) → a narração (WAV) entra na faixa de áudio no ponto atual e fica na biblioteca.
- O Riseframe só conversa com a API local do VoiceStudio (`/health`, `/profiles`,
  `POST /generate` multipart, idioma `pt-BR`) — não embute o app (AGPL-3.0) nem os modelos.
  `VOICESTUDIO_URL` (padrão `http://127.0.0.1:3900`) e `VOICESTUDIO_KEY` para uma máquina remota.
- Licença: os pesos do motor padrão (OmniVoice) são de uso **não comercial**; o cartão avisa.
- Testado com um servidor que imita a API (formulário, chave, erros: fechado, sem chave,
  carregando o modelo, resposta que não é WAV) e no navegador de ponta a ponta.

## Ferramentas de clipe do CapCut (v1.139) — engenharia reversa em `docs/ANALISE-CAPCUT.md`

- **Velocidade do clipe** (0,25–4×): render com `trim`/`setpts` e som com `atempo` (tom mantido);
  prévia com `playbackRate` e o mesmo mapeamento de tempo (`shared/layerMask.js › sourceTimeAt`).
- **Inverter** e **Estabilizar** (suave/médio/forte): cópia processada no servidor
  (`POST /api/media/:id/process`), usada pela prévia e pelo render; "voltar ao original".
- **Estabilizar o vídeo principal**: etapa `stabilize` (vidstab em 2 passadas) no começo do render.
- **Máscaras** (linear, espelho, círculo, retângulo, coração, estrela) com posição, tamanho, giro,
  suavizar e inverter: a mesma grade na prévia (`mask-image`) e no render (alfa multiplicado).
- Conferido pelos pixels: máscara (centro/cantos), 2× (quadro certo no tempo), inversão
  (primeiro quadro = último do original) e estabilização (movimento entre quadros cai).

### Reutilizar um projeto com outro vídeo (v1.139)

- **Meus projetos** (ícone de camadas no cartão) ou, no editor, **Meus modelos → Reutilizar este
  projeto com outro vídeo**: o vídeo novo é transcrito e o editor abre com tudo do projeto —
  estilo da legenda, cor, efeitos, textos, imagens, sons, transições, motion e câmera
  (`shared/projectReuse.js`). Fica de fora o que é da fala antiga (cortes, pausas, B-roll daquela
  fala). O que cobre o vídeo todo estica; o que está nos últimos segundos (chamada, logo)
  acompanha o fim do vídeo novo; o resto fica no mesmo instante.
- **Substituir** (Propriedades do clipe): troca a imagem/vídeo mantendo tempo, posição, tamanho,
  animação, máscara e efeitos.

## Som e trilha no assistente de criação (v1.140)

- "O que você quer que a IA faça?" ficou em grupos que fazem sentido: **Cortes e fala**,
  **Legendas**, **Imagem** (com **Estabilizar a imagem**: suave/médio/forte), **Som e trilha**
  (Melhorar áudio · Efeitos sonoros com **Sons do app / Gravações reais** · **Trilha sonora**
  gerada ou do acervo livre) e **Motion e destaques**.
- A trilha deixou de ficar escondida dentro do Motion/VSL: é uma opção própria, que vale com ou
  sem motion (com motion, bate nas cenas).
- "Revisar na timeline antes": o editor já abre com a trilha escolhida (gerada ou do acervo pelo
  clima), depois do motion/VSL para bater nas cenas; sons reais e estabilização também seguem.
- **Correção da máscara no render**: o `scale2ref` (ajustar a máscara ao tamanho da camada)
  travava o FFmpeg em ~1 de cada 6 renders e segurou a publicação. Agora a camada e a máscara
  ganham o mesmo tamanho fixo (`scale=L:A` nos dois lados); 0 travamentos em 80 renders seguidos.
  Teste novo: máscara numa camada pequena (PiP).

## v1.161 — Motion variado, tela por momento no B-roll e biblioteca de cenas da Bíblia

Pedidos do dono: "motions … não todos com mesmo estilo da pessoa entre textos e elementos", "apenas 1 estilo", "deixe mais
premium possível"; "opção na timeline de deixar [o B-roll] tela cheia ou dividida"; "imagens e vídeos que dão contexto,
principalmente da bíblia".

**Motion.** As 41 referências da pasta foram revistas só pela pergunta "como a tela muda ao longo do vídeo": quem fala fica
quase sempre limpo, e o que varia é o formato.
- A pessoa recortada com a palavra atrás (ou anel no rosto) existe em **um** modelo: Editorial P&B (`person: true`). Nos
  outros ela aparece como foi filmada, com texto na frente, e as telas cheias não têm o rosto.
- Cenas novas: objeto saltando de um círculo, caixa de seleção escrita pelo cursor, lista que vai entrando (frases irmãs:
  "quando… quando…"), imagem da cena com título. Tela cheia com três montagens que se alternam (a do modelo, a palavra em
  eco e a palavra no pé), entrando e saindo numa varredura. No máximo ~40% do vídeo coberto.
- As cenas salvas em projetos da 1.159/1.160 continuam abrindo como eram.

**B-roll.** Cada momento tem a sua tela: cheia, dividida (você embaixo ou em cima) ou cartão (`shared/brollLayout.js`, a
mesma conta na prévia e no vídeo). "Variado" é o padrão. Na timeline, o botão no bloco troca com um clique; no painel do
momento, os quatro botões. A legenda vai para o meio só nos momentos divididos.

**Bíblia.** Os bancos gratuitos quase não têm a cena falada; o editor caía num substituto ("um leão", "uma espada"). Agora
há uma biblioteca no app (`shared/bibleLibrary.js`, `server/assets/elements/biblia`): 220 imagens realistas, uma por momento das 37
histórias que o editor reconhece, mais os símbolos de fé.
- No automático, o momento reconhecido usa a cena dele, sem internet; a câmera anda na foto como nas outras.
- No painel do momento: **Cenas da Bíblia**, com busca. A busca normal também entende "jogam Daniel na cova".
- Sem B-roll, as cenas entram no motion ("Imagem da cena com título").
- Feitas com modelo aberto (Z-Image-Turbo, Apache 2.0) por `scripts/biblia` (`cenas.txt` → `gerar.py` → `instalar.mjs`). São
  imagens criadas com IA, e o crédito diz isso. São fotos com movimento, não filmagens.

## v1.160 — Imagens do Gemini de graça, pelo app

O dono tentou "Criar só esta" e o Google recusou: a chave do plano grátis não cria imagens pela API.

- **B-roll → Criar com Gemini** tem dois caminhos: *Grátis, pelo app do Gemini* e *Automático, com chave paga*. Sem chave,
  abre no grátis; se o Google disser que a chave é do plano grátis (`GEMINI_FREE`), passa para ele com a cena já escrita.
- No grátis, cena por cena: **1.** copia o pedido pronto (`appPrompt`) e abre o Gemini; **2.** a imagem volta com Ctrl+V,
  arquivo ou arrastar, e entra só naquele momento. As setas e "Ir para a próxima cena" percorrem o vídeo.
- **O pedido entende a cena descrita**: "jogam Daniel na cova dos leões" traz a passagem, a época e a aparência do
  personagem, e não mais "Brasil de hoje". Nome comum numa cena atual ("Paulo monta a cavalo") não vira passagem.
- Consertos: "Criar só esta" num momento feito à mão refazia a lista e podia criar para outro momento; "Usar meus vídeos"
  agora avisa que as imagens achadas pelo editor saem.

O app do Gemini não foi testado de dentro do projeto (precisa da conta da pessoa): limite diário e marca no canto são
regras do Google.

## v1.159 — Os outros 19 modelos de motion, refeitos

Pedido do dono: "refaça os outros modelos de motion que não ficaram premium". Vistos lado a lado com a mesma fala, os 18
modelos desenhados e o Motion Design tinham os mesmos defeitos: letra pequena numa tela vazia, palavra fraca em destaque
("sobe,", "quando"), começo de cena em branco, ícone sem relação com a fala e a pessoa coberta quase o vídeo inteiro.

- Todos passaram para a direção do Alta performance (câmera, tempo, som e escolha da palavra). O que muda de um para o
  outro está em `shared/performanceStages.js`: fundo com textura e luz, letra, marca da palavra forte (tarja,
  marca-texto, risco, seleção), entrada (letra a letra, deslize, foco, carimbo) e a moldura.
- **A pessoa entra na arte**, no lugar do ícone genérico: foto P&B na capa de revista (Editorial), retícula sobre
  vermelho (Retrô), recorte de papel com fita (VOX, Colagem), disco (Monocromo), arco (Editorial claro), contorno de
  luz (Neon)… A cabeça salta para fora da moldura, na frente da palavra.
- **A cabeça é medida em cada cena** (`headOf`), no recorte: quem grava longe, ou um trecho em tela dividida, também cai
  no lugar certo.
- Objeto de verdade (dado, moeda, relógio…) só quando a frase fala dele.
- **Motion Design**: a regra do pacote do dono, "toda troca é uma forma que cresce e vira a cena seguinte".
- **Premium com IA**: sem a IA, cai no Premium novo, com câmera.
- Consertos: a legenda de duas letras (Klickpin, Premium) passava da largura da tela com palavra em ênfase, o que
  aparecia no Corte de podcast; "Usar meus fundos" era ignorado no editor.

As cenas antigas salvas em projetos continuam abrindo com o desenho antigo. Sem rosto no vídeo, a palavra fica no texto de
baixo e nas telas cheias.

- **Corte de câmera no meio da cena:** a cabeça é medida por plano (`headTrack`), então a arte se reajusta no corte.
  Na prévia (12 medidas por segundo) o ajuste pode errar 1 quadro no instante do corte; no vídeo final, não.
- Sobra fina do fundo acima da cabeça não conta mais como topo dela, e não aparece por cima da palavra.

## v1.158 — Alta performance: a direção inteira do vídeo, pela fala

Pedido do dono: "performance melhor em dinâmicas, entradas e motions no momento correto, algo bem premium" e "refaça
esses modelos que não ficaram premium". Régua: os 43 vídeos que o dono mandou, medidos quadro a quadro.

| | Referências | Antes (Premium / Criador) | Agora |
|---|---|---|---|
| Novidades por 10 s (mesmo vídeo de 33 s) | 8,0 (mediana) | 5,5 / 4,6 | 7,1 a 8,3 (muda com a cor) |
| Primeira entrada | até 0,2 s | cena vazia por 0,5–1 s | primeiro quadro |
| Maior trecho sem nada novo | ~3 s | 9 s no começo, 15 s no fim | 3 s |

- **`shared/performancePlan.js`** (puro): lê a fala em frases e decide TUDO junto. Câmera que troca de plano a cada
  frase e toca na palavra forte; a palavra gigante atrás da cabeça; a frase que bate em tela cheia; "isto riscado →
  aquilo"; número contando; botão da chamada; som em cada entrada. Palavra fraca ("tiver", "não", "jeito") nunca é a
  grande; nada entra depois de falado; a última palavra fica ao menos 0,8 s.
- **`shared/performanceDraw.js`** (puro): bloco apertado (a ligação encosta na grande), UMA cor, letra acendendo uma a
  uma em 0,27 s. Seis visuais tirados das referências; "Automática" escolhe pela fala. Fundo transparente.
- **Rosto que enche o quadro**: a imagem recua e abre espaço para a palavra atrás da cabeça (antes ela sumia).
- **"Premium — todas as referências" e "Criador" foram refeitos** sobre isto. O misturador antigo e o `creatorMotion.js`
  saíram; projetos salvos com as cenas antigas abrem iguais.
- **Editor**: cada cena é um clipe (mover, encurtar, apagar, trocar texto, palavra forte, tipo e cor). A prévia põe a
  pessoa na frente do texto com o recorte do servidor (`GET /jobs/:id/matte`).
- **Consertos que valem para tudo**: a cor automática media o vídeo já com as cenas escuras e clareava tudo (preto virava
  cinza); o recorte da pessoa podia falhar em trechos curtos; na prévia, a vinheta escondia o efeito curto por cima.
- As cenas de motion agora são desenhadas em paralelo.

Limites: sem rosto no vídeo não há palavra atrás da cabeça (vira texto embaixo). Vídeo em pé exportado deitado sai sem
o rosto conhecido (a câmera usa o centro).

## v1.157 — Motion que sai do vídeo: fotos vivas, pessoa na frente do texto, camada que segue

Pedido do dono: "agora faça as melhorias de motion" (as cinco da avaliação).

- **Fotos do B-roll com movimento e profundidade** (`shared/photoMove.js`, `photoDepth.js`, `BrollPhoto.jsx`): a
  câmera aproxima, afasta, desliza, sobe ou desce conforme a frase (nunca dois iguais seguidos; dá para trocar em
  cada momento), e a frente anda mais que o fundo. A profundidade vem do Depth Anything V2 Small (Apache-2.0,
  27 MB, baixado uma vez): 1,7 s por foto. A prévia (canvas) e o vídeo final chamam a mesma função, pixel a pixel.
  Sem o modelo, a foto anda plana. Substitui o zoom lento de 7% que era igual para todas. Liga/desliga na aba B-roll.
- **Texto atrás da pessoa sem Python** (`personMask.js`): MediaPipe Selfie Segmentation (Apache-2.0, 0,5 MB, dentro
  do instalador), ~11 ms por quadro. Antes pedia Python + modelo de 176 MB e, no app de PC, não acontecia. A
  silhueta também escolhe a ALTURA da palavra (~3/4 visível): no centro-alto fixo, o rosto grande escondia o meio
  da palavra ("P…SO"). Rosto tomando a tela toda: sem palavra.
- **Seguir um objeto** (`shared/objectTrack.js`, Propriedades da camada): clique no rosto, na mão ou em um objeto e o
  texto, a forma ou a imagem acompanha, guardando a distância. Vira quadros-chave de posição normais. Passa por
  corte de cena e mudança de tamanho; se há outro lugar parecido no quadro (testa × parede), para em vez de errar.
  Conferido num vídeo real com 4 cortes: óculos em 162 de 165 quadros. Objeto que muda de forma (mão) é menos
  preciso. No formato com enquadramento automático, o quadro anda no vídeo final e a posição não é exata (a tela avisa).
- **Visual sugerido** (`shared/themeSuggest.js`): dos 23, mostra até 3 que combinam com a fala, com o motivo; os
  outros ficam em "Ver todos os visuais".
- `modelStore.js`: um lugar só para baixar e conferir modelos (CLIP e profundidade).

## v1.156 — B-roll escolhido pelo que a imagem mostra

Pedido do dono: melhorar as imagens e as fontes do B-roll ("começar pelo B-roll"). As fontes já eram muitas; o
fraco era a escolha: cada busca trazia ~6 opções e, sem IA com visão, valia a descrição do banco.

- **Dezenas de opções, todas olhadas** (`server/src/pipeline/brollLook.js`): a mesma quantidade de buscas agora
  traz até 40 opções por momento (170 imagens no vídeo todo) e o modelo local da v1.155 (CLIP) compara cada
  miniatura com a cena pedida. A IA com visão, quando existe, decide só entre as 6 melhores.
- **Fora sozinhos** (`shared/brollPick.js`): desenho, pintura, slide/imagem com texto e, no YouTube, gente
  falando para a câmera — salvo quando a busca pede isso (na Bíblia, desenho nunca). Na revisão nada some: as
  recusadas ficam no fim da lista, com o motivo.
- **Sem repetição**: imagem quase igual à de outro momento não entra; dois planos abertos (ou dois rostos)
  seguidos trocam pela opção quase empatada.
- **Seu acervo** (opção "Procurar também no meu acervo", começa desligada): as fotos e as cenas dos vídeos que
  a pessoa já enviou concorrem com os bancos e têm preferência quando combinam. Lido uma vez por arquivo
  (`data/broll-acervo`), até 40 arquivos mais novos.
- **Sem o modelo** (1ª vez baixando, servidor com pouca memória): tudo funciona como antes, pela descrição.
- App de PC: a busca pela conta do site aceita até 40 opções; a visão da conta olha as finalistas, não as
  primeiras da busca.

Medidas (modelo de verdade; 1.000 fotos do Flickr8k, 300 desenhos/pinturas do PACS, 100 slides gerados):

| O quê | Antes (texto) | Agora |
|---|---|---|
| Foto certa em 1º entre 40 parecidas | 38% | 63% |
| Foto certa entre as 6 primeiras (as que a IA vê) | 62% | 93% |

Desenhos reconhecidos: 81% (quadrinho), 86% (pintura), 98% (esboço); slides 87%; fotos reais recusadas por
engano: 2% como desenho e 4% como texto. Sem IA para conferir, a imagem só entra sozinha com nota ≥ 0,236 (passam 3%
das erradas; com 0,20 passavam 20%). Tempo: 160 imagens em 19 s num computador de 4 núcleos; de novo, ~2 s
(memória). Não medido: vídeos de banco de verdade (sem chave aqui) e o filtro de "alguém falando" (não havia
imagens de pregador para testar; na foto comum ele erra 5%, por isso só vale no YouTube).

## v1.155 — Vídeos de apoio enviados antes: o editor sincroniza sozinho

Pedido: subir os vídeos de apoio junto com o principal e o editor pôr cada um "no momento ideal de cada cena e
fala". No passo **Envie seu vídeo** há agora **Vídeos de apoio (B-roll)**: vários vídeos e fotos de uma vez.

- **Entende a imagem sem chave de IA** (`clipModel.js`, `clipWorker.js`): CLIP ViT-B/32 + texto multilíngue, em
  WebAssembly, no computador da pessoa. Baixa 226 MB uma vez (SHA-256 conferido) e roda em thread separada; 9 cenas
  × 10 momentos em ~3 s. Conferido também no Electron, com os mesmos arquivos do instalador (11 MB a mais).
- **Coloca o conjunto** (`shared/brollPlace.js`): fala em pedaços de 1,6 a 6 s, melhor combinação do todo (não
  uma cena por vez), sem atropelar, o meio da cena no meio do momento. Cena que não combina com nada fica de
  fora, e a tela conta quantas.
- **Ordem de envio**: se ela combina com a fala melhor que 95% de 300 ordens sorteadas (60% com arquivos numerados),
  a sequência é respeitada; isso separa cenas quase iguais.
- **Histórias da Bíblia** (`shared/bibleLook.js`): o que se vê em cada um dos momentos das 47 histórias, sem nomes
  próprios. Fora delas, a IA de texto descreve as frases quando existe; senão, valem as próprias frases.
- Automático e editor: no editor as cenas entram assim que ele abre, e continuam trocáveis com um clique.
- Medido com 33 desenhos de 6 histórias: 31 certos na ordem da fala, ~25 embaralhados. Na fala real de Davi e
  Saul, 9 de 9 na ordem e 5 de 9 embaralhados. Filme de verdade e fala comum ainda não foram medidos.
- O que ensinou: recorte central da imagem derrubava o acerto (15 de 23; imagem inteira, 23 de 23); o SigLIP 2
  compacto foi pior que o CLIP.
- Corrigido: "Criar com Gemini" e "Usar meus vídeos" usavam só os momentos vazios feitos à mão quando eles existiam.

## v1.154 — B-roll com um vídeo da pessoa ou com imagens criadas no Gemini

No vídeo real de Davi e Saul os momentos caíram no lugar certo, mas o YouTube livre trouxe pastor com slide,
letra de música, capa e live: título não garante a imagem. As duas fontes novas ficam no topo da aba B-roll.

- **Usar um vídeo meu** (`server/src/pipeline/ownScenes.js`, `BrollOwnSources.jsx`): acha os cortes (vídeo
  de até 15 min inteiro; mais longo, 48 janelas espalhadas), tira preto, piscada e quadro vazio, e põe uma
  cena em cada momento. Com IA (chave do Claude ou a conta do site) ela OLHA as cenas e escolhe pela fala; sem
  IA, na ordem do vídeo, e a tela diz isso. Todas as cenas aparecem para trocar com um clique. No render só
  aquele pedaço é cortado, sem som e sem as faixas de cinema.
- **Criar com Gemini** (`geminiImage.js`, `shared/imagePrompt.js`): uma imagem realista por momento, com a chave
  da própria pessoa (guardada na conta, nunca volta para a tela nem vai para o log). Mostra o preço antes; os
  personagens têm descrição fixa e a 1ª imagem vai de referência para as outras. Dá para refazer uma só, com
  descrição escrita. Também é fonte do modo automático quando há chave.
- **YouTube no modo bíblico** virou a última opção e só entra sozinho se a IA olhou e aprovou; a visão agora
  também funciona no app de PC pela conta do site e recusa texto na tela, capa e gente pregando.
- **Correção: metade de cima repetindo a pessoa.** Vídeo de B-roll sem nenhum quadro (corte além do fim)
  dividia a tela sem imagem. Agora ele é descartado, e vídeo curto segura a última imagem até o fim.
- Limites: o Gemini foi testado só com respostas simuladas (sem chave neste ambiente).

## v1.153 — Bíblia: a imagem é da história contada, e é real

Um vídeo sobre Davi e Saul na caverna saiu com mulher na praia, militar e celular: a busca vinha de
palavras soltas ("sozinho", "chefe", "escolheu").

- `shared/bibleStories.js`: 47 histórias. A fala é reconhecida como UMA passagem (personagens + pistas),
  mesmo num vídeo de liderança, e cada frase vira um momento dela, na ordem. Na parte em que a pessoa fala
  com quem assiste ("quando o chefe for injusto") fica o rosto. História inteira: até 12 momentos.
- Só imagem REAL: `shared/bibleReal.js` recusa desenho, pintura, animação, boneco e coisa moderna. Ordem:
  cena da passagem na fonte escolhida (YouTube com licença livre) → filmagem/foto de época da coisa concreta
  daquele momento (adaga, caverna, exército antigo, coroa). Sem resultado que passe, fica o rosto.
- Ilustrações da Sweet Publishing foram avaliadas e descartadas a pedido (são em quadrinhos).
- Foto parada aproxima devagar (`stillDrift`, a mesma conta na prévia e no render).
- O plano montado na faixa entra inteiro no vídeo (antes parava no limite de momentos automáticos).
- Limites: a busca real no YouTube e no Pexels não foi testada neste ambiente (rede bloqueada, sem chave);
  os testes usam respostas simuladas. OpenArt não está integrado: gera imagem (não busca), exige créditos.

## Cenas de Jesus e da Bíblia no B-roll, pelo YouTube (v1.152)

Referência do dono (152 s, pessoa sentada, português): 6 inserções de cena de filme na **metade de
cima**, de 3 a 7 s, na frase que descrevem; pessoa sempre embaixo; legenda na divisa.

- `shared/bibleScenes.js`: 61 passagens, personagens e sentimentos de fé → a cena (pt/en), na palavra em
  que são citados. Acontecimento vale mais que pessoa, que vale mais que símbolo. "Morreu na cruz" não é
  barrado como relato sensível.
- `server/src/pipeline/youtubeScenes.js`: busca só com licença **Creative Commons** (filtro do YouTube e
  conferência no próprio vídeo), descarta pregação, letra e live, e baixa só uns 20 s: capítulo que
  combina, trecho mais visto ou 35% do vídeo. Usa um plano inteiro, sem o preto, sem as faixas de cinema e
  sem o som. O canal vai no crédito.
- Vídeo sem licença livre só entra pelo **link colado** no editor, com aviso de permissão. "Começar em" escolhe o ponto.
- Sem cena livre (ou YouTube bloqueado): completa com bancos de vídeo e arte sacra do Wikimedia, com aviso.
- Assistente: **Cenas de Jesus e da Bíblia**. Editor: B-roll → **YouTube**.
- Testado com um yt-dlp simulado; a busca de verdade no YouTube não foi testada neste ambiente (rede fechada).

## Cortes de podcast prontos no modelo (v1.151) — `docs/ANALISE-PODCAST-REF.md`

- **Podcast / Cortes** virou uma tela só de cortes: escolhe o modelo (automático, 8 estilos das
  referências ou só legenda), quantos cortes, a duração e os nomes. Cada corte sai com a edição completa.
- Módulos: `clipModelOptions` e `pickClipStyle` (`shared/podcastCut.js`), `generateClips`
  (`server/src/pipeline/clips.js`, chama o pipeline inteiro por corte), `web/src/components/ClipModels.jsx`.
- Correções: a 1ª palavra da frase seguinte não aparece mais no fim do corte; com o rosto baixo, a função
  do cartão de nome não encosta na legenda; título automático também quando só há frases compridas.
- Testes: `server/test/clipModels.test.js` (contas, turnos, falha do estilo e o vídeo pelos pixels).

## Corte de podcast: as 6 entrevistas (v1.150) — `docs/ANALISE-PODCAST-REF.md`

- 3 estilos novos no **🎙️ Corte de podcast** (assistente e editor): **Entrevista cinematográfica**,
  **Relato íntimo** e **Explicação em etapas**. Agora são 8.
- **Legenda empilhada**: a frase acumula em escada no ritmo da fala; cada linha é um texto editável na
  timeline. A legenda normal some ali e volta, pequena, embaixo de B-roll, gancho e cartão.
- **Cor por quem fala**, achada pela voz (95–96% do tempo certo nas referências), com botão para trocar
  apresentador ⇄ convidado.
- **Gancho em caixa** (escrito por você ou a frase mais forte), **cartão de nome** em neon com a função
  datilografada e a câmera abrindo espaço, **data** na tela, **painel de etapas** com os números ditos,
  sombra embaixo e **reação de quem ouve** no vídeo aberto com duas pessoas.
- **Correções junto:** a edição automática quebrava nos estilos sem transição (Autoridade 3D, Conselho
  íntimo, Documentário); a legenda juntava palavras de antes e depois de um trecho oculto e ficava na
  tela por cima da cena (`splitHidden`, prévia e render).
- Testes: `server/test/podcastStack.test.js` (11).

## Correção (v1.149.1): timeline tremendo no zoom

Medido no navegador, quadro a quadro, com um vídeo de 1:40. Na **pinça do trackpad** (e na roda
girada rápido) chegam vários eventos de zoom entre dois quadros. A âncora do zoom (o ponto
embaixo do mouse) era apagada por um efeito que roda depois da pintura. Quando o 2º evento
chegava antes, a âncora nova sumia, o quadro seguinte aproximava sem âncora (às vezes pulando
para o ponteiro) e o evento seguinte puxava de volta: o conteúdo ia e voltava até 46 px. A
**barra de zoom** e os botões **−/+** não tinham âncora nenhuma (até 260 px por passo).

Agora todo zoom passa por `zoomAround`: a âncora é aplicada e consumida no mesmo quadro
(`useLayoutEffect`), eventos do mesmo quadro somam em cima da âncora pendente, e o efeito que
segue o ponteiro não mexe num zoom ancorado. Roda e pinça prendem o ponto do mouse. Barra, botões
e teclas +/− prendem o ponteiro, ou o meio da faixa se ele estiver fora da tela. Medido depois:
pinça ≤ 3,8 px, roda ≤ 4,9 px, barra ≤ 6 px (ponto fixo no ponteiro, desvio de 4,4 px), botões
≤ 1,7 px.

## Sound Design Engine (v1.149) — especificação "RiseFrame Sound Design Engine"

Motor de sound design dentro do editor existente (aba **Áudio → Sound Design**), com a mesma conta,
o mesmo armazenamento (JSON por conta em `data/sound-design/<conta>/` + cópia no Storage
`riseframe-data`), a mesma biblioteca de mídias e o mesmo render FFmpeg. **Nada é gerado por IA:**
só gravações reais dos acervos ou arquivos que a pessoa importou; o processamento é todo com
bibliotecas abertas (OpenCV, PySceneDetect, librosa, Essentia, FFmpeg).

| Módulo | Como ficou |
|---|---|
| **1. Análise do vídeo** | `server/src/sound/sound_worker.py` (OpenCV: diferença de histograma, fluxo óptico Farneback, pan/tilt por correlação de fase, zoom pela divergência, cor, rostos MediaPipe/Haar; PySceneDetect para os cortes; OCR PaddleOCR opcional). Sem Python, cai para o FFmpeg (signalstats + detecção de cena). Junta o que o **editor já sabe** (textos, transições, zooms, cenas de motion) — o editor vence quando os dois marcam o mesmo ponto — mais fala e silêncios longos da transcrição. Cada evento aparece com caixa para desligar. |
| **2. Plano determinístico** | `shared/soundPlan.js`: regra por tipo de evento → categoria (corte → transição, zoom curto → impacto, zoom longo → subida que termina no auge, logo → assinatura…), efeito mais baixo em cima da fala, distância mínima por trilha, teto por minuto (sutil / normal / intenso), clima da música pelo texto e ritmo de cortes. |
| **3. Acervos** | Interface `search / getMetadata / getDownloadUrl / validateLicense / getAttribution` (`server/src/sound/providers/`). **Openverse** (API pública documentada; com `OPENVERSE_CLIENT_ID/SECRET` o limite sobe). **Freesound** (API v2 com `FREESOUND_API_KEY`; baixa a prévia HQ, o original pede OAuth2; **uso comercial só com `FREESOUND_COMMERCIAL_APPROVED=1`**, depois da aprovação do Freesound). **Pixabay e Mixkit não têm API de áudio documentada**: entram só por **importação** do arquivo que a pessoa baixou no site, com a página de origem e a confirmação da licença — o app não raspa nenhum site. Downloads só de hosts conhecidos, pelo id (o navegador nunca manda URL). |
| **4. Análise do som** | Cada som baixado é medido: duração, pico, ataque, LUFS/true peak (ebur128), faixa dinâmica, centróide/rolloff/planicidade, BPM e batidas (Essentia ou librosa). O ranking (`shared/soundRank.js`) filtra pela licença ANTES de pontuar (duração, timbre, qualidade, relevância). |
| **5. Composição** | `shared/soundCompose.js`: o **pico do efeito cai no instante do evento** (ataque para impacto/clique), música com entrada alinhada às batidas e repetição com crossfade, ambiente nas cenas calmas sem fala, ganho por categoria até o LUFS alvo, colisões resolvidas (mesma trilha não sobrepõe; no máximo 3 efeitos juntos). Trilhas separadas: voz, música, ambiente, whooshes, impactos, foley e logo. **Cada clipe entra na timeline do editor como camada de áudio comum** (trocar, mover, ganho, fades, licença, remover; regerar uma trilha sem mexer nas outras); mexer na timeline volta para o servidor. |
| **6. Mixagem e render** | `server/src/sound/render.js`: grafo FFmpeg com música/ambiente abaixando na voz (sidechain) e efeitos sem ducking; 2 passos (pré-master → mede → ganho fixo + limitador com 4× de superamostragem, ≤ −1 dBTP), **voz sem compressão**; saem `mix.wav`, stems por trilha e `final.mp4` com o vídeo copiado (sem recodificar). Export comercial é **recusado** se algum som não tiver licença comercial. No **Exportar** normal do editor, os efeitos do sound design vão com `duck: false` (não abaixam na fala) e tempo em milissegundos. |
| **API** | `POST /sound-design/analyze`, `GET /sound-design/jobs/:id`, `GET /sound-design/analysis/:id`, `POST /sound-design/search`, `POST /sound-design/compose`, `GET/PATCH /sound-design/projects/:id/timeline`, `POST /sound-design/render`, `GET /sound-design/assets/:id/license` (+ status, importação, mixagem, download do render). Jobs gravados no projeto: novas tentativas com espera (respeita o Retry-After do acervo, até 10 min) e **retomada depois de reiniciar o servidor**. Cada conta só vê o que é dela. |

**Testes** (`server/test/soundEngine.test.js`, `soundEngineE2E.test.js`, 19): eventos, licenças,
ranking, plano, composição, colisões, Openverse/Freesound com respostas no formato documentado
(sem rede), 429 com Retry-After, fila (tentativas e retomada), autorização das rotas e, de ponta a
ponta, vídeos de **30 s, 60 s e 5 min**: cortes achados, efeito com pico a ≤ 10 ms do evento no
arquivo final (também no fim dos 5 min, sem deriva), voz idêntica ao original (correlação 1,000),
−14 LUFS / −1,3 dBTP, duração igual à do vídeo. Os sons dos testes são sinais de teste do FFmpeg.

**O que ainda não foi testado ao vivo**: o Openverse está com este servidor em limite de pedidos
(429, ~15 h) e o Freesound precisa da chave — os dois foram testados só com respostas gravadas no
formato da documentação. OCR (PaddleOCR) e MediaPipe são opcionais (`--build-arg SOUND_OCR=1`) e
não foram rodados aqui.

**Instalação Python**: `pip install -r server/requirements.txt` e depois
`pip install --no-deps -r server/requirements-nodeps.txt` (o PySceneDetect pede o OpenCV com
interface gráfica, que sobrescreveria o headless e quebraria o reframe).

## Referências novas e "Premium — todas as referências" (v1.148)

- Análise quadro a quadro dos 15 vídeos novos da pasta do Drive (detalhes em
  `docs/ANALISE-REFERENCIAS-ANIMACAO.md`, seção v1.148).
- 4 estilos de motion novos, com 16 cenas (`shared/motionStyles.js`, prévia = render):
  - **Monocromo editorial:** holofote, número com a foto dentro, caixas de seleção, painéis
    fatiados, objeto com palavras em volta e linhas de velocidade.
  - **Neon escuro:** ícone de vidro, rede em órbita, lista de ícones, cartão com gráfico de velas e
    contador, esfera. A cor segue o sentido da frase: verde no que é bom, vermelho no que é ruim.
  - **Editorial claro:** palavra-fantasma, luz de janela, objeto e cena escura com anel.
  - **Colagem retrô:** letreiro e recorte em retícula com etiqueta circulada.
- **⭐ Premium — todas as referências:** cada trecho ganha o estilo que combina com a fala, entre os
  13 estilos desenhados. Está no seletor do editor (aba Motion) e no assistente, no cartão
  **"Estilo premium no vídeo pronto"** (um clique liga o motion já nesse modo, com sons).
- Testes: `server/test/referenceStyles.test.js`, com as escolhas, os sons, o desenho em todos os
  instantes, os pixels (verde × vermelho, foto dentro do número, fundo de cada família) e o render
  real de uma cena.

## Motion no editor existente (v1.147) — documento "RiseFrame — Implementação de Motion"

Pedido: evoluir o motion **sem reconstruir** o editor (mesmo modelo de projeto, mesma timeline,
mesma prévia e mesmo render). Primeiro foi feita a auditoria e só depois as mudanças, pequenas.

### O que já existia e foi reaproveitado

| Área | Onde | Situação encontrada |
|---|---|---|
| Quadros-chave de posição, escala, rotação, opacidade (texto, forma, mídia, vídeo principal) | `shared/layerKeys.js`, `textMotion.js` | completos: Linear, Bezier, Ease In/Out, Manter e **gráfico de velocidade (cubic-bezier)** por trecho; alças no caminho |
| Faixa de quadros (mover, clicar, menu de interpolação, apagar) | `KeyframeLanes.jsx`, blocos da timeline | completa, **sem copiar/colar um quadro** |
| Copiar/colar animação inteira, "Minhas animações", teclas 1–9 | `shared/animClip.js` | completo |
| Entradas por letra e palavra (11 curvas cada), máquina de escrever | `shared/textLayers.js`, `texts.js` | completas, mas **sem unidade "linha"**, **só da esquerda para a direita** e com **bug de Unicode** |
| Animações prontas (entrada + contínuo + saída), 18 movimentos contínuos | `ANIM_PRESETS`, `elementMotion.js` | parâmetros fixos, **não viravam quadros-chave** |
| Desfazer/refazer, salvamento automático | `TimelineEditor.jsx` (instantâneos do estado) | servem para tudo que muda o estado do projeto |
| Render dos textos com motion (fatias de 1/15 s, libass) e das mídias (expressões do FFmpeg) | `texts.js`, `overlay.js` | usam as contas de `shared/` (prévia = render) |

### O que foi corrigido

- **Letras quebrando emojis e acentos:** a divisão era por ponto de código (`[...texto]`): 👍🏽,
  👨‍👩‍👧, 🇧🇷 e "e + acento combinado" viravam 2–5 pedaços, cada um animado sozinho (e o tom de pele
  aparecia solto). Agora a unidade é o **caractere visível** (`graphemes`, com `Intl.Segmenter`),
  na prévia, no render (posição de cada letra e espaçamento) e na máquina de escrever.
- **Opacidade dos quadros-chave tinha mínimo de 10 %:** um Fade In por quadros-chave começava
  com a camada "fantasma". O mínimo agora é 0 (o render dos textos e das mídias já aceitava).
- **Dois fades somados:** aplicar uma entrada por quadros-chave num texto que já tinha a entrada
  simples "Fade" fazia os dois juntos. O preset de entrada/saída agora desliga a entrada/saída
  simples do bloco e o ✕ do preset devolve a que estava (as por letra/palavra/linha continuam).

### O que foi implementado

1. **Presets de motion que viram quadros-chave** (`shared/kfPresets.js`), em 3 categorias:
   - *Texto*: Fade In, Fade Out, Fade Up, Fade Down, Slide In/Out (4 direções), Scale Pop,
     Blur Reveal, Character Reveal, Word Reveal, Line Reveal;
   - *Imagem e vídeo*: Slow Zoom In/Out, Pan para a esquerda/direita (mídia em tela cheia ganha
     zoom para a borda não aparecer), Push In, Pull Out (e os fades/slides);
   - *Elementos gráficos*: Pop In, Scale In, Rotate In, Scale Out, Float, Draw On (formas).

   Cada preset grava quadros comuns (com a curva no gráfico de velocidade) — aparecem na faixa,
   dá para mover, mudar a curva, copiar e salvar. Opções: **duração, direção, intensidade e
   curva** (Suave, Suave nas duas pontas, Linear, Forte, Passa do ponto). Respeita a duração da
   camada (no máximo 90 % dela) e **chega no valor que a animação já tem** naquele instante.
   Entrada no começo + saída no fim se combinam; reaplicar troca (não empilha). A lista
   **"Aplicados nesta camada"** reajusta cada preset (duração, intensidade, direção, curva) ou
   tira com ✕ — o ✕ apaga **só os quadros daquele preset**. Preset que não serve para a camada
   (ex.: Draw On num texto, Word Reveal numa forma, qualquer um num áudio) fica desligado com o
   motivo e, pela biblioteca, avisa em vez de aplicar calado.
   Onde: **Propriedades › Presets de motion** (texto, forma e mídia; categorias + busca) e
   **Biblioteca › Movimentos** (cartões ◆ com miniatura animada, prévia ao passar o mouse na
   camada selecionada, clique duplo, arrastar, teclas 1–9, botão direito no bloco).
2. **Staggered Reveal entre camadas:** com várias camadas selecionadas (Shift+clique), o preset
   de entrada entra numa de cada vez (campo *Escalonar*, s entre camadas), de cima para baixo e
   da esquerda para a direita.
3. **Animação por linha:** 6 entradas novas (*Linhas subindo, subindo do desfoque, em foco,
   deslizando, com mola, assentando*), com duração e atraso por linha. O recuo do começo da linha
   fica parado.
4. **Ordem do escalonamento** das letras/palavras/linhas: do começo, do fim, do centro para as
   pontas, das pontas para o centro ou aleatória (sempre a mesma para o mesmo texto — a prévia e
   o render sorteiam igual). Campo `staggerOrder` (o padrão não é gravado).
5. **Copiar/colar UM quadro-chave:** botão direito no ◆ do texto/forma → *Copiar este
   quadro-chave* (todas as propriedades daquele instante, com interpolação, curva e alças);
   botão direito no bloco (ou no ◆) → *Colar quadro-chave no playhead*. Nas mídias, o menu do ◆
   da faixa de quadros tem *Copiar o quadro* e o cabeçalho ganha **◆ Colar**. Só cola no mesmo
   tipo de camada (a escala do texto e a da mídia medem coisas diferentes).

### Arquivos alterados

`shared/kfPresets.js` (novo), `shared/textLayers.js` (grafemas, linhas, ordem), `shared/layerKeys.js`
(opacidade 0, `keysAt`/`pasteKeysAt`), `shared/textMotion.js` (guarda `kfFx`),
`server/src/pipeline/texts.js` (grafemas e linhas no render), `web/src/components/TimelineEditor.jsx`
(seção de presets, biblioteca, copiar/colar quadro, ordem e linhas nas Propriedades),
`web/src/components/KeyframeLanes.jsx` (copiar/colar), testes em `server/test/kfPresets.test.js`.

**Dependências:** nenhuma nova. **Formato do projeto:** só campos novos e opcionais
(`staggerOrder`, `kfFx`, entradas `linhas-*`); projetos antigos abrem iguais. `kfFx` é limpo ao
carregar (só presets conhecidos, campos validados).

### Testes

- `server/test/kfPresets.test.js` (16 testes): grafemas (emoji com tom, família, bandeira, acento
  combinado), ordem do escalonamento, plano por linha, cada tipo de preset, combinar/reaplicar/
  reajustar/tirar, limites da camada, mídia (pan/slide nas coordenadas da mídia), escalonamento
  entre camadas, limpeza do `kfFx`, copiar/colar quadro e **pelos pixels do render**: linha 2 só
  aparece depois da linha 1, Fade In começa invisível e fica inteiro, Pop In cresce até o tamanho.
- Suíte inteira: 823 testes passando. Build do web sem erros.
- No editor (navegador, timeline em branco): aplicar Fade Up cria 2 ◆ no bloco; Slow Zoom In
  combina; ✕ tira só um; Ctrl+Z devolve; Draw On fica desligado em texto com o motivo; Entrada
  "Linhas subindo" mostra *Duração/Atraso por linha* e *Ordem de entrada*; Biblioteca › Movimentos
  mostra os cartões ◆, a prévia ao passar o mouse e o clique duplo aplica.

### Limitações que ficaram

- **Tracking Expand e Mask Reveal de texto** não entraram: o render de texto (libass) e a prévia
  (CSS) não têm hoje a mesma conta para espaçamento animado em texto alinhado à esquerda, nem uma
  máscara por linha. Seria preciso estender `textInFrame`/`segTags` com esses canais.
- **Desfoque, brilho e demais efeitos não têm quadros-chave** (só posição, escala, rotação e
  opacidade): o render das mídias é por expressões do FFmpeg, onde o desfoque não anima por quadro.
- Sem **posição Z / 3D** e sem **mola de verdade** (a curva "Passa do ponto" é uma Bezier com
  overshoot, não uma mola com várias oscilações).
- As anotações `kfFx` das **mídias** ficam no projeto do editor (salvamento automático); o
  servidor do render não precisa delas e não as guarda no job.

### Próximos passos recomendados

1. Tracking Expand e Mask Reveal por linha (canal de espaçamento e de recorte no render em fatias).
2. Desfoque animável para textos/formas (o render em fatias já desenha `\blur` por fatia).
3. Presets salvos pela pessoa a partir de "Aplicados" (hoje salva-se a animação inteira).
4. Sincronizar os presets de entrada às palavras faladas/batidas (já existe "Pulsar nas palavras").

## Sound design no editor (v1.146) — Openverse + Earshot + Real SFX

O que as ferramentas de sound design instaladas no Claude Code (`sound-design/` na raiz do
repositório) fazem, trazido para dentro do Riseframe:

- **Efeito no quadro exato** (`shared/sfxSync.js` `snapEvents`): todo efeito é encaixado no
  início de um quadro do vídeo; dois sons iguais no mesmo quadro viram um.
- **Som nos cortes de cena** (opção "Som nos cortes de cena" no assistente, `sfxSceneCuts`): a
  detecção de cena do FFmpeg acha os cortes da própria imagem (não só os da remoção de silêncio)
  e os que ficaram sem som ganham o efeito de corte escolhido (padrão whoosh).
- **Efeitos abaixam quando alguém fala** ("Abaixar quando falam", padrão ligado, `sfxVoiceSafe`):
  os efeitos passam por um barramento próprio que desce 8 dB nas janelas de fala (das palavras
  que ficaram na transcrição). A voz, os diálogos e a música originais nunca mudam.
- **WAV só com os efeitos** (`sfxStem`, padrão ligado): sai ao lado do MP4, do tamanho do vídeo
  final, com a mesma velocidade geral e o mesmo ganho do volume final (−14 LUFS). Com velocidade
  por trecho ou congelar quadro ele não sai (o tempo não bateria) e o relatório diz. Botão
  "Baixar só os efeitos (WAV)" no resultado; rota `GET /api/jobs/:id/sfx-track.wav`.
- **Relatório de sincronia e licenças** (card "Sound design" no resultado): por efeito, o
  quadro, o tempo, o erro MEDIDO no WAV (o pico caiu onde devia: início do som + pico dentro do
  arquivo, dividido pelo tom — um whoosh que chega antes do corte é o desenho do som, não erro),
  a origem (Riseframe, Openverse, Earshot, biblioteca online) e a licença/crédito; quanto o
  original ficou igual (correlação do final menos os efeitos com o áudio de antes). Os créditos
  que pedem atribuição entram em "Créditos para a descrição do post".
- **Correção: o limitador atrasava o áudio 5 ms.** O `alimiter` do FFmpeg, por padrão, atrasa a
  saída pelo tempo de ataque (5 ms) — o áudio do vídeo (voz, música, efeitos) saía 5 ms atrás da
  imagem em toda mistura de efeitos, trilha/overlay e sequência. Agora `latency=1` compensa (a
  conferência do original pegou: correlação 0,78–0,83 antes, > 0,99 depois).
- **Earshot funcionando com a versão atual**: os ids do banco de sons que o app usava
  (`whoosh_fast`, `impact_cinematic`…) não existem mais no Earshot 1.0 — a reserva nunca
  funcionava. Agora cada tipo é pedido em palavras (`earshot make "a fast whoosh transition"`),
  e o Earshot é achado sozinho no PATH ou em `~/.local/bin` (onde o `uv tool install` põe);
  `EARSHOT_BIN=off` desliga, `EARSHOT_IDS` continua usando um id do banco. Conferido com o
  Earshot de verdade instalado.
- Sons da biblioteca online levam a fonte e o crédito até o relatório.

Testes: `server/test/soundDesign.test.js` (contas, mistura, áudio medido, Earshot real quando
instalado e o pipeline inteiro com cortes de cena, relatório e o WAV para baixar).

## "Aprender o estilo", trilhas e acabamento do motion (v1.145)

- **Erro 401 no "Aprender o estilo"**: a chave do Claude do `chaves.env` foi recusada pela
  Anthropic (chave errada ou revogada) e o app parava ali, mostrando o JSON do erro. Agora
  (`server/src/pipeline/llm.js`): a chave é limpa ao ler (espaços, aspas, caracteres invisíveis
  de quando se cola); se a Anthropic responder 401, a chave é marcada como recusada até o app
  reabrir e **o pedido vai para o Claude da conta do site** — inclusive com imagens
  (`/api/remote/llm` aceita `content` com até 24 imagens PNG/JPG/WEBP de 2 MB, `remoteContent`);
  sem conta, a mensagem diz em português o que fazer (Arquivo → Configurar chaves, ou apagar a
  linha). "Aprender o estilo" também funciona **sem chave nenhuma**, pela conta; os quadros das
  referências vão em JPEG (bem mais leves). Teste com uma Anthropic falsa respondendo 401.
- **Trilhas geradas viraram música com arranjo** (`shared/soundtrack.js`): antes era o mesmo
  loop de 4 acordes do começo ao fim. Agora: frases de 4 compassos com energia (intro só com
  harmonia → leve → cheia, com uma "respiração" a cada 4 frases), **parte A e parte B** com outra
  sequência de acordes, **melodia** (tema sorteado pela semente — cada trilha tem o seu, a
  mesma semente repete a música; a resposta resolve na tônica; as notas seguem a escala do acorde
  do momento, sem a nota que "raspa"), arpejo no Tech, **viradas de caixa** no fim das frases,
  **prato** quando a energia volta, eco pingue-pongue na melodia, baixo ~3 dB mais baixo (os
  acordes e a melodia aparecem no celular) e som "de fita" no Lo-fi. A entrada de cada cena
  continua cheia e nada toca no drop. **Três estilos novos**: Emocional (piano, 72 bpm), Trap /
  hip hop (808 que desliza, rajada de chimbal, 140) e Alegre / vlog (122). No automático, cada
  vídeo ganha a sua melodia (antes a semente era fixa).
- **Acabamento do motion por prompt** (`shared/promptMotion.js`, prévia e render): o texto
  **nunca sai do quadro** com o zoom da câmera nem perto da borda (`safeWidth`); palavra
  destacada com brilho fica **nítida** (o halo é da cor do destaque, a letra é redesenhada por
  cima — antes um halo branco lavava a palavra); no gráfico a **seta vai atrás das barras** e
  termina acima da última (não risca os números); no showreel de palavras **não há mais quadro
  vazio** entre uma palavra e a outra. Conferido pelos pixels (`motionPolish.test.js`).

## B-roll e silêncio do vídeo "A fábrica pegou fogo" (v1.144) — análise do vídeo enviado

O vídeo enviado (1:45) mostrou: 2,5 s parado antes da 1ª fala; tela preta no B-roll (o clipe de
banco abria com fade do preto); maquete de fábrica sem fogo para "a fábrica pegou fogo"; família
num cômodo escuro para "família, velas, abraço" (aniversário); desfile de tambores para "o fogo e o
céu da cidade"; e nenhuma imagem de 23 s até o fim. Correções (regras do free-b-roll: imagem
coerente com a linha falada e conferir os quadros de cada cutaway):

- **Acontecimento da frase** (`shared/brollAnchor.js › eventQuery`): fogo/incêndio, enchente,
  aniversário/velas, Natal, demissão — junto do objeto citado ("factory on fire", "city on fire",
  "family birthday party cake candles"). Novas cenas: telefone, seguro, planilha, funcionários,
  salário, dívidas, mesa de jantar, fumaça, ruínas, prédio, reconstrução, fábrica.
- **Espalhar pelo vídeo inteiro**: o espaço entre imagens leva em conta a duração e o limite (antes
  as 6 acabavam nos primeiros ~20 s).
- **Sem busca solta**: palavra sem cena, sem complemento e fora dos temas não vira busca ("fundada",
  "pensam"); tempo e quantidade (anos, semanas, milhares) e expressões ("todo mundo", "mão de obra")
  saem.
- **Começo preto e mídia escura**: o blackdetect/brilho confere cada B-roll baixado; o começo preto
  é pulado (`-ss`) e mídia toda escura troca pelo próximo resultado (até 3).
- **Silêncio do começo/fim**: no automático, pela transcrição (mesmo com ruído de fundo a −30 dB);
  no editor, também na timeline montada (vídeos juntados).
- IA: as mesmas regras (acontecimento, expressões, espalhar até o fim) no pedido de B-roll.

## Três habilidades premium (v1.143) — free-b-roll, motion-graphics e vox-style-video

Os três repositórios (matt-j-penny) são guias de processo para agentes, não bibliotecas: as regras
deles viraram código próprio do editor (nada foi copiado nem executado).

- **VOX (colagem editorial de papel)** — novo estilo de motion `vox` (`shared/motionStyles.js`,
  mesmo desenho na prévia e no render), seguindo o `VOX-STYLE.md`: um só mundo de papel creme com
  grão, retícula e tiras coloridas nas bordas; recortes de revista em preto e branco com borda de
  papel; etiquetas curtas carimbadas que assentam com um leve exagero; círculo e seta desenhados à
  mão; anéis de radar; documento colado (marcas ilegíveis) com marca-texto amarelo e o texto exato só
  na etiqueta; foco de rack (a palavra anterior recua desfocada). 5 cenas: `vx-stamp`, `vx-circle`,
  `vx-rings`, `vx-doc`, `vx-focus`. Paleta: creme, tinta, coral, marinho, sálvia, amarelo contido.
  Sons: papel deslizando, carimbo, lápis, ar no radar.
- **Encaixar na batida** (a parte "librosa" do motion-graphics) — `shared/beatSync.js`: andamento
  por autocorrelação do envelope de ataques, período e fase pela música inteira (erro ≤ 10 ms em 30 s
  nos testes), conferência de "metade do andamento" e confiança. Trilha gerada pelo app usa o
  andamento dela; outra música, `GET /api/media/:id/beats`. No editor (Trilha sonora →
  **🥁 Encaixar na batida**): entradas do motion, cortes de câmera, efeitos, transições e sons a até
  0,12 s de uma batida passam para ela (a duração fica).
- **free-b-roll** — fonte **Unsplash** (fotos; `UNSPLASH_ACCESS_KEY`; o aviso de download exigido
  pela API), **licença e página** em cada mídia (Pexels agora com o autor também) e um bloco só de
  **"Créditos para a descrição do post"** no resultado (imagens, música e sons, com "Copiar todos")
  — `shared/sourceCredits.js`. A busca por cena filmável (não pelas palavras) já veio na v1.141.

## Silêncio do começo e do fim sai por padrão (v1.142)

- No editor, o silêncio antes da 1ª fala e depois da última só era cortado se tivesse menos de 2,5 s
  (era tratado como "abertura de propósito"): o vídeo começava parado. Agora sai por padrão, deixando
  um respiro natural de 0,25 s antes da 1ª palavra e 0,4 s depois da última; só um silêncio muito
  longo nas pontas (≥ 10 s) é tratado como cena de propósito. Clicar na pausa inverte, como antes.

## Corte de podcast (v1.141) — referências do dono em `docs/ANALISE-PODCAST-REF.md`

- Novo estilo de motion **🎙️ Corte de podcast** (assistente e editor), em 5 estilos tirados das
  referências analisadas quadro a quadro: **Dinâmico premium**, **Autoridade 3D**, **Ensinamento
  dourado**, **Conselho íntimo** e **Documentário** (`shared/podcastCut.js`).
- **Câmeras**: troca seca no **fim da frase** (ou na vírgula com respiro; fala corrida longa quebra
  no maior respiro), o 1º plano situa (aberto), alterna aberto/close no ritmo do estilo (2,2–4,1 s),
  **close extremo** no conselho/revelação (no Conselho fica nele), empurrão lento no gancho
  (Autoridade) e **nenhuma câmera** no Documentário (a emoção segura o plano). Pergunta nunca vai ao
  extremo.
- **Legenda** do estilo (klickpin, sombra 3D no alto, premium dourada, duas linhas, serifa Garamond)
  com **cor pelo sentido** (dourado positivo, vermelho negação/alerta), **palavra-chave maior** em
  cada frase e, no Documentário, **a pergunta dourada** (quem pergunta × quem responde).
- **Gráficos na palavra**: correção "não é X, é Y" / "X over Y" (X riscado, Y numa caixa), seta ↑/↓
  na palavra ("goes down", "cresce"), comparação em lista ("better than real estate… oil… gas").
- **Som**: transição e som do estilo (glitch curtinho no Dinâmico, desfoque no Ensinamento), batida no
  gancho, brilho no close do conselho, trilha do estilo (Tech, Pulso, Lo-fi; Documentário sem trilha).
- **Fim**: o relatório diz o gancho (pergunta, superlativo, condicional, contradição), o arco
  (pergunta-resposta, contraste, revelação) e o fim (eco, punchline, reação muda); chamada para ação
  opcional numa tela preta depois da fala (ou num cartão embaixo, se a fala vai até o fim).
- Correção junto: no automático, a câmera do **Motion Design** e do **Corte de podcast** não era
  aplicada (a etapa de zoom só ligava para o Criador).

### B-roll coerente com a fala (v1.141)

- A imagem entra **na palavra que ilustra** (0,12 s antes), não no começo da frase, e sai antes da
  próxima ideia; sem sobreposição (`shared/brollAnchor.js`).
- Palavra abstrata vira **cena filmável** ("mente" → pessoa relembrando com fotos, "tempo" → relógio,
  "down" → gráfico caindo, "slave" → correntes se quebrando); abstrata sem cena ("princípio",
  "felicidade") não vira busca; complemento e tema do vídeo continuam valendo mais.
- **Relato sensível** (morte, suicídio, abuso, doença grave, luto — e a frase antes/depois) fica sem
  B-roll.
- IA: devolve a **palavra exata** ("anchor") onde a imagem entra; regra de coerência com o sentido da
  frase inteira; a escolha pela visão também olha o contexto.
- Conferido nos trechos reais das referências: "mente" (pt) entra aos 6,0 s com a cena da memória,
  como no corte original (5,9 s); nenhuma imagem na leitura da carta.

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
| ~~Biblioteca da equipe~~ | **Removida na v1.123**: o Riseframe é um editor individual — equipe, membros e convites são coisa do CRM (RiseFlow). Para passar animações a outra pessoa: Exportar/Importar arquivo. |
| Prévia na camada selecionada | Passar o mouse num cartão de animação/movimento (Movimentos, Minhas animações) toca a animação no texto/forma ou mídia selecionado, na própria prévia ("Prévia: nome"), sem mudar nada; tirando o mouse, volta ao normal. |

## Ideias para depois — feitas na v1.122

| Ideia | Como ficou |
|---|---|
| ~~Aviso de novidades da equipe~~ | **Removido na v1.123** junto com a biblioteca da equipe. |
| Pastas (etiquetas) | Nos cartões de Minhas animações e Meus movimentos (menu **⋯** → Etiquetas): etiquetas separadas por vírgula (até 8, ex.: "Entradas, Chamadas, Marca X"). A categoria mostra a barra **Pastas** (Todas · Entradas · 3 …) para filtrar, e a busca também procura nas etiquetas. Vão junto no arquivo exportado. |

## Ideias para depois — feitas na v1.123

| Ideia | Como ficou |
|---|---|
| Ordenar e contar uso | Minhas animações e Movimentos ganharam **Ordem**: Padrão, Mais usadas, Usadas por último, Mais novas, A–Z (guardada no navegador). Cada vez que um efeito é aplicado conta um uso; o cartão mostra "3×". Nas minhas animações/movimentos o uso fica no item (vai para a conta e para o arquivo); nos prontos, no navegador. |
| Renomear | Nos cartões de Minhas animações e Meus movimentos (hoje pelo menu **⋯**). |

Também: a biblioteca da equipe saiu do editor (ver acima).

## Ideias para depois — feitas na v1.124

| Ideia | Como ficou |
|---|---|
| Duplicar | Menu **⋯** (ou botão direito) nos cartões de Minhas animações e Meus movimentos → **Duplicar**: a cópia "… (cópia)" fica logo depois do original, com as mesmas etiquetas e sem a contagem de uso — para renomear, etiquetar ou aplicar e salvar uma variação. |
| Desfazer ao apagar | Apagar (✕ ou menu) não pede mais confirmação: aparece a barra **"… apagada. Desfazer"** por 10 s, e o item volta no mesmo lugar, com etiquetas e contagem. |

O menu **⋯** reúne Renomear, Duplicar, Etiquetas e Apagar (no lugar dos botões ✎ e 🏷); 🏷 aparece no cartão quando ele tem etiquetas.

## Ideias para depois — feitas na v1.125

| Ideia | Como ficou |
|---|---|
| Prévia ampliada | Botão **⤢** nos cartões de Movimentos e Minhas animações (ou menu ⋯ → **Ver maior…**): abre um palco no formato do projeto com "Seu texto aqui" fazendo a animação, desenhado pelo mesmo `StageLayers` da prévia do editor (entrada, letras, quadros-chave, curvas e movimento iguais ao vídeo). Repete sozinho, dá para pausar e arrastar o tempo; **Aplicar na camada selecionada** (ou Colocar no playhead). Esc fecha. |
| Atalhos 1–9 | Com um texto/forma ou mídia selecionado, as teclas **1–9** aplicam as animações/movimentos mais usados (contagem de uso). O número aparece no canto do cartão; entradas/saídas de texto avisam se a camada for mídia. Também na lista de atalhos. |

## Ideias para depois — feitas na v1.126

| Ideia | Como ficou |
|---|---|
| Prévia sobre o vídeo de verdade | A prévia ampliada usa o **quadro atual do vídeo** como fundo (botão **Fundo: vídeo / vazio**) e, com um texto selecionado, mostra a animação **nele mesmo** (visual e lugar), em vez do texto de exemplo. Sem quadro disponível, fica o palco vazio. |
| Fixar teclas 1–9 | Botão direito em qualquer cartão de animação/movimento (ou menu ⋯ das suas) → **Fixar na tecla (1–9)…** / **Soltar da tecla N**. Fixadas ficam com 📌 e cor roxa no cartão; as teclas livres continuam com as mais usadas. |

## Ideias para depois — feitas na v1.127

| Ideia | Como ficou |
|---|---|
| Teclas fixadas na conta | As fixações das teclas 1–9 vão para a conta junto da biblioteca (`pins` em `/api/motion-library`) e valem em qualquer computador; o navegador guarda uma cópia para quando estiver sem conexão. Na primeira vez, as do navegador sobem para a conta. |
| Painel das teclas | Botão **Teclas 1–9** na biblioteca (ou tecla **0**): lista as 9 teclas com o nome, o tipo, quantas vezes foi usada e se é fixada ou "mais usada"; **Aplicar** na camada selecionada, **⤢** ver maior e **Soltar**. Esc ou 0 fecha. |

## Ideias para depois — feitas na v1.128

| Ideia | Como ficou |
|---|---|
| Arrastar para trocar as teclas | No painel **Teclas 1–9**, arraste uma linha para outra tecla: as duas trocam de lugar e ficam fixadas (`swapQuickSlots`); arrastar para uma tecla livre só muda de lugar. |
| Teclas no botão direito dos blocos | O menu do bloco de texto/forma e de mídia mostra "Tecla N: nome" (só as que servem para a camada) e aplica direto naquela camada. |

## Reel VSL premium (v1.128)

- **Estilos**: Roxo neon, **Preto e ouro (luxo)**, Azul tech, Verde dinheiro e Rosa vibrante (`VSL_THEMES`), escolhidos no assistente de criação. O tema muda as cores dos textos, do card de vidro e do botão, e **recolore o fundo e a moldura da tela dividida** no FFmpeg (conferido pelos pixels). O luxo usa Garamond itálico dourado na palavra de destaque.
- **Acabamento**: traço na cor de destaque que se desenha sob o rótulo da tela dividida; sublinhado que se desenha embaixo da palavra forte do letreiro, que "respira" de leve; números a partir de 10 **contam** até o valor.
- **Chamada no fim**: se a pessoa pede ação nos últimos 6 s ("comenta aqui embaixo", "segue", "link na bio"…), vira um **botão** na cor do tema, pulsando, com "ÚLTIMO PASSO" em cima, a legenda escondida e um "pop".
- Tudo planejado em `shared/vslPlan.js` (`premium: false` volta ao visual anterior); testes em `server/test/vsl.test.js`.

## Ideias para depois — feitas na v1.129

| Ideia | Como ficou |
|---|---|
| Barra de progresso no topo | O VSL já sai com uma barra fina no topo: trilho claro e preenchimento na cor de destaque, que cresce sem parar do começo ao fim (pedaços que se desenham da esquerda, um depois do outro, sem passar do fim do vídeo). Conferido pela conta (`progressAt`) e pela prévia (`shapeFrame`). |
| Trocar o estilo do VSL no editor | Na aba **Texto** aparece **Estilo do VSL** quando o projeto tem um VSL (`detectVslTheme`): um clique recolore textos, formas, botão e barra no novo tema e troca a fonte de destaque (Garamond itálico no luxo) — `restyleVsl`, com desfazer. Ali também se liga/desliga a barra de progresso. O fundo da tela dividida muda ao gerar o vídeo de novo. |

## Ideias para depois — feitas na v1.130

| Ideia | Como ficou |
|---|---|
| VSL montado no editor (e o fundo trocado sem gerar de novo) | Antes, ao abrir um VSL pronto na timeline, o editor abria o vídeo original sem nada do VSL — o painel "Estilo do VSL" não aparecia para ninguém. Agora a aba **Gráficos** tem o card **🎬 Reel VSL** (Montar / Refazer / Tirar, com os 5 estilos), e o vídeo criado como VSL já abre montado. A câmera vira **quadros-chave do vídeo principal** (`vslCameraKeys`: punch a partir do rosto, punch seco em "Manter", troca suave de 0,45 s), o **fundo** vai na faixa "por baixo", a **moldura do card** entra por cima com fade em cada tela dividida e o gancho ganha preto e branco + glitch (`vslEditorParts`). Trocar o estilo troca também o fundo e a moldura (arquivos já recoloridos por estilo, `vslAssets`). A prévia é o vídeo final; conferido pelos pixels do vídeo exportado (`server/test/vslEditor.test.js`). A câmera do VSL automático passou a mover o centro do vídeo em linha reta na troca — a mesma conta dos quadros-chave (testada instante a instante). |
| Marcas de capítulo na barra | Cada tela dividida vira um tracinho claro na barra de progresso, por cima do preenchimento (também ao religar a barra no editor). |

## Ideias para depois — feitas na v1.131

| Ideia | Como ficou |
|---|---|
| Prints de prova no VSL do editor | O card **Reel VSL** tem **Prints de prova** (até 8): **Enviar prints** ou **Da biblioteca**; os do assistente de criação já vêm marcados. Entram no painel de cima da tela dividida, primeiro onde a pessoa cita números, com a mesma conta de tamanho e posição do automático (`vslProofMedia`, usada também em `server/src/pipeline/index.js`). |
| Rosto na posição do card | O VSL do editor usa o rosto achado no vídeo (`/api/jobs/:id/subject`, o mesmo do automático) para enquadrar a pessoa no card e para o ponto do punch; foco arrastado à mão na tela dividida decide. O VSL marcado no assistente espera essa busca (até 8 s) antes de montar. Sem rosto, usa o centro e avisa. |

## Ideias para depois — feitas na v1.132

| Ideia | Como ficou |
|---|---|
| Arrastar a pessoa dentro do card | No card **Reel VSL**, **Pessoa no card** mostra o card com o quadro do vídeo: arraste e só as telas divididas mudam (a tela cheia e o punch continuam iguais), sem refazer nada e sem deixar borda no card (`nudgeVslSplit`, `vslSplitBounds`). **Todas as telas divididas** ou **Só esta** (a do playhead; ao arrastar fora de uma, o playhead vai para a 1ª). |
| Escolher a tela de cada print | Com o VSL montado, cada print ganha um seletor **automático / tela 1 (0:03) / tela 2…**; **Refazer o VSL** coloca cada um onde pediu e os automáticos nas melhores telas que sobraram (`vslPlan({ proofSplits })`; cada vaga leva o número do print, `slot.proof`). |

## Ajustes pedidos no VSL (v1.133)

| Pedido | Como ficou |
|---|---|
| Sem B-roll dentro do card | O B-roll entrava antes da câmera do VSL, que encolhia o quadro inteiro (com o B-roll) para dentro do card. Agora, no VSL, os momentos de B-roll que caem numa tela dividida (com a troca e uma folga) ou no gancho saem do plano (`brollOutsideVsl`) — o B-roll fica só na tela cheia. No editor, a revisão do B-roll já começa com esses momentos desligados. |
| Enquadrar só a pessoa, melhor | O rosto é achado no vídeo de ANTES do B-roll e só o rosto conta (não o movimento). O zoom no card segue o tamanho do rosto: a cabeça ocupa ~30 % da altura do card, a 40 % do topo (`vslSplitScale`, igual no automático e no editor). |
| Imagens coerentes | Os resultados dos bancos agora trazem a descrição (nome do vídeo na URL do Pexels, texto da foto, etiquetas do Pixabay, título da Wikimedia/Google). Entra o que mais combina com a busca; do Pexels/Pixabay, o que não tem nenhuma palavra em comum sai — melhor sem B-roll do que uma imagem aleatória (`rankByRelevance`). Na revisão, os mais coerentes vêm primeiro. |
| Tirar a linha de cima | A barra de progresso vem desligada; liga na aba Texto → Estilo do VSL, se quiser. |

## Correção (v1.133.1): aba Cor deixava o app com a tela vazia

Projetos (e rascunhos/modelos) salvos antes das rodas de cor guardavam os ajustes sem `wheels`. Ao abrir a aba **Cor**, o editor lia `colorAdj.wheels.lift` e o erro apagava o app inteiro. Agora o valor restaurado passa por `normColorAdj` (projeto, rascunho e modelo), a aba lê as rodas com segurança e há uma proteção de erro: um problema numa aba mostra um aviso só nela ("Tentar de novo" / "Recarregar o app"), e no app inteiro um aviso com "Recarregar", em vez da tela vazia.

## Motion "como o Claude faria" (v1.134) — a partir da referência do dono

A referência (Reel de criador, 17 s) foi analisada quadro a quadro e pelo áudio: tipografia sobre a pessoa (palavra-chave grande em limão com brilho, ligações pequenas brancas encaixadas), texto atrás da pessoa, risco vermelho no assunto da fala negativa, ícone desenhado, zoom forte no rosto com anel de luz e balão, visor de gravação (REC + cantos) com cartões de alerta vermelhos; no som, música baixa o tempo todo (aparece nas pausas), silêncio curto e impacto forte na entrada do momento principal, voz em −15 LUFS.

| Peça | Como ficou |
|---|---|
| **Estilo "🎬 Criador (limão, câmera e som)"** | Novo visual do Motion tipográfico (`shared/creatorMotion.js`, em camadas editáveis): blocos da fala com a chave limão com brilho (`palavras-escala`) e as pequenas brancas (`palavras-desfoque`); **risco vermelho** que se desenha no assunto quando a fala é negativa ("seu conteúdo nunca funciona" → risca "conteúdo"; nunca risca a palavra negativa); **zoom no rosto** nos blocos mais fortes (quadros-chave do vídeo com o rosto parado no lugar, escala pelo tamanho do rosto) com **anel de luz** (contorno + halo) em volta da cabeça, **desfoque de movimento** na ida e na volta e o texto saindo de cima do rosto; **perguntas** viram **cartões de alerta** vermelhos de vidro empilhados (! e ×, texto digitando) com o **visor REC** e cantos; **seta desenhada** em limão apontando a palavra; sons de ar/batida/risco/alerta. No editor (Gráficos → Motion tipográfico → Visual), no assistente de criação e no automático (o rosto é achado no vídeo). |
| **Trilha sonora original** | `shared/soundtrack.js`: música sintetizada pelo próprio app (sem direitos autorais) em 4 estilos — Pulso cinematográfico (100 bpm), Lo-fi (82), Tech/negócios (118), Épico (90) — com harmonia, baixo, bateria, reverb; **sobe (riser) antes de cada cena, para um tempo antes da entrada (drop), bate (impacto) na entrada e recomeça o compasso ali**; intro só com a harmonia e saída suave. Card **🎵 Trilha sonora** (Gráficos e Áudio) gera a faixa na biblioteca, batendo nas cenas do motion, telas divididas do VSL e cenas premium; o ducking da mistura abaixa a música quando a pessoa fala. No assistente: "Trilha sonora" junto do Motion e do VSL (`options.soundtrack`). Conferido medindo o áudio (riser por cima da música, impacto na entrada) e no vídeo final (música nas pausas, voz na frente). |

## Música de acervo livre e B-roll com contexto (v1.135)

| Peça | Como ficou |
|---|---|
| **Músicas reais do acervo livre** | Busca no **Openverse** (openverse.org, da fundação WordPress — gratuito, sem chave), que reúne Jamendo, ccMixter, Freesound e Wikimedia, **só com licença que permite uso comercial e edição** (CC0, CC BY, CC BY-SA). Card **🎵 Trilha sonora → Acervo livre**: 8 climas (Cinematográfico, Motivacional, Negócios, Lo-fi, Energia, Emocional, Suspense, Hip hop) ou busca livre, ▶ para ouvir antes, **Usar** baixa para a biblioteca. Instrumentais e faixas que cobrem o vídeo vêm primeiro (`rankTracks`); a música **entra onde já tem energia** (pula a introdução parada, `musicEntryOffset`), com entrada/saída suaves, e ganha **subida + batida nas cenas do motion** (`musicHitSfx`). O **crédito** (CC BY/BY-SA pedem) aparece com "Copiar crédito" no editor e no resultado. No assistente e no automático: "Música do acervo livre" por clima (`soundtrack: 'livre:<clima>'`); se o acervo não responder, entra a trilha gerada. O servidor busca a URL pelo id da faixa (nunca baixa um endereço vindo do navegador); buscas ficam 1 h em cache; com `OPENVERSE_CLIENT_ID`/`OPENVERSE_CLIENT_SECRET` (cadastro grátis) o limite sobe (sem chave: 100/min, 1000/dia por conexão). |
| **B-roll pelo contexto (visão do Claude)** | Cada momento de B-roll leva a frase falada em volta; o **Claude olha as miniaturas** dos candidatos junto com a frase e escolhe a que mostra o que está sendo dito — ou **nenhuma** (o trecho fica sem B-roll em vez de uma imagem fora de contexto) — `server/src/pipeline/brollVision.js`. No automático e na revisão do B-roll do editor (o 1º candidato é o escolhido; sem nenhum que combine, o momento começa desligado). App de PC ligado à conta: a escolha pela imagem roda no site, na busca pela conta. A análise por IA agora monta cada busca como uma cena filmável ("woman recording video phone"), nunca um conceito abstrato ("mindset", "success"). |

## Ideias para depois

- VSL no editor: guardar os prints e as escolhas de tela no projeto (hoje ficam na sessão do editor).
- Criador: texto atrás da pessoa automático na palavra mais forte (usa o recorte do "Texto atrás da pessoa").
- Criador: balão de notificação ao lado do anel no zoom (como na referência).
- B-roll: Internet Archive (Prelinger) e Coverr como fontes, depois de conferir a licença de cada uma.
- Seguir um objeto no enquadramento automático (usar o mesmo caminho do quadro que o render usa).
- Prévia do "Texto atrás da pessoa" (hoje só no vídeo final).
