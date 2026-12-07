-- ============================================================================
-- RiseFlow · 3.5 Consentimento LGPD por contato (tela /lgpd + ficha do cliente)
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. O servidor usa a service key (filtra user_id); RLS protege o acesso direto.
--
-- contact_consents    : situação ATUAL de cada contato (telefone, @ do Instagram/Messenger ou
--                       e-mail) para receber mensagens de marketing (campanhas e disparos):
--                       granted = autorizou | revoked = pediu para não receber.
--                       Base legal, origem e evidência (LGPD art. 7º e 8º).
-- contact_consent_log : histórico que NÃO se edita (prova do consentimento — art. 8º §2º:
--                       o ônus da prova é de quem trata o dado). Só cresce; apagar só no
--                       pedido de exclusão do titular.
-- lgpd_settings       : rodapé de "responda SAIR" nas campanhas, confirmação automática do
--                       pedido de saída e modo estrito (campanha só para quem autorizou).
-- ============================================================================

create table if not exists public.contact_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null,                 -- phone | email  (phone inclui ig…/fb…/tg…)
  contact_key text not null,          -- telefone só dígitos com DDI, handle do canal ou e-mail minúsculo
  client_id uuid references public.clients(id) on delete set null,
  status text not null,
  basis text not null default 'consentimento',
  source text not null default 'manual',
  evidence text,
  actor text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint contact_consents_kind_chk check (kind in ('phone', 'email')),
  constraint contact_consents_status_chk check (status in ('granted', 'revoked')),
  constraint contact_consents_basis_chk check (basis in ('consentimento', 'legitimo_interesse', 'contrato', 'obrigacao_legal')),
  constraint contact_consents_unique unique (user_id, kind, contact_key)
);
create index if not exists contact_consents_user_status_idx on public.contact_consents(user_id, status, updated_at desc);
create index if not exists contact_consents_client_idx on public.contact_consents(user_id, client_id) where client_id is not null;

create table if not exists public.contact_consent_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null,
  contact_key text not null,
  client_id uuid,
  status text not null,
  basis text not null,
  source text not null,
  evidence text,
  actor text,
  created_at timestamptz not null default now()
);
create index if not exists contact_consent_log_user_idx on public.contact_consent_log(user_id, created_at desc);
create index if not exists contact_consent_log_key_idx on public.contact_consent_log(user_id, kind, contact_key, created_at desc);

-- O histórico é prova: ninguém altera um registro (nem o servidor). Exclusão continua possível
-- (pedido de exclusão do titular).
create or replace function public.rf_consent_log_readonly() returns trigger language plpgsql as $$
begin
  raise exception 'contact_consent_log é somente inclusão: registre um novo evento em vez de alterar';
end $$;
drop trigger if exists contact_consent_log_no_update on public.contact_consent_log;
create trigger contact_consent_log_no_update before update on public.contact_consent_log
  for each row execute function public.rf_consent_log_readonly();

create table if not exists public.lgpd_settings (
  user_id uuid primary key,
  optout_footer boolean not null default true,
  footer_text text,
  confirm_optout boolean not null default true,
  confirm_text text,
  strict_campaigns boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.contact_consents enable row level security;
alter table public.contact_consent_log enable row level security;
alter table public.lgpd_settings enable row level security;
do $$
declare t text;
begin
  foreach t in array array['contact_consents', 'lgpd_settings'] loop
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    if exists (select 1 from pg_proc where proname = 'has_account_access') then
      execute format('create policy %I on public.%I for all using (public.has_account_access(user_id)) with check (public.has_account_access(user_id))', t || '_own', t);
    else
      execute format('create policy %I on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t || '_own', t);
    end if;
  end loop;
  -- Histórico: a conta lê e inclui; não edita nem apaga pelo acesso direto.
  drop policy if exists contact_consent_log_read on public.contact_consent_log;
  drop policy if exists contact_consent_log_insert on public.contact_consent_log;
  if exists (select 1 from pg_proc where proname = 'has_account_access') then
    create policy contact_consent_log_read on public.contact_consent_log for select using (public.has_account_access(user_id));
    create policy contact_consent_log_insert on public.contact_consent_log for insert with check (public.has_account_access(user_id));
  else
    create policy contact_consent_log_read on public.contact_consent_log for select using (auth.uid() = user_id);
    create policy contact_consent_log_insert on public.contact_consent_log for insert with check (auth.uid() = user_id);
  end if;
end $$;

-- organization_id automático (organizations.sql), quando a função existir.
do $$
declare t text;
begin
  if exists (select 1 from pg_proc where proname = 'rf_set_organization_id') then
    foreach t in array array['contact_consents', 'contact_consent_log'] loop
      execute format('alter table public.%I add column if not exists organization_id uuid', t);
      execute format('drop trigger if exists %I on public.%I', t || '_org', t);
      execute format('create trigger %I before insert on public.%I for each row execute function public.rf_set_organization_id()', t || '_org', t);
    end loop;
  end if;
end $$;

-- Quem já respondeu SAIR antes desta migração (lista de exclusão da prospecção) entra como
-- "pediu para não receber", com a origem preservada.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'lead_exclusions') then
    insert into public.contact_consents (user_id, kind, contact_key, status, basis, source, evidence, actor)
    select e.user_id, 'phone', e.value, 'revoked', 'consentimento', 'mensagem', 'Pediu para sair por mensagem (registro anterior)', 'sistema'
      from public.lead_exclusions e
     where e.kind = 'phone' and e.reason = 'opt_out'
    on conflict (user_id, kind, contact_key) do nothing;
    insert into public.contact_consent_log (user_id, kind, contact_key, status, basis, source, evidence, actor, created_at)
    select e.user_id, 'phone', e.value, 'revoked', 'consentimento', 'mensagem', 'Pediu para sair por mensagem (registro anterior)', 'sistema', e.created_at
      from public.lead_exclusions e
     where e.kind = 'phone' and e.reason = 'opt_out'
       and not exists (select 1 from public.contact_consent_log l where l.user_id = e.user_id and l.kind = 'phone' and l.contact_key = e.value);
  end if;
end $$;
