-- Quem enviou cada mensagem (Painel da Equipe: "respostas hoje" por atendente e feed ao vivo).
-- Preenchida pelo servidor: nome do atendente logado (Chat) ou "Automação" (funil, IA, abordagem).
-- Mensagens antigas ficam sem nome. Pode rodar mais de uma vez.
alter table public.messages add column if not exists sender_name text;

create index if not exists messages_user_sender_created_idx
  on public.messages (user_id, created_at desc)
  where sender_name is not null;

notify pgrst, 'reload schema';
