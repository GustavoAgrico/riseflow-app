-- Endurecimento de segurança (dez/2026). Rodar no SQL Editor do Supabase. Pode rodar mais de uma vez.
--
-- O site lê e grava pelo servidor (service role), que confere conta e cargo. Mas as chaves públicas
-- do Supabase ainda permitiam GRAVAR direto no banco com o login da pessoa: a regra de "usage", por
-- exemplo, deixa cada um alterar a própria linha — inclusive o plano. Aqui a escrita direta é
-- fechada; a leitura continua (o tempo real do Chat depende dela).

begin;

revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke usage, update on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated;

-- Quem não fez login não lê nada.
revoke select on all tables in schema public from anon;
alter default privileges in schema public revoke select on tables from anon;

-- Funções do banco só pelo servidor: várias recebem o id da conta por parâmetro (ex.: juntar
-- clientes, trocar o funil) e rodam com poder total. Só has_account_access fica para o login
-- comum, porque as regras de leitura (RLS) a usam.
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function public.has_account_access(uuid) to authenticated;

-- As "security definer" com search_path fixo.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.sig);
  end loop;
end $$;

commit;

-- Conferência: deve voltar 0 linhas.
select grantee, table_name, privilege_type from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE', 'DELETE');
