import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { PlanRun, PlanView } from '@/utils/plan';

import { loadPlan, loadRunsSince } from './planApi';

export type PlanState =
  | { status: 'loading' }
  | { status: 'error' }
  /**
   * plan ist null, wenn es keinen Plan mit diesem Status gibt.
   * runs: Läufe ab dem Planstart für Soll/Ist, nur beim aktiven Plan (sonst leer).
   */
  | { status: 'ready'; plan: PlanView | null; runs: PlanRun[] };

/** Plan und, beim aktiven Plan, die Läufe ab Planstart */
async function loadPlanWithRuns(planStatus: 'active' | 'draft'): Promise<{ plan: PlanView | null; runs: PlanRun[] }> {
  const plan = await loadPlan(planStatus);
  const runs = planStatus === 'active' && plan?.startDate ? await loadRunsSince(plan.startDate) : [];
  return { plan, runs };
}

/**
 * Lädt den neuesten Plan mit dem angegebenen Status (aktiv oder Entwurf).
 * Lädt neu, wenn der Screen in den Fokus kommt oder reload() aufgerufen wird.
 */
export function usePlan(planStatus: 'active' | 'draft'): PlanState & { reload: () => void } {
  const [state, setState] = useState<PlanState>({ status: 'loading' });
  const [reloadCount, setReloadCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      setState((prev) => (prev.status === 'ready' ? prev : { status: 'loading' }));

      loadPlanWithRuns(planStatus)
        .then(({ plan, runs }) => {
          if (isCurrent) setState({ status: 'ready', plan, runs });
        })
        // Netzwerk- und Datenbankfehler: „Erneut versuchen“ statt Absturz
        .catch(() => {
          if (isCurrent) setState({ status: 'error' });
        });

      return () => {
        isCurrent = false;
      };
      // reloadCount wird nicht gelesen, soll den Callback aber neu erzeugen
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planStatus, reloadCount]),
  );

  const reload = useCallback(() => setReloadCount((count) => count + 1), []);
  return { ...state, reload };
}
