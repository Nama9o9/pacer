import type { Tables } from '@/types/database.types';
import { formatKm } from '@/utils/activities';
import { daysUntil, isoWeekday, parseIsoDate } from '@/utils/today';
import { formatPace, toIsoDate } from '@/utils/validation';

/**
 * Reine Funktionen für den Trainingsplan: Datenbankzeilen → Anzeige.
 * Keine Bewertung, nur Umformen und Formatieren.
 */

export type PlanRow = Pick<Tables<'training_plans'>, 'training_plan_id' | 'status' | 'rationale' | 'created_at'>;
export type PlanPhaseRow = Pick<Tables<'plan_phases'>, 'plan_phase_id' | 'position' | 'name' | 'focus' | 'start_date' | 'end_date'>;
export type PlanSessionRow = Pick<
  Tables<'plan_sessions'>,
  | 'plan_session_id'
  | 'session_date'
  | 'session_type'
  | 'target_distance_m'
  | 'target_duration_s'
  | 'target_pace_min_s_per_km'
  | 'target_pace_max_s_per_km'
  | 'description'
  | 'status'
>;
export type SessionType = Tables<'plan_sessions'>['session_type'];

/** Eine Planwoche (7-Tage-Block ab Planstart) mit ihren Sessions */
export type PlanWeekView = {
  nr: number;
  from: string;
  to: string;
  sessions: PlanSessionRow[];
};

export type PlanView = {
  planId: string;
  status: PlanRow['status'];
  rationale: string | null;
  /** Erster Tag des Plans (Beginn der ersten Phase, sonst erste Session), null ohne beides */
  startDate: string | null;
  phases: PlanPhaseRow[];
  weeks: PlanWeekView[];
};

export const SESSION_TYPE_LABELS: Record<SessionType, string> = {
  easy: 'Lockerer Lauf',
  long: 'Langer Lauf',
  tempo: 'Tempolauf',
  interval: 'Intervalle',
  rest: 'Ruhetag',
  race: 'Wettkampf',
};

const WEEKDAY_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Datum „JJJJ-MM-TT“ als „Di, 24.11.“ */
export function formatShortDate(isoDate: string): string {
  const date = parseIsoDate(isoDate);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${WEEKDAY_SHORT[isoWeekday(date) - 1]}, ${pad(date.getDate())}.${pad(date.getMonth() + 1)}.`;
}

/** Pace-Bereich, z. B. „7:00–7:30 /km“; bei gleichen Werten nur eine Pace */
export function formatPaceRange(minSPerKm: number, maxSPerKm: number): string {
  return minSPerKm === maxSPerKm
    ? `${formatPace(minSPerKm)} /km`
    : `${formatPace(minSPerKm)}–${formatPace(maxSPerKm)} /km`;
}

/** Ziel einer Session als Text, z. B. „4 km · 7:00–7:30 /km“; Teile ohne Wert fallen weg */
export function formatSessionTarget(
  session: Pick<PlanSessionRow, 'target_distance_m' | 'target_pace_min_s_per_km' | 'target_pace_max_s_per_km'>,
): string {
  const parts: string[] = [];
  if (session.target_distance_m) parts.push(`${formatKm(session.target_distance_m)} km`);
  if (session.target_pace_min_s_per_km && session.target_pace_max_s_per_km) {
    parts.push(formatPaceRange(session.target_pace_min_s_per_km, session.target_pace_max_s_per_km));
  }
  return parts.join(' · ');
}

/** Tage von a bis b (beide „JJJJ-MM-TT“) */
function daysBetween(a: string, b: string): number {
  return daysUntil(parseIsoDate(b), parseIsoDate(a));
}

/** Datum plus n Tage als „JJJJ-MM-TT“ */
function addDays(isoDate: string, days: number): string {
  const date = parseIsoDate(isoDate);
  const shifted = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
}

/**
 * Sessions nach Planwochen gruppieren (7-Tage-Blöcke ab startDate), wie im Backend.
 * Wochen ohne Sessions werden ausgelassen. Erwartet nach Datum sortierte Sessions.
 */
export function groupSessionsByWeek(sessions: readonly PlanSessionRow[], startDate: string): PlanWeekView[] {
  const weeks = new Map<number, PlanWeekView>();
  for (const session of sessions) {
    const index = Math.floor(daysBetween(startDate, session.session_date) / 7);
    const from = addDays(startDate, index * 7);
    const week = weeks.get(index) ?? { nr: index + 1, from, to: addDays(from, 6), sessions: [] };
    week.sessions.push(session);
    weeks.set(index, week);
  }
  return [...weeks.values()].sort((a, b) => a.nr - b.nr);
}

/** Plan, Phasen und Sessions zu einer Ansicht zusammenführen (sortiert) */
export function toPlanView(plan: PlanRow, phases: readonly PlanPhaseRow[], sessions: readonly PlanSessionRow[]): PlanView {
  const sortedPhases = [...phases].sort((a, b) => a.position - b.position);
  const sortedSessions = [...sessions].sort((a, b) => a.session_date.localeCompare(b.session_date));
  const startDate = sortedPhases[0]?.start_date ?? sortedSessions[0]?.session_date;
  return {
    planId: plan.training_plan_id,
    status: plan.status,
    rationale: plan.rationale,
    startDate: startDate ?? null,
    phases: sortedPhases,
    weeks: startDate ? groupSessionsByWeek(sortedSessions, startDate) : [],
  };
}

/** Die Session an einem Tag („JJJJ-MM-TT“), sonst null */
export function sessionOnDate(sessions: readonly PlanSessionRow[], isoDate: string): PlanSessionRow | null {
  return sessions.find((session) => session.session_date === isoDate) ?? null;
}

/** Die Phase, in der ein Tag liegt, sonst null */
export function phaseOnDate(phases: readonly PlanPhaseRow[], isoDate: string): PlanPhaseRow | null {
  return phases.find((phase) => phase.start_date <= isoDate && isoDate <= phase.end_date) ?? null;
}

// ---------------------------------------------------------------------
// Soll und Ist
// ---------------------------------------------------------------------

export type PlanRun = Pick<Tables<'activities'>, 'started_at' | 'distance_m' | 'duration_s'>;

/** Summe aller Läufe eines Tages */
export type DayActual = { distanceM: number; durationS: number; runCount: number };

/**
 * Ein Eintrag in einer Planwoche:
 * - session: geplante Einheit; actual = Läufe des Tages (nur bis heute, sonst null)
 * - extra: Lauf an einem Tag ohne geplante Einheit (oder an einem Ruhetag)
 * Nur Fakten, keine Bewertung der Abweichung.
 */
export type PlanDayItem =
  | { kind: 'session'; date: string; session: PlanSessionRow; actual: DayActual | null }
  | { kind: 'extra'; date: string; actual: DayActual };

export type PlanWeekWithActuals = Omit<PlanWeekView, 'sessions'> & { items: PlanDayItem[] };

/** Läufe nach lokalem Kalendertag („JJJJ-MM-TT“) zusammengefasst */
function actualsByDate(runs: readonly PlanRun[]): Map<string, DayActual> {
  const byDate = new Map<string, DayActual>();
  for (const run of runs) {
    const date = toIsoDate(new Date(run.started_at));
    const current = byDate.get(date) ?? { distanceM: 0, durationS: 0, runCount: 0 };
    byDate.set(date, {
      distanceM: current.distanceM + run.distance_m,
      durationS: current.durationS + run.duration_s,
      runCount: current.runCount + 1,
    });
  }
  return byDate;
}

/**
 * Planwochen mit Soll und Ist. Läufe zählen ab dem Planstart bis heute.
 * Läufe an Tagen ohne Einheit werden Extra-Läufe in der passenden Planwoche;
 * gibt es die Woche noch nicht (keine Einheiten darin), wird sie angelegt.
 * Verändert die Eingaben nicht.
 */
export function weeksWithActuals(
  weeks: readonly PlanWeekView[],
  startDate: string | null,
  runs: readonly PlanRun[],
  today: string,
): PlanWeekWithActuals[] {
  if (!startDate) return [];
  const byDate = actualsByDate(runs);
  const actualOn = (date: string) => (date >= startDate && date <= today ? byDate.get(date) ?? null : null);

  const result = new Map<number, PlanWeekWithActuals>();
  const coveredDates = new Set<string>();
  for (const week of weeks) {
    const items: PlanDayItem[] = week.sessions.map((session) => {
      const isRest = session.session_type === 'rest';
      if (!isRest) coveredDates.add(session.session_date);
      return { kind: 'session', date: session.session_date, session, actual: isRest ? null : actualOn(session.session_date) };
    });
    result.set(week.nr, { nr: week.nr, from: week.from, to: week.to, items });
  }

  for (const date of byDate.keys()) {
    const actual = actualOn(date);
    if (!actual || coveredDates.has(date)) continue;
    const index = Math.floor(daysBetween(startDate, date) / 7);
    const from = addDays(startDate, index * 7);
    const week = result.get(index + 1) ?? { nr: index + 1, from, to: addDays(from, 6), items: [] };
    week.items.push({ kind: 'extra', date, actual });
    result.set(index + 1, week);
  }

  // Nach Datum; am selben Tag steht die Einheit vor dem Extra-Lauf
  const order = (item: PlanDayItem) => `${item.date}-${item.kind === 'session' ? 0 : 1}`;
  return [...result.values()]
    .map((week) => ({ ...week, items: [...week.items].sort((a, b) => order(a).localeCompare(order(b))) }))
    .sort((a, b) => a.nr - b.nr);
}

// ---------------------------------------------------------------------
// Fehler der Edge Functions
// ---------------------------------------------------------------------

export const FUNCTION_ERROR_FALLBACK = 'Das hat gerade nicht geklappt. Bitte versuch es noch einmal.';
export const FUNCTION_NETWORK_ERROR = 'Keine Verbindung zum Server. Prüfe deine Internetverbindung.';

/**
 * Meldung aus dem einheitlichen Fehlerformat der Edge Functions
 * ({ error: { code, message } }). Die Function liefert die deutsche Meldung schon mit;
 * fehlt sie, gibt es einen allgemeinen Text.
 */
export function functionErrorMessage(body: unknown): { code: string | null; message: string } {
  const error = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof error?.code === 'string' ? error.code : null;
  const message = typeof error?.message === 'string' && error.message.trim() !== '' ? error.message : FUNCTION_ERROR_FALLBACK;
  return { code, message };
}
