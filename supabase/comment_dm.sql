-- ============================================================================
-- RiseFlow · "Comente QUERO e receba no Direct" (tela /comente-receba)
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. O servidor usa a service key (filtra user_id); RLS protege o acesso direto.
--
-- comment_dm_triggers : palavra-chave(s) → mensagem no Direct (+ resposta pública opcional),
--                       por canal (instagram | facebook | both) e, opcionalmente, por post.
-- comment_dm_events   : cada comentário que bateu num gatilho — enviado, falhou ou pulado — e
--                       se a pessoa respondeu o Direct (replied_at). Um registro por comentário.
-- ============================================================================

create table if not exists public.comment_dm_triggers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null default 'Comente e receba',
  channel text not null default 'instagram',
  keywords text[] not null default '{}',
  match_mode text not null default 'contains',
  media_id text,                 -- null = qualquer post
  media_caption text,
  media_url text,
  dm_text text not null,
  public_reply text,             -- null = não responde em público
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comment_dm_channel_chk check (channel in ('instagram', 'facebook', 'both')),
  constraint comment_dm_match_chk check (match_mode in ('contains', 'exact'))
);
create index if not exists comment_dm_triggers_user_idx on public.comment_dm_triggers(user_id, enabled);

create table if not exists public.comment_dm_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  trigger_id uuid references public.comment_dm_triggers(id) on delete set null,
  channel text not null,
  comment_id text not null,
  media_id text,
  from_id text,
  from_name text,
  comment_text text,
  status text not null default 'processing',
  error text,
  contact_phone text,            -- ig<IGSID> / fb<PSID> devolvido pela Meta ao enviar
  dm_text text,
  sent_at timestamptz,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comment_dm_events_status_chk check (status in ('processing', 'sent', 'failed', 'skipped')),
  -- A Meta aceita UMA resposta privada por comentário: trava contra webhook repetido.
  constraint comment_dm_events_unique_comment unique (user_id, comment_id)
);
create index if not exists comment_dm_events_user_idx on public.comment_dm_events(user_id, created_at desc);
create index if not exists comment_dm_events_trigger_idx on public.comment_dm_events(user_id, trigger_id, from_id, created_at desc);
create index if not exists comment_dm_events_phone_idx on public.comment_dm_events(user_id, contact_phone, sent_at desc) where contact_phone is not null;

alter table public.comment_dm_triggers enable row level security;
alter table public.comment_dm_events enable row level security;
do $$
declare t text;
begin
  foreach t in array array['comment_dm_triggers', 'comment_dm_events'] loop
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
    foreach t in array array['comment_dm_triggers', 'comment_dm_events'] loop
      execute format('alter table public.%I add column if not exists organization_id uuid', t);
      execute format('drop trigger if exists %I on public.%I', t || '_org', t);
      execute format('create trigger %I before insert on public.%I for each row execute function public.rf_set_organization_id()', t || '_org', t);
    end loop;
  end if;
end $$;
