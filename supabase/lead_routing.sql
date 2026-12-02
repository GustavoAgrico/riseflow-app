-- ============================================================================
-- RiseFlow · 3.6 Distribuição de leads por habilidade (tela Equipe → Distribuição)
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. O servidor usa a service key (filtra user_id); RLS protege o acesso direto.
--
-- team_members.skills   : o que a pessoa sabe atender (ex.: implante, espanhol, empresas).
-- team_queues.*         : habilidades exigidas, palavras que puxam o lead para a fila,
--                         canais, prioridade, "só quem está online" e ligada/desligada.
-- conversations.queue_id/routing_status : em qual fila a conversa caiu e se está esperando.
-- lead_assignments      : cada distribuição (quem recebeu, por qual fila e por quê).
-- routing_settings      : liga/desliga a distribuição automática da conta (começa DESLIGADA).
-- ============================================================================

alter table public.team_members add column if not exists skills text[] not null default '{}';

alter table public.team_queues add column if not exists skills text[] not null default '{}';
alter table public.team_queues add column if not exists keywords text[] not null default '{}';
alter table public.team_queues add column if not exists channels text[] not null default '{}';
alter table public.team_queues add column if not exists priority integer not null default 100;
alter table public.team_queues add column if not exists only_online boolean not null default true;
alter table public.team_queues add column if not exists enabled boolean not null default true;

alter table public.conversations add column if not exists queue_id uuid;
alter table public.conversations add column if not exists routing_status text;   -- assigned | waiting | manual
alter table public.conversations add column if not exists routed_at timestamptz;
create index if not exists conversations_routing_waiting_idx on public.conversations(user_id, routed_at) where routing_status = 'waiting';

create table if not exists public.lead_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  conversation_id uuid,
  client_id uuid,
  contact_phone text,
  contact_name text,
  channel text,
  queue_id uuid,
  queue_name text,
  member_id uuid,
  member_name text,
  status text not null,               -- assigned | sticky | waiting | manual
  reason text,
  matched text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint lead_assignments_status_chk check (status in ('assigned', 'sticky', 'waiting', 'manual'))
);
create index if not exists lead_assignments_user_idx on public.lead_assignments(user_id, created_at desc);
create index if not exists lead_assignments_member_idx on public.lead_assignments(user_id, member_id, created_at desc);

create table if not exists public.routing_settings (
  user_id uuid primary key,
  enabled boolean not null default false,
  sticky boolean not null default true,       -- cliente que já tem responsável volta para a mesma pessoa
  active_hours integer not null default 24,   -- conversa conta como "em atendimento" por N horas após a última mensagem
  updated_at timestamptz not null default now()
);

alter table public.lead_assignments enable row level security;
alter table public.routing_settings enable row level security;
do $$
declare t text;
begin
  foreach t in array array['lead_assignments', 'routing_settings'] loop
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
begin
  if exists (select 1 from pg_proc where proname = 'rf_set_organization_id') then
    alter table public.lead_assignments add column if not exists organization_id uuid;
    drop trigger if exists lead_assignments_org on public.lead_assignments;
    create trigger lead_assignments_org before insert on public.lead_assignments for each row execute function public.rf_set_organization_id();
  end if;
end $$;
