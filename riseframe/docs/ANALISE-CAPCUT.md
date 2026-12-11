# Engenharia reversa — CapCut (editor de vídeo) × Riseframe

O que o CapCut (desktop e celular) oferece, como cada recurso provavelmente funciona por dentro
e onde o Riseframe está. Serve para decidir o que implementar e em que ordem.

> **Sobre as fontes.** Os sites do CapCut não abrem na rede deste ambiente. A lista de recursos
> vem do conhecimento público do produto (menus, tutoriais, notas de versão). Cada linha marca se
> o funcionamento interno é **[observado]** (dá para ver no uso: um arquivo novo aparece, a prévia
> espera processar…) ou **[inferido]** (dedução técnica; não verificado no código do CapCut).

---

## 1. Como o CapCut é montado [inferido]

| Peça | Como funciona | Consequência |
|---|---|---|
| Prévia | Motor próprio na GPU (ByteDance "VE SDK"), compõe as camadas ao vivo | Efeitos leves aparecem na hora |
| Operações pesadas | Viram **arquivo novo** em segundo plano: inverter, estabilizar, remover fundo, reduzir ruído [observado: barra "Processando" e o clipe pisca ao trocar] | A prévia e a exportação usam a mesma cópia: sempre iguais |
| Exportação | O mesmo motor renderiza, quadro a quadro | Nada de "na prévia é diferente" |
| IA (legenda, recorte, voz) | Parte no servidor, parte no aparelho | Precisa de conta/rede para alguns recursos |

**O Riseframe segue a mesma ideia:** contas compartilhadas em `shared/` (prévia e render iguais),
e as operações pesadas de clipe geram uma cópia no servidor (`POST /api/media/:id/process`).

---

## 2. Recursos do CapCut × Riseframe

Legenda: ✅ tem · 🟡 parcial · ❌ não tem · 🆕 entrou nesta versão (1.139)

### Edição de clipe

| Recurso do CapCut | Riseframe | Observação |
|---|---|---|
| Dividir, aparar, mover, camadas | ✅ | timeline com faixas |
| Velocidade normal (0,1–100×) | 🆕 | 0,25–4× por clipe; o som acompanha sem mudar o tom (atempo) |
| Curva de velocidade (montagem, herói, bala…) | 🟡 | trechos de velocidade no vídeo principal; curvas prontas por clipe ainda não |
| Inverter (tocar de trás para frente) | 🆕 | cópia invertida (imagem e som), até 60 s; "voltar ao original" |
| Congelar quadro | ✅ | |
| Estabilizar | 🆕 | vidstab em 2 passadas: suave/médio/forte; no clipe (cópia) e no vídeo principal (render) |
| Máscara (linear, espelho, círculo, retângulo, coração, estrela) | 🆕 | posição, tamanho, giro, suavizar, inverter; a mesma forma na prévia e no render |
| Chroma key | ✅ | |
| Remover fundo (recorte de pessoa) | 🟡 | recorte existe para elementos; não para clipe de vídeo inteiro |
| Quadros-chave | ✅ | posição, escala, giro, opacidade, curvas |
| Modos de mesclagem | ✅ | |
| Recortar / espelhar / girar | ✅ | |
| Rastrear movimento (texto segue o objeto) | 🟡 | rastreio de rosto para enquadrar; texto preso a objeto ainda não |
| Reenquadrar automático (formato) | ✅ | |
| Tela de fundo desfocada | 🟡 | só no reenquadramento |

### Áudio

| Recurso | Riseframe | Observação |
|---|---|---|
| Extrair áudio, fade, volume | ✅ | |
| Redução de ruído | ✅ | tratamento de voz |
| Modificador de voz | ✅ | |
| Texto para fala / narração | ✅ | VoiceStudio (1.138) |
| Batidas da música (marcadores) | ✅ | |
| Abaixar música na fala (ducking) | ✅ | |
| Efeitos sonoros e músicas | ✅ | biblioteca, Openverse, sons reais (1.136) |
| Velocidade do áudio com tom mantido | 🆕 | junto com a velocidade do clipe |

### Texto e legenda

| Recurso | Riseframe | Observação |
|---|---|---|
| Legenda automática, estilos, palavra por palavra | ✅ | |
| Animações de texto (entrada, saída, loop) | ✅ | inclusive "palavras em foco" (1.137) |
| Traduzir legenda | 🟡 | |
| Texto em curva / em caminho | ❌ | |
| Letras de música automáticas | 🟡 | |

### Efeitos e cor

| Recurso | Riseframe | Observação |
|---|---|---|
| Filtros e LUT | ✅ | |
| Ajustes (brilho, contraste, HSL, curvas) | ✅ | rodas de cor e curvas |
| Efeitos de vídeo e transições | ✅ | |
| Efeitos de corpo (contorno, brilho na pessoa) | ❌ | depende de segmentação de pessoa por quadro |
| Retoque de rosto (pele, afinar) | ❌ | |

### IA e modelos

| Recurso | Riseframe | Observação |
|---|---|---|
| Corte automático de silêncio / muletas | ✅ | |
| Vídeo longo → cortes curtos | ✅ | clipes |
| Roteiro → vídeo | 🟡 | |
| Modelos (templates) | ✅ | |
| Avatar / IA gera imagem | ❌ | |

---

## 3. O que entrou na 1.139

| Recurso | Onde | Como funciona |
|---|---|---|
| **Velocidade do clipe** | Propriedades do clipe → "Velocidade, inverter e estabilizar" | o render lê duração × velocidade do arquivo (`trim` + `setpts`); o som passa por `atempo` em cadeia (0,5–2 cada); a prévia usa `playbackRate`. A duração encurta se o arquivo acabar |
| **Inverter** | mesmo painel | `POST /api/media/:id/process {op:'reverse'}` → cópia com `reverse` + `areverse`; o trecho usado é espelhado no arquivo; "voltar ao original" |
| **Estabilizar o clipe** | mesmo painel (suave/médio/forte) | cópia com `vidstabdetect` + `vidstabtransform`, ampliando um pouco e cortando de volta no tamanho exato (bordas pretas somem) |
| **Estabilizar o vídeo principal** | Efeitos → "Estabilizar o vídeo" e Opções | etapa `stabilize` no começo do render; se falhar, o vídeo segue sem |
| **Máscaras** | Propriedades do clipe → "Máscara" | `shared/layerMask.js` calcula a forma (distância com sinal + borda suave). O render grava a máscara como imagem cinza e multiplica o alfa da camada (`alphaextract` + `blend` + `alphamerge`), então combina com chroma e recorte; a prévia usa a mesma grade como `mask-image` |

Conferido pelos pixels do render: máscara em círculo (centro da camada, cantos do vídeo
principal), estrela invertida, clipe a 2× (no segundo 1 aparece o segundo 2 do arquivo), cópia
invertida (começa no último quadro) e estabilização (movimento entre quadros cai mais de 25 %).

---

## 4. Próximos passos sugeridos (por valor)

1. **Curvas de velocidade prontas por clipe** (montagem, herói, bala, salto) — reaproveita os
   trechos de velocidade.
2. **Remover fundo de clipe de vídeo** (segmentação de pessoa por quadro, como cópia processada).
3. **Rastrear objeto** e prender texto/sticker nele.
4. **Tela de fundo** (desfoque, cor ou imagem) para qualquer clipe que não cobre o quadro.
5. **Texto em curva**.
