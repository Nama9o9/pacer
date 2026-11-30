/**
 * Harte Prüfregeln für KI-generierte Pläne, unabhängig von der KI.
 * Sicherheitsnetz im Sinne von „Code prüft den Vorschlag“: Sie bewerten
 * nicht, ob ein Plan gut ist, sondern nur, ob er Grenzen verletzt.
 *
 * Die Regeln laufen auf dem berechneten Plan (ComputedPlan, mit Metern
 * aus distances.ts). Jede Regel ist eine reine Funktion (plan, facts) → Verstöße. Die
 * Meldungen gehen beim Retry als Feedback an Gemini, deshalb sind sie
 * konkret und auf Deutsch. Grenzwerte stehen in limits.ts.
 */
import { MetricsInputError } from '../metrics/errors.ts';
import { toDayNumber } from '../metrics/dates.ts';
import type { IsoDate } from '../metrics/types.ts';
import { nextReference } from './distances.ts';
import { addDays, daysBetween, isoWeekdayOf, planWeekIndex } from './facts.ts';
import { MAX_WEEKLY_INCREASE, PACE_RANGE_MAX_WIDTH_S } from './limits.ts';
import type { ComputedPlan, ComputedSession } from './schema.ts';
import type { PlanFacts, Violation } from './types.ts';

const WEEKDAY_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Tagesnummer oder null, wenn das Datum ungültig ist (z. B. 2026-02-30) */
function dayOrNull(date: IsoDate): number | null {
  try {
    return toDayNumber(date, 'Datum');
  } catch (error) {
    if (error instanceof MetricsInputError) return null;
    throw error;
  }
}

/** Sessions ohne Wettkampf, nur mit gültigem Datum */
function trainingSessions(plan: ComputedPlan): ComputedSession[] {
  return plan.sessions.filter((session) => session.typ !== 'race' && dayOrNull(session.datum) !== null);
}

// ---------------------------------------------------------------------
// Datum
// ---------------------------------------------------------------------

/** Gültige Daten im Fenster Start bis Fensterende, höchstens eine Session pro Tag */
export function checkSessionDates(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  const violations: Violation[] = [];
  const seen = new Set<string>();

  for (const session of plan.sessions) {
    if (dayOrNull(session.datum) === null) {
      violations.push({ code: 'INVALID_DATE', message: `${session.datum} ist kein gültiges Datum.` });
      continue;
    }
    if (daysBetween(facts.startDate, session.datum) < 0 || daysBetween(session.datum, facts.windowEnd) < 0) {
      violations.push({
        code: 'DATE_OUT_OF_RANGE',
        message: `Session am ${session.datum} liegt außerhalb von ${facts.startDate} bis ${facts.windowEnd}.`,
      });
    }
    if (seen.has(session.datum)) {
      violations.push({ code: 'DUPLICATE_DAY', message: `Am ${session.datum} gibt es mehr als eine Session.` });
    }
    seen.add(session.datum);
  }
  return violations;
}

/** Trainings-Sessions nur an verfügbaren Wochentagen (der Wettkampf ist ausgenommen) */
export function checkAvailableDays(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  const allowed = facts.availableDays.map((day) => WEEKDAY_NAMES[day - 1]).join(', ');
  return trainingSessions(plan)
    .filter((session) => !facts.availableDays.includes(isoWeekdayOf(toDayNumber(session.datum, 'Datum'))))
    .map((session) => ({
      code: 'UNAVAILABLE_DAY' as const,
      message: `${session.datum} ist kein verfügbarer Trainingstag (erlaubt: ${allowed}).`,
    }));
}

// ---------------------------------------------------------------------
// Phasen
// ---------------------------------------------------------------------

/** Phasen lückenlos und ohne Überschneidung vom Starttag bis zum Wettkampftag */
export function checkPhases(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  const violations: Violation[] = [];
  const phases = plan.phasen;

  for (const phase of phases) {
    if (dayOrNull(phase.start) === null || dayOrNull(phase.ende) === null) {
      violations.push({ code: 'INVALID_DATE', message: `Phase „${phase.name}“ hat ein ungültiges Datum.` });
      return violations;
    }
    if (daysBetween(phase.start, phase.ende) < 0) {
      violations.push({ code: 'PHASE_BOUNDS', message: `Phase „${phase.name}“ endet vor ihrem Start.` });
    }
  }

  if (phases[0].start !== facts.startDate) {
    violations.push({
      code: 'PHASE_BOUNDS',
      message: `Die erste Phase muss am Starttag ${facts.startDate} beginnen, nicht am ${phases[0].start}.`,
    });
  }
  const last = phases[phases.length - 1];
  if (last.ende !== facts.raceDate) {
    violations.push({
      code: 'PHASE_BOUNDS',
      message: `Die letzte Phase muss am Wettkampftag ${facts.raceDate} enden, nicht am ${last.ende}.`,
    });
  }

  for (let index = 1; index < phases.length; index++) {
    const previous = phases[index - 1];
    const current = phases[index];
    const expectedStart = addDays(previous.ende, 1);
    const offset = daysBetween(expectedStart, current.start);
    if (offset > 0) {
      violations.push({
        code: 'PHASE_GAP',
        message: `Lücke zwischen „${previous.name}“ (bis ${previous.ende}) und „${current.name}“ (ab ${current.start}).`,
      });
    } else if (offset < 0) {
      violations.push({
        code: 'PHASE_OVERLAP',
        message: `„${current.name}“ beginnt am ${current.start}, bevor „${previous.name}“ am ${previous.ende} endet.`,
      });
    }
  }
  return violations;
}

// ---------------------------------------------------------------------
// Wettkampf
// ---------------------------------------------------------------------

/** Im Fenster: genau eine race-Session am Wettkampftag mit der Zieldistanz; sonst keine */
export function checkRace(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  const races = plan.sessions.filter((session) => session.typ === 'race');

  if (!facts.raceInWindow) {
    return races.map((race) => ({
      code: 'RACE_WRONG' as const,
      message: `Session am ${race.datum} hat den Typ „race“, der Wettkampf am ${facts.raceDate} liegt aber außerhalb des Fensters.`,
    }));
  }

  if (races.length === 0) {
    return [{
      code: 'RACE_MISSING',
      message: `Am Wettkampftag ${facts.raceDate} fehlt die Session vom Typ „race“ über ${facts.goalDistanceM} m.`,
    }];
  }

  const violations: Violation[] = [];
  if (races.length > 1) {
    violations.push({ code: 'RACE_WRONG', message: 'Es darf nur eine Session vom Typ „race“ geben.' });
  }
  for (const race of races) {
    if (race.datum !== facts.raceDate) {
      violations.push({
        code: 'RACE_WRONG',
        message: `Die race-Session muss am ${facts.raceDate} liegen, nicht am ${race.datum}.`,
      });
    }
    if (race.distanzM !== facts.goalDistanceM) {
      violations.push({
        code: 'RACE_WRONG',
        message: `Die race-Session muss ${facts.goalDistanceM} m lang sein, nicht ${race.distanzM} m.`,
      });
    }
  }
  return violations;
}

// ---------------------------------------------------------------------
// Umfang
// ---------------------------------------------------------------------

/** Summe der Distanzen je Planwoche (ohne Wettkampf und Sessions außerhalb des Fensters) */
export function weeklyTotals(plan: ComputedPlan, facts: PlanFacts): number[] {
  const totals = facts.weeks.map(() => 0);
  for (const session of trainingSessions(plan)) {
    const week = planWeekIndex(facts.startDate, session.datum);
    if (week >= 0 && week < totals.length) totals[week] += session.distanzM;
  }
  return totals;
}

/**
 * Woche 1 höchstens Baseline × 1,1; jede weitere Woche höchstens
 * 1,1 × Vorwoche (nach einer leeren Woche gilt der letzte Bezugswert).
 * Durch die Berechnung in distances.ts ist die Regel normalerweise
 * automatisch erfüllt; sie bleibt als unabhängiges Sicherheitsnetz.
 */
export function checkWeeklyVolume(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  const totals = weeklyTotals(plan, facts);
  const violations: Violation[] = [];
  let reference = facts.baseWeeklyVolumeM;

  totals.forEach((total, week) => {
    const limit = Math.floor(reference * (1 + MAX_WEEKLY_INCREASE));
    if (total > limit) {
      const from = addDays(facts.startDate, week * 7);
      const to = addDays(from, 6);
      violations.push({
        code: 'WEEKLY_VOLUME',
        message: `Woche ${week + 1} (${from} bis ${to}) hat ${total} m, erlaubt sind höchstens ${limit} m.`,
      });
    }
    reference = nextReference(reference, total);
  });
  return violations;
}

/** Keine einzelne Session (außer Wettkampf) länger als die Long-Run-Grenze */
export function checkLongRun(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  return trainingSessions(plan)
    .filter((session) => session.distanzM > facts.longRunCapM)
    .map((session) => ({
      code: 'LONG_RUN' as const,
      message: `Session am ${session.datum} hätte ${session.distanzM} m, höchstens ${facts.longRunCapM} m sind erlaubt. ` +
        'Wähle für diese Session eine kleinere Rolle oder für die Woche eine geringere Entwicklung.',
    }));
}

// ---------------------------------------------------------------------
// Beschwerden
// ---------------------------------------------------------------------

/** Bei Schmerz ab Grenzwert: keine tempo- oder interval-Sessions bis noIntensityUntil */
export function checkPainIntensity(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  const until = facts.noIntensityUntil;
  if (!until) return [];
  return trainingSessions(plan)
    .filter((session) => (session.typ === 'tempo' || session.typ === 'interval') && daysBetween(session.datum, until) >= 0)
    .map((session) => ({
      code: 'PAIN_INTENSITY' as const,
      message: `Wegen Beschwerden bis ${until} keine Session vom Typ „${session.typ}“ (am ${session.datum}).`,
    }));
}

// ---------------------------------------------------------------------
// Pace
// ---------------------------------------------------------------------

/**
 * Pace-Bereich plausibel: min ≤ max für alle Sessions; für Trainings-Sessions
 * zusätzlich höchstens 60 s/km breit und innerhalb der Grenzen aus der 5-km-Pace.
 * Der Wettkampf ist von den Grenzen ausgenommen, weil die Zielpace bei
 * ambitionierten Zielen schneller sein darf.
 */
export function checkPaceRanges(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  const violations: Violation[] = [];
  for (const session of plan.sessions) {
    const label = `Session am ${session.datum}`;
    if (session.paceMin > session.paceMax) {
      violations.push({ code: 'PACE_RANGE', message: `${label}: paceMin (${session.paceMin}) ist größer als paceMax (${session.paceMax}).` });
      continue;
    }
    if (session.typ === 'race') continue;

    if (session.paceMax - session.paceMin > PACE_RANGE_MAX_WIDTH_S) {
      violations.push({ code: 'PACE_RANGE', message: `${label}: Pace-Bereich ist breiter als ${PACE_RANGE_MAX_WIDTH_S} s/km.` });
    }
    if (session.paceMin < facts.paceFastestSPerKm) {
      violations.push({
        code: 'PACE_RANGE',
        message: `${label}: paceMin ${session.paceMin} s/km ist schneller als erlaubt (${facts.paceFastestSPerKm} s/km).`,
      });
    }
    if (session.paceMax > facts.paceSlowestSPerKm) {
      violations.push({
        code: 'PACE_RANGE',
        message: `${label}: paceMax ${session.paceMax} s/km ist langsamer als erlaubt (${facts.paceSlowestSPerKm} s/km).`,
      });
    }
  }
  return violations;
}

/** easy- und long-Sessions nicht schneller als 5-km-Pace + 30 s/km */
export function checkEasyPace(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  return plan.sessions
    .filter((session) => (session.typ === 'easy' || session.typ === 'long') && session.paceMin < facts.easyFastestSPerKm)
    .map((session) => ({
      code: 'EASY_TOO_FAST' as const,
      message: `Session am ${session.datum} (${session.typ}): paceMin ${session.paceMin} s/km ist zu schnell, mindestens ${facts.easyFastestSPerKm} s/km.`,
    }));
}

// ---------------------------------------------------------------------
// Alle Regeln
// ---------------------------------------------------------------------

export const PLAN_RULES = [
  checkSessionDates,
  checkAvailableDays,
  checkPhases,
  checkRace,
  checkWeeklyVolume,
  checkLongRun,
  checkPainIntensity,
  checkPaceRanges,
  checkEasyPace,
] as const;

/** Wendet alle Regeln an; leere Liste = Plan ist gültig */
export function validatePlan(plan: ComputedPlan, facts: PlanFacts): Violation[] {
  return PLAN_RULES.flatMap((rule) => rule(plan, facts));
}
