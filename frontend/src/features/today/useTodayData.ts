import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { Tables } from '@/types/database.types';
import type { PlanSessionRow } from '@/utils/plan';
import { supabase } from '@/utils/supabase';
import { weekBounds } from '@/utils/today';
import { toIsoDate } from '@/utils/validation';

export type TodayGoal = Pick<Tables<'goals'>, 'distance_m' | 'target_time_s' | 'race_date' | 'created_at'>;
export type TodayBaseline = Pick<
  Tables<'baselines'>,
  'available_days' | 'recent_5k_time_s' | 'running_since_months'
>;
export type TodayRun = Pick<Tables<'activities'>, 'started_at' | 'distance_m' | 'duration_s'>;

export type TodayDataState =
  | { status: 'loading' }
  | { status: 'error' }
  /** Ziel oder Laufbasis fehlen in der Datenbank */
  | { status: 'missing' }
  | {
      status: 'ready';
      goal: TodayGoal;
      baseline: TodayBaseline;
      /** Läufe der aktuellen Woche (Mo–So, lokale Zeit) */
      weekRuns: TodayRun[];
      /** Zeitpunkt des Ladens, gilt im Screen als „jetzt“ */
      loadedAt: Date;
      /** Anzeigename aus profiles, null wenn keiner gesetzt ist */
      displayName: string | null;
      /** Gibt es einen aktiven Trainingsplan? */
      hasActivePlan: boolean;
      /** Geplante Session für heute aus dem aktiven Plan, null an Ruhetagen oder ohne Plan */
      todaySession: PlanSessionRow | null;
      /** Sessions des aktiven Plans in dieser Woche (Mo–So), null ohne aktiven Plan */
      weekSessions: PlanSessionRow[] | null;
    };

/**
 * Lädt aktives Ziel, neueste Laufbasis, die Läufe dieser Woche und die Sessions
 * dieser Woche aus dem aktiven Plan für „Heute“.
 * Lädt jedes Mal neu, wenn der Screen in den Fokus kommt, z. B. nach dem Eintragen eines Laufs.
 * Ziel und Basis sind nur über user_id verbunden; complete_onboarding legt beide
 * gemeinsam an, daher gehört die neueste Basis zum aktiven Ziel.
 */
export function useTodayData(): TodayDataState & { reload: () => void } {
  const [state, setState] = useState<TodayDataState>({ status: 'loading' });
  // Zähler für „Erneut versuchen“: Jede Erhöhung löst ein neues Laden aus
  const [reloadCount, setReloadCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      const now = new Date();
      const { start, end } = weekBounds(now);
      const todayIso = toIsoDate(now);

      // Vorhandene Daten beim Neuladen stehen lassen, damit nichts flackert
      setState((prev) => (prev.status === 'ready' ? prev : { status: 'loading' }));

      // RLS liefert nur Zeilen des eingeloggten Nutzers
      Promise.all([
        supabase
          .from('goals')
          .select('distance_m, target_time_s, race_date, created_at')
          .eq('is_active', true)
          .maybeSingle(),
        supabase
          .from('baselines')
          .select('available_days, recent_5k_time_s, running_since_months')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('activities')
          .select('started_at, distance_m, duration_s')
          .gte('started_at', start.toISOString())
          .lt('started_at', end.toISOString())
          .order('started_at'),
        supabase.from('profiles').select('display_name').maybeSingle(),
        supabase.from('training_plans').select('training_plan_id').eq('status', 'active').maybeSingle(),
        // Sessions dieser Woche aus allen Plänen; unten werden die des aktiven Plans gewählt
        supabase
          .from('plan_sessions')
          .select(
            'training_plan_id, plan_session_id, session_date, session_type, target_distance_m, target_duration_s, target_pace_min_s_per_km, target_pace_max_s_per_km, description, status',
          )
          .gte('session_date', toIsoDate(start))
          .lt('session_date', toIsoDate(end)),
      ]).then(([goalResult, baselineResult, runsResult, profileResult, planResult, sessionsResult]) => {
        if (!isCurrent) return;

        if (goalResult.error || baselineResult.error || runsResult.error || planResult.error || sessionsResult.error) {
          setState({ status: 'error' });
        } else if (!goalResult.data || !baselineResult.data) {
          setState({ status: 'missing' });
        } else {
          const activePlanId = planResult.data?.training_plan_id ?? null;
          const weekSessions = sessionsResult.data.filter((session) => session.training_plan_id === activePlanId);
          const todaySession = weekSessions.find((session) => session.session_date === todayIso) ?? null;
          setState({
            status: 'ready',
            goal: goalResult.data,
            baseline: baselineResult.data,
            weekRuns: runsResult.data,
            loadedAt: now,
            // Der Name ist nur Zierde: Fehlt er oder schlägt die Abfrage fehl, grüßt der Screen ohne Namen
            displayName: profileResult.data?.display_name ?? null,
            hasActivePlan: activePlanId !== null,
            todaySession,
            weekSessions: activePlanId !== null ? weekSessions : null,
          });
        }
      })
      // Netzwerkfehler kommen je nach Plattform als Exception statt als error-Objekt.
      // Ohne catch bliebe der Screen sonst dauerhaft im Ladezustand.
      .catch(() => {
        if (isCurrent) setState({ status: 'error' });
      });

      return () => {
        isCurrent = false;
      };
      // reloadCount wird im Callback nicht gelesen, soll ihn aber neu erzeugen: „Erneut versuchen“ lädt so neu
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reloadCount]),
  );

  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  return { ...state, reload };
}
