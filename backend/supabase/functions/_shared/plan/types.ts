import type { ActivityMetricsInput, IsoDate, WeekSummary } from '../metrics/types.ts';

export type Feasibility = 'realistic' | 'ambitious' | 'unrealistic';

/** Körperstellen wie im Enum public.body_location */
export type BodyLocation =
  | 'knee_left'
  | 'knee_right'
  | 'shin'
  | 'achilles'
  | 'calf'
  | 'foot'
  | 'hip'
  | 'back'
  | 'other';

/**
 * Alle Daten, aus denen der Plan entsteht. Die Function lädt sie mit dem
 * User-JWT aus der Datenbank; die Testdatensätze in fixtures/ haben dasselbe Format.
 * Bewusst ohne Namen, E-Mail oder andere persönliche Angaben.
 */
export type PlanInput = {
  /** Heutiges Datum in Europe/Berlin, von außen übergeben */
  today: IsoDate;
  goal: {
    goalId: string;
    distanceM: number;
    targetTimeS: number;
    raceDate: IsoDate;
    /** Gespeicherte Ampel aus dem Onboarding, null falls nicht gesetzt */
    feasibility: Feasibility | null;
  };
  baseline: {
    runsPerWeek: number;
    kmPerWeek: number;
    longestRunKm: number;
    recent5kTimeS: number;
    runningSinceMonths: number;
    /** ISO-Wochentage, 1 = Montag … 7 = Sonntag */
    availableDays: number[];
  };
  /** Beschwerden aus dem Onboarding und aus Check-ins der letzten Tage */
  pains: { location: BodyLocation; level: number; source: 'onboarding' | 'checkin' }[];
  /** Eingetragene Läufe der letzten Wochen */
  activities: ActivityMetricsInput[];
};

/** Eine Planwoche: 7-Tage-Block ab dem Starttag (die letzte kann kürzer sein) */
export type PlanWeek = {
  /** 1, 2, 3 … */
  nr: number;
  from: IsoDate;
  to: IsoDate;
  /** Verfügbare Trainingstage in dieser Woche (ohne Wettkampftag) */
  trainingDays: TrainingDay[];
};

/** Ein Tag im Session-Fenster, an dem trainiert werden darf */
export type TrainingDay = {
  date: IsoDate;
  /** ISO-Wochentag, 1 = Montag … 7 = Sonntag */
  weekday: number;
};

/**
 * Vom Code berechnete Fakten für Prompt und Prüfregeln.
 * Das LLM rechnet nicht selbst, sondern bekommt diese Zahlen.
 */
export type PlanFacts = {
  today: IsoDate;
  /** Erster Tag des Plans (morgen) */
  startDate: IsoDate;
  raceDate: IsoDate;
  /** Letzter Tag mit konkreten Sessions: Start + 27 Tage, höchstens Wettkampftag */
  windowEnd: IsoDate;
  raceInWindow: boolean;
  daysUntilRace: number;
  weeksUntilRace: number;

  goalId: string;
  goalDistanceM: number;
  targetTimeS: number;
  goalPaceSPerKm: number;
  feasibility: Feasibility | null;

  runsPerWeek: number;
  runningSinceMonths: number;
  recent5kTimeS: number;
  pace5kSPerKm: number;
  /** Riegel-Prognose für die Zieldistanz aus der 5-km-Zeit */
  predictedTimeS: number;
  predictedPaceSPerKm: number;
  /** km_per_week der Baseline in Metern, mindestens MIN_BASE_WEEKLY_VOLUME_M */
  baseWeeklyVolumeM: number;
  longestRunM: number;
  recentWeeks: WeekSummary[];

  availableDays: number[];
  /** Verfügbare Trainingstage im Fenster, ohne den Wettkampftag */
  trainingDays: TrainingDay[];
  /** Planwochen im Session-Fenster, fertig mit Datum und Trainingstagen */
  weeks: PlanWeek[];
  /** Höchste Distanz einer einzelnen Session (außer Wettkampf) */
  longRunCapM: number;
  paceFastestSPerKm: number;
  paceSlowestSPerKm: number;
  /** easy/long nicht schneller als dieser Wert */
  easyFastestSPerKm: number;

  pains: { location: BodyLocation; level: number }[];
  maxPainLevel: number;
  /** Bis einschließlich diesem Tag keine tempo/interval, null wenn kein relevanter Schmerz */
  noIntensityUntil: IsoDate | null;
};

export type ViolationCode =
  | 'INVALID_DATE'
  | 'WEEKS_INVALID'
  | 'DATE_OUT_OF_RANGE'
  | 'DUPLICATE_DAY'
  | 'UNAVAILABLE_DAY'
  | 'PHASE_BOUNDS'
  | 'PHASE_GAP'
  | 'PHASE_OVERLAP'
  | 'RACE_MISSING'
  | 'RACE_WRONG'
  | 'WEEKLY_VOLUME'
  | 'LONG_RUN'
  | 'PAIN_INTENSITY'
  | 'PACE_RANGE'
  | 'EASY_TOO_FAST';

/** Ein Regelverstoß; message geht als Feedback an Gemini, daher auf Deutsch und konkret */
export type Violation = { code: ViolationCode; message: string };
