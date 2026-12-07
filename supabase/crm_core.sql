-- ─────────────────────────────────────────────────────────────────────────
-- RiseFlow — CRM: motivo de perda, valor estimado × fechado, histórico do lead
-- e mesclar duplicados. Rode no Supabase → SQL Editor. Idempotente.
-- Precisa de: pipeline_stages.sql e sales_goals.sql (função stage_is_won).
--
--   clients: lost_reason, lost_note, lost_at (automático), won_value (valor
--            fechado), expected_close (previsão de fechamento)
--   client_events: histórico gravado PELO BANCO em qualquer caminho (tela,
--            agentes, Piloto de Vendas, ligações, Meta Leads): criação, mudança
--            de etapa (de → para e quanto tempo ficou na anterior), valor,
--            responsável, motivo de perda, mesclagem
--   rf_merge_clients(): junta duplicados numa transação só, levando tarefas,
--            ligações, cobranças, propostas, notas, memória etc. para o que fica
-- ─────────────────────────────────────────────────────────────────────────

alter table public.clients add column if not exists lost_reason    text;
alter table public.clients add column if not exists lost_note      text;
alter table public.clients add column if not exists lost_at        timestamptz;
alter table public.clients add column if not exists won_value      numeric;
alter table public.clients add column if not exists expected_close date;
create index if not exists idx_clients_lost on public.clients (user_id, lost_at) where lost_at is not null;

-- Etapa "perdido": kind='lost' em pipeline_stages; conta sem etapas próprias usa a padrão 'lost'.
create or replace function public.stage_is_lost(p_user uuid, p_stage text) returns boolean
language sql stable as $$
  select case
    when exists (select 1 from public.pipeline_stages where user_id = p_user)
      then exists (select 1 from public.pipeline_stages where user_id = p_user and key = p_stage and kind = 'lost')
    else p_stage = 'lost'
  end
$$;

-- lost_at acompanha a etapa (como won_at). Ao reabrir o negócio, motivo e data saem
-- do cadastro (ficam no histórico).
create or replace function public.clients_set_lost_at() returns trigger
language plpgsql as $$
begin
  if public.stage_is_lost(new.user_id, new.stage) then
    if tg_op = 'UPDATE' and old.lost_at is not null and public.stage_is_lost(old.user_id, old.stage) then
      new.lost_at := old.lost_at;
    else
      new.lost_at := coalesce(new.lost_at, now());
    end if;
  else
    new.lost_at := null;
    if tg_op = 'UPDATE' and public.stage_is_lost(old.user_id, old.stage) then
      new.lost_reason := null;
      new.lost_note := null;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_clients_lost_at on public.clients;
create trigger trg_clients_lost_at before insert or update of stage on public.clients
  for each row execute function public.clients_set_lost_at();

update public.clients set lost_at = coalesce(lost_at, created_at)
  where lost_at is null and public.stage_is_lost(user_id, stage);

-- ── Histórico ────────────────────────────────────────────────────────────
create table if not exists public.client_events (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null,
  client_id       uuid not null references public.clients(id) on delete cascade,
  kind            text not null check (kind in ('created', 'stage', 'value', 'assigned', 'lost_reason', 'merged')),
  from_stage      text,
  to_stage        text,
  from_value      numeric,
  to_value        numeric,
  seconds_in_prev integer,          -- quanto tempo ficou na etapa anterior
  data            jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);
create index if not exists client_events_client_idx on public.client_events (client_id, created_at desc);
create index if not exists client_events_user_idx on public.client_events (user_id, kind, created_at desc);
alter table public.client_events enable row level security; -- acesso só pelo servidor

create or replace function public.rf_client_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_since timestamptz;
begin
  if current_setting('rf.skip_events', true) = 'on' then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.client_events (user_id, client_id, kind, to_stage, to_value, data, created_at)
    values (new.user_id, new.id, 'created', new.stage, new.value, jsonb_build_object('source', new.source), coalesce(new.created_at, now()));
    return null;
  end if;

  if new.stage is distinct from old.stage then
    select created_at into v_since from public.client_events
      where client_id = new.id and kind in ('created', 'stage') order by created_at desc limit 1;
    insert into public.client_events (user_id, client_id, kind, from_stage, to_stage, seconds_in_prev, data)
    values (new.user_id, new.id, 'stage', old.stage, new.stage,
            greatest(0, extract(epoch from now() - coalesce(v_since, old.created_at, now())))::int,
            jsonb_strip_nulls(jsonb_build_object('lost_reason', new.lost_reason, 'lost_note', new.lost_note, 'won_value', new.won_value)));
  elsif new.lost_reason is distinct from old.lost_reason and new.lost_reason is not null then
    insert into public.client_events (user_id, client_id, kind, data)
    values (new.user_id, new.id, 'lost_reason', jsonb_strip_nulls(jsonb_build_object('lost_reason', new.lost_reason, 'lost_note', new.lost_note)));
  end if;

  if new.value is distinct from old.value or new.won_value is distinct from old.won_value then
    insert into public.client_events (user_id, client_id, kind, from_value, to_value, data)
    values (new.user_id, new.id, 'value', old.value, new.value,
            jsonb_strip_nulls(jsonb_build_object('won_value', new.won_value, 'old_won_value', old.won_value)));
  end if;

  if new.assigned_to is distinct from old.assigned_to then
    insert into public.client_events (user_id, client_id, kind, data)
    values (new.user_id, new.id, 'assigned', jsonb_build_object('from', old.assigned_to, 'to', new.assigned_to));
  end if;
  return null;
end $$;

drop trigger if exists trg_client_events on public.clients;
create trigger trg_client_events after insert or update on public.clients
  for each row execute function public.rf_client_events();

-- Leads que já existiam ganham o evento de criação (base para "tempo na etapa").
insert into public.client_events (user_id, client_id, kind, to_stage, to_value, data, created_at)
select c.user_id, c.id, 'created', c.stage, c.value, jsonb_build_object('source', c.source, 'backfill', true), coalesce(c.created_at, now())
from public.clients c
where not exists (select 1 from public.client_events e where e.client_id = c.id and e.kind = 'created');

-- ── Mesclar duplicados ───────────────────────────────────────────────────
-- Mantém p_keep; os demais têm tudo transferido e são apagados. Campos vazios do
-- que fica são completados pelos outros; etiquetas somadas; valor = o maior.
create or replace function public.rf_merge_clients(p_user uuid, p_keep uuid, p_others uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_keep public.clients%rowtype;
  v_o    public.clients%rowtype;
  v_ids  uuid[];
  v_merged jsonb := '[]'::jsonb;
  r record;
begin
  select * into v_keep from public.clients where id = p_keep and user_id = p_user;
  if not found then raise exception 'cliente principal não encontrado'; end if;
  select array_agg(id) into v_ids from public.clients where id = any(p_others) and user_id = p_user and id <> p_keep;
  if v_ids is null then raise exception 'nenhum duplicado válido'; end if;

  perform set_config('rf.skip_events', 'on', true);

  for v_o in select * from public.clients where id = any(v_ids) order by created_at loop
    v_keep.phone          := coalesce(nullif(v_keep.phone, ''), v_o.phone);
    v_keep.email          := coalesce(nullif(v_keep.email, ''), v_o.email);
    v_keep.company        := coalesce(nullif(v_keep.company, ''), v_o.company);
    v_keep.assigned_to    := coalesce(nullif(v_keep.assigned_to, ''), v_o.assigned_to);
    v_keep.source         := coalesce(v_keep.source, v_o.source);
    v_keep.source_meta    := coalesce(v_o.source_meta, '{}'::jsonb) || coalesce(v_keep.source_meta, '{}'::jsonb);
    v_keep.tags           := array(select distinct unnest(coalesce(v_keep.tags, '{}') || coalesce(v_o.tags, '{}')));
    v_keep.value          := greatest(coalesce(v_keep.value, 0), coalesce(v_o.value, 0));
    v_keep.won_value      := coalesce(v_keep.won_value, v_o.won_value);
    v_keep.expected_close := coalesce(v_keep.expected_close, v_o.expected_close);
    v_keep.created_at     := least(v_keep.created_at, v_o.created_at);
    v_merged := v_merged || jsonb_build_object('id', v_o.id, 'name', v_o.name, 'phone', v_o.phone, 'email', v_o.email, 'stage', v_o.stage);
  end loop;

  -- Tudo que aponta para os duplicados passa para o que fica (só tabelas que existem).
  for r in
    select * from (values
      ('crm_tasks', 'client_id', 'uuid'), ('ai_calls', 'client_id', 'uuid'), ('calls', 'client_id', 'uuid'),
      ('invoices', 'client_id', 'uuid'), ('projects', 'client_id', 'uuid'), ('proposals', 'client_id', 'uuid'),
      ('prospect_leads', 'client_id', 'uuid'), ('sales_opportunities', 'client_id', 'uuid'),
      ('customer_memory', 'client_id', 'uuid'), ('lead_scores', 'contact_id', 'uuid'),
      ('notes', 'contact_id', 'text'), ('client_events', 'client_id', 'uuid')
    ) as t(tbl, col, typ)
  loop
    if to_regclass('public.' || r.tbl) is not null
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = r.tbl and column_name = r.col) then
      if r.typ = 'text' then
        execute format('update public.%I set %I = $1::text where %I = any($2::text[])', r.tbl, r.col, r.col) using p_keep, v_ids::text[];
      else
        execute format('update public.%I set %I = $1 where %I = any($2)', r.tbl, r.col, r.col) using p_keep, v_ids;
      end if;
    end if;
  end loop;

  update public.clients set
    phone = v_keep.phone, email = v_keep.email, company = v_keep.company, assigned_to = v_keep.assigned_to,
    source = v_keep.source, source_meta = nullif(v_keep.source_meta, '{}'::jsonb), tags = v_keep.tags, value = v_keep.value,
    won_value = v_keep.won_value, expected_close = v_keep.expected_close, created_at = v_keep.created_at
  where id = p_keep;

  delete from public.clients where id = any(v_ids);

  insert into public.client_events (user_id, client_id, kind, data)
  values (p_user, p_keep, 'merged', jsonb_build_object('merged', v_merged));

  perform set_config('rf.skip_events', 'off', true);
  return jsonb_build_object('kept', p_keep, 'merged', jsonb_array_length(v_merged));
end $$;

revoke all on function public.rf_merge_clients(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.rf_merge_clients(uuid, uuid, uuid[]) to service_role;

-- Organização (E2), se organizations.sql já foi rodada.
do $$
begin
  if to_regprocedure('public.rf_set_organization_id()') is null then return; end if;
  alter table public.client_events add column if not exists organization_id uuid references public.organizations(id) on delete set null;
  update public.client_events x set organization_id = public.rf_org_of_user(x.user_id) where organization_id is null;
  drop trigger if exists rf_set_org on public.client_events;
  create trigger rf_set_org before insert or update of user_id, organization_id on public.client_events
    for each row execute function public.rf_set_organization_id();
end $$;

notify pgrst, 'reload schema';
