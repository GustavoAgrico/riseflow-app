-- Troca de número do WhatsApp: as conversas do número anterior saem do Chat sem serem apagadas.
-- conversations.wa_line = número de WhatsApp a que a conversa pertence quando ele NÃO é o
-- conectado agora. Vazio (null) = conversa do número atual (aparece no Chat).
-- Conectar de novo o número antigo traz as conversas dele de volta. Rodar uma vez no SQL Editor.
alter table public.conversations add column if not exists wa_line text;
create index if not exists conversations_user_wa_line on public.conversations (user_id, wa_line);
