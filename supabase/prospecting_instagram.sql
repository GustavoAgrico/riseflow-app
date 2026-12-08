-- Prospecção → Instagram (busca por hashtag + consulta de perfis comerciais pela API oficial).
-- Rode no SQL Editor do Supabase. Pode rodar mais de uma vez.
-- Depende de supabase/prospect_leads.sql (tabela prospect_leads).

-- 1) "Meus leads" aceita a origem 'instagram'.
do $$
declare c text;
begin
  for c in
    select con.conname from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public' and rel.relname = 'prospect_leads' and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%source%'
  loop
    execute format('alter table public.prospect_leads drop constraint %I', c);
  end loop;
end $$;
alter table public.prospect_leads
  add constraint prospect_leads_source_check check (source in ('cnpj', 'google_maps', 'lista', 'instagram'));

-- 2) Hashtags consultadas: a Meta permite 30 hashtags diferentes por conta a cada 7 dias.
create table if not exists public.ig_hashtag_usage (
  user_id  uuid not null references auth.users(id) on delete cascade,
  hashtag  text not null,
  used_at  timestamptz not null default now(),   -- 1ª consulta dentro da janela de 7 dias
  primary key (user_id, hashtag)
);
create index if not exists ig_hashtag_usage_user_used_idx on public.ig_hashtag_usage (user_id, used_at desc);
alter table public.ig_hashtag_usage enable row level security; -- acesso só pelo servidor

notify pgrst, 'reload schema';
