# Sound design no Claude Code: Openverse + Earshot + Real SFX

## Instalar

```bash
bash sound-design/instalar.sh        # Linux/macOS: instala só o que falta, nunca sobrescreve configuração
```
Instala o Earshot (CLI + extras de escuta, versão fixa e testada) e baixa os modelos de escuta, adiciona o servidor
MCP `earshot` (escopo usuário, só se ainda não houver um), copia a skill `real-sfx` para `~/.claude/skills` (só se a
pasta não existir), copia as ferramentas para `~/SoundDesign/ferramentas`, gera o kit do Earshot, confere pelo ouvido
e registra as bibliotecas na Real SFX. Numa máquina vazia leva ~5 min e ocupa ~3 GB; depois, ~6 s. O ambiente da
nuvem roda este script sozinho em cada sessão nova (script de configuração do ambiente "Padrão").
`SEM_MODELOS=1` pula os modelos de escuta (1,1 GB; sem eles não há análise nem comparação).

Os sons baixados da Openverse **não** ficam no repositório: numa sessão nova da nuvem a biblioteca começa só com o
kit do Earshot — baixe de novo com `openverse_sfx.py kit` (ou guarde a sua biblioteca no seu computador).

## Como as três trabalham juntas

```
Openverse (gravações reais, licença aberta) ─┐
                                              ├─> ~/SoundDesign/biblioteca  (catalog.csv + licencas.csv em cada pasta)
Earshot (gera o que falta + ouve e compara) ──┘            │
                                                           v
                     Real SFX (skill): acha os momentos do vídeo, escolhe e põe cada som no quadro,
                     mantém voz/diálogo/música, exporta MP4 + WAV só dos efeitos
                                                           │
                     sonorizar.py: encaixa no frame, mede a sincronia e a preservação do original,
                     gera relatorio.md / relatorio.json / CREDITOS.txt
```

- **Openverse** é a biblioteca **principal** da Real SFX (sons reais); **Earshot** é a **reserva** (usada só quando a
  principal não tem som do tipo). Quando a Real SFX pede um tipo que nenhuma biblioteca tem (ex.: `sub_drop`), o
  `sonorizar.py` pede ao Earshot, confere pelo ouvido dele (CLAP) e reindexa sozinho.
- O Earshot também **confere** a biblioteca: `biblioteca.py verificar` diz se cada som soa como o tipo do catálogo.

## Onde fica cada coisa

| o quê | onde |
|---|---|
| ferramentas | `~/SoundDesign/ferramentas/` (`openverse_sfx.py`, `biblioteca.py`, `sonorizar.py`, `ouvir.py`) |
| biblioteca Openverse | `~/SoundDesign/biblioteca/openverse/<tipo>/…` + `catalog.csv`, `licencas.csv/.json`, `verificacao.csv` |
| biblioteca Earshot | `~/SoundDesign/biblioteca/earshot/<tipo>/…` + os mesmos arquivos |
| projetos | `~/SoundDesign/projetos/<nome>/` (o resultado vai para `resultado/` ao lado do vídeo) |
| Earshot (CLI) | `earshot` (uv tool; modelos de escuta em `~/.cache/earshot/hf`, 1,1 GB) |
| Earshot (MCP) | `~/.claude.json` → `mcpServers.earshot` (escopo usuário) |
| Real SFX (skill) | `~/.claude/skills/real-sfx/` (bibliotecas em `config.json`, índice em `library_index.json`) |

## Comandos

### Openverse

```bash
python3 ~/SoundDesign/ferramentas/openverse_sfx.py search "whoosh transition" -n 10 --max-dur 6
python3 ~/SoundDesign/ferramentas/openverse_sfx.py download "impact hit cinematic" --type impact -n 5
python3 ~/SoundDesign/ferramentas/openverse_sfx.py kit -n 3          # kit inicial (12 buscas × 3)
python3 ~/SoundDesign/ferramentas/openverse_sfx.py credits --out CREDITOS.md
```
Tipos: whoosh, impact, riser, pop, chime, ui, click, typing, error, camera, paper, glass, cartoon, foley, water,
ambience, nature, glitch, other. Só baixa CC0, domínio público, CC BY e CC BY-SA (uso comercial + edição). Nada é
sobrescrito. Limite sem cadastro: 100 pedidos/min e 1000/dia **por endereço de internet**; buscas ficam 6 h em cache.
Para mais: credencial grátis da Openverse em `OPENVERSE_CLIENT_ID` + `OPENVERSE_CLIENT_SECRET` (variáveis de
ambiente, nunca num arquivo do projeto).

### Earshot

```bash
earshot make "a fast whoosh for a title transition" -o whoosh.wav      # gerar
earshot describe whoosh.wav                                           # análise em palavras e números
earshot match whoosh.wav "a deep cinematic whoosh"                    # combina com a descrição?
earshot compare novo.wav --refs ref1.wav ref2.wav                     # comparar efeitos
earshot ab a.wav b.wav --query "a punchy impact"                      # qual dos dois
earshot doctor                                                        # o que está instalado
```
No Claude Code o servidor MCP `earshot` tem 20 ferramentas (make, describe, match, compare, ab, timeline, build…).
**Use caminhos absolutos** nos arquivos (o servidor roda na pasta de usuário).

### Biblioteca (liga as três)

```bash
python3 ~/SoundDesign/ferramentas/biblioteca.py gerar "a soft thump" --type impact --seeds 2   # Earshot → biblioteca
python3 ~/SoundDesign/ferramentas/biblioteca.py kit-earshot
python3 ~/SoundDesign/ferramentas/biblioteca.py verificar            # Earshot ouve e confere o tipo de cada som
python3 ~/SoundDesign/ferramentas/biblioteca.py licencas --out LICENCAS.md
python3 ~/SoundDesign/ferramentas/biblioteca.py configurar-realsfx   # registra as duas bibliotecas na skill
cd ~/.claude/skills/real-sfx && python3.13 scripts/build_index.py   # reindexar depois de baixar/gerar
```

### Sonorizar um vídeo (Python 3.13)

```bash
python3.13 ~/SoundDesign/ferramentas/sonorizar.py VIDEO.mp4            # completo
python3.13 ~/SoundDesign/ferramentas/sonorizar.py VIDEO.mp4 --plano    # só mostra o que iria onde
python3.13 ~/SoundDesign/ferramentas/sonorizar.py VIDEO.mp4 --fino     # animação suave (gradientes, cor)
```
Saída: `<nome>_final.mp4`, `<nome>_efeitos.wav` (só os efeitos, como entraram na mistura, mesma duração do vídeo),
`relatorio.md` (sincronia por quadro, preservação do original, licenças, autocrítica da Real SFX),
`relatorio.json`, `CREDITOS.txt` (o que pede crédito na descrição).

Ou peça no Claude Code: *"faça o sound design deste vídeo com a skill real-sfx"* — a skill guia o resto (e o
loop de autocrítica: refazer até todos os eixos chegarem a 8).

## Requisitos e particularidades

- **Real SFX precisa do Python 3.13+** (o README dela diz 3.9+, mas o `sheet.py` usa o argparse do 3.13; no 3.11/3.12
  3 testes falham). Rode os scripts dela com `python3.13`.
- FFmpeg com `drawtext` e `rubberband`; ffprobe no PATH.
- O Earshot com análise pesa ~1,5 GB (torch só CPU) + 1,1 GB de modelos.

## No Windows (o seu PC)

PowerShell:
```powershell
winget install Python.Python.3.13 Git.Git Gyan.FFmpeg astral-sh.uv     # só o que faltar (confira com: python --version, git --version, ffmpeg -version, uv --version)
uv tool install "earshot[listen,measure,images,mcp] @ git+https://github.com/Leonxlnx/earshot@7a7f7c5c70d4a763a1eca4b3666af7c77e313f97"
earshot doctor --fetch                                                 # baixa os modelos de escuta (1,1 GB)
claude mcp list                                                        # veja se já existe um "earshot" antes de adicionar
claude mcp add earshot --scope user -e EARSHOT_THREADS=3 -- earshot mcp
git clone --depth 1 https://github.com/Clipwing/skills $env:TEMP\clipwing
if (-not (Test-Path $env:USERPROFILE\.claude\skills\real-sfx)) { Copy-Item -Recurse $env:TEMP\clipwing\skills\real-sfx $env:USERPROFILE\.claude\skills\real-sfx }
cd $env:USERPROFILE\.claude\skills\real-sfx; py -3.13 scripts\setup.py check; py -3.13 tests\selftest.py
```
Depois copie a pasta `ferramentas` para `%USERPROFILE%\SoundDesign\ferramentas` e rode
`py -3.13 ferramentas\biblioteca.py configurar-realsfx`. Caminhos com acento: `set PYTHONUTF8=1`.
