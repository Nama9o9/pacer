/**
 * Berechnet alle Fakten für die Plangenerierung (deterministisch, ohne KI).
 * Das LLM bekommt diese Zahlen fertig und rechnet nicht selbst; die
 * Prüfregeln nutzen dieselben Werte.
 */
import { HttpError } from '../http/errors.ts';
import { summarizeRecentWeeks } from '../metrics/actual.ts';
import { fromDayNumber, mondayOf, toDayNumber } from '../metrics/dates.ts';
import { predictRaceTime, weeksUntil } from '../metrics/target.ts';
import type { IsoDate } from '../metrics/types.ts';
import {
  EASY_MIN_OFFSET_S,
  MAX_LONG_RUN_INCREASE,
  MIN_BASE_WEEKLY_VOLUME_M,
  MIN_LONGEST_RUN_M,
  PACE_FASTEST_OFFSET_S,
  PACE_SLOWEST_OFFSET_S,
  PAIN_NO_INTENSITY_DAYS,
  PAIN_THRESHOLD,
  SESSION_WINDOW_DAYS,
  START_OFFSET_DAYS,
} from './limits.ts';
import type { PlanFacts, PlanInput, PlanWeek, TrainingDay } from './types.ts';

/** Wochen, für die der Ist-Umfang aus den eingetragenen Läufen mitgegeben wird */
const RECENT_WEEKS = 4;

/** ISO-Wochentag (1 = Montag … 7 = Sonntag) einer Tagesnummer */
export function isoWeekdayOf(dayNumber: number): number {
  return dayNumber - mondayOf(dayNumber) + 1;
}

/** Datum plus n Tage */
export function addDays(date: IsoDate, days: number): IsoDate {
  return fromDayNumber(toDayNumber(date, 'Datum') + days);
}

/** Tage von a bis b (positiv, wenn b später liegt) */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return toDayNumber(b, 'Datum') - toDayNumber(a, 'Datum');
}

/** Index der Planwoche (7-Tage-Blöcke ab Start, beginnend bei 0) */
export function planWeekIndex(startDate: IsoDate, date: IsoDate): number {
  return Math.floor(daysBetween(startDate, date) / 7);
}

/**
 * Verfügbare Trainingstage zwischen start und end (einschließlich),
 * ohne ausgeschlossenen Tag (den Wettkampftag).
 */
export function trainingDaysBetween(
  start: IsoDate,
  end: IsoDate,
  availableDays: readonly number[],
  excluded: IsoDate | null,
): TrainingDay[] {
  const startDay = toDayNumber(start, 'Start');
  const endDay = toDayNumber(end, 'Ende');
  const days: TrainingDay[] = [];
  for (let day = startDay; day <= endDay; day++) {
    const date = fromDayNumber(day);
    const weekday = isoWeekdayOf(day);
    if (availableDays.includes(weekday) && date !== excluded) {
      days.push({ date, weekday });
    }
  }
  return days;
}

/**
 * Planwochen (7-Tage-Blöcke ab Start bis Fensterende) mit ihren Trainingstagen.
 * Die KI bekommt sie fertig, damit sie keine Wochengrenzen selbst bilden muss.
 */
export function planWeeks(startDate: IsoDate, windowEnd: IsoDate, trainingDays: readonly TrainingDay[]): PlanWeek[] {
  const count = Math.ceil((daysBetween(startDate, windowEnd) + 1) / 7);
  return Array.from({ length: count }, (_, index) => {
    const from = addDays(startDate, index * 7);
    const lastDay = addDays(from, 6);
    const to = daysBetween(lastDay, windowEnd) < 0 ? windowEnd : lastDay;
    return {
      nr: index + 1,
      from,
      to,
      trainingDays: trainingDays.filter((day) => planWeekIndex(startDate, day.date) === index),
    };
  });
}

/**
 * Fakten für Prompt und Prüfregeln.
 * Wirft RACE_TOO_SOON, wenn der Wettkampf vor dem Starttag (morgen) liegt.
 */
export function buildPlanFacts(input: PlanInput): PlanFacts {
  const { today, goal, baseline } = input;
  const startDate = addDays(today, START_OFFSET_DAYS);
  const raceDate = goal.raceDate;

  if (daysBetween(startDate, raceDate) < 0) {
    throw new HttpError('RACE_TOO_SOON', `Wettkampf ${raceDate} liegt vor dem Starttag ${startDate}.`);
  }

  const lastWindowDay = addDays(startDate, SESSION_WINDOW_DAYS - 1);
  const raceInWindow = daysBetween(raceDate, lastWindowDay) >= 0;
  const windowEnd = raceInWindow ? raceDate : lastWindowDay;
  const trainingDays = trainingDaysBetween(startDate, windowEnd, baseline.availableDays, raceInWindow ? raceDate : null);

  const pace5kSPerKm = Math.round(baseline.recent5kTimeS / 5);
  const predictedTimeS = Math.round(predictRaceTime(5000, baseline.recent5kTimeS, goal.distanceM));
  const baseWeeklyVolumeM = Math.max(Math.round(baseline.kmPerWeek * 1000), MIN_BASE_WEEKLY_VOLUME_M);
  const longestRunM = Math.round(baseline.longestRunKm * 1000);

  const pains = input.pains.map(({ location, level }) => ({ location, level }));
  const maxPainLevel = pains.reduce((max, pain) => Math.max(max, pain.level), 0);

  return {
    today,
    startDate,
    raceDate,
    windowEnd,
    raceInWindow,
    daysUntilRace: daysBetween(today, raceDate),
    weeksUntilRace: weeksUntil(raceDate, today),

    goalId: goal.goalId,
    goalDistanceM: goal.distanceM,
    targetTimeS: goal.targetTimeS,
    goalPaceSPerKm: Math.round((goal.targetTimeS / goal.distanceM) * 1000),
    feasibility: goal.feasibility,

    runsPerWeek: baseline.runsPerWeek,
    runningSinceMonths: baseline.runningSinceMonths,
    recent5kTimeS: baseline.recent5kTimeS,
    pace5kSPerKm,
    predictedTimeS,
    predictedPaceSPerKm: Math.round((predictedTimeS / goal.distanceM) * 1000),
    baseWeeklyVolumeM,
    longestRunM,
    recentWeeks: summarizeRecentWeeks(input.activities, today, RECENT_WEEKS),

    availableDays: [...baseline.availableDays].sort((a, b) => a - b),
    trainingDays,
    weeks: planWeeks(startDate, windowEnd, trainingDays),
    longRunCapM: Math.floor(Math.max(longestRunM, MIN_LONGEST_RUN_M) * (1 + MAX_LONG_RUN_INCREASE)),
    paceFastestSPerKm: pace5kSPerKm + PACE_FASTEST_OFFSET_S,
    paceSlowestSPerKm: pace5kSPerKm + PACE_SLOWEST_OFFSET_S,
    easyFastestSPerKm: pace5kSPerKm + EASY_MIN_OFFSET_S,

    pains,
    maxPainLevel,
    noIntensityUntil: maxPainLevel >= PAIN_THRESHOLD ? addDays(startDate, PAIN_NO_INTENSITY_DAYS - 1) : null,
  };
}
