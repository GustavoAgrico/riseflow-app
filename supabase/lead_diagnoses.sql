-- ============================================================================
-- RiseFlow · Prospecção Fase 3 — Diagnóstico por IA de cada lead
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. O servidor usa a service key (filtra user_id); RLS protege o acesso direto.
--
-- lead_diagnoses : nota 0–100 de encaixe com a sua oferta, oportunidades, riscos e a
--                  frase de abertura sugerida, por lead (mesma chave de "Meus leads":
--                  cnpj:… | place:… | phone:… | name:…). Reaproveitado por 30 dias.
-- ============================================================================

create table if not exists public.lead_diagnoses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  lead_key text not null,
  name text,
  score integer not null,
  fit text not null,                       -- alto | medio | baixo
  summary text,
  opportunities jsonb not null default '[]'::jsonb,
  risks jsonb not null default '[]'::jsonb,
  opening text,
  signals jsonb not null default '{}'::jsonb,
  source text not null default 'ia',       -- ia | regras (sem chave de IA / IA indisponível)
  created_at timestamptz not null default now(),
  constraint lead_diagnoses_fit_chk check (fit in ('alto', 'medio', 'baixo')),
  constraint lead_diagnoses_score_chk check (score between 0 and 100),
  constraint lead_diagnoses_unique unique (user_id, lead_key)
);
create index if not exists lead_diagnoses_user_idx on public.lead_diagnoses(user_id, created_at desc);

alter table public.lead_diagnoses enable row level security;
do $$
begin
  drop policy if exists lead_diagnoses_own on public.lead_diagnoses;
  if exists (select 1 from pg_proc where proname = 'has_account_access') then
    create policy lead_diagnoses_own on public.lead_diagnoses for all using (public.has_account_access(user_id)) with check (public.has_account_access(user_id));
  else
    create policy lead_diagnoses_own on public.lead_diagnoses for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if exists (select 1 from pg_proc where proname = 'rf_set_organization_id') then
    alter table public.lead_diagnoses add column if not exists organization_id uuid;
    drop trigger if exists lead_diagnoses_org on public.lead_diagnoses;
    create trigger lead_diagnoses_org before insert on public.lead_diagnoses for each row execute function public.rf_set_organization_id();
  end if;
end $$;
