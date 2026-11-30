/**
 * Lesezugriffe für generate-plan, alle mit dem User-JWT (RLS greift).
 * Die Trainingsdaten kommen nie aus dem Request-Body.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import type { BodyLocation, Feasibility, PlanInput } from '../_shared/plan/mod.ts';
import { loadRecentPains, type PainRow } from '../_shared/supabase/pains.ts';

export type PlanReader = {
  /** Anzahl der Plan-Generierungen des Users seit sinceIso (für das Tageslimit) */
  countPlanRequestsSince(sinceIso: string): Promise<number>;
  /**
   * Lädt Ziel, neueste Baseline, Beschwerden und Läufe.
   * null, wenn kein aktives Ziel (bzw. nicht das angegebene) oder keine Baseline existiert.
   */
  loadPlanInput(
    goalId: string | null,
    painSinceIso: string,
    activitiesSinceIso: string,
  ): Promise<Omit<PlanInput, 'today'> | null>;
};

type GoalRow = { goal_id: string; distance_m: number; target_time_s: number; race_date: string; feasibility: string | null };
type BaselineRow = {
  baseline_id: string;
  runs_per_week: number;
  km_per_week: number | string;
  longest_run_km: number | string;
  recent_5k_time_s: number;
  running_since_months: number;
  available_days: number[];
};
type ActivityRow = { started_at: string; distance_m: number; duration_s: number };

/** Datenbankzeilen → PlanInput (ohne heute); reine Funktion */
export function toPlanInput(
  goal: GoalRow,
  baseline: BaselineRow,
  pains: PainRow[],
  activities: ActivityRow[],
): Omit<PlanInput, 'today'> {
  return {
    goal: {
      goalId: goal.goal_id,
      distanceM: goal.distance_m,
      targetTimeS: goal.target_time_s,
      raceDate: goal.race_date,
      feasibility: goal.feasibility as Feasibility | null,
    },
    baseline: {
      runsPerWeek: baseline.runs_per_week,
      // numeric-Spalten können als String ankommen
      kmPerWeek: Number(baseline.km_per_week),
      longestRunKm: Number(baseline.longest_run_km),
      recent5kTimeS: baseline.recent_5k_time_s,
      runningSinceMonths: baseline.running_since_months,
      availableDays: baseline.available_days,
    },
    pains: pains.map((pain) => ({
      location: pain.location as BodyLocation,
      level: pain.level,
      source: pain.checkin_id ? 'checkin' : 'onboarding',
    })),
    activities,
  };
}

/** Wirft bei Datenbankfehlern; die Meldung enthält keine Zeileninhalte */
function check<T>(result: { data: T; error: { code?: string; message: string } | null }, what: string): T {
  if (result.error) {
    throw new Error(`Laden von ${what} fehlgeschlagen (${result.error.code ?? '?'}: ${result.error.message}).`);
  }
  return result.data;
}

export function createPlanReader(supabase: SupabaseClient): PlanReader {
  return {
    async countPlanRequestsSince(sinceIso) {
      const result = await supabase
        .from('ai_requests')
        .select('ai_request_id', { count: 'exact', head: true })
        .eq('kind', 'plan')
        .gte('created_at', sinceIso);
      check(result, 'ai_requests');
      return result.count ?? 0;
    },

    async loadPlanInput(goalId, painSinceIso, activitiesSinceIso) {
      let goalQuery = supabase
        .from('goals')
        .select('goal_id, distance_m, target_time_s, race_date, feasibility')
        .eq('is_active', true);
      if (goalId) goalQuery = goalQuery.eq('goal_id', goalId);

      const [goalResult, baselineResult] = await Promise.all([
        goalQuery.maybeSingle(),
        supabase
          .from('baselines')
          .select('baseline_id, runs_per_week, km_per_week, longest_run_km, recent_5k_time_s, running_since_months, available_days')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      const goal = check(goalResult, 'goals') as GoalRow | null;
      const baseline = check(baselineResult, 'baselines') as BaselineRow | null;
      if (!goal || !baseline) return null;

      const [pains, activities] = await Promise.all([
        loadRecentPains(supabase, baseline.baseline_id, painSinceIso),
        supabase.from('activities').select('started_at, distance_m, duration_s').gte('started_at', activitiesSinceIso),
      ]);

      return toPlanInput(goal, baseline, pains, (check(activities, 'activities') ?? []) as ActivityRow[]);
    },
  };
}
