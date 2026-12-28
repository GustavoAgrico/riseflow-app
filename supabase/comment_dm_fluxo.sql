-- ============================================================================
-- RiseFlow · "Comente e receba" com botões, checagem de seguidor e captação de lead
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. Precisa do comment_dm.sql rodado antes.
--
-- comment_dm_triggers.flow : passos depois da 1ª mensagem (botão, seguidor, link, pedir WhatsApp).
-- comment_dm_events.step   : em que passo a pessoa está (opened | follow | delivered | phone).
-- ============================================================================
alter table public.comment_dm_triggers add column if not exists flow jsonb not null default '{}'::jsonb;

alter table public.comment_dm_events add column if not exists step text;
alter table public.comment_dm_events add column if not exists follows boolean;
alter table public.comment_dm_events add column if not exists delivered_at timestamptz;
alter table public.comment_dm_events add column if not exists lead_phone text;
alter table public.comment_dm_events add column if not exists client_id uuid;

notify pgrst, 'reload schema';
