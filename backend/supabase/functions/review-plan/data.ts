/**
 * Lesezugriffe für review-plan, alle mit dem User-JWT (RLS greift).
 * Die Trainingsdaten kommen nie aus dem Request-Body, nur die checkin_id.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import type { IsoDate } from '../_shared/metrics/mod.ts';
import type { Checkin, PlanSession, ReviewInput, SessionType } from '../_shared/review/mod.ts';
import { loadRecentPains, type PainRow } from '../_shared/supabase/pains.ts';

/** Gespeicherte Bewertung, so wie die App sie bekommt (Spalten wie in plan_reviews) */
export type StoredReview = {
  plan_review_id: string;
  action: string;
  status: string | null;
  message: string;
  changes: unknown[];
};

type CheckinRow = Checkin;
type TriggerRow = CheckinRow & {
  checkin_id: string;
  /** Eingebettete Relationen: je nach Erkennung durch PostgREST Objekt oder Liste */
  activities: ActivityRow | ActivityRow[] | null;
  pain_reports: { location: string; level: number }[] | null;
};
type ActivityRow = { started_at: string; distance_m: number; duration_s: number };
type RunRow = ActivityRow & { checkins: CheckinRow | CheckinRow[] | null };
type GoalRow = { distance_m: number; target_time_s: number; race_date: string };
type BaselineRow = {
  baseline_id: string;
  km_per_week: number | string;
  longest_run_km: number | string;
  recent_5k_time_s: number;
};
type SessionRow = {
  plan_session_id: string;
  session_date: string;
  session_type: string;
  target_distance_m: number | null;
  target_duration_s: number | null;
  target_pace_min_s_per_km: number | null;
  target_pace_max_s_per_km: number | null;
  description: string | null;
  status: string;
};

/** Alle Zeilen, aus denen der ReviewInput entsteht */
export type ReviewRows = {
  trigger: TriggerRow;
  goal: GoalRow | null;
  baseline: BaselineRow | null;
  plan: { training_plan_id: string; start_date: string | null } | null;
  sessions: SessionRow[];
  runs: RunRow[];
  pains: PainRow[];
};

export type ReviewReader = {
  /** Check-in des Users mit Lauf und Beschwerden; null, wenn es ihn nicht gibt */
  findCheckin(checkinId: string): Promise<TriggerRow | null>;
  /** Bewertung, die es zu diesem Check-in schon gibt, sonst null */
  findReviewForCheckin(checkinId: string): Promise<StoredReview | null>;
  /** Anzahl der Bewertungen des Users seit sinceIso (für das Tageslimit) */
  countReviewRequestsSince(sinceIso: string): Promise<number>;
  /** Ziel, Baseline, aktiver Plan mit Einheiten, Läufe mit Check-ins und Beschwerden */
  loadReviewRows(trigger: TriggerRow, runsSinceIso: string, painSinceIso: string): Promise<ReviewRows>;
};

/** Eingebettete Relation: Objekt oder erstes Element einer Liste */
function single<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function toCheckin(row: CheckinRow): Checkin {
  return { rpe: row.rpe, mood: row.mood, motivation: row.motivation, note: row.note };
}

/**
 * Datenbankzeilen → ReviewInput; reine Funktion.
 * null, wenn es keinen aktiven Plan, kein aktives Ziel oder keine Baseline gibt:
 * Dann gibt es nichts, womit das Ist verglichen werden könnte.
 */
export function toReviewInput(rows: ReviewRows, today: IsoDate): ReviewInput | null {
  const activity = single(rows.trigger.activities);
  if (!rows.plan || !rows.goal || !rows.baseline || !activity) return null;

  const sessions: PlanSession[] = rows.sessions.map((session) => ({
    planSessionId: session.plan_session_id,
    date: session.session_date,
    type: session.session_type as SessionType,
    distanceM: session.target_distance_m,
    durationS: session.target_duration_s,
    paceMinSPerKm: session.target_pace_min_s_per_km,
    paceMaxSPerKm: session.target_pace_max_s_per_km,
    description: session.description,
    status: session.status,
  }));
  // Planstart = Beginn der ersten Phase, ohne Phasen die erste Einheit
  const startDate = rows.plan.start_date ?? [...sessions].sort((a, b) => a.date.localeCompare(b.date))[0]?.date;
  if (!startDate) return null;

  return {
    today,
    goal: { distanceM: rows.goal.distance_m, targetTimeS: rows.goal.target_time_s, raceDate: rows.goal.race_date },
    baseline: {
      // numeric-Spalten können als String ankommen
      kmPerWeek: Number(rows.baseline.km_per_week),
      longestRunKm: Number(rows.baseline.longest_run_km),
      recent5kTimeS: rows.baseline.recent_5k_time_s,
    },
    plan: { trainingPlanId: rows.plan.training_plan_id, startDate, sessions },
    trigger: {
      checkinId: rows.trigger.checkin_id,
      startedAt: activity.started_at,
      distanceM: activity.distance_m,
      durationS: activity.duration_s,
      checkin: toCheckin(rows.trigger),
      pains: (rows.trigger.pain_reports ?? []).map(({ location, level }) => ({ location, level })),
    },
    runs: rows.runs.map((run) => {
      const checkin = single(run.checkins);
      return {
        startedAt: run.started_at,
        distanceM: run.distance_m,
        durationS: run.duration_s,
        checkin: checkin && toCheckin(checkin),
      };
    }),
    pains: rows.pains.map((pain) => ({
      location: pain.location,
      level: pain.level,
      source: pain.checkin_id ? 'checkin' : 'onboarding',
    })),
  };
}

/** Wirft bei Datenbankfehlern; die Meldung enthält keine Zeileninhalte */
function check<T>(result: { data: T; error: { code?: string; message: string } | null }, what: string): T {
  if (result.error) {
    throw new Error(`Laden von ${what} fehlgeschlagen (${result.error.code ?? '?'}: ${result.error.message}).`);
  }
  return result.data;
}

export function createReviewReader(supabase: SupabaseClient): ReviewReader {
  return {
    async findCheckin(checkinId) {
      const result = await supabase
        .from('checkins')
        .select('checkin_id, rpe, mood, motivation, note, activities(started_at, distance_m, duration_s), pain_reports(location, level)')
        .eq('checkin_id', checkinId)
        .maybeSingle();
      return check(result, 'checkins') as TriggerRow | null;
    },

    async findReviewForCheckin(checkinId) {
      const result = await supabase
        .from('plan_reviews')
        .select('plan_review_id, action, status, message, changes')
        .eq('checkin_id', checkinId)
        .maybeSingle();
      return check(result, 'plan_reviews') as StoredReview | null;
    },

    async countReviewRequestsSince(sinceIso) {
      const result = await supabase
        .from('ai_requests')
        .select('ai_request_id', { count: 'exact', head: true })
        .eq('kind', 'review')
        .gte('created_at', sinceIso);
      check(result, 'ai_requests');
      return result.count ?? 0;
    },

    async loadReviewRows(trigger, runsSinceIso, painSinceIso) {
      const [goalResult, baselineResult, planResult, runsResult] = await Promise.all([
        supabase.from('goals').select('distance_m, target_time_s, race_date').eq('is_active', true).maybeSingle(),
        supabase
          .from('baselines')
          .select('baseline_id, km_per_week, longest_run_km, recent_5k_time_s')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from('training_plans').select('training_plan_id').eq('status', 'active').maybeSingle(),
        supabase
          .from('activities')
          .select('started_at, distance_m, duration_s, checkins(rpe, mood, motivation, note)')
          .gte('started_at', runsSinceIso)
          .order('started_at', { ascending: false }),
      ]);
      const goal = check(goalResult, 'goals') as GoalRow | null;
      const baseline = check(baselineResult, 'baselines') as BaselineRow | null;
      const plan = check(planResult, 'training_plans') as { training_plan_id: string } | null;
      const runs = (check(runsResult, 'activities') ?? []) as RunRow[];

      const [phasesResult, sessionsResult, pains] = await Promise.all([
        plan
          ? supabase
            .from('plan_phases')
            .select('start_date')
            .eq('training_plan_id', plan.training_plan_id)
            .order('start_date', { ascending: true })
            .limit(1)
            .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        plan
          ? supabase
            .from('plan_sessions')
            .select(
              'plan_session_id, session_date, session_type, target_distance_m, target_duration_s, target_pace_min_s_per_km, target_pace_max_s_per_km, description, status',
            )
            .eq('training_plan_id', plan.training_plan_id)
          : Promise.resolve({ data: [], error: null }),
        loadRecentPains(supabase, baseline?.baseline_id ?? null, painSinceIso),
      ]);
      const firstPhase = check(phasesResult, 'plan_phases') as { start_date: string } | null;

      return {
        trigger,
        goal,
        baseline,
        plan: plan && { training_plan_id: plan.training_plan_id, start_date: firstPhase?.start_date ?? null },
        sessions: (check(sessionsResult, 'plan_sessions') ?? []) as SessionRow[],
        runs,
        pains,
      };
    },
  };
}
