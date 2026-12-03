-- ============================================================================
-- RiseFlow · Perfil do usuário + Favoritos
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. O servidor usa a service key (filtra user_id); RLS protege o acesso direto.
--
-- Uma linha por PESSOA dentro da conta: o dono (person = 'owner') e cada membro da
-- equipe (person = 'm:<team_members.id>'). Membros entram com o user_id do dono,
-- então user_id sozinho não separa as pessoas — por isso a coluna person.
-- favorites: [{ type: 'page'|'client'|'company'|'project', id, label, path }] (até 30)
-- ============================================================================

create table if not exists public.user_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,                 -- conta (dono)
  person text not null,                  -- 'owner' | 'm:<member_id>'
  email text,
  display_name text,
  job_title text,
  phone text,
  avatar text,                           -- foto pequena (data URL JPEG, ~160 px)
  start_page text,                       -- abre depois do login (ex.: /chat)
  favorites jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_profiles_person_uq unique (user_id, person),
  constraint user_profiles_avatar_len check (avatar is null or length(avatar) <= 120000),
  constraint user_profiles_favs_array check (jsonb_typeof(favorites) = 'array')
);

alter table public.user_profiles enable row level security;
do $$
begin
  drop policy if exists user_profiles_own on public.user_profiles;
  if exists (select 1 from pg_proc where proname = 'has_account_access') then
    create policy user_profiles_own on public.user_profiles for all
      using (public.has_account_access(user_id)) with check (public.has_account_access(user_id));
  else
    create policy user_profiles_own on public.user_profiles for all
      using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if exists (select 1 from pg_proc where proname = 'rf_set_organization_id') then
    alter table public.user_profiles add column if not exists organization_id uuid;
    drop trigger if exists user_profiles_org on public.user_profiles;
    create trigger user_profiles_org before insert on public.user_profiles for each row execute function public.rf_set_organization_id();
  end if;
end $$;

notify pgrst, 'reload schema';
