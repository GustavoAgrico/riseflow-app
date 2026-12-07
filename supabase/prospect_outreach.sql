-- ============================================================================
-- RiseFlow · Prospecção Fase 4 — Abordagem com aprovação
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. O servidor usa a service key (filtra user_id); RLS protege o acesso direto.
--
-- prospect_outreach : uma mensagem de abordagem por lead (e o follow-up, step 2).
--   rascunho → aprovado → enviando → enviado → respondeu
--                       ↘ cancelado | bloqueado (exclusão/LGPD) | falhou
--   NADA sai sem aprovação. O envio é devagar (limite diário, intervalo, horário comercial).
-- outreach_settings : limite por dia, horário, dias úteis, intervalo, follow-up, pausa.
-- ============================================================================

create table if not exists public.prospect_outreach (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  lead_id uuid,                               -- prospect_leads.id ("Meus leads")
  lead_key text,
  name text,
  phone text not null,                        -- só dígitos, com DDI (5511…)
  step integer not null default 1,            -- 1 = abertura · 2 = follow-up
  message text not null,
  status text not null default 'rascunho',
  origin text not null default 'modelo',      -- diagnostico | ia | modelo | manual
  reason text,                                -- por que bloqueou/falhou
  approved_at timestamptz,
  approved_by text,
  sent_at timestamptz,
  replied_at timestamptz,
  reply_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prospect_outreach_status_chk check (status in ('rascunho', 'aprovado', 'enviando', 'enviado', 'respondeu', 'falhou', 'cancelado', 'bloqueado')),
  constraint prospect_outreach_step_chk check (step in (1, 2))
);
create index if not exists prospect_outreach_user_status_idx on public.prospect_outreach(user_id, status, created_at desc);
create index if not exists prospect_outreach_user_phone_idx on public.prospect_outreach(user_id, phone);
create index if not exists prospect_outreach_queue_idx on public.prospect_outreach(status, approved_at) where status = 'aprovado';

create table if not exists public.outreach_settings (
  user_id uuid primary key,
  daily_limit integer not null default 20,
  start_hour integer not null default 9,
  end_hour integer not null default 18,
  weekdays_only boolean not null default true,
  min_gap_minutes integer not null default 4,
  followup_days integer not null default 3,  -- 0 = sem follow-up
  template text,
  followup_template text,
  paused boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint outreach_settings_limit_chk check (daily_limit between 1 and 60),
  constraint outreach_settings_hours_chk check (start_hour between 0 and 23 and end_hour between 1 and 24 and start_hour < end_hour),
  constraint outreach_settings_gap_chk check (min_gap_minutes between 2 and 120),
  constraint outreach_settings_followup_chk check (followup_days between 0 and 30)
);

alter table public.prospect_outreach enable row level security;
alter table public.outreach_settings enable row level security;
do $$
declare t text;
begin
  foreach t in array array['prospect_outreach', 'outreach_settings'] loop
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    if exists (select 1 from pg_proc where proname = 'has_account_access') then
      execute format('create policy %I on public.%I for all using (public.has_account_access(user_id)) with check (public.has_account_access(user_id))', t || '_own', t);
    else
      execute format('create policy %I on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t || '_own', t);
    end if;
  end loop;
  if exists (select 1 from pg_proc where proname = 'rf_set_organization_id') then
    alter table public.prospect_outreach add column if not exists organization_id uuid;
    drop trigger if exists prospect_outreach_org on public.prospect_outreach;
    create trigger prospect_outreach_org before insert on public.prospect_outreach for each row execute function public.rf_set_organization_id();
  end if;
end $$;
