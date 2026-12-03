/**
 * Grenzwerte für die Ist-Soll-Bewertung (review-plan).
 *
 * ACHTUNG: Alle Werte sind EXEMPLARISCH und NOCH NICHT FACHLICH VALIDIERT.
 * Festgelegt am 03.12.2026 als vorsichtiger Vorschlag; sie müssen vor einem
 * echten Einsatz mit Trainingsexpert:innen abgestimmt werden.
 *
 * Weitere Grenzen kommen aus der Plangenerierung (plan/limits.ts), damit
 * Plan und Anpassungen dieselben Regeln haben:
 * MAX_WEEKLY_INCREASE, MAX_LONG_RUN_INCREASE, MIN_LONGEST_RUN_M,
 * MIN_BASE_WEEKLY_VOLUME_M, PAIN_THRESHOLD, PAIN_WINDOW_DAYS, Pace-Offsets.
 *
 * Einheiten wie im ganzen Projekt: Meter, Sekunden, Pace in s/km.
 */

/** Anpassbar sind nur geplante Einheiten von morgen bis heute + 7 Tage */
export const REVIEW_WINDOW_DAYS = 7;

/**
 * Änderungen, aus denen die KI pro Einheit wählt. Der Code rechnet daraus
 * die neuen Werte (changes.ts); die KI nennt nie selbst Meter.
 * factor: neue Distanz = alte Distanz × factor (abgerundet auf 100 m).
 */
export const SESSION_CHANGES = {
  /** −20 % Distanz */
  kuerzen_leicht: { factor: 0.8 },
  /** −40 % Distanz */
  kuerzen_stark: { factor: 0.6 },
  /** +10 % Distanz, nur ohne Schmerz ab PAIN_THRESHOLD und innerhalb der Wochenregel */
  verlaengern: { factor: 1.1 },
  /** tempo/interval → easy mit easy-Pace; Distanz bleibt */
  lockerer: { factor: 1 },
  /** Einheit fällt aus, der Tag wird Ruhetag */
  streichen: { factor: 0 },
} as const;

/** Änderungen, die den Umfang erhöhen; für sie gelten Wochen-, Long-Run- und Schmerzregel */
export const INCREASING_CHANGES = ['verlaengern'] as const;

/** Läufe der letzten so vielen Tage gehen als Verlauf in den Kontext */
export const REVIEW_RECENT_RUN_DAYS = 14;

/** Höchstens so viele Bewertungen pro User in 24 Stunden (auch fehlgeschlagene); begrenzt die Kosten */
export const REVIEW_DAILY_LIMIT = 10;

/** Höchstens so viele Gemini-Aufrufe pro Bewertung: 1 + ein Retry nach Regelverstößen */
export const REVIEW_MAX_GENERATIONS = 2;

/** Timeout pro Gemini-Versuch; schlimmster Fall 2 × 2 × 25 s = 100 s, unter dem Limit der Edge Functions */
export const REVIEW_TIMEOUT_MS = 25_000;
