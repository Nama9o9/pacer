import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { MOCK_SETTINGS } from '@/mocks/profile';
import { supabase } from '@/utils/supabase';

import type { ProfileData, ProfileGoalState } from './types';

/**
 * Daten für den Profil-Tab: aktives Ziel aus Supabase, Einstellungen vorerst als Beispielwerte.
 * Lädt bei jedem Fokus neu, damit Änderungen am Ziel sofort sichtbar sind.
 */
export function useProfile(): ProfileData {
  const [goalState, setGoalState] = useState<ProfileGoalState>({ status: 'loading' });
  // Zähler für „Erneut versuchen“: Jede Erhöhung löst ein neues Laden aus
  const [reloadCount, setReloadCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;

      async function loadGoal() {
        try {
          // RLS liefert nur Ziele des eingeloggten Nutzers
          const { data, error } = await supabase
            .from('goals')
            .select('distance_m, target_time_s, race_date')
            .eq('is_active', true)
            .maybeSingle();
          if (!isCurrent) return;
          if (error) setGoalState({ status: 'error' });
          else if (!data) setGoalState({ status: 'missing' });
          else setGoalState({ status: 'ready', goal: data });
        } catch {
          // Netzwerkfehler kommen je nach Plattform als Exception statt als error-Objekt.
          // Ohne catch bliebe die Karte sonst dauerhaft im Ladezustand (wie in useTodayData).
          if (isCurrent) setGoalState({ status: 'error' });
        }
      }
      loadGoal();

      return () => {
        isCurrent = false;
      };
      // reloadCount wird im Callback nicht gelesen, soll ihn aber neu erzeugen: „Erneut versuchen“ lädt so neu
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reloadCount]),
  );

  const reload = useCallback(() => setReloadCount((count) => count + 1), []);

  return { goalState, settings: MOCK_SETTINGS, reload };
}
