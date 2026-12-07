-- ─────────────────────────────────────────────────────────────────────────
-- RiseFlow — Análise de conversas + memória do cliente
-- Rode no Supabase → SQL Editor. Idempotente.
--
--   conversation_insights  uma linha por análise (WhatsApp ou ligação): resumo,
--                          sentimento, intenção de compra, objeções, interesses,
--                          próximo passo
--   customer_memory        a memória ATUAL de cada cliente (por telefone): fatos
--                          curtos + perfil; lida pelo vendedor, pelo atendente
--                          automático e pelos agentes antes do próximo contato
-- Gerado pela IA da conta (Gemini/Groq grátis primeiro). Acesso só pelo servidor.
-- ─────────────────────────────────────────────────────────────────────────

create table if not exists public.conversation_insights (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  contact_phone  text not null,
  source         text not null default 'whatsapp' check (source in ('whatsapp', 'call', 'manual')),
  source_id      text,                      -- id da ligação (ai_calls) quando source = call
  summary        text not null,
  sentiment      text not null default 'neutro' check (sentiment in ('positivo', 'neutro', 'negativo')),
  intent         text not null default 'baixa' check (intent in ('alta', 'media', 'baixa')),
  objections     jsonb not null default '[]'::jsonb,
  interests      jsonb not null default '[]'::jsonb,
  next_step      text,
  messages_count integer not null default 0,
  analyzed_until timestamptz,               -- última mensagem considerada
  created_at     timestamptz not null default now()
);
create index if not exists conversation_insights_contact_idx on public.conversation_insights (user_id, contact_phone, created_at desc);
create index if not exists conversation_insights_user_idx on public.conversation_insights (user_id, created_at desc);

create table if not exists public.customer_memory (
  user_id        uuid not null references auth.users(id) on delete cascade,
  contact_phone  text not null,
  contact_name   text,
  facts          jsonb not null default '[]'::jsonb,   -- ["Tem 3 dentistas", "Decide com o sócio", …]
  profile        text,
  last_insight_id uuid references public.conversation_insights(id) on delete set null,
  analyzed_until timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (user_id, contact_phone)
);

alter table public.conversation_insights enable row level security;
alter table public.customer_memory       enable row level security;

-- Organização (E2), se organizations.sql já foi rodada.
do $$
declare t text;
begin
  if to_regprocedure('public.rf_set_organization_id()') is null then return; end if;
  foreach t in array array['conversation_insights', 'customer_memory'] loop
    execute format('alter table public.%I add column if not exists organization_id uuid references public.organizations(id) on delete set null', t);
    execute format('update public.%I x set organization_id = public.rf_org_of_user(x.user_id) where organization_id is null', t);
    execute format('drop trigger if exists rf_set_org on public.%I', t);
    execute format('create trigger rf_set_org before insert or update of user_id, organization_id on public.%I for each row execute function public.rf_set_organization_id()', t);
  end loop;
end $$;
