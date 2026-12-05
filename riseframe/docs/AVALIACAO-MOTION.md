# Avaliação de motion e interações do editor (v1.113)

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

## Próximos passos sugeridos (por impacto)

1. **Faixa de quadros-chave dos textos na timeline** (arrastar ◆ no tempo, como já existe para o
   vídeo principal) e menu de interpolação por quadro.
2. **Caminho de movimento na prévia**: desenhar a trajetória da posição animada e arrastar os pontos.
3. **Predefinições de animação completas** ("entrar da esquerda + flutuar + sair para cima") num
   clique, salvas pelo usuário como "Meus movimentos".
4. **Seleção múltipla** de camadas na prévia (Shift+clique / laço) e alinhamento/distribuição.
5. **Sincronizar com a batida/fala**: quadros-chave nos instantes das palavras ou da música.
6. Aparar a ponta esquerda de um texto com quadros-chave mantendo-os no mesmo instante do vídeo
   (hoje andam junto com o começo), como já é feito nas mídias (`shiftKf`).
