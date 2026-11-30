// Hilfen für die Plan-Tests: Testdatensätze laden und einen regelkonformen Plan bauen
import beginner from '../fixtures/beginner-10k-12-weeks.json' with { type: 'json' };
import halfMarathon from '../fixtures/half-marathon-45-weeks.json' with { type: 'json' };
import kneePain from '../fixtures/knee-pain-6.json' with { type: 'json' };
import raceSoon from '../fixtures/race-in-3-weeks.json' with { type: 'json' };
import unrealistic from '../fixtures/unrealistic-target.json' with { type: 'json' };
import { addDays, buildPlanFacts, daysBetween, planWeekIndex } from '../facts.ts';
import type { GeneratedPlan, GeneratedSession } from '../schema.ts';
import type { PlanFacts, PlanInput } from '../types.ts';

type Fixture = { beschreibung: string; input: PlanInput };

export const FIXTURES = {
  beginner: beginner as Fixture,
  halfMarathon: halfMarathon as Fixture,
  raceSoon: raceSoon as Fixture,
  kneePain: kneePain as Fixture,
  unrealistic: unrealistic as Fixture,
};

export function factsFor(fixture: Fixture): PlanFacts {
  return buildPlanFacts(fixture.input);
}

/** Kopie, damit Tests den Plan verändern können, ohne andere Tests zu beeinflussen */
export function clonePlan(plan: GeneratedPlan): GeneratedPlan {
  return structuredClone(plan);
}

/**
 * Regelkonformer Plan für beliebige Fakten:
 * - zwei Phasen (bzw. eine bei sehr kurzer Vorbereitung)
 * - an jedem Trainingstag eine easy-Session; jede Woche zusammen höchstens der Basis-Umfang
 * - race-Session am Wettkampftag, falls er im Fenster liegt
 */
export function makeValidPlan(facts: PlanFacts): GeneratedPlan {
  const totalDays = daysBetween(facts.startDate, facts.raceDate) + 1;
  const phasen = totalDays >= 2
    ? [
      { name: 'Grundlage', fokus: 'Ruhige Kilometer', start: facts.startDate, ende: addDays(facts.startDate, Math.floor(totalDays / 2) - 1) },
      { name: 'Wettkampf', fokus: 'Frisch an den Start', start: addDays(facts.startDate, Math.floor(totalDays / 2)), ende: facts.raceDate },
    ]
    : [{ name: 'Wettkampf', fokus: 'Frisch an den Start', start: facts.startDate, ende: facts.raceDate }];

  const daysPerWeek = new Map<number, number>();
  for (const day of facts.trainingDays) {
    const week = planWeekIndex(facts.startDate, day.date);
    daysPerWeek.set(week, (daysPerWeek.get(week) ?? 0) + 1);
  }

  const sessions: GeneratedSession[] = facts.trainingDays.map((day) => {
    const count = daysPerWeek.get(planWeekIndex(facts.startDate, day.date)) ?? 1;
    const distanzM = Math.floor(Math.min(facts.baseWeeklyVolumeM / count, facts.longRunCapM) / 100) * 100;
    return {
      datum: day.date,
      typ: 'easy',
      distanzM,
      paceMin: facts.easyFastestSPerKm,
      paceMax: facts.easyFastestSPerKm + 30,
      text: 'Locker laufen',
    };
  });

  if (facts.raceInWindow) {
    sessions.push({
      datum: facts.raceDate,
      typ: 'race',
      distanzM: facts.goalDistanceM,
      paceMin: facts.goalPaceSPerKm,
      paceMax: facts.goalPaceSPerKm,
      text: 'Wettkampf',
    });
  }

  return { begruendung: 'Ein ruhiger Einstieg. Viel Erfolg!', phasen, sessions };
}

/** Eine Session mit Standardwerten; nur die angegebenen Felder weichen ab */
export function session(facts: PlanFacts, overrides: Partial<GeneratedSession>): GeneratedSession {
  return {
    datum: facts.trainingDays[0].date,
    typ: 'easy',
    distanzM: 3000,
    paceMin: facts.easyFastestSPerKm,
    paceMax: facts.easyFastestSPerKm + 30,
    text: 'Test',
    ...overrides,
  };
}
