import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { PlanView } from '@/utils/plan';

import { loadPlan } from './planApi';

export type PlanState =
  | { status: 'loading' }
  | { status: 'error' }
  /** plan ist null, wenn es keinen Plan mit diesem Status gibt */
  | { status: 'ready'; plan: PlanView | null };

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

      loadPlan(planStatus)
        .then((plan) => {
          if (isCurrent) setState({ status: 'ready', plan });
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
