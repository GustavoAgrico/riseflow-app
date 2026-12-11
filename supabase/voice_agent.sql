-- Agente de Ligação com motor próprio (server/voiceAgent).
-- Voz em tempo real pelo Gemini Live (chave Google da conta) + telefonia pelo Asterisk
-- do servidor, ligado a um número SIP da operadora que a conta contratar.
-- Rodar manualmente no SQL Editor do Supabase. Pode rodar mais de uma vez.

create table if not exists public.voice_agent (
  user_id               uuid primary key references auth.users(id) on delete cascade,
  enabled               boolean not null default false,
  assistant_name        text not null default 'Ana',
  business_name         text not null default '',
  voice                 text not null default 'Kore',
  model                 text,
  pitch                 text not null default '',   -- o que a empresa oferece / por que liga
  questions             text not null default '',   -- perguntas de qualificação, uma por linha
  extra_info            text not null default '',
  auto_qualify          boolean not null default false,
  auto_confirm          boolean not null default false,
  auto_reactivate       boolean not null default false,
  reactivate_after_days int not null default 90,
  call_days             text not null default '1-5',
  call_start            text not null default '09:00',
  call_end              text not null default '18:00',
  max_per_day           int not null default 30,
  max_minutes           int not null default 6,
  test_numbers          text not null default '',
  sip_host              text,
  sip_port              int not null default 5060,
  sip_user              text,
  sip_pass              text,                        -- cifrada (secretCrypto)
  sip_caller_id         text,
  created_at            timestamptz default now(),
  updated_at            timestamptz default now()
);

alter table public.voice_agent enable row level security;
drop policy if exists "voice_agent_own" on public.voice_agent;
create policy "voice_agent_own" on public.voice_agent
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- As ligações do motor próprio usam a mesma tabela das ligações por ElevenLabs.
alter table public.ai_calls add column if not exists engine     text not null default 'elevenlabs'; -- elevenlabs | proprio
alter table public.ai_calls add column if not exists purpose    text;   -- qualificar | confirmar | reativar
alter table public.ai_calls add column if not exists meeting_id uuid references public.meetings(id) on delete set null;
alter table public.ai_calls add column if not exists outcome    text;   -- agendado | confirmado | remarcado | cancelado | interessado | sem_interesse | retornar | nao_ligar | caixa_postal | numero_errado | nao_atendeu
alter table public.ai_calls add column if not exists next_step  text;

create index if not exists ai_calls_engine_idx  on public.ai_calls (user_id, engine, created_at desc);
create index if not exists ai_calls_meeting_idx on public.ai_calls (meeting_id) where meeting_id is not null;
