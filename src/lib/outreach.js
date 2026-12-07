// Abordagem (Prospecção Fase 4): resumo de quem ficou de fora ao preparar as mensagens.
// [{ reason: 'número sem WhatsApp' }, …] → "2 número sem WhatsApp · 1 já conversa com você"
export function skippedText(skipped = []) {
  const by = new Map()
  for (const s of skipped) by.set(s.reason, (by.get(s.reason) || 0) + 1)
  return [...by].map(([r, n]) => `${n} ${r}`).join(' · ')
}
