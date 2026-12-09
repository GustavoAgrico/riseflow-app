-- Prospecção → LinkedIn (perfis públicos achados pela API do Brave Search, sem login).
-- Rode no SQL Editor do Supabase. Pode rodar mais de uma vez.
-- Depende de supabase/prospect_leads.sql. Sem esta migração, os leads do LinkedIn são
-- salvos com a origem 'lista' (o servidor faz isso sozinho).

-- "Meus leads" aceita a origem 'linkedin'.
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
  add constraint prospect_leads_source_check check (source in ('cnpj', 'google_maps', 'lista', 'instagram', 'linkedin'));
