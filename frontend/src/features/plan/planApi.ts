import { invokeFunction, type ApiFailure } from '@/utils/edgeFunctions';
import { FUNCTION_NETWORK_ERROR, toPlanView, type PlanRun, type PlanView } from '@/utils/plan';
import { supabase } from '@/utils/supabase';
import { parseIsoDate } from '@/utils/today';

/**
 * Lädt den neuesten Plan mit diesem Status samt Phasen und Sessions.
 * null, wenn es keinen gibt. Wirft bei Datenbankfehlern (der Aufrufer zeigt „Erneut versuchen“).
 * RLS liefert nur Pläne des eingeloggten Nutzers.
 */
export async function loadPlan(status: 'active' | 'draft'): Promise<PlanView | null> {
  const { data: plan, error } = await supabase
    .from('training_plans')
    .select('training_plan_id, status, rationale, created_at')
    .eq('status', status)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!plan) return null;

  const [phases, sessions] = await Promise.all([
    supabase
      .from('plan_phases')
      .select('plan_phase_id, position, name, focus, start_date, end_date')
      .eq('training_plan_id', plan.training_plan_id),
    supabase
      .from('plan_sessions')
      // Ein einziger String-Literal, damit supabase-js die Spaltentypen ableiten kann
      .select(
        'plan_session_id, session_date, session_type, target_distance_m, target_duration_s, target_pace_min_s_per_km, target_pace_max_s_per_km, description, status',
      )
      .eq('training_plan_id', plan.training_plan_id),
  ]);
  if (phases.error) throw phases.error;
  if (sessions.error) throw sessions.error;

  return toPlanView(plan, phases.data, sessions.data);
}

/**
 * Lädt alle eingetragenen Läufe ab dem Planstart („JJJJ-MM-TT“, 0:00 Uhr lokale Zeit).
 * Wirft bei Datenbankfehlern. RLS liefert nur Läufe des eingeloggten Nutzers.
 */
export async function loadRunsSince(startDate: string): Promise<PlanRun[]> {
  const start = parseIsoDate(startDate);
  start.setHours(0, 0, 0, 0);
  const { data, error } = await supabase
    .from('activities')
    .select('started_at, distance_m, duration_s')
    .gte('started_at', start.toISOString())
    .order('started_at');
  if (error) throw error;
  return data;
}

/**
 * Ruft die Edge Function generate-plan auf. Die KI erzeugt einen Entwurf;
 * aktiv wird er erst mit activatePlan. Fehler kommen als verständliche Meldung zurück.
 */
export async function generatePlan(): Promise<{ ok: true; planId: string } | ApiFailure> {
  const result = await invokeFunction<{ planId: string; rationale: string }>('generate-plan', {});
  return result.ok ? { ok: true, planId: result.data.planId } : result;
}

/** Übernimmt einen Entwurf (RPC activate_training_plan); der bisherige Plan wird „superseded“ */
export async function activatePlan(planId: string): Promise<{ ok: true } | ApiFailure> {
  try {
    const { error } = await supabase.rpc('activate_training_plan', { p_training_plan_id: planId });
    if (!error) return { ok: true };
    return { ok: false, code: error.code ?? null, message: 'Der Plan konnte nicht übernommen werden. Bitte versuch es noch einmal.' };
  } catch {
    return { ok: false, code: null, message: FUNCTION_NETWORK_ERROR };
  }
}
