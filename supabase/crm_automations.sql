-- ============================================================================
-- RiseFlow · CRM 3.2 — Gatilhos (ações automáticas quando um negócio muda de etapa)
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. Precisa de: crm_core.sql (client_events, stage_is_lost),
-- deals_companies.sql (deals, client_events.deal_id) e sales_goals.sql (stage_is_won).
--
-- Como funciona: cada mudança de etapa já vira uma linha em client_events (por
-- gatilho, venha de onde vier: CRM, Kanban, funil, agente, fluxo). Aqui, outro
-- gatilho olha as regras ativas da conta e enfileira uma execução em
-- crm_automation_runs. O servidor (VM) pega a fila e executa as ações.
-- ============================================================================

-- ── Regras ───────────────────────────────────────────────────────────────
create table if not exists public.crm_automations (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  name          text not null,
  active        boolean not null default true,
  -- enter_stage = entrou na etapa (inclui lead/negócio criado já nela); created = só novos
  event         text not null default 'enter_stage' check (event in ('enter_stage', 'created')),
  -- chave da etapa; '@won' = qualquer etapa de ganho; '@lost' = qualquer perda; null = qualquer
  stage         text,
  scope         text not null default 'any' check (scope in ('any', 'principal', 'extra')),
  delay_minutes integer not null default 0 check (delay_minutes between 0 and 525600),
  only_if_still boolean not null default true,   -- com espera: só roda se ainda estiver na etapa
  actions       jsonb not null default '[]'::jsonb check (jsonb_typeof(actions) = 'array'),
  runs_count    integer not null default 0,
  last_run_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists crm_automations_user_idx on public.crm_automations (user_id, active);

-- ── Fila / histórico de execuções ────────────────────────────────────────
create table if not exists public.crm_automation_runs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  automation_id uuid not null references public.crm_automations(id) on delete cascade,
  event_id      uuid references public.client_events(id) on delete set null,
  client_id     uuid not null references public.clients(id) on delete cascade,
  deal_id       uuid references public.deals(id) on delete cascade,
  stage         text,
  status        text not null default 'pending'
                check (status in ('pending', 'running', 'done', 'partial', 'skipped', 'error')),
  run_at        timestamptz not null default now(),
  attempts      integer not null default 0,
  result        jsonb not null default '[]'::jsonb,
  error         text,
  created_at    timestamptz not null default now(),
  finished_at   timestamptz,
  constraint crm_automation_runs_once unique (automation_id, event_id)
);
create index if not exists crm_automation_runs_queue_idx on public.crm_automation_runs (run_at) where status in ('pending', 'running');
create index if not exists crm_automation_runs_auto_idx on public.crm_automation_runs (automation_id, created_at desc);
create index if not exists crm_automation_runs_user_idx on public.crm_automation_runs (user_id, created_at desc);

create or replace function public.rf_crm_automations_touch() returns trigger
language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_crm_automations_touch on public.crm_automations;
create trigger trg_crm_automations_touch before update on public.crm_automations
  for each row execute function public.rf_crm_automations_touch();

-- ── Enfileirar quando um evento do CRM casa com uma regra ────────────────
create or replace function public.rf_enqueue_crm_automations() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a       record;
  v_deal  uuid := new.deal_id;
  v_new   boolean := new.kind in ('created', 'deal_created');
  v_burst integer;
  v_won   boolean;
  v_lost  boolean;
begin
  if new.kind not in ('created', 'deal_created', 'stage') or new.to_stage is null then return null; end if;
  -- Backfill/histórico antigo nunca dispara ação.
  if coalesce(new.data->>'backfill', '') = 'true' or new.created_at < now() - interval '1 hour' then return null; end if;

  v_won  := public.stage_is_won(new.user_id, new.to_stage);
  v_lost := public.stage_is_lost(new.user_id, new.to_stage);

  for a in
    select * from public.crm_automations where user_id = new.user_id and active
  loop
    if a.scope = 'principal' and v_deal is not null then continue; end if;
    if a.scope = 'extra' and v_deal is null then continue; end if;
    if a.event = 'created' and not v_new then continue; end if;
    if a.stage is not null and not (
         a.stage = new.to_stage
      or (a.stage = '@won' and v_won)
      or (a.stage = '@lost' and v_lost)
    ) then continue; end if;

    -- Proteção contra importação/movimentação em massa: no máximo 30 por regra em 2 min.
    select count(*) into v_burst from public.crm_automation_runs
      where automation_id = a.id and created_at > now() - interval '2 minutes';

    insert into public.crm_automation_runs
      (user_id, automation_id, event_id, client_id, deal_id, stage, status, run_at, error, finished_at)
    values
      (new.user_id, a.id, new.id, new.client_id, v_deal, new.to_stage,
       case when v_burst >= 30 then 'skipped' else 'pending' end,
       now() + make_interval(mins => a.delay_minutes),
       case when v_burst >= 30 then 'Muitos contatos de uma vez (importação ou movimentação em massa) — pulado por segurança.' end,
       case when v_burst >= 30 then now() end)
    on conflict on constraint crm_automation_runs_once do nothing;
  end loop;
  return null;
end $$;

drop trigger if exists trg_enqueue_crm_automations on public.client_events;
create trigger trg_enqueue_crm_automations after insert on public.client_events
  for each row execute function public.rf_enqueue_crm_automations();

-- ── Fila: o servidor pega lotes sem colisão e devolve o resultado ────────
create or replace function public.rf_claim_crm_automation_runs(p_limit integer default 20)
returns setof public.crm_automation_runs
language plpgsql security definer set search_path = public as $$
begin
  -- Execução que travou (servidor reiniciou no meio): devolve à fila; após 3 tentativas, erro.
  update public.crm_automation_runs
     set status = case when attempts >= 3 then 'error' else 'pending' end,
         error  = case when attempts >= 3 then 'Não concluiu após 3 tentativas.' else error end,
         finished_at = case when attempts >= 3 then now() else null end
   where status = 'running' and run_at < now() - interval '10 minutes';

  return query
  update public.crm_automation_runs r
     set status = 'running', attempts = r.attempts + 1, run_at = now()
   where r.id in (
     select id from public.crm_automation_runs
      where status = 'pending' and run_at <= now()
      order by run_at
      limit greatest(1, least(p_limit, 100))
      for update skip locked)
  returning r.*;
end $$;

create or replace function public.rf_finish_crm_automation_run(p_id uuid, p_status text, p_result jsonb, p_error text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_auto uuid;
begin
  update public.crm_automation_runs
     set status = p_status, result = coalesce(p_result, '[]'::jsonb), error = p_error, finished_at = now()
   where id = p_id
  returning automation_id into v_auto;
  if v_auto is not null and p_status in ('done', 'partial') then
    update public.crm_automations set runs_count = runs_count + 1, last_run_at = now() where id = v_auto;
  end if;
end $$;

revoke all on function public.rf_claim_crm_automation_runs(integer) from public, anon, authenticated;
revoke all on function public.rf_finish_crm_automation_run(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.rf_claim_crm_automation_runs(integer) to service_role;
grant execute on function public.rf_finish_crm_automation_run(uuid, text, jsonb, text) to service_role;

-- ── RLS (o app usa a API do servidor; leitura direta só da própria conta) ─
alter table public.crm_automations enable row level security;
alter table public.crm_automation_runs enable row level security;
do $$
declare t text;
begin
  foreach t in array array['crm_automations', 'crm_automation_runs'] loop
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    if exists (select 1 from pg_proc where proname = 'has_account_access') then
      execute format('create policy %I on public.%I for select using (public.has_account_access(user_id))', t || '_own', t);
    else
      execute format('create policy %I on public.%I for select using (auth.uid() = user_id)', t || '_own', t);
    end if;
  end loop;
end $$;

-- Organização (E2), se organizations.sql já foi rodada.
do $$
declare t text;
begin
  if to_regprocedure('public.rf_set_organization_id()') is null then return; end if;
  foreach t in array array['crm_automations', 'crm_automation_runs'] loop
    execute format('alter table public.%I add column if not exists organization_id uuid references public.organizations(id) on delete set null', t);
    execute format('update public.%I x set organization_id = public.rf_org_of_user(x.user_id) where organization_id is null', t);
    execute format('drop trigger if exists rf_set_org on public.%I', t);
    execute format('create trigger rf_set_org before insert or update of user_id, organization_id on public.%I for each row execute function public.rf_set_organization_id()', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
