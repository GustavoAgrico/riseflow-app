-- WhatsApp oficial: recibos das campanhas (entregue, lido, respondeu).
-- Rode uma vez no Supabase > SQL Editor. Pode rodar de novo sem problema.
alter table public.campaign_messages add column if not exists external_id text; -- id da mensagem na Meta
alter table public.campaign_messages add column if not exists rendered text;    -- texto que o contato recebeu
create index if not exists campaign_messages_external_id on public.campaign_messages (external_id) where external_id is not null;
create index if not exists campaign_messages_phone_sent on public.campaign_messages (phone, sent_at desc) where external_id is not null;

-- Confere: deve listar as 2 colunas.
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'campaign_messages' and column_name in ('external_id', 'rendered');
