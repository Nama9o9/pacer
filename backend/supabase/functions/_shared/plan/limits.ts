/**
 * Grenzwerte für die KI-Plangenerierung.
 *
 * ACHTUNG: Alle Werte sind EXEMPLARISCH und NOCH NICHT FACHLICH VALIDIERT.
 * Sie sind bewusst vorsichtig gewählt und müssen vor einem echten Einsatz
 * mit Trainingsexpert:innen abgestimmt werden.
 *
 * Einheiten wie im ganzen Projekt: Meter, Sekunden, Pace in s/km.
 */

// ---------------------------------------------------------------------
// Zeitraum
// ---------------------------------------------------------------------

/** Konkrete Sessions nur für die ersten 4 Wochen ab dem Starttag */
export const SESSION_WINDOW_DAYS = 28;

/** Der Plan beginnt am Tag nach der Generierung (heute ist evtl. schon vorbei) */
export const START_OFFSET_DAYS = 1;

/** Höchstens so viele Phasen in der Übersicht */
export const MAX_PHASES = 6;

// ---------------------------------------------------------------------
// Umfang
// ---------------------------------------------------------------------

/** Höchstens 10 % mehr Wochenumfang als der Ausgangswert bzw. die stärkste Vorwoche */
export const MAX_WEEKLY_INCREASE = 0.1;

/**
 * Untergrenze für den Ausgangs-Wochenumfang. Ohne sie dürfte jemand mit
 * 0 km pro Woche laut 10-%-Regel nie anfangen.
 */
export const MIN_BASE_WEEKLY_VOLUME_M = 8000;

/** Einzelne Session höchstens 10 % länger als der längste Lauf der Baseline */
export const MAX_LONG_RUN_INCREASE = 0.1;

/** Untergrenze für den längsten Lauf, auf den sich die Regel oben bezieht */
export const MIN_LONGEST_RUN_M = 5000;

// ---------------------------------------------------------------------
// Beschwerden
// ---------------------------------------------------------------------

/** Ab dieser Schmerzstärke (0–10) gilt Vorsicht; gleich wie PAIN_WARNING_THRESHOLD im Frontend */
export const PAIN_THRESHOLD = 6;

/** Beschwerden aus Check-ins zählen, wenn sie höchstens so alt sind */
export const PAIN_WINDOW_DAYS = 14;

/** Bei Schmerz ab PAIN_THRESHOLD: so viele Tage ab Start keine tempo-/interval-Sessions */
export const PAIN_NO_INTENSITY_DAYS = 14;

// ---------------------------------------------------------------------
// Pace (relativ zur aktuellen 5-km-Pace der Baseline)
// ---------------------------------------------------------------------

/** Keine Session schneller als 5-km-Pace minus 20 s/km */
export const PACE_FASTEST_OFFSET_S = -20;

/** Keine Session langsamer als 5-km-Pace plus 180 s/km */
export const PACE_SLOWEST_OFFSET_S = 180;

/** easy- und long-Sessions nicht schneller als 5-km-Pace plus 30 s/km */
export const EASY_MIN_OFFSET_S = 30;

/** Pace-Bereich einer Session höchstens 60 s/km breit */
export const PACE_RANGE_MAX_WIDTH_S = 60;

// ---------------------------------------------------------------------
// Aufrufe
// ---------------------------------------------------------------------

/** Höchstens so viele Plan-Generierungen pro User in 24 Stunden (auch fehlgeschlagene) */
export const DAILY_GENERATION_LIMIT = 5;

/** Höchstens so viele Generierungen pro Anfrage: 1 + ein Retry nach Regelverstößen */
export const MAX_GENERATIONS = 2;

/**
 * Timeout pro Gemini-Versuch. Schlimmster Fall: 2 Generierungen mit je
 * 2 HTTP-Versuchen = 4 × 30 s = 120 s, unter dem Laufzeitlimit der
 * Edge Functions im Free Tier (ca. 150 s).
 */
export const PLAN_TIMEOUT_MS = 30_000;
