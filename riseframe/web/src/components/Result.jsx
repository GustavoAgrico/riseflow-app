import React, { useEffect, useState } from 'react';
import { C, GRAD, glass, fmtBytes, fmtDuration } from '../theme.js';
import { GhostButton } from './ui.jsx';
import Icon from './Icon.jsx';
import { previewUrl, downloadUrl, coverDownloadUrl, captionsDownloadUrl, sfxTrackDownloadUrl } from '../api.js';
import { takeExportTarget, saveToTarget } from '../exportTarget.js';
import { creditsOf } from '../../../shared/sourceCredits.js';

// +X% / −X% em relação a 1.0 (ganho neutro)
const fmtGain = (g) => `${g >= 1 ? '+' : '−'}${Math.abs(Math.round((g - 1) * 100))}%`;
const fmtx = (v) => `${Number(v).toFixed(2)}×`;

function Stat({ label, value }) {
  return (
    <div
      style={{
        background: 'rgba(255,255,255,0.04)',
        border: `1px solid ${C.border}`,
        borderRadius: 12,
        padding: '11px 13px',
      }}
    >
      <div style={{ color: C.faint, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>
        {label}
      </div>
      <div style={{ fontSize: 15.5, fontWeight: 700, marginTop: 3 }}>{value}</div>
    </div>
  );
}

export default function Result({ job, onReset, onEditTimeline }) {
  const r = job.report || {};
  const credits = creditsOf(r);
  const inDur = r.input?.duration;
  const cutSec = r.cut?.removedSeconds;
  const [dlHover, setDlHover] = useState(false);
  // Exportado com destino escolhido: o arquivo vai direto para a pasta, sem clicar para baixar
  const [saved, setSaved] = useState(null); // { state: 'saving'|'done'|'error', where?, path?, msg? }
  useEffect(() => {
    const t = takeExportTarget(job.id);
    if (!t) return;
    setSaved({ state: 'saving' });
    saveToTarget(t, downloadUrl(job.id))
      .then((r) => setSaved({ state: 'done', ...r, auto: t.kind === 'auto' }))
      .catch((e) => setSaved({ state: 'error', msg: e.message }));
  }, [job.id]);

  return (
    <div style={{ ...glass(), padding: 'clamp(16px, 3vw, 26px)' }}>
      <style>{`@media (max-width: 860px){ .rf-res-grid{ grid-template-columns: 1fr !important; } }`}</style>
      <div className="rf-res-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 330px', gap: 24, alignItems: 'start', marginBottom: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'center', borderRadius: 18, background: 'radial-gradient(circle at 50% 0%, rgba(255,107,53,0.14), transparent 60%), rgba(0,0,0,0.35)', border: `1px solid ${C.border}`, padding: 12 }}>
          <video
            src={previewUrl(job.id)}
            controls
            playsInline
            style={{ width: '100%', maxHeight: 560, borderRadius: 12, background: '#000', display: 'block', objectFit: 'contain' }}
          />
        </div>

        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ width: 42, height: 42, borderRadius: 13, display: 'grid', placeItems: 'center', background: `linear-gradient(135deg, ${C.green}, #16A34A)`, boxShadow: `0 8px 18px -6px ${C.green}88`, color: '#fff', flexShrink: 0 }}>
              <Icon name="check" size={22} strokeWidth={2.6} />
            </span>
            <div>
              <div style={{ fontWeight: 800, fontSize: 19, letterSpacing: -0.3 }}>Seu vídeo está pronto</div>
              <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>Exporte e publique onde quiser</div>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 }}>PRONTO PARA</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {[['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['linkedin', 'LinkedIn']].map(([ic, l]) => (
                <div key={l} style={{ display: 'grid', justifyItems: 'center', gap: 5, padding: '10px 4px', borderRadius: 12, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.03)', fontSize: 11, color: C.muted }}>
                  <Icon name={ic} size={19} strokeWidth={1.8} color={C.text} /> {l}
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {r.output?.aspect && <span style={chip}><Icon name="crop" size={13} strokeWidth={2} /> {r.output.aspect}</span>}
            {r.output?.width && r.output?.height && <span style={chip}>{Math.min(r.output.width, r.output.height) >= 1080 ? '1080p' : `${Math.min(r.output.width, r.output.height)}p`}</span>}
            {r.output?.sizeBytes > 0 && <span style={chip}>{fmtBytes(r.output.audioBytes || r.output.sizeBytes)}</span>}
            <span style={chip}>{r.output?.audioFile ? 'MP3 · só áudio' : r.output?.streams === 'video' ? 'MP4 · só vídeo (sem som)' : "MP4 · sem marca d'água"}</span>
          </div>

          {job.options?.broll && r.broll && !r.broll.inserted && (
            <div role="status" style={{ display: 'flex', gap: 10, padding: '11px 13px', borderRadius: 12, fontSize: 13, lineHeight: 1.45, border: '1px solid rgba(255,170,60,0.55)', background: 'rgba(255,170,60,0.1)' }}>
              <Icon name="alert" size={17} strokeWidth={2.2} />
              <span style={{ minWidth: 0, flex: 1 }}>
                <b>As imagens de apoio (B-roll) não entraram.</b> {r.broll.reason ? `Motivo: ${r.broll.reason}.` : ''}
                {onEditTimeline ? ' Abra na timeline para escolher as imagens de cada trecho.' : ''}
              </span>
            </div>
          )}
          {r.broll?.notice && r.broll.inserted > 0 && (
            <div role="status" style={{ padding: '11px 13px', borderRadius: 12, fontSize: 13, lineHeight: 1.45, border: '1px solid rgba(255,170,60,0.55)', background: 'rgba(255,170,60,0.1)' }}>{r.broll.notice}</div>
          )}
          {r.broll?.framing?.mode === 'none' && r.broll.inserted > 0 && (
            <div role="status" style={{ display: 'flex', gap: 10, padding: '11px 13px', borderRadius: 12, fontSize: 13, lineHeight: 1.45, border: '1px solid rgba(255,170,60,0.55)', background: 'rgba(255,170,60,0.1)' }}>
              <Icon name="alert" size={17} strokeWidth={2.2} />
              <span style={{ minWidth: 0, flex: 1 }}>
                <b>Seu rosto não foi encontrado na tela dividida</b>: sua metade mostra o topo do vídeo.{r.broll.framing.why ? ` Motivo: ${r.broll.framing.why}.` : ''}
                {onEditTimeline ? ' Na timeline, aba Enquadramento → "Ajustar eu mesmo", arraste sua metade para o lugar.' : ''}
              </span>
            </div>
          )}
          {saved && (
            <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 13px', borderRadius: 12, fontSize: 13, lineHeight: 1.4,
              border: `1px solid ${saved.state === 'error' ? 'rgba(240,82,107,0.6)' : saved.state === 'done' ? 'rgba(46,212,122,0.55)' : C.border}`,
              background: saved.state === 'error' ? 'rgba(240,82,107,0.12)' : saved.state === 'done' ? 'rgba(46,212,122,0.1)' : 'rgba(255,255,255,0.04)' }}>
              <Icon name={saved.state === 'done' ? 'check' : saved.state === 'error' ? 'close' : 'download'} size={17} strokeWidth={2.2} />
              <span style={{ minWidth: 0, flex: 1, wordBreak: 'break-all' }}>
                {saved.state === 'saving' && 'Salvando na pasta escolhida…'}
                {saved.state === 'done' && (saved.auto ? <>Download iniciado (pasta <b>Downloads</b>).</> : <>Salvo em <b>{saved.where}</b></>)}
                {saved.state === 'error' && <>Não deu para salvar ({saved.msg}). Use o botão abaixo.</>}
              </span>
              {saved.state === 'done' && saved.path && window.electron?.showInFolder && (
                <button onClick={() => window.electron.showInFolder(saved.path)} style={{ flexShrink: 0, height: 30, padding: '0 12px', borderRadius: 999, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.06)', color: C.text, fontWeight: 700, fontSize: 12.5, fontFamily: 'inherit', cursor: 'pointer' }}>Abrir pasta</button>
              )}
            </div>
          )}
          <a
            href={downloadUrl(job.id)}
            onMouseEnter={() => setDlHover(true)}
            onMouseLeave={() => setDlHover(false)}
            style={{
              textAlign: 'center', textDecoration: 'none', background: GRAD, color: '#fff', fontWeight: 700, fontSize: 15.5, borderRadius: 14, padding: '15px',
              transform: dlHover ? 'translateY(-2px)' : 'none',
              boxShadow: dlHover ? '0 14px 34px -8px rgba(255,107,53,0.55), 0 6px 18px -6px rgba(194,65,12,0.5)' : '0 8px 22px -8px rgba(255,107,53,0.45)',
              transition: 'transform .18s ease, box-shadow .18s ease', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9,
            }}
          >
            <Icon name="download" size={19} strokeWidth={2} /> {saved?.state === 'done' ? 'Baixar outra cópia' : r.output?.audioFile ? 'Baixar áudio (MP3)' : 'Exportar vídeo'}
          </a>
          {r.output?.audioFile && (
            <a href={`${downloadUrl(job.id)}?as=video`} style={{ textAlign: 'center', textDecoration: 'none', border: `1px solid ${C.borderStrong || C.border}`, color: C.text, borderRadius: 14, padding: '13px', fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9 }}>
              <Icon name="download" size={17} strokeWidth={2} /> Baixar também o vídeo (MP4)
            </a>
          )}
          {r.cover?.file && (
            <a href={coverDownloadUrl(job.id)} style={{ width: '100%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9, textDecoration: 'none', background: 'transparent', border: `1px solid ${C.borderStrong || C.border}`, color: C.text, borderRadius: 14, padding: '13px', fontSize: 14, fontWeight: 700 }}>
              <Icon name="image" size={17} strokeWidth={2} /> Baixar capa (JPG)
            </a>
          )}
          {r.output?.captionFiles && (
            <div style={{ display: 'grid', gridTemplateColumns: 'auto repeat(3, minmax(0, 1fr))', gap: 6, alignItems: 'center' }} title="A legenda no tempo do vídeo final — para subir no YouTube/Instagram/TikTok ou abrir no Premiere">
              <span style={{ fontSize: 13, fontWeight: 700, color: C.muted, display: 'flex', alignItems: 'center', gap: 6, paddingRight: 4 }}><Icon name="captions" size={16} strokeWidth={2} /> Legenda</span>
              {[['srt', '.SRT'], ['vtt', '.VTT'], ['txt', '.TXT']].map(([fmt, label]) => (
                <a key={fmt} href={captionsDownloadUrl(job.id, fmt)} style={{ textAlign: 'center', textDecoration: 'none', border: `1px solid ${C.borderStrong || C.border}`, color: C.text, borderRadius: 11, padding: '10px 4px', fontSize: 13, fontWeight: 700 }}>{label}</a>
              ))}
            </div>
          )}
          {r.output?.sfxTrack && (
            <a href={sfxTrackDownloadUrl(job.id)} data-sfx-track title="Só os efeitos sonoros, do tamanho do vídeo e no volume da mistura — para mixar por fora (Premiere, DaVinci, CapCut)" style={{ width: '100%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9, textDecoration: 'none', background: 'transparent', border: `1px solid ${C.borderStrong || C.border}`, color: C.text, borderRadius: 14, padding: '13px', fontSize: 14, fontWeight: 700 }}>
              <Icon name="volume" size={17} strokeWidth={2} /> Baixar só os efeitos (WAV)
            </a>
          )}
          {r.sfx?.design && <SoundDesignCard d={r.sfx.design} />}
          {onEditTimeline && (
            <button onClick={onEditTimeline} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9, background: 'transparent', border: `1px solid ${C.borderStrong || C.border}`, color: C.text, borderRadius: 14, padding: '13px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
              <Icon name="edit" size={17} strokeWidth={2} /> Ajustar na timeline
            </button>
          )}
          <GhostButton onClick={onReset} style={{ width: '100%' }}>Criar outro vídeo</GhostButton>
        </div>
      </div>

      <div style={{ fontSize: 11.5, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 }}>O QUE A IA FEZ</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(132px, 1fr))', gap: 10, marginBottom: 18 }}>
        <Stat label="Duração original" value={fmtDuration(inDur)} />
        {job.totalSec > 0 && <Stat label="Pronto em" value={`${fmtDuration(job.totalSec)} (do envio ao vídeo final)`} />}
        {cutSec != null && cutSec > 0 && <Stat label="Trechos cortados" value={`−${fmtDuration(cutSec)}`} />}
        {r.autoClean?.removed > 0 && (
          <Stat label="Fala corrigida" value={`${r.autoClean.removed} ${r.autoClean.removed === 1 ? 'palavra' : 'palavras'}${/IA/.test(r.autoClean.method || '') ? ' · IA' : ''}`} />
        )}
        {r.short && (
          <Stat label="Vídeo curto" value={`${r.short.parts} ${r.short.parts === 1 ? 'trecho' : 'trechos'} · ~${r.short.seconds}s de fala${/IA/.test(r.short.by || '') ? ' · IA' : ''}`} />
        )}
        {r.noisesRemoved > 0 && (
          <Stat label="Tosse e ruídos" value={`${r.noisesRemoved} ${r.noisesRemoved === 1 ? 'cortado' : 'cortados'}`} />
        )}
        {r.voice?.applied && <Stat label="Voz" value="limpa · volume normalizado" />}
        {r.captions && <Stat label="Legendas" value={`${r.captions.segments} blocos`} />}
        {r.color && <Stat label="Look" value={r.color.ai ? `IA · ${r.color.look}` : r.color.look} />}
        {r.broll && r.broll.inserted > 0 && <Stat label="B-roll" value={`${r.broll.inserted} clipes`} />}
        {r.broll?.framing && r.broll.inserted > 0 && (
          <Stat label="Tela dividida" value={
            r.broll.framing.mode === 'none' ? 'sem rosto'
              : r.broll.framing.mode === 'timeline' ? 'ajuste da timeline'
                : r.broll.framing.mode === 'manual' ? 'ponto escolhido'
                  : `rosto${r.broll.framing.moments ? ` em ${r.broll.framing.moments.withFace}/${r.broll.framing.moments.total}` : ''}${r.broll.framing.engine === 'js' ? ' · JS' : ''}`
          } />
        )}
        {r.output && <Stat label="Formato" value={r.output.aspect} />}
        {r.output?.reframe?.tracked && (
          <Stat label="Enquadramento" value={`IA · segue ${r.output.reframe.source === 'face' ? 'rosto' : 'sujeito'}`} />
        )}
        {r.output && <Stat label="Tamanho" value={fmtBytes(r.output.sizeBytes)} />}
        {r.provider?.transcribe && <Stat label="Transcrição" value={r.provider.transcribe} />}
      </div>

      {r.color?.ai && (
        <div
          style={{
            marginBottom: 18,
            background: 'linear-gradient(180deg, rgba(255,107,53,0.08), rgba(194,65,12,0.05))',
            border: `1px solid ${C.border}`,
            borderRadius: 12,
            padding: '12px 14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 8 }}>
            <Icon name="palette" size={15} color={C.orangeSoft} />
            <span style={{ fontSize: 12.5, fontWeight: 700 }}>Color grade por IA</span>
            <span style={{ fontSize: 11, color: C.faint }}>· look {r.color.ai.look}</span>
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: C.muted }}>
            <span>Balanço de branco <b style={{ color: C.text }}>
              R{fmtGain(r.color.ai.whiteBalance.rGain)} G{fmtGain(r.color.ai.whiteBalance.gGain)} B{fmtGain(r.color.ai.whiteBalance.bGain)}
            </b></span>
            <span>Contraste <b style={{ color: C.text }}>{fmtx(r.color.ai.contrast)}</b></span>
            <span>Saturação <b style={{ color: C.text }}>{fmtx(r.color.ai.saturation)}</b></span>
            {r.color.ai.gamma !== 1 && <span>Gamma <b style={{ color: C.text }}>{fmtx(r.color.ai.gamma)}</b></span>}
          </div>
        </div>
      )}

      {credits.text && (
        <div data-credits-result style={{ marginBottom: 18, fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
          <div style={{ color: C.faint, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6, fontWeight: 600 }}>Créditos para a descrição do post</div>
          {credits.sections.map((sec) => (
            <div key={sec.title} style={{ marginBottom: 6 }}>
              <div style={{ color: C.text, fontWeight: 650 }}>{sec.title}</div>
              {sec.lines.map((l) => <div key={l} style={{ wordBreak: 'break-word' }}>{l}</div>)}
            </div>
          ))}
          <button type="button" data-copy-credits onClick={() => { try { navigator.clipboard.writeText(credits.text); } catch { /* sem área de transferência */ } }}
            style={{ marginTop: 4, padding: '5px 10px', borderRadius: 8, border: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontSize: 12, fontFamily: 'inherit', cursor: 'pointer' }}>Copiar todos os créditos</button>
          <div style={{ color: C.faint, marginTop: 4 }}>Autor, licença e página de cada mídia: licenças como CC BY, Unsplash e a da música pedem esse crédito.</div>
        </div>
      )}

      {r.soundtrack?.credit && !credits.text && (
        <div data-music-credit-result style={{ marginBottom: 18, fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
          <div style={{ color: C.faint, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6, fontWeight: 600 }}>Crédito da música</div>
          <div>{r.soundtrack.credit}</div>
          <button type="button" onClick={() => { try { navigator.clipboard.writeText(r.soundtrack.credit); } catch { /* sem área de transferência */ } }}
            style={{ marginTop: 6, padding: '5px 10px', borderRadius: 8, border: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontSize: 12, fontFamily: 'inherit', cursor: 'pointer' }}>Copiar crédito</button>
          <div style={{ color: C.faint, marginTop: 4 }}>Música do acervo livre — a licença pede esse crédito na legenda do post.</div>
        </div>
      )}
      {r.soundtrack?.fallback && (
        <div style={{ marginBottom: 18, fontSize: 12, color: C.faint }}>A música do acervo não veio ({r.soundtrack.error || 'sem resposta'}); entrou a trilha gerada pelo app.</div>
      )}

      {r.sfx?.real && (
        <div data-sfx-real-result style={{ marginBottom: 18, fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
          <div style={{ color: C.faint, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6, fontWeight: 600 }}>Sons reais</div>
          {r.sfx.real.used > 0
            ? <div>{r.sfx.real.used} efeito(s) com gravação real ({Object.entries(r.sfx.real.byKind || {}).map(([k, n]) => `${n} ${k}`).join(', ')}) — buscadas no Openverse, encaixadas no pico e conferidas na escuta. Livres (CC0 / domínio público): não pedem crédito.</div>
            : <div>Nenhuma gravação real passou na escuta agora; ficaram os sons do catálogo.</div>}
          {r.sfx.real.missing?.length > 0 && r.sfx.real.used > 0 && <div style={{ color: C.faint }}>Sem gravação boa para: {r.sfx.real.missing.join(', ')} (ficou o som do catálogo).</div>}
        </div>
      )}

      {r.themes?.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ color: C.faint, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8, fontWeight: 600 }}>
            Temas detectados
          </div>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            {r.themes.filter((t) => t?.term && t.term !== 'undefined').map((t) => (
              <span
                key={t.term}
                style={{
                  background: 'rgba(194,65,12,0.16)',
                  color: '#C4B5FD',
                  border: `1px solid ${C.purple}44`,
                  borderRadius: 20,
                  padding: '4px 12px',
                  fontSize: 12,
                }}
              >
                {t.term}
              </span>
            ))}
          </div>
        </div>
      )}

      {r.provider?.transcribeFallback && (
        <div
          style={{
            background: 'rgba(240,82,107,0.10)',
            border: `1px solid ${C.red}66`,
            color: '#FCA5B4',
            borderRadius: 12,
            padding: '13px 15px',
            fontSize: 12.5,
            marginBottom: 18,
            lineHeight: 1.55,
          }}
        >
          <div style={{ fontWeight: 700, color: '#FFB4C0', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 7 }}>
            <Icon name="alert" size={16} strokeWidth={2.2} /> Legendas de demonstração (não batem com a fala)
          </div>
          A transcrição da fala não rodou, então as legendas usam texto de exemplo. No app de
          PC, a transcrição usa a sua conta pela internet — atualize o app para a versão mais
          nova, confira a conexão e gere de novo. (Servidor próprio: configure uma chave de
          transcrição, como Deepgram ou Groq.)
          <div style={{ marginTop: 6, opacity: 0.8 }}>Motivo técnico: {r.provider.transcribeFallback}</div>
        </div>
      )}

    </div>
  );
}

const chip = { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: C.text, background: 'rgba(255,255,255,0.06)', border: `1px solid ${C.border}`, borderRadius: 999, padding: '5px 10px' };

/** Resumo do sound design: sincronia por quadro, voz/música originais e licenças dos efeitos. */
function SoundDesignCard({ d }) {
  const [open, setOpen] = useState(false);
  const pct = d.original?.corr != null ? `${(d.original.corr * 100).toFixed(2)}%` : null;
  return (
    <div data-sound-design style={{ border: `1px solid ${C.border}`, borderRadius: 14, padding: '11px 13px', display: 'grid', gap: 6, fontSize: 12.5, color: C.muted, lineHeight: 1.45 }}>
      <b style={{ color: C.text, fontSize: 13 }}>Sound design: {d.rows?.length || 0} efeito(s)</b>
      <span>{d.onFrame ? 'Cada efeito começa no quadro exato' : 'Efeitos encaixados'} ({d.fps} fps){d.worstFrames != null ? ` · medido no áudio: no máximo ${d.worstFrames.toFixed(2)} quadro de diferença` : ''}{d.sceneCuts ? ` · ${d.sceneCuts} corte(s) de cena ganharam som` : ''}.</span>
      {pct && <span>Voz, diálogos e música originais intactos: {pct} iguais ao original{d.voiceSafe ? ' (os efeitos abaixam quando alguém fala)' : ''}.</span>}
      {d.stemSkipped && <span style={{ color: '#FCD34D' }}>WAV dos efeitos não saiu: {d.stemSkipped}.</span>}
      <button type="button" onClick={() => setOpen((v) => !v)} style={{ justifySelf: 'start', background: 'transparent', border: 'none', color: C.orange, cursor: 'pointer', padding: 0, fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700 }}>{open ? 'Esconder relatório' : 'Ver relatório de sincronia e licenças'}</button>
      {open && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: 11.5, width: '100%' }}>
            <thead><tr>{['Quadro', 'Tempo', 'Medido', 'Efeito', 'Origem', 'Licença'].map((h) => <th key={h} style={{ textAlign: 'left', padding: '3px 6px', color: C.faint, fontWeight: 600 }}>{h}</th>)}</tr></thead>
            <tbody>
              {d.rows.map((x, i) => (
                <tr key={i} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={{ padding: '3px 6px' }}>{x.frame}</td>
                  <td style={{ padding: '3px 6px' }}>{x.t.toFixed(2)} s</td>
                  <td style={{ padding: '3px 6px' }}>{x.errMs == null ? '—' : `${x.errMs > 0 ? '+' : ''}${x.errMs} ms${x.together ? ' (junto)' : ''}`}</td>
                  <td style={{ padding: '3px 6px' }}>{x.type}{x.why ? ` · ${x.why}` : ''}</td>
                  <td style={{ padding: '3px 6px' }}>{x.source}</td>
                  <td style={{ padding: '3px 6px' }}>{x.license}{x.credit ? ` — ${x.credit}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
