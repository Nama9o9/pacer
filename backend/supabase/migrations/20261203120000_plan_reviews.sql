-- =====================================================================
-- Pacer – Ist-Soll-Bewertung durch die KI (M2)
--
-- Nach jedem Check-in vergleicht die KI Ist und Soll und entscheidet per
-- Function Calling zwischen adjust_plan, give_tip und no_action. Das
-- Ergebnis landet in plan_reviews.
--
-- Grundprinzip: Code rechnet → KI interpretiert → Code prüft → Nutzer bestätigt.
--   - Die Edge Function review-plan prüft den Vorschlag (Schema, Referenzen,
--     Sicherheitsgrenzen) und speichert ihn über save_plan_review.
--   - adjust_plan wird mit status = 'pending' gespeichert und NIE
--     automatisch übernommen. Der Nutzer nimmt an (accept_plan_review) oder
--     lehnt ab (reject_plan_review).
--   - changes enthält pro Einheit den alten Stand (before, Snapshot) und den
--     neuen (after). Beim Annehmen prüft die Datenbank, dass die Einheit noch
--     genau dem Snapshot entspricht, und setzt dann after. Der alte Stand
--     bleibt in plan_reviews erhalten; gelöscht wird nichts.
-- =====================================================================


-- =====================================================================
-- 1. Enums
-- =====================================================================
alter type public.ai_request_kind add value if not exists 'review';

create type public.plan_review_action as enum ('adjust_plan', 'give_tip', 'no_action');
-- Nur für adjust_plan. 'superseded': von einem neueren Vorschlag abgelöst, bevor der Nutzer entschieden hat
create type public.plan_review_status as enum ('pending', 'accepted', 'rejected', 'superseded');


-- =====================================================================
-- 2. plan_reviews: eine Bewertung pro Check-in
-- =====================================================================
create table public.plan_reviews (
  plan_review_id    uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles (user_id) on delete cascade,
  training_plan_id  uuid not null,
  -- Auslöser; bleibt als Historie erhalten, auch wenn der Check-in gelöscht wird
  checkin_id        uuid unique references public.checkins (checkin_id) on delete set null,
  action            public.plan_review_action not null,
  status            public.plan_review_status,
  -- Text für den Läufer: Begründung der Änderung, Tipp oder kurze Rückmeldung
  message           text not null check (char_length(message) between 1 and 1000),
  -- [{ plan_session_id, session_date, change, before: {...}, after: {...} }], Spalten wie in plan_sessions
  changes           jsonb not null default '[]'::jsonb check (jsonb_typeof(changes) = 'array'),
  prompt_version    text check (char_length(prompt_version) <= 50),
  ai_model          text check (char_length(ai_model) <= 100),
  decided_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  -- Status und Änderungen gibt es nur bei adjust_plan
  constraint plan_reviews_status_only_for_adjust
    check ((action = 'adjust_plan') = (status is not null)),
  constraint plan_reviews_changes_match_action
    check ((action = 'adjust_plan') = (jsonb_array_length(changes) > 0)),
  constraint plan_reviews_decided_at_set
    check ((status in ('accepted', 'rejected')) = (decided_at is not null)),

  constraint plan_reviews_plan_fkey
    foreign key (training_plan_id, user_id)
    references public.training_plans (training_plan_id, user_id) on delete cascade
);

-- Höchstens ein offener Vorschlag pro Nutzer
create unique index plan_reviews_one_pending_per_user
  on public.plan_reviews (user_id)
  where status = 'pending';

create index plan_reviews_user_created_idx on public.plan_reviews (user_id, created_at desc);
create index plan_reviews_plan_idx on public.plan_reviews (training_plan_id);

create trigger plan_reviews_set_updated_at
  before update on public.plan_reviews
  for each row execute function public.set_updated_at();

-- Nur lesen, nur eigene Zeilen. Schreiben nur über die RPCs unten.
alter table public.plan_reviews enable row level security;

create policy "Users can read own plan reviews"
  on public.plan_reviews for select to authenticated
  using ((select auth.uid()) = user_id);


-- =====================================================================
-- 3. RPC save_plan_review
-- Speichert eine geprüfte Bewertung. Nur mit dem Secret Key aufrufbar:
-- Die Edge Function ruft sie erst auf, nachdem sie die KI-Ausgabe gegen
-- Schema und Prüfregeln getestet hat. p_user_id stammt aus dem geprüften JWT.
--
-- Zusätzliche Referenzprüfung in der Datenbank: Der Plan muss der aktive
-- Plan des Users sein, und jede geänderte Einheit muss zu diesem Plan gehören.
-- Ein neuer adjust_plan-Vorschlag löst einen noch offenen älteren ab
-- ('superseded'). give_tip und no_action lassen offene Vorschläge stehen.
-- =====================================================================
create function public.save_plan_review(
  p_user_id           uuid,
  p_training_plan_id  uuid,
  p_checkin_id        uuid,
  p_action            public.plan_review_action,
  p_message           text,
  p_changes           jsonb,
  p_prompt_version    text,
  p_ai_model          text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_review_id uuid;
begin
  if p_user_id is null then
    raise exception 'user_id fehlt';
  end if;

  if not exists (
    select 1 from public.training_plans p
    where p.training_plan_id = p_training_plan_id and p.user_id = p_user_id and p.status = 'active'
  ) then
    raise exception 'Plan % ist nicht der aktive Plan dieses Users', p_training_plan_id;
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) as c(value)
    where not exists (
      select 1 from public.plan_sessions s
      where s.plan_session_id = (c.value ->> 'plan_session_id')::uuid
        and s.training_plan_id = p_training_plan_id
        and s.user_id = p_user_id
    )
  ) then
    raise exception 'Eine Einheit gehört nicht zum aktiven Plan';
  end if;

  if p_action = 'adjust_plan' then
    update public.plan_reviews
      set status = 'superseded'
      where user_id = p_user_id and status = 'pending';
  end if;

  insert into public.plan_reviews (
    user_id, training_plan_id, checkin_id, action, status, message, changes, prompt_version, ai_model
  )
  values (
    p_user_id, p_training_plan_id, p_checkin_id, p_action,
    case when p_action = 'adjust_plan' then 'pending'::public.plan_review_status end,
    p_message, coalesce(p_changes, '[]'::jsonb), p_prompt_version, p_ai_model
  )
  returning plan_review_id into v_review_id;

  return v_review_id;
end;
$$;

revoke execute on function public.save_plan_review from public, anon, authenticated;
grant execute on function public.save_plan_review to service_role;


-- =====================================================================
-- 4. RPC accept_plan_review: Der Nutzer übernimmt einen Vorschlag.
-- In einer Transaktion: jede Einheit sperren, gegen den Snapshot (before)
-- prüfen, neue Werte (after) setzen, Vorschlag → 'accepted'.
-- Hat sich eine Einheit seit dem Vorschlag geändert, liegt sie nicht mehr
-- in der Zukunft oder ist der Plan nicht mehr aktiv, wird nichts geändert.
-- security definer, weil der Client keine Update-Rechte hat; deshalb
-- prüft die Funktion selbst über auth.uid(), dass alles dem Nutzer gehört.
-- =====================================================================
create function public.accept_plan_review(p_plan_review_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id  uuid := (select auth.uid());
  v_today    date := (now() at time zone 'Europe/Berlin')::date;
  v_review   public.plan_reviews%rowtype;
  v_session  public.plan_sessions%rowtype;
  v_change   jsonb;
  v_before   jsonb;
  v_after    jsonb;
begin
  if v_user_id is null then
    raise exception 'Nicht angemeldet';
  end if;

  select * into v_review
    from public.plan_reviews
    where plan_review_id = p_plan_review_id and user_id = v_user_id
    for update;

  if not found then
    raise exception 'Vorschlag nicht gefunden';
  end if;

  if v_review.action <> 'adjust_plan' or v_review.status <> 'pending' then
    raise exception 'Nur offene Vorschläge können übernommen werden';
  end if;

  if not exists (
    select 1 from public.training_plans p
    where p.training_plan_id = v_review.training_plan_id and p.status = 'active'
  ) then
    raise exception 'Der Vorschlag gehört nicht zum aktiven Plan';
  end if;

  for v_change in select value from jsonb_array_elements(v_review.changes) loop
    v_before := v_change -> 'before';
    v_after  := v_change -> 'after';

    select * into v_session
      from public.plan_sessions
      where plan_session_id = (v_change ->> 'plan_session_id')::uuid
        and training_plan_id = v_review.training_plan_id
        and user_id = v_user_id
      for update;

    if not found then
      raise exception 'Einheit nicht gefunden';
    end if;

    if v_session.status <> 'planned' or v_session.session_date <= v_today then
      raise exception 'Eine Einheit liegt nicht mehr in der Zukunft oder ist schon erledigt';
    end if;

    if v_session.session_type::text           is distinct from v_before ->> 'session_type'
      or v_session.target_distance_m          is distinct from (v_before ->> 'target_distance_m')::integer
      or v_session.target_duration_s          is distinct from (v_before ->> 'target_duration_s')::integer
      or v_session.target_pace_min_s_per_km   is distinct from (v_before ->> 'target_pace_min_s_per_km')::integer
      or v_session.target_pace_max_s_per_km   is distinct from (v_before ->> 'target_pace_max_s_per_km')::integer
      or v_session.description                is distinct from v_before ->> 'description'
    then
      raise exception 'Der Plan hat sich seit dem Vorschlag geändert';
    end if;

    update public.plan_sessions
      set session_type             = (v_after ->> 'session_type')::public.session_type,
          target_distance_m        = (v_after ->> 'target_distance_m')::integer,
          target_duration_s        = (v_after ->> 'target_duration_s')::integer,
          target_pace_min_s_per_km = (v_after ->> 'target_pace_min_s_per_km')::integer,
          target_pace_max_s_per_km = (v_after ->> 'target_pace_max_s_per_km')::integer,
          description              = v_after ->> 'description'
      where plan_session_id = v_session.plan_session_id;
  end loop;

  update public.plan_reviews
    set status = 'accepted', decided_at = now()
    where plan_review_id = p_plan_review_id;
end;
$$;

revoke execute on function public.accept_plan_review from public, anon;
grant execute on function public.accept_plan_review to authenticated;


-- =====================================================================
-- 5. RPC reject_plan_review: Der Nutzer lehnt einen Vorschlag ab.
-- Der Plan bleibt unverändert, der Vorschlag bleibt als Historie erhalten.
-- =====================================================================
create function public.reject_plan_review(p_plan_review_id uuid)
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

  update public.plan_reviews
    set status = 'rejected', decided_at = now()
    where plan_review_id = p_plan_review_id
      and user_id = v_user_id
      and status = 'pending';

  if not found then
    raise exception 'Offener Vorschlag nicht gefunden';
  end if;
end;
$$;

revoke execute on function public.reject_plan_review from public, anon;
grant execute on function public.reject_plan_review to authenticated;
