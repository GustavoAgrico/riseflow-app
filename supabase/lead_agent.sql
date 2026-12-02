-- ============================================================================
-- RiseFlow · Agente de Qualificação e Follow-up (tela /agente-leads)
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. O servidor usa a service key (filtra user_id); RLS protege o acesso direto.
--
-- lead_agent_settings  : liga/desliga, nicho do roteiro, modo (aprovar antes | automático),
--                        horários, limites, sequência de follow-up e meta semanal.
-- lead_qualifications  : um lead por contato — respostas do roteiro, nota, situação
--                        (qualifying | qualified | disqualified | cold) e onde está na sequência.
--                        qualified_at alimenta a métrica "leads qualificados por semana".
-- lead_agent_actions   : cada follow-up/reativação: pendente de aprovação, enviado, pulado,
--                        expirado ou com falha — e se o lead respondeu (replied_at).
-- ============================================================================

create table if not exists public.lead_agent_settings (
  user_id uuid primary key,
  enabled boolean not null default false,
  niche text not null default 'padrao',
  mode text not null default 'approve',
  business_name text,
  min_score integer not null default 60,
  followups jsonb,                      -- null = sequência padrão do roteiro
  reengage text,                        -- null = mensagem padrão do roteiro
  reengage_enabled boolean not null default true,
  reengage_after_days integer not null default 30,
  reengage_per_day integer not null default 15,
  max_per_hour integer not null default 20,
  hours_start integer not null default 8,
  hours_end integer not null default 20,
  weekdays integer[] not null default '{1,2,3,4,5,6}',
  weekly_goal integer not null default 10,
  alert_minutes integer not null default 30,
  auto_stage boolean not null default true,
  extra_disqualify text,
  updated_at timestamptz not null default now(),
  constraint lead_agent_mode_chk check (mode in ('approve', 'auto'))
);

create table if not exists public.lead_qualifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  contact_phone text not null,
  contact_name text,
  client_id uuid references public.clients(id) on delete set null,
  channel text,
  status text not null default 'qualifying',
  answers jsonb not null default '{}',
  score integer not null default 0,
  intent integer not null default 0,
  missing text[] not null default '{}',
  qualified_at timestamptz,
  disqualified_reason text,
  paused boolean not null default false,
  followup_step integer not null default 0,
  followups_sent integer not null default 0,
  last_inbound_at timestamptz,
  alerted_at timestamptz,
  reengaged_at timestamptz,
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lead_qual_status_chk check (status in ('qualifying', 'qualified', 'disqualified', 'cold')),
  constraint lead_qual_unique_contact unique (user_id, contact_phone)
);
create index if not exists lead_qual_user_status_idx on public.lead_qualifications(user_id, status, updated_at desc);
create index if not exists lead_qual_user_qualified_idx on public.lead_qualifications(user_id, qualified_at) where qualified_at is not null;

create table if not exists public.lead_agent_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  contact_phone text not null,
  contact_name text,
  client_id uuid references public.clients(id) on delete set null,
  kind text not null,
  step integer,
  message text not null,
  status text not null default 'pending',
  reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  sent_at timestamptz,
  replied_at timestamptz,
  constraint lead_actions_kind_chk check (kind in ('followup', 'reengage')),
  constraint lead_actions_status_chk check (status in ('pending', 'sent', 'skipped', 'failed', 'rejected', 'expired'))
);
create index if not exists lead_actions_user_status_idx on public.lead_agent_actions(user_id, status, created_at desc);
create index if not exists lead_actions_user_phone_idx on public.lead_agent_actions(user_id, contact_phone, created_at desc);
-- No máximo UMA mensagem pendente por contato (o ciclo roda a cada 5 min).
create unique index if not exists lead_actions_one_pending on public.lead_agent_actions(user_id, contact_phone) where status = 'pending';

alter table public.lead_agent_settings enable row level security;
alter table public.lead_qualifications enable row level security;
alter table public.lead_agent_actions enable row level security;
do $$
declare t text;
begin
  foreach t in array array['lead_agent_settings', 'lead_qualifications', 'lead_agent_actions'] loop
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    if exists (select 1 from pg_proc where proname = 'has_account_access') then
      execute format('create policy %I on public.%I for all using (public.has_account_access(user_id)) with check (public.has_account_access(user_id))', t || '_own', t);
    else
      execute format('create policy %I on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t || '_own', t);
    end if;
  end loop;
end $$;

-- organization_id automático (organizations.sql), quando a função existir.
do $$
declare t text;
begin
  if exists (select 1 from pg_proc where proname = 'rf_set_organization_id') then
    foreach t in array array['lead_qualifications', 'lead_agent_actions'] loop
      execute format('alter table public.%I add column if not exists organization_id uuid', t);
      execute format('drop trigger if exists %I on public.%I', t || '_org', t);
      execute format('create trigger %I before insert on public.%I for each row execute function public.rf_set_organization_id()', t || '_org', t);
    end loop;
  end if;
end $$;
