-- =====================================================================
-- Pacer – KI-generierte Trainingspläne (M2, Schritt 2)
-- 1. training_plans: Begründung, Prompt-Version und Modell speichern
-- 2. ai_requests: ein Eintrag pro KI-Aufruf (Limit pro User + Auswertung
--    für den Arbeitsbericht)
-- 3. RPC save_generated_plan: Plan, Phasen und Einheiten atomar speichern
-- =====================================================================


-- =====================================================================
-- 1. training_plans erweitern
-- =====================================================================
alter table public.training_plans
  -- Kurze Begründung der KI für den Nutzer (2–3 Sätze)
  add column rationale text check (char_length(rationale) <= 1000),
  -- Version der System-Instruktion, mit der der Plan erzeugt wurde
  add column prompt_version text check (char_length(prompt_version) <= 50),
  -- Modellversion laut Gemini-Antwort
  add column ai_model text check (char_length(ai_model) <= 100);


-- =====================================================================
-- 2. ai_requests: Protokoll aller KI-Aufrufe
-- Enthält nur Metadaten, keine Prompts, Antworten oder Trainingsdaten.
-- Schreiben darf nur die Edge Function (Secret Key). Der User darf seine
-- eigenen Einträge lesen, damit die Function das Tageslimit mit dem
-- User-JWT zählen kann.
-- =====================================================================
create type public.ai_request_kind   as enum ('plan', 'chat');
create type public.ai_request_status as enum ('ok', 'error');

create table public.ai_requests (
  ai_request_id    uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (user_id) on delete cascade,
  kind             public.ai_request_kind not null,
  status           public.ai_request_status not null,
  -- Fehlercode der Function (z. B. AI_INVALID_OUTPUT), null bei Erfolg
  error_code       text check (char_length(error_code) <= 50),
  prompt_version   text check (char_length(prompt_version) <= 50),
  ai_model         text check (char_length(ai_model) <= 100),
  duration_ms      integer check (duration_ms >= 0),
  prompt_tokens    integer check (prompt_tokens >= 0),
  output_tokens    integer check (output_tokens >= 0),
  thoughts_tokens  integer check (thoughts_tokens >= 0),
  total_tokens     integer check (total_tokens >= 0),
  -- Anzahl der Generierungen (1 = ohne Retry, 2 = mit Retry nach Regelverstößen)
  generations      smallint not null default 1 check (generations between 0 and 10),
  -- Codes der verletzten Prüfregeln über alle Generierungen, z. B. {WEEKLY_VOLUME}
  violation_codes  text[] not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint ai_requests_error_code_matches_status
    check ((status = 'error') = (error_code is not null))
);

-- Für das Tageslimit: Aufrufe eines Users je Art in einem Zeitraum
create index ai_requests_user_kind_created_idx on public.ai_requests (user_id, kind, created_at desc);

create trigger ai_requests_set_updated_at
  before update on public.ai_requests
  for each row execute function public.set_updated_at();

alter table public.ai_requests enable row level security;

create policy "Users can read own ai requests"
  on public.ai_requests for select to authenticated
  using ((select auth.uid()) = user_id);


-- =====================================================================
-- 3. RPC save_generated_plan
-- Speichert einen geprüften KI-Plan als Entwurf, alles oder nichts.
--
-- Nur mit dem Secret Key aufrufbar (Rolle service_role): Die Edge Function
-- ruft sie erst auf, nachdem sie die KI-Ausgabe gegen Schema und
-- Prüfregeln getestet hat. p_user_id stammt aus dem geprüften JWT.
-- security invoker reicht, weil service_role RLS ohnehin umgeht und
-- niemand sonst die Funktion ausführen darf.
--
-- p_plan (Spaltennamen wie in den Tabellen):
-- {
--   "rationale": "...",
--   "phases":   [{ "name", "focus", "start_date", "end_date" }, ...],   -- in Reihenfolge
--   "sessions": [{ "session_date", "session_type", "target_distance_m", "target_duration_s",
--                  "target_pace_min_s_per_km", "target_pace_max_s_per_km", "description" }, ...]
-- }
-- Jede Einheit wird per Datum der Phase zugeordnet, in deren Zeitraum sie liegt.
-- =====================================================================
create function public.save_generated_plan(
  p_user_id         uuid,
  p_goal_id         uuid,
  p_plan            jsonb,
  p_prompt_version  text,
  p_ai_model        text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan_id uuid;
begin
  if p_user_id is null then
    raise exception 'user_id fehlt';
  end if;

  -- Nur für das aktive Ziel des Users
  if not exists (
    select 1 from public.goals g
    where g.goal_id = p_goal_id and g.user_id = p_user_id and g.is_active
  ) then
    raise exception 'Kein aktives Ziel % für diesen User', p_goal_id;
  end if;

  -- Beim Neugenerieren: offene Entwürfe verwerfen (nicht löschen, Historie bleibt)
  update public.training_plans
    set status = 'discarded'
    where user_id = p_user_id and status = 'draft';

  insert into public.training_plans (user_id, goal_id, status, source, rationale, prompt_version, ai_model)
  values (p_user_id, p_goal_id, 'draft', 'ai', p_plan ->> 'rationale', p_prompt_version, p_ai_model)
  returning training_plan_id into v_plan_id;

  insert into public.plan_phases (training_plan_id, user_id, position, name, focus, start_date, end_date)
  select v_plan_id, p_user_id, p.ordinality::smallint, p.value ->> 'name', p.value ->> 'focus',
         (p.value ->> 'start_date')::date, (p.value ->> 'end_date')::date
  from jsonb_array_elements(p_plan -> 'phases') with ordinality as p(value, ordinality);

  insert into public.plan_sessions (
    training_plan_id, plan_phase_id, user_id, session_date, session_type,
    target_distance_m, target_duration_s, target_pace_min_s_per_km, target_pace_max_s_per_km, description
  )
  select v_plan_id,
         (select ph.plan_phase_id from public.plan_phases ph
          where ph.training_plan_id = v_plan_id
            and s.session_date between ph.start_date and ph.end_date
          order by ph.position limit 1),
         p_user_id, s.session_date, s.session_type,
         s.target_distance_m, s.target_duration_s, s.target_pace_min_s_per_km, s.target_pace_max_s_per_km,
         s.description
  from jsonb_to_recordset(p_plan -> 'sessions') as s(
    session_date               date,
    session_type               public.session_type,
    target_distance_m          integer,
    target_duration_s          integer,
    target_pace_min_s_per_km   integer,
    target_pace_max_s_per_km   integer,
    description                text
  );

  return v_plan_id;
end;
$$;

revoke execute on function public.save_generated_plan from public, anon, authenticated;
grant execute on function public.save_generated_plan to service_role;
