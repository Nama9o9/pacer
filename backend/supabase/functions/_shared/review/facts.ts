/**
 * Berechnet alle Fakten für die Ist-Soll-Bewertung (deterministisch, ohne KI).
 *
 * Grundsatz „Code rechnet, KI interpretiert“: Hier entstehen Soll und Ist
 * je Planwoche, die anpassbaren Einheiten und die erlaubten Änderungen.
 * Es gibt keine Bewertung („zu viel/zu wenig“); die übernimmt das LLM.
 * Die Grenzen dienen nur dazu, unerlaubte Vorschläge auszuschließen.
 */
import { DEFAULT_TIME_ZONE, localDateOf } from '../metrics/dates.ts';
import type { IsoDate } from '../metrics/types.ts';
import { addDays, daysBetween, planWeekIndex } from '../plan/facts.ts';
import {
  EASY_MIN_OFFSET_S,
  MAX_LONG_RUN_INCREASE,
  MIN_BASE_WEEKLY_VOLUME_M,
  MIN_LONGEST_RUN_M,
  PACE_RANGE_MAX_WIDTH_S,
  PACE_SLOWEST_OFFSET_S,
  PAIN_THRESHOLD,
} from '../plan/limits.ts';
import { REVIEW_RECENT_RUN_DAYS, REVIEW_WINDOW_DAYS } from './limits.ts';
import { allowedChanges, plannedVolumeM, type RuleFacts } from './rules.ts';
import type { AdjustableSession, PlanSession, PlanWeekVolume, ReviewFacts, ReviewInput, Run } from './types.ts';

const dateOf = (run: Run): IsoDate => localDateOf(run.startedAt, DEFAULT_TIME_ZONE);

/** Summe der gelaufenen Distanzen zwischen from und to (einschließlich) */
function actualVolumeM(runs: readonly Run[], from: IsoDate, to: IsoDate): number {
  return runs.filter((run) => from <= dateOf(run) && dateOf(run) <= to).reduce((sum, run) => sum + run.distanceM, 0);
}

/**
 * Planwochen (7-Tage-Blöcke ab Planstart) von Woche 1 bis zur Woche, in der
 * lastDate liegt, jeweils mit Soll und Ist. Das Ist zählt alle Läufe bis
 * heute, auch ungeplante.
 */
export function planWeekVolumes(
  planStart: IsoDate,
  lastDate: IsoDate,
  today: IsoDate,
  sessions: readonly PlanSession[],
  runs: readonly Run[],
): PlanWeekVolume[] {
  const lastIndex = Math.max(0, planWeekIndex(planStart, lastDate));
  return Array.from({ length: lastIndex + 1 }, (_, index) => {
    const from = addDays(planStart, index * 7);
    const to = addDays(from, 6);
    const actualTo = to < today ? to : today;
    return {
      nr: index + 1,
      from,
      to,
      plannedM: plannedVolumeM(sessions, from, to),
      actualM: actualTo >= from ? actualVolumeM(runs, from, actualTo) : 0,
      isComplete: to < today,
    };
  });
}

/** Fakten für Prompt und Prüfregeln; verändert die Eingabe nicht */
export function buildReviewFacts(input: ReviewInput): ReviewFacts {
  const { today, goal, baseline, plan } = input;
  const windowStart = addDays(today, 1);
  const windowEnd = addDays(today, REVIEW_WINDOW_DAYS);
  const sessions = [...plan.sessions].sort((a, b) => a.date.localeCompare(b.date));

  const pace5kSPerKm = Math.round(baseline.recent5kTimeS / 5);
  const easyMin = pace5kSPerKm + EASY_MIN_OFFSET_S;
  const maxPainLevel = input.pains.reduce((max, pain) => Math.max(max, pain.level), 0);

  const ruleFacts: RuleFacts = {
    weeks: planWeekVolumes(plan.startDate, windowEnd, today, sessions, input.runs),
    baseWeeklyVolumeM: Math.max(Math.round(baseline.kmPerWeek * 1000), MIN_BASE_WEEKLY_VOLUME_M),
    longRunCapM: Math.floor(Math.max(baseline.longestRunKm * 1000, MIN_LONGEST_RUN_M) * (1 + MAX_LONG_RUN_INCREASE)),
    painLimitReached: maxPainLevel >= PAIN_THRESHOLD,
    easyPace: { min: easyMin, max: Math.min(easyMin + PACE_RANGE_MAX_WIDTH_S, pace5kSPerKm + PACE_SLOWEST_OFFSET_S) },
  };

  const adjustable: AdjustableSession[] = sessions
    .filter((session) =>
      session.date >= windowStart && session.date <= windowEnd && session.status === 'planned' &&
      session.type !== 'race' && session.type !== 'rest'
    )
    .map((session, index) => ({
      ref: `E${index + 1}`,
      session,
      allowedChanges: allowedChanges(session, sessions, ruleFacts),
    }));

  const triggerDate = dateOf(input.trigger);
  const recentRuns = input.runs
    .map((run) => ({ ...run, date: dateOf(run) }))
    .filter((run) => daysBetween(run.date, today) >= 0 && daysBetween(run.date, today) < REVIEW_RECENT_RUN_DAYS)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  return {
    ...ruleFacts,
    today,
    windowStart,
    windowEnd,
    trainingPlanId: plan.trainingPlanId,
    planStart: plan.startDate,
    goal,
    daysUntilRace: daysBetween(today, goal.raceDate),
    pace5kSPerKm,
    maxPainLevel,
    trigger: {
      ...input.trigger,
      date: triggerDate,
      plannedSession: sessions.find((session) => session.date === triggerDate && session.type !== 'rest') ?? null,
    },
    sessions,
    adjustable,
    recentRuns,
    pains: input.pains,
  };
}
