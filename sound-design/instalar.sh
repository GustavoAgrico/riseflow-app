#!/usr/bin/env bash
# Sound design no Claude Code: Openverse + Earshot (CLI e MCP) + skill Real SFX.
# Instala só o que falta e nunca sobrescreve configuração existente (pode rodar quantas vezes quiser).
#   bash sound-design/instalar.sh            (Linux/macOS; no Windows veja LEIA-ME.md)
# Variáveis: SOUND_DESIGN_HOME (padrão ~/SoundDesign), SEM_MODELOS=1 (não baixa os 1,1 GB de modelos de escuta).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
SD="${SOUND_DESIGN_HOME:-$HOME/SoundDesign}"
EARSHOT_REV=7a7f7c5c70d4a763a1eca4b3666af7c77e313f97   # versão do Earshot lida e testada
CLIPWING_REV=edbefcbc3474869e6cc1e8a7ca583b0efd0dab7e  # versão da Real SFX lida e testada
SKILL="$HOME/.claude/skills/real-sfx"
log() { echo "[sound-design] $*"; }
have() { command -v "$1" >/dev/null 2>&1; }
falhas=0

# 1. pré-requisitos (avisa o que falta; o uv vem do PyPI se não houver)
[ -x "$HOME/.local/bin/uv" ] && export PATH="$HOME/.local/bin:$PATH"
if ! have uv && have python3; then
  log "uv não encontrado: instalando pelo PyPI"
  python3 -m pip install -q --user uv 2>/dev/null || python3 -m pip install -q --user --break-system-packages uv 2>/dev/null
  export PATH="$HOME/.local/bin:$PATH"
fi
for c in python3 git ffmpeg ffprobe uv; do have "$c" || { log "FALTA: $c"; falhas=1; }; done
PY=$(command -v python3.14 || command -v python3.13 || true)
if [ -z "$PY" ] && have uv; then
  log "Python 3.13 (a Real SFX precisa dele) não encontrado: instalando com o uv"
  uv python install 3.13 >/dev/null 2>&1 && PY=$(uv python find 3.13 2>/dev/null)
fi
[ -n "$PY" ] || { log "sem Python 3.13: a Real SFX e o sonorizar.py não vão rodar"; falhas=1; }
"$PY" -c "import numpy" 2>/dev/null || { log "numpy para o Python 3.13"; "$PY" -m pip install -q numpy 2>/dev/null || uv pip install -q --system --python "$PY" numpy; }

# 2. pastas e ferramentas (o código vem do repositório; bibliotecas e projetos nunca são tocados)
mkdir -p "$SD/ferramentas" "$SD/biblioteca/openverse" "$SD/biblioteca/earshot" "$SD/projetos"
cp "$HERE"/ferramentas/*.py "$SD/ferramentas/"
[ -e "$SD/LEIA-ME.md" ] || cp "$HERE/LEIA-ME.md" "$SD/"

# 3. Earshot (CLI) + modelos de escuta
if ! have earshot && [ -x "$HOME/.local/bin/earshot" ]; then export PATH="$HOME/.local/bin:$PATH"; fi
if have earshot; then log "Earshot já instalado: $(earshot --version 2>&1 | head -1)"
else
  log "instalando o Earshot (torch só CPU; ~1,5 GB)"
  uv tool install -q "earshot[listen,measure,images,mcp] @ git+https://github.com/Leonxlnx/earshot@$EARSHOT_REV" \
    && export PATH="$HOME/.local/bin:$PATH" || { log "Earshot NÃO instalou"; falhas=1; }
fi
if have earshot && [ "${SEM_MODELOS:-0}" != 1 ]; then
  HF_HUB_DISABLE_XET=1 earshot doctor --fetch >/dev/null 2>&1 && log "modelos de escuta prontos" || { log "modelos de escuta NÃO baixaram"; falhas=1; }
fi

# 4. servidor MCP do Earshot no Claude Code (escopo usuário; só se ainda não existir um "earshot")
if have claude && have earshot; then
  if claude mcp get earshot >/dev/null 2>&1; then log "MCP earshot já configurado: mantido"
  else claude mcp add earshot --scope user -e EARSHOT_THREADS=3 -- "$(command -v earshot)" mcp >/dev/null && log "MCP earshot adicionado"; fi
fi

# 5. skill Real SFX (só copia se a pasta não existir)
if [ -e "$SKILL" ]; then log "skill real-sfx já existe: mantida"
else
  tmp=$(mktemp -d)
  if git -C "$tmp" init -q && git -C "$tmp" fetch -q --depth 1 https://github.com/Clipwing/skills "$CLIPWING_REV" \
     && git -C "$tmp" checkout -q FETCH_HEAD; then
    mkdir -p "$(dirname "$SKILL")" && cp -r "$tmp/skills/real-sfx" "$SKILL" && log "skill real-sfx instalada"
  else log "skill real-sfx NÃO baixou"; falhas=1; fi
  rm -rf "$tmp"
fi

# 6. biblioteca: kit do Earshot (o que já existe é pulado), conferência pelo ouvido e registro na Real SFX
if have earshot && [ -n "$PY" ] && [ -d "$SKILL" ]; then
  (cd "$SD" && "$PY" ferramentas/biblioteca.py kit-earshot | tail -1)
  [ "${SEM_MODELOS:-0}" = 1 ] || (cd "$SD" && "$PY" ferramentas/biblioteca.py verificar --lib earshot | tail -1)
  (cd "$SD" && "$PY" ferramentas/biblioteca.py configurar-realsfx 2>&1 | tail -2)
fi

[ "$falhas" = 0 ] && log "pronto. Guia: $SD/LEIA-ME.md" || log "terminou com avisos (acima)"
exit 0   # nunca impede a sessão de abrir
