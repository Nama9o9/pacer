import type { Tables } from '@/types/database.types';

/** Aktives Ziel, Spalten wie in der Tabelle goals */
export type ProfileGoal = Pick<Tables<'goals'>, 'distance_m' | 'target_time_s' | 'race_date'>;

/**
 * Einstellungen. Dafür gibt es noch keine Tabelle; die Namen sind ein
 * Vorschlag in snake_case, passend zur Namenskonvention des Schemas.
 */
export type ProfileSettings = {
  /** Einwilligung, dass der Coach frühere Gespräche speichert (Langzeitgedächtnis) */
  coach_memory_consent: boolean;
  strava_connected: boolean;
};

/** Ladezustand des Ziels; die Einstellungen stehen immer sofort bereit */
export type ProfileGoalState =
  | { status: 'loading' }
  | { status: 'error' }
  /** Kein aktives Ziel in der Datenbank */
  | { status: 'missing' }
  | { status: 'ready'; goal: ProfileGoal };

export type ProfileData = {
  goalState: ProfileGoalState;
  settings: ProfileSettings;
  /** Ziel neu laden, z. B. nach einem Fehler */
  reload: () => void;
};
