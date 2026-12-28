import React, { useState } from 'react';
import { C, GRAD } from '../theme.js';
import Icon from './Icon.jsx';
import CaptionPreview from './CaptionPreview.jsx';
import VoicePanel from './VoicePanel.jsx';
import CaptionGallery, { CAPTION_PRESETS, currentPreset, FontPicker, ColorSwatches, TextStyleBar } from './CaptionGallery.jsx';
import LayoutPreview from './LayoutPreview.jsx';
import { useAuth } from '../AuthContext.jsx';
import { openPlans } from './CostLine.jsx';

export function Row({ label, hint, children }) {
  return (
    <div style={{ padding: '14px 0', borderBottom: `1px solid ${C.border}` }}>
      <div className="rf-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{label}</div>
          {hint && <div style={{ color: C.faint, fontSize: 12, marginTop: 3, lineHeight: 1.4 }}>{hint}</div>}
        </div>
        <div className="rf-row-ctl" style={{ flexShrink: 0, maxWidth: '100%' }}>{children}</div>
      </div>
    </div>
  );
}

// ── Seção premium recolhível (agrupa funções por tema) ────────────────
function Section({ icon, title, subtitle, badge, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div
      style={{
        border: `1px solid ${open ? 'rgba(255,107,53,0.35)' : C.border}`,
        borderRadius: 16,
        background: open ? 'linear-gradient(180deg, rgba(255,107,53,0.05), rgba(255,255,255,0.015))' : 'rgba(255,255,255,0.02)',
        marginBottom: 12,
        overflow: 'hidden',
        transition: 'border-color .18s, background .18s',
      }}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 13, padding: '15px 16px', background: 'transparent', border: 'none', cursor: 'pointer', color: C.text, fontFamily: 'inherit', textAlign: 'left' }}
      >
        <span style={{ width: 36, height: 36, borderRadius: 11, display: 'grid', placeItems: 'center', flexShrink: 0, background: open ? GRAD : C.panel2, color: open ? '#fff' : C.muted, boxShadow: open ? '0 6px 16px -6px rgba(255,107,53,0.6)' : 'none', transition: 'all .18s' }}>
          <Icon name={icon} size={18} strokeWidth={1.9} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 8 }}>
            {title}
            {badge && <span style={{ fontSize: 10.5, fontWeight: 700, color: C.orangeSoft, background: 'rgba(255,107,53,0.12)', border: '1px solid rgba(255,107,53,0.25)', borderRadius: 20, padding: '2px 8px' }}>{badge}</span>}
          </div>
          {subtitle && <div style={{ fontSize: 12, color: C.faint, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{subtitle}</div>}
        </div>
        <span style={{ color: C.faint, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .18s', display: 'flex', flexShrink: 0 }}>
          <Icon name="chevron" size={17} strokeWidth={2.2} />
        </span>
      </button>
      {open && <div style={{ padding: '0 16px 8px' }}>{children}</div>}
    </div>
  );
}

export function Toggle({ on, onChange, disabled }) {
  return (
    <button
      className="rf-toggle"
      role="switch"
      aria-checked={on}
      onClick={() => !disabled && onChange(!on)}
      disabled={disabled}
      style={{ width: 48, height: 27, borderRadius: 20, border: 'none', background: on ? GRAD : 'rgba(255,255,255,0.1)', position: 'relative', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.4 : 1, transition: 'background .2s', boxShadow: on ? '0 4px 12px -3px rgba(255,107,53,0.6)' : 'inset 0 0 0 1px rgba(255,255,255,0.06)' }}
    >
      <span style={{ position: 'absolute', top: 3, left: on ? 24 : 3, width: 21, height: 21, borderRadius: '50%', background: '#fff', transition: 'left .2s cubic-bezier(.22,1,.36,1)', boxShadow: '0 2px 5px rgba(0,0,0,0.35)' }} />
    </button>
  );
}

function Segmented({ value, options, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 4, background: 'rgba(255,255,255,0.05)', padding: 4, borderRadius: 11, flexWrap: 'wrap' }}>
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button key={o.id} onClick={() => onChange(o.id)} style={{ border: 'none', borderRadius: 8, padding: '6px 13px', fontSize: 12.5, cursor: 'pointer', transition: 'all .15s ease', background: on ? GRAD : 'transparent', color: on ? '#fff' : C.muted, fontWeight: on ? 600 : 500, boxShadow: on ? '0 4px 12px -4px rgba(255,107,53,0.5)' : 'none' }}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Select({ value, options, onChange }) {
  return (
    <select className="rf-select" value={value} onChange={(e) => onChange(e.target.value)} style={{ background: '#13131B', color: C.text, border: `1px solid ${C.border}`, borderRadius: 10, padding: '9px 12px', fontSize: 13, minWidth: 210, cursor: 'pointer', fontFamily: 'inherit' }}>
      {options.map((o) => (<option key={o.id} value={o.id} disabled={o.disabled}>{o.label}</option>))}
    </select>
  );
}

export function Swatches({ value, options, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button key={o.id} onClick={() => onChange(o.id)} title={o.label} style={{ width: 26, height: 26, borderRadius: '50%', cursor: 'pointer', background: o.hex, border: on ? '2px solid #fff' : '2px solid rgba(255,255,255,0.15)', boxShadow: on ? `0 0 0 2px ${o.hex}, 0 0 10px ${o.hex}88` : 'none', transition: 'all .12s' }} />
        );
      })}
    </div>
  );
}

export default function OptionsPanel({ catalog, options, onChange, disabled, videoUrl }) {
  const set = (patch) => onChange({ ...options, ...patch });
  const { billing } = useAuth();
  // 720p/1080p/4K: recurso do Premium (o servidor confere de novo ao processar).
  const hdAllowed = !billing || billing.unlimited || billing.features?.includes('hd');
  const caps = catalog?.capabilities || {};
  const keyValid = /^[A-Za-z0-9]{20,80}$/.test((options.pexelsKey || '').trim());
  // Wikimedia (licença livre, sem chave) deixa o B-roll utilizável mesmo sem chaves.
  const brollUsable = caps.openverseReady || caps.brollReady || keyValid || caps.googleImagesReady;

  // resumo curto para o subtítulo de cada seção (fechada)
  const on = (b) => (b ? 'ligado' : 'desligado');
  const tplLabel = (CAPTION_PRESETS.find((p) => p.id === currentPreset(options)) || catalog.captionTemplates?.find((t) => t.id === options.captionTemplate) || {}).label;
  const cutStrengthLabel = (catalog.cutStrengths?.find((s) => s.id === (options.cutStrength || 'forte')) || {}).label;

  return (
    <div style={{ opacity: disabled ? 0.6 : 1, pointerEvents: disabled ? 'none' : 'auto' }}>
      {/* ── Fala e áudio ── */}
      <Section icon="mic" title="Fala e áudio" defaultOpen subtitle={`Corte ${options.cutSilence ? (cutStrengthLabel || 'ligado') : 'desligado'} · fala ${on(options.autoClean !== false)} · voz ${on(options.voiceEnhance === true)}${options.voiceEffect && options.voiceEffect !== 'none' ? ' · efeito na voz' : ''}`}>
        <Row label="Cortar pausas e silêncios" hint="Remove trechos sem fala e remonta a timeline">
          <Toggle on={options.cutSilence} onChange={(v) => set({ cutSilence: v })} />
        </Row>
        {options.cutSilence && (
          <Row label="Força do corte" hint={
            (options.cutStrength || 'forte') === 'forte'
              ? 'Forte: enxuga o máximo — corta pausas curtas e mais muletas (recomendado p/ Reels)'
              : (options.cutStrength || 'forte') === 'suave'
                ? 'Suave: só as pausas longas — mantém o ritmo natural da fala'
                : 'Equilibrado: corta pausas médias sem acelerar demais'
          }>
            <Segmented value={options.cutStrength || 'forte'} options={catalog.cutStrengths || [{ id: 'suave', label: 'Suave' }, { id: 'equilibrado', label: 'Equilibrado' }, { id: 'forte', label: 'Forte' }]} onChange={(v) => set({ cutStrength: v })} />
          </Row>
        )}
        {options.cutSilence && (
          <Row label="Cortar respirações" hint="A inspiração entre as frases sai junto com as pausas — o vídeo fica mais corrido, sem 'ar' entre as falas">
            <Toggle on={options.cutBreaths !== false} onChange={(v) => set({ cutBreaths: v })} />
          </Row>
        )}
        <Row label="Velocidade do vídeo" hint="Acelera (ou desacelera) o vídeo final inteiro. A voz não muda de tom; legendas e sons acompanham.">
          <Segmented value={String(options.speed || 1)} options={[{ id: '1', label: '1×' }, { id: '1.1', label: '1,1×' }, { id: '1.2', label: '1,2×' }, { id: '1.25', label: '1,25×' }, { id: '1.5', label: '1,5×' }]} onChange={(v) => set({ speed: Number(v) })} />
        </Row>
        <Row label="Corrigir a fala automaticamente" hint="Remove muletas (é..., hã, hmm), gagueiras, palavras repetidas, frases que você começou e refez (fica só a versão final) e erros corrigidos (“50, digo, 60”). Em corte Forte fica mais agressiva. No editor, o que vai sair aparece riscado — toque para devolver.">
          <Toggle on={options.autoClean !== false} onChange={(v) => set({ autoClean: v })} />
        </Row>
        <Row label="Cortar tosse e pigarro" hint="Tosse, pigarro, estalos de boca e batidas no microfone entre as falas saem do vídeo. Palavras nunca são cortadas: qualquer som com voz fica.">
          <Toggle on={options.cutCoughs !== false} onChange={(v) => set({ cutCoughs: v })} />
        </Row>
        <VoicePanel catalog={catalog} value={options} onChange={(v) => set(v)} />
        <Row label="Efeitos sonoros" hint="Whoosh nas entradas de B-roll e nos punch-ins do zoom; na legenda, som de tecla a cada palavra (estilo Premium) e nas palavras com ênfase">
          <Toggle on={options.soundEffects === true} onChange={(v) => set({ soundEffects: v })} />
        </Row>
        {options.soundEffects === true && options.captions !== false && options.captionTemplate === 'premium' && (
          <Row label="Som de tecla na legenda" hint="Como no modelo: uma frase digitada e a seguinte em silêncio (ritmo de digitação). Ou em todas as palavras.">
            <Segmented value={options.captionKeys || 'ritmo'} options={[{ id: 'ritmo', label: 'Ritmo (como no modelo)' }, { id: 'todas', label: 'Toda palavra' }]} onChange={(v) => set({ captionKeys: v })} />
          </Row>
        )}
        <Row label="Estabilizar o vídeo" hint="Tira a tremida da câmera (celular na mão), cortando um pouco as bordas. Forte segura mais e corta mais.">
          <Segmented value={options.stabilize || ''} options={[{ id: '', label: 'Desligado' }, { id: 'suave', label: 'Suave' }, { id: 'medio', label: 'Médio' }, { id: 'forte', label: 'Forte' }]} onChange={(v) => set({ stabilize: v })} />
        </Row>
        <Row label="Sons reais (Openverse)" hint="Troca os efeitos sintetizados por gravações de verdade, livres (CC0): busca no Openverse, encaixa o pico de cada som no instante do efeito e escuta antes de usar (o que não soa certo fica de fora)">
          <Toggle on={options.sfxReal === true} onChange={(v) => set({ sfxReal: v })} />
        </Row>
        {options.soundEffects === true && (
          <Row label="Volume dos efeitos" hint="O quanto os efeitos aparecem (forte = mais presentes)">
            <Segmented value={options.sfxIntensity || 'medio'} options={catalog.motionIntensities} onChange={(v) => set({ sfxIntensity: v })} />
          </Row>
        )}
        {options.soundEffects === true && catalog.sfxTypes && (
          <>
            <Row label="Som nas entradas de B-roll" hint="Toca quando cada imagem de apoio entra">
              <Select value={options.sfxBrollType || 'whoosh'} options={catalog.sfxTypes} onChange={(v) => set({ sfxBrollType: v })} />
            </Row>
            <Row label="Som nos zooms" hint="Toca em cada punch-in do zoom dinâmico">
              <Select value={options.sfxZoomType || 'whoosh'} options={catalog.sfxTypes} onChange={(v) => set({ sfxZoomType: v })} />
            </Row>
            <Row label="Som nos cortes" hint="Toca em cada corte de silêncio (ex.: obturador de câmera com o flash branco)">
              <Select value={options.sfxCutType || 'none'} options={catalog.sfxTypes} onChange={(v) => set({ sfxCutType: v })} />
            </Row>
          </>
        )}
        {catalog.musicDuckings && (
          <Row label="Ducking da música" hint="Sua música de fundo abaixa sozinha enquanto você fala e volta nas pausas">
            <Segmented value={options.musicDucking || 'medio'} options={catalog.musicDuckings} onChange={(v) => set({ musicDucking: v })} />
          </Row>
        )}
      </Section>

      {/* ── Legendas ── */}
      <Section icon="captions" title="Legendas dinâmicas" defaultOpen badge="Popular" subtitle={options.captions ? `${tplLabel || 'estilo'} · ${options.captionColor || 'branco'}` : 'desligadas'}>
        <div style={{ padding: '6px 0 12px' }}>
          <CaptionPreview options={options} videoUrl={videoUrl} />
        </div>
        <div style={{ padding: '4px 0 12px' }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>Modelos de legenda</div>
          <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 10 }}>Um clique aplica o visual. Dá para ajustar fonte, cor e tamanho logo abaixo.</div>
          <CaptionGallery options={options} onApply={set} />
        </div>
        {options.captions && (
          <>
            <div style={{ padding: '10px 0 14px', borderBottom: `1px solid ${C.border}` }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>Tipografia (fonte)</div>
              <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 10 }}>Fontes embutidas — o vídeo final sai com a mesma letra da prévia.</div>
              <FontPicker value={options.captionFont || 'auto'} fonts={catalog.captionFonts || []} onChange={(v) => set({ captionFont: v, captionFontStyle: '' })} />
              <div style={{ fontSize: 12.5, color: C.muted, margin: '12px 0 8px' }}>Estilo do texto</div>
              <TextStyleBar options={options} onChange={set} />
            </div>
            <Row label="Texto atrás da pessoa" hint="Nas frases fortes, a palavra-chave aparece gigante ATRÁS de você (você fica na frente dela). Aparece no vídeo final; demora um pouco mais para renderizar.">
              <Toggle on={options.textBehind === true} onChange={(v) => set({ textBehind: v })} />
            </Row>
            {catalog.captionAnimations && (
              <Row label="Animação do texto" hint="Como cada palavra/frase entra na tela">
                <Select value={options.captionAnimation || 'auto'} options={catalog.captionAnimations} onChange={(v) => set({ captionAnimation: v })} />
              </Row>
            )}
            {catalog.captionModes && (
              <Row label="Modo da legenda" hint="Palavra por palavra (uma de cada vez) ou frase (várias palavras juntas)">
                <Select value={options.captionMode || 'auto'} options={catalog.captionModes} onChange={(v) => set({ captionMode: v })} />
              </Row>
            )}
            {catalog.captionBackgrounds && (
              <Row label="Fundo do texto" hint="Limpo (sem contorno/caixa), sombra, caixa, barra, brilho ou só contorno">
                <Select value={options.captionBackground || 'auto'} options={catalog.captionBackgrounds} onChange={(v) => set({ captionBackground: v })} />
              </Row>
            )}
            {catalog.captionPositions && (
              <Row label="Posição da legenda" hint="Onde a legenda aparece: em cima, no meio ou embaixo">
                <Select value={options.captionPosition || 'auto'} options={catalog.captionPositions} onChange={(v) => set({ captionPosition: v })} />
              </Row>
            )}
            {catalog.captionLanguages && (
              <Row label="Idioma da legenda" hint="Traduz a legenda por IA (precisa da chave da Anthropic nas Configurações)">
                <Select value={options.captionLanguage || ''} options={catalog.captionLanguages} onChange={(v) => set({ captionLanguage: v })} />
              </Row>
            )}
            <Row label="Destacar palavra falada" hint="Desligado: legenda normal, todas as palavras iguais. Ligado: realça a palavra que está sendo dita">
              <Toggle on={options.captionHighlight === true} onChange={(v) => set({ captionHighlight: v })} />
            </Row>
            {catalog.captionHighlightStyles && (
              <Row label="Tipo de destaque" hint="Como a palavra falada aparece: na cor, numa caixa (marca-texto), maior, com brilho ou sublinhada">
                <Segmented value={options.captionHighlightStyle || 'auto'} options={catalog.captionHighlightStyles.map((h) => ({ id: h.id, label: h.label.replace(/ \(.*\)$/, '') }))} onChange={(v) => set({ captionHighlightStyle: v, ...(v !== 'auto' ? { captionHighlight: true } : null) })} />
              </Row>
            )}
            <div style={{ padding: '10px 0 14px', borderBottom: `1px solid ${C.border}` }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>Cor da legenda / do destaque</div>
              <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 10 }}>16 cores prontas ou qualquer cor no círculo colorido (no fim).</div>
              <ColorSwatches value={options.captionColor} options={catalog.captionColors || []} onChange={(v) => set({ captionColor: v })} />
            </div>
            <Row label="Tamanho da legenda" hint={`${Math.round((options.captionScale ?? 1) * 100)}% — palavras longas encolhem sozinhas para caber`}>
              <input type="range" min={0.3} max={1.4} step={0.05} value={options.captionScale ?? 1} onChange={(e) => set({ captionScale: Number(e.target.value) })} style={{ minWidth: 190 }} />
            </Row>
            <Row label="Linhas da legenda" hint="No máximo quantas linhas aparecem de uma vez. O resto da frase entra na sequência.">
              <Segmented value={options.captionLines === 1 ? 1 : 2} options={[{ id: 1, label: '1 linha' }, { id: 2, label: '2 linhas' }]} onChange={(v) => set({ captionLines: v })} />
            </Row>
            <Row label="Caracteres por linha" hint={options.captionMaxChars > 0 ? `Até ${options.captionMaxChars} letras por linha — a quebra é sempre entre palavras` : 'Automático: o que cabe na largura do vídeo com o tamanho da fonte'}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 190 }}>
                <input type="range" min={7} max={42} step={1} value={options.captionMaxChars > 0 ? options.captionMaxChars : 7} onChange={(e) => { const v = Number(e.target.value); set({ captionMaxChars: v <= 7 ? 0 : v }); }} style={{ flex: 1 }} />
                <span style={{ width: 40, textAlign: 'right', fontSize: 12.5, color: C.muted }}>{options.captionMaxChars > 0 ? options.captionMaxChars : 'Auto'}</span>
              </div>
            </Row>
          </>
        )}
      </Section>

      {/* ── Movimento e cor ── */}
      <Section icon="wand" title="Movimento e cor" subtitle={`${options.colorLook === 'auto' ? 'cor automática' : 'color grade'} · zoom ${options.videoMotion && options.videoMotion !== 'none' ? 'ligado' : 'desligado'}`}>
        <Row label="Color grade cinematográfico" hint={options.colorLook === 'auto' ? 'A IA analisa o vídeo e calcula a correção + o look' : 'O diferencial de acabamento do Riseframe'}>
          <Select value={options.colorLook} options={catalog.colorLooks} onChange={(v) => set({ colorLook: v })} />
        </Row>
        <Row label="Movimento no vídeo (zoom)" hint="Zoom dinâmico (punch-ins a cada frase — cara de viral), ou aproxima/afasta/Ken Burns ao longo do vídeo">
          <Select value={options.videoMotion || 'none'} options={catalog.videoMotions} onChange={(v) => set({ videoMotion: v })} />
        </Row>
        {options.videoMotion && options.videoMotion !== 'none' && (
          <Row label="Intensidade do movimento" hint="O quanto o zoom é perceptível">
            <Segmented value={options.motionIntensity || 'medio'} options={catalog.motionIntensities} onChange={(v) => set({ motionIntensity: v })} />
          </Row>
        )}
      </Section>

      {/* ── B-roll ── */}
      <Section icon="image" title="B-roll (imagens de apoio)" subtitle={options.broll && brollUsable ? 'ligado' : 'desligado'}>
        <Row
          label="B-roll automático"
          hint="Insere imagens de apoio contextuais nos melhores momentos da fala."
        >
          <Toggle on={options.broll} onChange={(v) => set({ broll: v })} disabled={!brollUsable} />
        </Row>
        {options.broll && brollUsable && catalog.imageSources && (() => {
          const googleReady = !!caps.googleImagesReady;
          const pexelsReady = !!caps.brollReady || keyValid;
          // Só aparecem as fontes que o servidor tem configuradas (o cliente nunca precisa de chave).
          const pixabayReady = !!caps.pixabayReady;
          const srcOpts = catalog.imageSources.filter((o) => (o.id !== 'google' || googleReady) && (o.id !== 'gemini' || caps.geminiReady) && (o.id !== 'youtube' || caps.youtubeImport !== false) && (o.id !== 'pexels' || pexelsReady) && (o.id !== 'pixabay' || pixabayReady));
          // Se a fonte escolhida não está disponível, mostra "Tudo" (os acervos livres sempre funcionam).
          let value = options.imageSource || 'mix';
          if (!srcOpts.some((o) => o.id === value)) value = 'mix';
          return (
            <Row
              label="Fonte das imagens"
              hint="Tudo (padrão): mistura vídeos e fotos de todos os bancos, sempre ligados ao que você fala. YouTube: cenas de vídeos com licença Creative Commons. Pexels e Pixabay: vídeos e fotos livres. Wikimedia: acervo de licença livre. Google: mais opções, porém muitas têm copyright."
            >
              <Select value={value} options={srcOpts} onChange={(v) => set({ imageSource: v })} />
            </Row>
          );
        })()}
        {options.broll && brollUsable && (
          <Row label="Fotos com movimento" hint="A câmera anda pela foto conforme o que você diz, e o que está na frente anda mais que o fundo.">
            <Toggle on={options.brollMove !== false} onChange={(v) => set({ brollMove: v, brollDepth: v })} />
          </Row>
        )}
        {options.broll && brollUsable && options.imageSource !== 'gemini' && (
          <Row label="Procurar também no meu acervo" hint="As fotos e os vídeos que você já enviou têm preferência quando combinam com a fala.">
            <Toggle on={options.brollLibrary === true} onChange={(v) => set({ brollLibrary: v })} />
          </Row>
        )}
        {options.broll && brollUsable && catalog.niches && (
          <Row label="Nicho do vídeo" hint="As imagens de apoio combinam com o tema (liderança, médico, mentor...)">
            <Select value={options.niche || 'auto'} options={catalog.niches} onChange={(v) => set({ niche: v })} />
          </Row>
        )}
        {options.broll && brollUsable && (
          <Row label="Layout do B-roll" hint="Tela cheia OU dividida (você numa metade, o apoio na outra). Sem vídeo, usa imagem.">
            <Segmented value={options.brollLayout || 'fullscreen'} options={catalog.brollLayouts || [{ id: 'fullscreen', label: 'Tela cheia' }, { id: 'top', label: 'Apoio em cima' }, { id: 'bottom', label: 'Apoio embaixo' }]} onChange={(v) => set({ brollLayout: v })} />
          </Row>
        )}
        {options.broll && brollUsable && (options.brollLayout === 'top' || options.brollLayout === 'bottom') && (
          <Row label="Posição da pessoa" hint="A pessoa aparece INTEIRA (sem cortar a cabeça), com fundo desfocado. Isto só alinha ela na metade: topo, centro ou base.">
            <Segmented value={options.personCrop || 'center'} options={catalog.personCrops || [{ id: 'top', label: 'Topo' }, { id: 'center', label: 'Centro' }, { id: 'bottom', label: 'Base' }]} onChange={(v) => set({ personCrop: v })} />
          </Row>
        )}
        {options.broll && brollUsable && (
          <div style={{ padding: '4px 0 12px' }}><LayoutPreview layout={options.brollLayout || 'fullscreen'} personCrop={options.personCrop || 'center'} /></div>
        )}
      </Section>

      {/* ── Formato de saída ── */}
      <Section icon="crop" title="Formato de saída" subtitle={(catalog.aspects?.find((a) => a.id === options.aspect) || {}).label || 'original'}>
        <Row label="Formato de saída" hint="Reframe automático para a plataforma">
          <Select value={options.aspect} options={catalog.aspects} onChange={(v) => set({ aspect: v })} />
        </Row>
        {catalog.qualities && (
          <Row label="Qualidade da exportação" hint={hdAllowed ? '720p, 1080p ou 4K: amplia com redução de ruído e nitidez' : '720p, 1080p e 4K são do plano Premium'}>
            <Select value={hdAllowed ? options.quality || 'original' : 'original'} options={catalog.qualities.map((q) => (q.id === 'original' || hdAllowed ? q : { ...q, label: `${q.label} · Premium` }))} onChange={(v) => (v === 'original' || hdAllowed ? set({ quality: v }) : openPlans())} />
          </Row>
        )}
        {options.aspect !== 'original' && (
          <Row label="Seguir o sujeito (tracking)" hint="A IA mantém o rosto/sujeito no quadro em vez de crop central">
            <Toggle on={options.reframeTrack !== false} onChange={(v) => set({ reframeTrack: v })} />
          </Row>
        )}
      </Section>
    </div>
  );
}
