import { config } from '../config.js';
import { makeLogger } from '../logger.js';
import { sendMail } from './email.js';

const log = makeLogger('notify');

/** Celular brasileiro só com dígitos e DDI 55 (ex.: 5511999999999). '' se inválido. */
export function normalizePhone(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length >= 12 && d.length <= 13 ? d : '';
}

/**
 * Link wa.me com a mensagem pronta (o admin manda na mão pelo próprio WhatsApp). O Riseframe
 * não envia WhatsApp sozinho: é independente do RiseFlow (CRM) e não usa o servidor dele.
 */
export function waLink(phone, text) {
  const n = normalizePhone(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : '';
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** E-mail simples no visual do Riseframe (título, parágrafos e um botão opcional). */
export function emailHtml(title, paragraphs, button) {
  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#0b0b0f">
    <h2 style="margin:0 0 12px">${esc(title)}</h2>
    ${paragraphs.map((p) => `<p style="margin:0 0 14px;color:#333;line-height:1.5">${esc(p)}</p>`).join('')}
    ${button ? `<p style="margin:8px 0 22px"><a href="${esc(button.url)}" style="display:inline-block;background:linear-gradient(135deg,#FF8A2A,#C2410C);color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">${esc(button.label)}</a></p>` : ''}
    <p style="margin:0;color:#888;font-size:12px">Riseframe · editor de vídeo com IA</p>
  </div>`;
}

/** Avisa o cliente por e-mail (se estiver configurado). */
export async function notifyUser({ email }, { subject, text, html }) {
  return { email: email ? await sendMail({ to: email, subject, text, html }) : false };
}

/**
 * Avisa os admins (e-mails de ADMIN_EMAILS). Devolve o resultado de cada envio —
 * { email: [{ to, ok, error }] } — para o admin ver se o aviso saiu.
 */
export async function notifyAdmins({ subject, text, html }) {
  const emails = config.billing.adminEmails;
  const mail = await Promise.all(emails.map(async (to) => {
      try {
        const ok = await sendMail({ to, subject, text, html }, { throwOnError: true });
        return { to, ok };
      } catch (err) {
        return { to, ok: false, error: err.message };
      }
    }));
  return { email: mail };
}
