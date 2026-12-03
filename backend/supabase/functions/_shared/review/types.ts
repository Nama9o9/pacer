import type { IsoDate } from '../metrics/types.ts';
import type { SESSION_CHANGES } from './limits.ts';

/** Änderung, die die KI für eine Einheit wählen kann */
export type ChangeKind = keyof typeof SESSION_CHANGES;

/** Session-Typen wie im Enum public.session_type */
export type SessionType = 'easy' | 'long' | 'tempo' | 'interval' | 'rest' | 'race';

/** Eine Einheit des aktiven Plans (Soll), Spalten aus plan_sessions */
export type PlanSession = {
  planSessionId: string;
  date: IsoDate;
  type: SessionType;
  distanceM: number | null;
  durationS: number | null;
  paceMinSPerKm: number | null;
  paceMaxSPerKm: number | null;
  description: string | null;
  /** planned | completed | skipped */
  status: string;
};

export type Checkin = { rpe: number; mood: number; motivation: number; note: string | null };

export type Run = {
  /** timestamptz als ISO-String */
  startedAt: string;
  distanceM: number;
  durationS: number;
  checkin: Checkin | null;
};

export type Pain = { location: string; level: number; source: 'onboarding' | 'checkin' };

/**
 * Alle Daten für eine Bewertung. Die Function lädt sie mit dem User-JWT;
 * bewusst ohne Namen, E-Mail oder andere persönliche Angaben.
 */
export type ReviewInput = {
  /** Heutiges Datum in Europe/Berlin, von außen übergeben */
  today: IsoDate;
  goal: { distanceM: number; targetTimeS: number; raceDate: IsoDate };
  baseline: { kmPerWeek: number; longestRunKm: number; recent5kTimeS: number };
  plan: { trainingPlanId: string; startDate: IsoDate; sessions: PlanSession[] };
  /** Der Lauf mit dem Check-in, der die Bewertung ausgelöst hat */
  trigger: Run & { checkinId: string; checkin: Checkin; pains: { location: string; level: number }[] };
  /** Läufe der letzten Wochen, inklusive des auslösenden Laufs */
  runs: Run[];
  /** Beschwerden aus dem Onboarding und aus Check-ins der letzten Tage */
  pains: Pain[];
};

/** Soll und Ist einer Planwoche (7-Tage-Block ab Planstart) */
export type PlanWeekVolume = {
  nr: number;
  from: IsoDate;
  to: IsoDate;
  /** Summe der geplanten Distanzen ohne Wettkampf */
  plannedM: number;
  /** Summe aller gelaufenen Distanzen der Woche bis einschließlich heute */
  actualM: number;
  /** true, wenn die Woche vor heute endet */
  isComplete: boolean;
};

/** Eine Einheit, die die KI ändern darf, mit kurzer Referenz statt UUID */
export type AdjustableSession = {
  /** E1, E2, … in zeitlicher Reihenfolge */
  ref: string;
  session: PlanSession;
  /** Vom Code vorab geprüft, jeweils für die Änderung allein */
  allowedChanges: ChangeKind[];
};

/**
 * Vom Code berechnete Fakten für Prompt und Prüfregeln.
 * Das LLM rechnet nicht selbst, sondern bekommt diese Zahlen.
 */
export type ReviewFacts = {
  today: IsoDate;
  /** Erster und letzter Tag, an dem Einheiten geändert werden dürfen */
  windowStart: IsoDate;
  windowEnd: IsoDate;

  trainingPlanId: string;
  planStart: IsoDate;
  goal: ReviewInput['goal'];
  daysUntilRace: number;

  pace5kSPerKm: number;
  /** Pace-Bereich, den „lockerer“ setzt */
  easyPace: { min: number; max: number };
  longRunCapM: number;
  /** Ausgangsumfang für Planwoche 1, wie bei der Plangenerierung */
  baseWeeklyVolumeM: number;

  maxPainLevel: number;
  /** Schmerz ab PAIN_THRESHOLD: nur noch reduzierende Änderungen */
  painLimitReached: boolean;

  trigger: ReviewInput['trigger'] & {
    date: IsoDate;
    /** Geplante Einheit am Tag des Laufs, null an einem Ruhetag */
    plannedSession: PlanSession | null;
  };
  /** Alle Einheiten des Plans, nach Datum sortiert */
  sessions: PlanSession[];
  /** Planwochen von Woche 1 bis zur Woche, in der windowEnd liegt */
  weeks: PlanWeekVolume[];
  adjustable: AdjustableSession[];
  /** Läufe der letzten REVIEW_RECENT_RUN_DAYS Tage, neueste zuerst */
  recentRuns: (Run & { date: IsoDate })[];
  pains: Pain[];
};

export type ReviewViolationCode =
  | 'NO_FUNCTION_CALL'
  | 'MULTIPLE_CALLS'
  | 'UNKNOWN_SESSION'
  | 'DUPLICATE_SESSION'
  | 'CHANGE_NOT_ALLOWED'
  | 'PAIN_NO_INCREASE'
  | 'LONG_RUN'
  | 'WEEKLY_VOLUME';

/** Ein Regelverstoß; message geht als Feedback an Gemini, daher auf Deutsch und konkret */
export type ReviewViolation = { code: ReviewViolationCode; message: string };
