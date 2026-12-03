import type { ProfileSettings } from '@/features/profile/types';

/**
 * Beispielwerte für die Einstellungen im Profil. Dafür gibt es noch keine Tabelle;
 * sie kommen mit der Strava-Anbindung und dem Coach-Gedächtnis (ab M2).
 * Nur über useProfile verwenden, nie direkt in Screens importieren.
 */
export const MOCK_SETTINGS: ProfileSettings = {
  coach_memory_consent: false,
  strava_connected: false,
};
