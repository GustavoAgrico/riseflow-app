-- Agente de Agendamento no WhatsApp (server/schedulingAgent, página /agente-agendamento).
-- Atende pelo WhatsApp, consulta a agenda do CRM (tabela meetings), oferece horários,
-- marca, envia a localização, chama um humano nos casos sensíveis e manda lembrete na véspera.
-- Rode no Supabase > SQL Editor. Pode rodar de novo sem problema.

CREATE TABLE IF NOT EXISTS scheduling_agent (
  user_id           uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled           boolean NOT NULL DEFAULT false,
  business_name     text,
  assistant_name    text DEFAULT 'Ana',
  business_kind     text DEFAULT 'clinica',
  -- [{ "name": "Limpeza de pele", "duration": 60, "price": "R$ 180", "notes": "" }]
  services          jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- dia da semana (0 = domingo) → ["09:00","19:00"]; dia ausente ou null = fechado
  hours             jsonb NOT NULL DEFAULT '{"1":["09:00","19:00"],"2":["09:00","19:00"],"3":["09:00","19:00"],"4":["09:00","19:00"],"5":["09:00","19:00"],"6":["09:00","13:00"]}'::jsonb,
  closed_dates      jsonb NOT NULL DEFAULT '[]'::jsonb,   -- ["2026-12-25", ...] feriados e folgas
  buffer_min        integer NOT NULL DEFAULT 15,          -- intervalo entre atendimentos (limpeza)
  step_min          integer NOT NULL DEFAULT 30,          -- de quanto em quanto tempo começam os horários
  min_notice_hours  integer NOT NULL DEFAULT 2,           -- antecedência mínima para marcar
  days_ahead        integer NOT NULL DEFAULT 30,          -- até quantos dias para frente oferece
  address           text,
  maps_url          text,
  extra_info        text,                                 -- pagamento, estacionamento, preparo…
  handoff_extra     text,                                 -- assuntos a mais que vão para um humano
  reminder_enabled  boolean NOT NULL DEFAULT true,
  reminder_hour     integer NOT NULL DEFAULT 10,          -- hora (Brasília) do lembrete da véspera
  reminder_text     text,
  max_replies       integer NOT NULL DEFAULT 40,          -- trava anti-loop por contato a cada 6 h
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE scheduling_agent ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS scheduling_agent_owner ON scheduling_agent;
CREATE POLICY scheduling_agent_owner ON scheduling_agent
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Agenda: quem marcou pelo WhatsApp, situação e lembrete.
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS contact_phone    text;
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS status           text DEFAULT 'agendado'; -- agendado | confirmado | cancelado | concluido | faltou
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS source           text;                    -- agente | teste | manual
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS service          text;
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS confirmed_at     timestamptz;

CREATE INDEX IF NOT EXISTS idx_meetings_contact ON meetings(user_id, contact_phone);
CREATE INDEX IF NOT EXISTS idx_meetings_reminder ON meetings(date) WHERE contact_phone IS NOT NULL AND reminder_sent_at IS NULL;
