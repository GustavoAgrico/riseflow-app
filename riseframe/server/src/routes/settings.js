import { Router } from 'express';
import { getSettings, saveSettings } from '../auth/settings.js';
import { getMotionLibrary, saveMotionLibrary } from '../motionLibraryStore.js';
import { getTeamLibrary, createTeam, joinTeam, leaveTeam, resetTeamCode, addTeamItem, removeTeamItem, setTeamItemTags } from '../teamLibraryStore.js';
import { requireAuth } from './auth.js';
import { config, capabilities } from '../config.js';
import { cloudStatus, cloudSyncNow } from '../cloudSync.js';
import { canEmailCustomers, emailReady, sendMail } from '../auth/email.js';
import { emailHtml } from '../auth/notify.js';

export const settingsRouter = Router();

/** Monta a resposta: settings do usuário + status das integrações. */
const isAdmin = (email) => config.billing.adminEmails.includes(String(email || '').toLowerCase());

function payload(userId, email) {
  const s = getSettings(userId);
  // O pipeline usa a chave da Anthropic do servidor sempre que ela existe (B-roll e limpeza de fala).
  const serverAnthropic = Boolean(config.analyze.anthropicKey);
  return {
    settings: { pexelsKey: s.pexelsKey || '', anthropicKey: s.anthropicKey || '' },
    status: {
      // Pexels ativo se o usuário tem chave OU o servidor tem chave no .env.
      broll: Boolean(s.pexelsKey || config.broll.pexelsKey),
      brollFromServer: Boolean(config.broll.pexelsKey),
      // Outras fontes de B-roll (valem para todos, inclusive no app de computador).
      pixabayFromServer: Boolean(config.broll.pixabayKey),
      googleImagesFromServer: capabilities().googleImagesReady,
      // Análise por IA ativa se o usuário tem chave da Anthropic OU o servidor tem.
      ai: Boolean(s.anthropicKey || serverAnthropic),
      aiFromServer: serverAnthropic,
      transcribeProvider: config.transcribe.provider,
      transcribeReady: capabilities().transcribeReady,
      // Teste da chave do provedor (ao ligar o servidor ou na última falha).
      transcribeKey: config.transcribe.keyCheck || null,
      whisperReady: config.transcribe.whisperReady,
      // Openverse (Creative Commons) não exige chave: o B-roll sempre tem uma fonte.
      openverse: true,
      // Cópia das contas/planos no Supabase (servidor sem disco permanente).
      // Envio de e-mail (Resend/SMTP): avisos de Pix para o admin e códigos/lembretes aos clientes.
      email: { ready: emailReady(), customers: canEmailCustomers(), provider: config.auth.resendKey ? 'resend' : config.auth.smtp.host ? 'smtp' : '' },
      cloud: isAdmin(email) ? cloudStatus() : { enabled: cloudStatus().enabled, ok: cloudStatus().ok },
    },
  };
}

// GET /api/settings → configurações do usuário logado + status
settingsRouter.get('/settings', requireAuth, (req, res) => {
  res.json(payload(req.user.id, req.user.email));
});

// PUT /api/settings → salva (merge) as configurações do usuário
settingsRouter.put('/settings', requireAuth, (req, res) => {
  const { pexelsKey, anthropicKey } = req.body || {};
  const patch = {};
  if (pexelsKey !== undefined) patch.pexelsKey = pexelsKey;
  if (anthropicKey !== undefined) patch.anthropicKey = anthropicKey;
  saveSettings(req.user.id, patch);
  res.json(payload(req.user.id, req.user.email));
});

// GET /api/motion-library → "Minhas animações" e "Meus movimentos" da conta
settingsRouter.get('/motion-library', requireAuth, (req, res) => {
  res.json(getMotionLibrary(req.user.id));
});

// PUT /api/motion-library { anims, motions } → troca a biblioteca inteira (limpa no servidor)
settingsRouter.put('/motion-library', requireAuth, (req, res) => {
  try {
    res.json(saveMotionLibrary(req.user.id, req.body || {}));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// ── Biblioteca da equipe (animações/movimentos compartilhados por código de convite) ──
const send = (res, fn) => { try { res.json(fn()); } catch (err) { res.status(err.status || 500).json({ error: err.message }); } };
// tentar códigos: no máximo 20 por pessoa a cada 10 minutos (o código tem 10 letras/números)
const joinTries = new Map();
function joinAllowed(userId, now = Date.now()) {
  const list = (joinTries.get(userId) || []).filter((t) => now - t < 10 * 60_000);
  if (list.length >= 20) return false;
  list.push(now);
  joinTries.set(userId, list);
  return true;
}
settingsRouter.get('/team-library', requireAuth, (req, res) => send(res, () => getTeamLibrary(req.user.id)));
settingsRouter.post('/team-library', requireAuth, (req, res) => send(res, () => createTeam(req.user, req.body?.name)));
settingsRouter.post('/team-library/join', requireAuth, (req, res) => {
  if (!joinAllowed(req.user.id)) return res.status(429).json({ error: 'muitas tentativas de código — espere alguns minutos' });
  return send(res, () => joinTeam(req.user, req.body?.code));
});
settingsRouter.post('/team-library/leave', requireAuth, (req, res) => send(res, () => leaveTeam(req.user.id)));
settingsRouter.post('/team-library/code', requireAuth, (req, res) => send(res, () => resetTeamCode(req.user.id)));
settingsRouter.post('/team-library/items', requireAuth, (req, res) => send(res, () => addTeamItem(req.user, req.body?.kind === 'motion' ? 'motion' : 'anim', req.body?.item)));
settingsRouter.patch('/team-library/items/:id', requireAuth, (req, res) => send(res, () => setTeamItemTags(req.user.id, String(req.params.id || ''), req.body?.tags)));
settingsRouter.delete('/team-library/items/:id', requireAuth, (req, res) => send(res, () => removeTeamItem(req.user.id, String(req.params.id || ''))));

// POST /api/settings/cloud/sync (admin) → sobe tudo para o Supabase agora e mostra o resultado
settingsRouter.post('/settings/cloud/sync', requireAuth, async (req, res) => {
  if (!isAdmin(req.user.email)) return res.status(403).json({ error: 'só o administrador' });
  try {
    res.json(await cloudSyncNow());
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// POST /api/settings/email/test (admin) → manda um e-mail de teste para os e-mails de ADMIN_EMAILS
settingsRouter.post('/settings/email/test', requireAuth, async (req, res) => {
  if (!isAdmin(req.user.email)) return res.status(403).json({ error: 'só o administrador' });
  const to = config.billing.adminEmails;
  if (!to.length) return res.status(400).json({ error: 'defina ADMIN_EMAILS no servidor' });
  const results = {};
  for (const addr of to) {
    try {
      await sendMail({
        to: addr,
        subject: 'Teste de e-mail do Riseframe',
        text: 'Se você recebeu isto, os avisos de Pix por e-mail estão funcionando.',
        html: emailHtml('E-mail funcionando', ['Se você recebeu isto, os avisos de Pix por e-mail estão funcionando.']),
      }, { throwOnError: true });
      results[addr] = 'enviado';
    } catch (err) {
      results[addr] = `erro: ${err.message}`;
    }
  }
  res.json({ results });
});
