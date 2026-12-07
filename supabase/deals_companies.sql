-- ============================================================================
-- RiseFlow · Empresas e vários negócios por cliente (CRM 3.1)
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. Rode DEPOIS de crm_core.sql. O servidor usa a service key (filtra
-- user_id); RLS protege o acesso direto.
--
-- companies : uma por empresa da conta. Cada cliente é ligado sozinho à empresa
--             pelo nome (sem acento, sem "Ltda/ME/EPP") ou pelo CNPJ — nenhuma tela
--             antiga precisa mudar: basta preencher o campo "Empresa".
-- deals     : negócios ADICIONAIS do cliente (recompra, outro produto, upsell).
--             O negócio principal continua no próprio cliente (stage/value/won_at),
--             então Kanban, metas e relatórios antigos seguem funcionando.
-- all_deals : visão única = negócio principal de cada cliente + adicionais. Receita,
--             funil e metas leem daqui (um 2º negócio ganho conta na meta).
-- ============================================================================

-- ── Empresas ─────────────────────────────────────────────────────────────
-- Chave de nome: "Clínica Sorriso Ltda." = "clinica sorriso" = "CLINICA SORRISO ME".
create or replace function public.rf_company_key(p text) returns text
language sql immutable as $$
  -- O sufixo sai duas vezes para pegar "X Ltda ME" (o 'g' não reaproveita o espaço consumido).
  select nullif(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    translate(lower(coalesce(p, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'),
    '[^a-z0-9]+', ' ', 'g'),
    '(^| )(ltda|me|epp|eireli|sa|s a|cia|limitada|mei)( |$)', ' ', 'g'),
    '(^| )(ltda|me|epp|eireli|sa|s a|cia|limitada|mei)( |$)', ' ', 'g'),
    ' +', ' ', 'g')), '')
$$;

create table if not exists public.companies (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null,
  name       text not null,
  name_key   text not null,
  cnpj       text,
  segment    text,
  city       text,
  uf         text,
  phone      text,
  email      text,
  website    text,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists companies_user_key_uidx on public.companies (user_id, name_key);
create unique index if not exists companies_user_cnpj_uidx on public.companies (user_id, cnpj) where cnpj is not null;

create or replace function public.rf_companies_before() returns trigger
language plpgsql as $$
begin
  new.name := btrim(new.name);
  new.name_key := coalesce(public.rf_company_key(new.name), lower(new.name));
  new.cnpj := nullif(regexp_replace(coalesce(new.cnpj, ''), '\D', '', 'g'), '');
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_companies_before on public.companies;
create trigger trg_companies_before before insert or update on public.companies
  for each row execute function public.rf_companies_before();

-- Renomeou a empresa → o texto "Empresa" dos contatos acompanha (telas antigas leem o texto).
create or replace function public.rf_companies_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    update public.clients set company = new.name where company_id = new.id and company is distinct from new.name;
  end if;
  return null;
end $$;
drop trigger if exists trg_companies_after on public.companies;
create trigger trg_companies_after after update of name on public.companies
  for each row execute function public.rf_companies_after();

alter table public.clients add column if not exists company_id uuid references public.companies(id) on delete set null;
create index if not exists idx_clients_company on public.clients (company_id) where company_id is not null;

-- Liga o cliente à empresa: company_id escolhido manda; senão acha/cria pelo CNPJ ou nome.
create or replace function public.rf_clients_company() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text; v_key text; v_cnpj text;
begin
  if new.company_id is not null and (tg_op = 'INSERT' or new.company_id is distinct from old.company_id) then
    select name into v_name from public.companies where id = new.company_id and user_id = new.user_id;
    if found then new.company := v_name; return new; end if;
    new.company_id := null; -- empresa de outra conta ou inexistente: ignora
  end if;

  if tg_op = 'INSERT' or new.company is distinct from old.company or new.company_id is null then
    v_key := public.rf_company_key(new.company);
    v_cnpj := nullif(regexp_replace(coalesce(new.source_meta ->> 'cnpj', ''), '\D', '', 'g'), '');
    if v_cnpj is not null and length(v_cnpj) <> 14 then v_cnpj := null; end if;
    if v_key is null then new.company_id := null; return new; end if; -- sem nome de empresa: sem vínculo

    select id into v_id from public.companies
      where user_id = new.user_id and ((v_cnpj is not null and cnpj = v_cnpj) or name_key = v_key)
      order by (v_cnpj is not null and cnpj = v_cnpj) desc limit 1;
    if v_id is null then
      insert into public.companies (user_id, name, cnpj, city, uf, segment)
      values (new.user_id, new.company, v_cnpj, new.source_meta ->> 'city', new.source_meta ->> 'uf', new.source_meta ->> 'segment')
      on conflict do nothing returning id into v_id;
      if v_id is null then -- outra transação criou ao mesmo tempo
        select id into v_id from public.companies where user_id = new.user_id and name_key = v_key;
      end if;
    end if;
    new.company_id := v_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_clients_company on public.clients;
create trigger trg_clients_company before insert or update of company, company_id, source_meta on public.clients
  for each row execute function public.rf_clients_company();

-- Quem já tinha "Empresa" preenchida ganha o vínculo agora.
update public.clients set company = company where company_id is null and nullif(btrim(company), '') is not null;

-- ── Negócios adicionais ──────────────────────────────────────────────────
create table if not exists public.deals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  client_id      uuid not null references public.clients(id) on delete cascade,
  company_id     uuid references public.companies(id) on delete set null,
  title          text not null,
  stage          text not null default 'lead',
  value          numeric not null default 0,
  won_value      numeric,
  won_at         timestamptz,
  lost_at        timestamptz,
  lost_reason    text,
  lost_note      text,
  expected_close date,
  assigned_to    text,
  product        text,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists deals_client_idx on public.deals (client_id);
create index if not exists deals_user_stage_idx on public.deals (user_id, stage);
create index if not exists deals_user_won_idx on public.deals (user_id, won_at) where won_at is not null;
create index if not exists deals_company_idx on public.deals (company_id) where company_id is not null;

-- Dono do cliente = dono do negócio; empresa herdada do cliente; datas de ganho/perda pela etapa.
create or replace function public.rf_deals_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_company uuid;
begin
  if tg_op = 'INSERT' or new.client_id is distinct from old.client_id then
    select user_id, company_id into v_owner, v_company from public.clients where id = new.client_id;
    if v_owner is null or v_owner <> new.user_id then raise exception 'cliente não pertence a esta conta'; end if;
    if tg_op = 'INSERT' and new.company_id is null then new.company_id := v_company; end if;
  end if;
  if new.company_id is not null and not exists (select 1 from public.companies where id = new.company_id and user_id = new.user_id) then
    new.company_id := null;
  end if;

  if public.stage_is_won(new.user_id, new.stage) then
    if tg_op = 'UPDATE' and old.won_at is not null and public.stage_is_won(old.user_id, old.stage) then new.won_at := old.won_at;
    else new.won_at := coalesce(new.won_at, now()); end if;
  else
    new.won_at := null;
  end if;

  if public.stage_is_lost(new.user_id, new.stage) then
    if tg_op = 'UPDATE' and old.lost_at is not null and public.stage_is_lost(old.user_id, old.stage) then new.lost_at := old.lost_at;
    else new.lost_at := coalesce(new.lost_at, now()); end if;
  else
    new.lost_at := null;
    if tg_op = 'UPDATE' and public.stage_is_lost(old.user_id, old.stage) then new.lost_reason := null; new.lost_note := null; end if;
  end if;

  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_deals_before on public.deals;
create trigger trg_deals_before before insert or update on public.deals
  for each row execute function public.rf_deals_before();

-- Histórico: os eventos do negócio entram no histórico do cliente (data.deal = true).
alter table public.client_events add column if not exists deal_id uuid references public.deals(id) on delete set null;
alter table public.client_events drop constraint if exists client_events_kind_check;
alter table public.client_events add constraint client_events_kind_check
  check (kind in ('created', 'stage', 'value', 'assigned', 'lost_reason', 'merged', 'deal_created', 'deal_deleted'));
create index if not exists client_events_deal_idx on public.client_events (deal_id, created_at desc) where deal_id is not null;

create or replace function public.rf_deal_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_since timestamptz;
begin
  if current_setting('rf.skip_events', true) = 'on' then return null; end if;
  if tg_op = 'DELETE' then
    -- Cliente sendo apagado junto (cascata): não há onde registrar.
    if not exists (select 1 from public.clients where id = old.client_id) then return null; end if;
    insert into public.client_events (user_id, client_id, kind, from_stage, from_value, data)
    values (old.user_id, old.client_id, 'deal_deleted', old.stage, old.value, jsonb_build_object('deal', true, 'title', old.title));
    return null;
  end if;
  if tg_op = 'INSERT' then
    insert into public.client_events (user_id, client_id, deal_id, kind, to_stage, to_value, data, created_at)
    values (new.user_id, new.client_id, new.id, 'deal_created', new.stage, new.value,
            jsonb_strip_nulls(jsonb_build_object('deal', true, 'title', new.title, 'product', new.product)), new.created_at);
    return null;
  end if;

  if new.stage is distinct from old.stage then
    select created_at into v_since from public.client_events
      where deal_id = new.id and kind in ('deal_created', 'stage') order by created_at desc limit 1;
    insert into public.client_events (user_id, client_id, deal_id, kind, from_stage, to_stage, seconds_in_prev, data)
    values (new.user_id, new.client_id, new.id, 'stage', old.stage, new.stage,
            greatest(0, extract(epoch from now() - coalesce(v_since, old.created_at, now())))::int,
            jsonb_strip_nulls(jsonb_build_object('deal', true, 'title', new.title, 'lost_reason', new.lost_reason, 'lost_note', new.lost_note, 'won_value', new.won_value)));
  end if;
  if new.value is distinct from old.value or new.won_value is distinct from old.won_value then
    insert into public.client_events (user_id, client_id, deal_id, kind, from_value, to_value, data)
    values (new.user_id, new.client_id, new.id, 'value', old.value, new.value,
            jsonb_strip_nulls(jsonb_build_object('deal', true, 'title', new.title, 'won_value', new.won_value, 'old_won_value', old.won_value)));
  end if;
  return null;
end $$;
drop trigger if exists trg_deal_events on public.deals;
create trigger trg_deal_events after insert or update or delete on public.deals
  for each row execute function public.rf_deal_events();

-- ── Visão única do funil ─────────────────────────────────────────────────
-- revenue = valor fechado quando informado, senão o estimado.
create or replace view public.all_deals with (security_invoker = true) as
  select c.id, c.user_id, c.id as client_id, null::uuid as deal_id, 'principal'::text as kind, null::text as title,
         c.name, c.company, c.company_id, c.phone, c.email, c.stage,
         coalesce(c.value, 0) as value, c.won_value, coalesce(c.won_value, c.value, 0) as revenue,
         c.won_at, c.lost_at, c.lost_reason, c.lost_note, c.expected_close, c.assigned_to, c.tags, c.source,
         c.created_at, coalesce(c.updated_at, c.created_at) as updated_at
    from public.clients c
  union all
  select d.id, d.user_id, d.client_id, d.id, 'extra', d.title,
         c.name, coalesce(co.name, c.company), coalesce(d.company_id, c.company_id), c.phone, c.email, d.stage,
         coalesce(d.value, 0), d.won_value, coalesce(d.won_value, d.value, 0),
         d.won_at, d.lost_at, d.lost_reason, d.lost_note, d.expected_close, coalesce(d.assigned_to, c.assigned_to), c.tags, c.source,
         d.created_at, d.updated_at
    from public.deals d
    join public.clients c on c.id = d.client_id
    left join public.companies co on co.id = d.company_id;

-- ── Mesclar duplicados: agora leva negócios adicionais e a empresa ─────────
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
    v_keep.company_id     := coalesce(v_keep.company_id, v_o.company_id);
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

  for r in
    select * from (values
      ('crm_tasks', 'client_id', 'uuid'), ('ai_calls', 'client_id', 'uuid'), ('calls', 'client_id', 'uuid'),
      ('invoices', 'client_id', 'uuid'), ('projects', 'client_id', 'uuid'), ('proposals', 'client_id', 'uuid'),
      ('prospect_leads', 'client_id', 'uuid'), ('sales_opportunities', 'client_id', 'uuid'),
      ('customer_memory', 'client_id', 'uuid'), ('lead_scores', 'contact_id', 'uuid'),
      ('notes', 'contact_id', 'text'), ('client_events', 'client_id', 'uuid'), ('deals', 'client_id', 'uuid')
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
    phone = v_keep.phone, email = v_keep.email, company = v_keep.company, company_id = v_keep.company_id, assigned_to = v_keep.assigned_to,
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

-- ── RLS ──────────────────────────────────────────────────────────────────
alter table public.companies enable row level security;
alter table public.deals enable row level security;
do $$
declare t text;
begin
  foreach t in array array['companies', 'deals'] loop
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    if exists (select 1 from pg_proc where proname = 'has_account_access') then
      execute format('create policy %I on public.%I for all using (public.has_account_access(user_id)) with check (public.has_account_access(user_id))', t || '_own', t);
    else
      execute format('create policy %I on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t || '_own', t);
    end if;
  end loop;
end $$;

-- Organização (E2), se organizations.sql já foi rodada.
do $$
declare t text;
begin
  if to_regprocedure('public.rf_set_organization_id()') is null then return; end if;
  foreach t in array array['companies', 'deals'] loop
    execute format('alter table public.%I add column if not exists organization_id uuid references public.organizations(id) on delete set null', t);
    execute format('update public.%I x set organization_id = public.rf_org_of_user(x.user_id) where organization_id is null', t);
    execute format('drop trigger if exists rf_set_org on public.%I', t);
    execute format('create trigger rf_set_org before insert or update of user_id, organization_id on public.%I for each row execute function public.rf_set_organization_id()', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
