-- ============================================================================
-- RiseFlow · CRM 3.4 — Trocar as etapas do funil com segurança (modelos por nicho
-- e edição manual).
-- ----------------------------------------------------------------------------
-- COMO RODAR: Supabase Dashboard → SQL Editor → New query → cole tudo → Run.
-- Idempotente. Precisa de: pipeline_stages.sql. Usa, se existirem: deals,
-- client_events, crm_automations, crm_automation_runs.
--
-- rf_apply_pipeline(conta, etapas, mapa) faz tudo numa transação:
--   1. substitui as etapas da conta;
--   2. leva cada contato/negócio da etapa antiga para a nova (mapa); quem estiver
--      numa etapa que sumiu e não está no mapa vai para a 1ª etapa em aberto;
--   3. reescreve o histórico (client_events) e as regras de gatilho com as chaves novas,
--      para relatórios de tempo por etapa e gatilhos continuarem valendo;
--   4. NÃO registra eventos nem dispara gatilhos (trocar o modelo não é mover negócio).
-- Datas de ganho/perda são preservadas quando a etapa nova é do mesmo tipo.
-- ============================================================================

create or replace function public.rf_apply_pipeline(p_user uuid, p_stages jsonb, p_map jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_keys   text[];
  v_first  text;
  v_map    jsonb := coalesce(p_map, '{}'::jsonb);
  v_moved  integer := 0;
  v_deals  integer := 0;
begin
  if p_user is null then raise exception 'conta não informada'; end if;
  if jsonb_typeof(p_stages) is distinct from 'array' or jsonb_array_length(p_stages) = 0 then
    raise exception 'lista de etapas vazia';
  end if;
  if jsonb_array_length(p_stages) > 20 then raise exception 'no máximo 20 etapas'; end if;
  if exists (select 1 from jsonb_array_elements(p_stages) s
              where coalesce(trim(s->>'key'), '') = '' or coalesce(trim(s->>'label'), '') = ''
                 or coalesce(s->>'kind', 'open') not in ('open', 'won', 'lost')) then
    raise exception 'etapa inválida (chave, nome ou tipo)';
  end if;

  select array_agg(s->>'key' order by o) into v_keys from jsonb_array_elements(p_stages) with ordinality t(s, o);
  if (select count(distinct k) from unnest(v_keys) k) <> cardinality(v_keys) then raise exception 'etapas repetidas'; end if;
  select s->>'key' into v_first from jsonb_array_elements(p_stages) with ordinality t(s, o)
    where coalesce(s->>'kind', 'open') = 'open' order by o limit 1;
  if v_first is null then raise exception 'o funil precisa de ao menos uma etapa em aberto'; end if;
  if jsonb_typeof(v_map) <> 'object' or exists (select 1 from jsonb_each_text(v_map) m where not (m.value = any(v_keys))) then
    raise exception 'destino do mapa não existe nas etapas novas';
  end if;

  perform set_config('rf.skip_events', 'on', true);

  delete from public.pipeline_stages where user_id = p_user;
  insert into public.pipeline_stages (user_id, key, label, color, position, kind, probability)
  select p_user, s->>'key', left(trim(s->>'label'), 60), coalesce(nullif(s->>'color', ''), '#7C3AED'), (o - 1)::int,
         coalesce(s->>'kind', 'open'), greatest(0, least(100, coalesce((s->>'probability')::numeric, 0)))::int
    from jsonb_array_elements(p_stages) with ordinality t(s, o);

  -- Contatos (negócio principal).
  update public.clients c
     set stage = coalesce(v_map->>c.stage, v_first)
   where c.user_id = p_user
     and (c.stage is null or not (c.stage = any(v_keys)) or (v_map ? c.stage and v_map->>c.stage <> c.stage));
  get diagnostics v_moved = row_count;

  -- Negócios adicionais (3.1).
  if to_regclass('public.deals') is not null then
    execute 'update public.deals d set stage = coalesce($2->>d.stage, $3)
              where d.user_id = $1 and (d.stage is null or not (d.stage = any($4)) or ($2 ? d.stage and $2->>d.stage <> d.stage))'
      using p_user, v_map, v_first, v_keys;
    get diagnostics v_deals = row_count;
  end if;

  -- Histórico (relatórios de tempo por etapa) e gatilhos seguem as chaves novas.
  if to_regclass('public.client_events') is not null then
    update public.client_events set from_stage = v_map->>from_stage where user_id = p_user and v_map ? from_stage and v_map->>from_stage <> from_stage;
    update public.client_events set to_stage   = v_map->>to_stage   where user_id = p_user and v_map ? to_stage   and v_map->>to_stage   <> to_stage;
  end if;
  if to_regclass('public.crm_automations') is not null then
    update public.crm_automations set stage = v_map->>stage where user_id = p_user and v_map ? stage;
    -- Regra presa a uma etapa que deixou de existir: desliga em vez de disparar errado.
    update public.crm_automations set active = false
     where user_id = p_user and active and stage is not null and stage not in ('@won', '@lost') and not (stage = any(v_keys));
  end if;
  if to_regclass('public.crm_automation_runs') is not null then
    update public.crm_automation_runs set stage = v_map->>stage
     where user_id = p_user and status in ('pending', 'running') and v_map ? stage;
  end if;

  perform set_config('rf.skip_events', 'off', true);
  return jsonb_build_object('stages', cardinality(v_keys), 'clients', v_moved, 'deals', v_deals);
end $$;

revoke all on function public.rf_apply_pipeline(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.rf_apply_pipeline(uuid, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
