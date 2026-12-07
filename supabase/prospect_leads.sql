-- ─────────────────────────────────────────────────────────────────────────
-- RiseFlow — "Meus leads" da Prospecção
-- Rode no Supabase → SQL Editor. Idempotente.
--
-- Guarda os leads achados na Prospecção (Base CNPJ, Google Maps, listas) mesmo
-- sem importar para o CRM, com situação: novo → contatado → importado | descartado.
-- Já traz os leads que foram importados antes (clients.source = google_maps|lista|cnpj).
-- ─────────────────────────────────────────────────────────────────────────

create table if not exists public.prospect_leads (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  key           text not null,                 -- cnpj:… | place:… | phone:… | name:… (sem repetir por conta)
  source        text not null default 'cnpj' check (source in ('cnpj', 'google_maps', 'lista')),
  status        text not null default 'novo' check (status in ('novo', 'contatado', 'importado', 'descartado')),
  name          text not null,
  phone         text,
  email         text,
  website       text,
  instagram     text,
  city          text,
  state         text,
  category      text,
  cnpj          text,
  has_whatsapp  boolean,                        -- null = não validado
  icp_score     integer,
  tier          text check (tier in ('A', 'B', 'C')),
  data          jsonb not null default '{}'::jsonb,  -- empresa (porte, sócios…), redes, avaliação, motivos do Tier
  search_label  text,                           -- de qual busca veio
  notes         text,
  client_id     uuid,                           -- ficha no CRM quando importado
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, key)
);
create index if not exists prospect_leads_user_status_idx on public.prospect_leads (user_id, status, created_at desc);
create index if not exists prospect_leads_user_tier_idx   on public.prospect_leads (user_id, tier);

alter table public.prospect_leads enable row level security; -- acesso só pelo servidor

-- Leads já importados antes desta tabela existir.
insert into public.prospect_leads (user_id, key, source, status, name, phone, email, website, instagram, city, state, category, cnpj, icp_score, tier, data, client_id, created_at)
select c.user_id,
       case when coalesce(c.source_meta->>'cnpj', '') <> '' then 'cnpj:' || regexp_replace(c.source_meta->>'cnpj', '\D', '', 'g')
            when coalesce(c.source_meta->>'place_id', '') <> '' then 'place:' || (c.source_meta->>'place_id')
            when coalesce(c.phone, '') <> '' then 'phone:' || regexp_replace(c.phone, '\D', '', 'g')
            else 'client:' || c.id::text end,
       c.source, 'importado', coalesce(nullif(c.name, ''), 'Sem nome'), c.phone, c.email,
       c.source_meta->>'website', c.source_meta->>'instagram', c.source_meta->>'city', c.source_meta->>'state',
       coalesce(c.source_meta->>'category', c.source_meta->>'atividade'), regexp_replace(coalesce(c.source_meta->>'cnpj', ''), '\D', '', 'g'),
       case when (c.source_meta->>'icp_score') ~ '^\d+$' then (c.source_meta->>'icp_score')::int end,
       case when c.source_meta->>'tier' in ('A', 'B', 'C') then c.source_meta->>'tier' end,
       coalesce(c.source_meta, '{}'::jsonb), c.id, coalesce(c.created_at, now())
from public.clients c
where c.source in ('google_maps', 'lista', 'cnpj') and c.user_id is not null
on conflict (user_id, key) do nothing;

-- Organização (E2), se organizations.sql já foi rodada.
do $$
begin
  if to_regprocedure('public.rf_set_organization_id()') is null then return; end if;
  alter table public.prospect_leads add column if not exists organization_id uuid references public.organizations(id) on delete set null;
  create index if not exists prospect_leads_org_idx on public.prospect_leads (organization_id);
  update public.prospect_leads x set organization_id = public.rf_org_of_user(x.user_id) where organization_id is null;
  drop trigger if exists rf_set_org on public.prospect_leads;
  create trigger rf_set_org before insert or update of user_id, organization_id on public.prospect_leads
    for each row execute function public.rf_set_organization_id();
end $$;

-- ─────────────────────────────────────────────────────────────────────────
-- Busca automática do Pino (agente de prospecção)
-- Repete uma busca da Base CNPJ no horário escolhido, guarda só as empresas
-- novas em "Meus leads" e avisa (notificação no app + push no celular).
-- ─────────────────────────────────────────────────────────────────────────
create table if not exists public.prospect_watches (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  name           text not null,
  source         text not null default 'cnpj' check (source in ('cnpj')),
  params         jsonb not null default '{}'::jsonb,   -- filtros da Base CNPJ (setor, UF, cidade, porte…)
  location_label text,
  frequency      text not null default 'weekdays' check (frequency in ('daily', 'weekdays', 'weekly')),
  hour           integer not null default 8 check (hour between 0 and 23),  -- horário de Brasília
  max_per_run    integer not null default 20 check (max_per_run between 1 and 100),
  min_tier       text check (min_tier in ('A', 'B')),  -- null = qualquer Tier
  active         boolean not null default true,
  next_run_at    timestamptz not null default now(),
  last_run_at    timestamptz,
  last_found     integer not null default 0,
  total_found    integer not null default 0,
  last_error     text,
  created_at     timestamptz not null default now()
);
create index if not exists prospect_watches_due_idx on public.prospect_watches (active, next_run_at);
create index if not exists prospect_watches_user_idx on public.prospect_watches (user_id);
alter table public.prospect_watches enable row level security; -- acesso só pelo servidor

do $$
begin
  if to_regprocedure('public.rf_set_organization_id()') is null then return; end if;
  alter table public.prospect_watches add column if not exists organization_id uuid references public.organizations(id) on delete set null;
  update public.prospect_watches x set organization_id = public.rf_org_of_user(x.user_id) where organization_id is null;
  drop trigger if exists rf_set_org on public.prospect_watches;
  create trigger rf_set_org before insert or update of user_id, organization_id on public.prospect_watches
    for each row execute function public.rf_set_organization_id();
end $$;
