-- =====================================================================
-- Pacer – Coach-Chats umbenennen und löschen
--
-- Die App darf coach_conversations und coach_messages weiterhin nur lesen.
-- Umbenennen und Löschen sind Aktionen des Users an seinen eigenen Daten
-- und laufen deshalb über RPCs (wie activate_training_plan): security
-- definer, Prüfung über auth.uid(), dass der Chat dem User gehört.
-- Nachrichten kann die App so weiterhin nicht anlegen oder verändern.
-- =====================================================================


-- ---------------------------------------------------------------------
-- rename_coach_conversation: neuer Titel (1–100 Zeichen, Leerraum getrimmt)
-- ---------------------------------------------------------------------
create function public.rename_coach_conversation(
  p_coach_conversation_id  uuid,
  p_title                  text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_title   text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
begin
  if v_user_id is null then
    raise exception 'Nicht angemeldet';
  end if;

  if char_length(v_title) not between 1 and 100 then
    raise exception 'Der Titel muss 1 bis 100 Zeichen lang sein';
  end if;

  update public.coach_conversations
    set title = v_title
    where coach_conversation_id = p_coach_conversation_id
      and user_id = v_user_id;

  if not found then
    raise exception 'Chat nicht gefunden';
  end if;
end;
$$;

revoke execute on function public.rename_coach_conversation from public, anon;
grant execute on function public.rename_coach_conversation to authenticated;


-- ---------------------------------------------------------------------
-- delete_coach_conversation: löscht den Chat mit allen Nachrichten
-- (endgültig, per on delete cascade). ai_requests bleibt unberührt,
-- es enthält keine Nachrichten und keinen Bezug zum Chat.
-- ---------------------------------------------------------------------
create function public.delete_coach_conversation(p_coach_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    raise exception 'Nicht angemeldet';
  end if;

  delete from public.coach_conversations
    where coach_conversation_id = p_coach_conversation_id
      and user_id = v_user_id;

  if not found then
    raise exception 'Chat nicht gefunden';
  end if;
end;
$$;

revoke execute on function public.delete_coach_conversation from public, anon;
grant execute on function public.delete_coach_conversation to authenticated;
