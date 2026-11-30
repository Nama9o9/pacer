-- =====================================================================
-- Pacer – Mehrere Unterhaltungen im Coach-Chat
-- Tabelle coach_conversations; jede Nachricht gehört zu genau einer
-- Unterhaltung. Bestehende Nachrichten landen je User in einer
-- Unterhaltung „Bisheriger Chat“, es geht nichts verloren.
--
-- Schreibzugriff wie bei coach_messages: nur die Edge Function coach-chat
-- (Secret Key, user_id aus dem geprüften JWT). Der Client liest nur.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. coach_conversations
-- ---------------------------------------------------------------------
create table public.coach_conversations (
  coach_conversation_id  uuid primary key default gen_random_uuid(),
  user_id                uuid not null references public.profiles (user_id) on delete cascade,
  -- Titel aus der ersten Frage (gekürzt), erzeugt von der Edge Function
  title                  text not null check (char_length(btrim(title)) between 1 and 100),
  -- Zeitpunkt der letzten Nachricht, für die Sortierung der Chat-Liste
  last_message_at        timestamptz not null default now(),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  -- Ziel für den zusammengesetzten Fremdschlüssel aus coach_messages:
  -- Eine Nachricht gehört immer demselben User wie ihre Unterhaltung.
  constraint coach_conversations_id_user_unique unique (coach_conversation_id, user_id)
);

-- Chat-Liste: neueste Unterhaltung zuerst
create index coach_conversations_user_last_idx on public.coach_conversations (user_id, last_message_at desc);

create trigger coach_conversations_set_updated_at
  before update on public.coach_conversations
  for each row execute function public.set_updated_at();

alter table public.coach_conversations enable row level security;

create policy "Users can read own coach conversations"
  on public.coach_conversations for select to authenticated
  using ((select auth.uid()) = user_id);


-- ---------------------------------------------------------------------
-- 2. Bestehende Nachrichten einer Unterhaltung zuordnen
-- ---------------------------------------------------------------------
alter table public.coach_messages add column coach_conversation_id uuid;

insert into public.coach_conversations (user_id, title, last_message_at, created_at)
select user_id, 'Bisheriger Chat', max(created_at), min(created_at)
from public.coach_messages
group by user_id;

update public.coach_messages m
  set coach_conversation_id = c.coach_conversation_id
  from public.coach_conversations c
  where c.user_id = m.user_id;

alter table public.coach_messages alter column coach_conversation_id set not null;

alter table public.coach_messages
  add constraint coach_messages_conversation_fkey
  foreign key (coach_conversation_id, user_id)
  references public.coach_conversations (coach_conversation_id, user_id) on delete cascade;

-- Verlauf einer Unterhaltung laden
create index coach_messages_conversation_created_idx on public.coach_messages (coach_conversation_id, created_at);


-- ---------------------------------------------------------------------
-- 3. last_message_at automatisch nachführen
-- Läuft beim Einfügen einer Nachricht (durch die Edge Function);
-- security invoker reicht, weil nur der Secret Key Nachrichten schreibt.
-- ---------------------------------------------------------------------
create function public.touch_coach_conversation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.coach_conversations
    set last_message_at = greatest(last_message_at, new.created_at)
    where coach_conversation_id = new.coach_conversation_id;
  return new;
end;
$$;

create trigger coach_messages_touch_conversation
  after insert on public.coach_messages
  for each row execute function public.touch_coach_conversation();
