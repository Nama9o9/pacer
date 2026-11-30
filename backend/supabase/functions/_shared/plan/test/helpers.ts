// Hilfen für die Plan-Tests: Testdatensätze laden und einen regelkonformen Plan bauen
import beginner from '../fixtures/beginner-10k-12-weeks.json' with { type: 'json' };
import halfMarathon from '../fixtures/half-marathon-45-weeks.json' with { type: 'json' };
import kneePain from '../fixtures/knee-pain-6.json' with { type: 'json' };
import raceSoon from '../fixtures/race-in-3-weeks.json' with { type: 'json' };
import unrealistic from '../fixtures/unrealistic-target.json' with { type: 'json' };
import { computeDistances } from '../distances.ts';
import { addDays, buildPlanFacts, daysBetween } from '../facts.ts';
import type { ComputedPlan, ComputedSession, GeneratedPlan } from '../schema.ts';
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
export function clonePlan<T extends GeneratedPlan>(plan: T): T {
  return structuredClone(plan);
}

/**
 * Regelkonforme KI-Antwort (Format von Gemini, ohne Meter) für beliebige Fakten:
 * - zwei Phasen (bzw. eine bei sehr kurzer Vorbereitung)
 * - jede Woche „halten“, an jedem Trainingstag eine easy-Session mit Rolle „mittel“
 * - race-Session am Wettkampftag, falls er im Fenster liegt
 */
export function makeGeneratedPlan(facts: PlanFacts): GeneratedPlan {
  const totalDays = daysBetween(facts.startDate, facts.raceDate) + 1;
  const phasen = totalDays >= 2
    ? [
      { name: 'Grundlage', fokus: 'Ruhige Kilometer', start: facts.startDate, ende: addDays(facts.startDate, Math.floor(totalDays / 2) - 1) },
      { name: 'Wettkampf', fokus: 'Frisch an den Start', start: addDays(facts.startDate, Math.floor(totalDays / 2)), ende: facts.raceDate },
    ]
    : [{ name: 'Wettkampf', fokus: 'Frisch an den Start', start: facts.startDate, ende: facts.raceDate }];

  const sessions: GeneratedPlan['sessions'] = facts.trainingDays.map((day) => ({
    datum: day.date,
    typ: 'easy',
    rolle: 'mittel',
    paceMin: facts.easyFastestSPerKm,
    paceMax: facts.easyFastestSPerKm + 30,
    text: 'Locker laufen',
  }));

  if (facts.raceInWindow) {
    sessions.push({
      datum: facts.raceDate,
      typ: 'race',
      rolle: 'lang',
      paceMin: facts.goalPaceSPerKm,
      paceMax: facts.goalPaceSPerKm,
      text: 'Wettkampf',
    });
  }

  const wochen = facts.weeks.map((week) => ({ nr: week.nr, entwicklung: 'halten' as const }));
  return { begruendung: 'Ein ruhiger Einstieg. Viel Erfolg!', phasen, wochen, sessions };
}

/** Regelkonformer Plan nach der Berechnung der Meter (darauf laufen die Prüfregeln) */
export function makeValidPlan(facts: PlanFacts): ComputedPlan {
  return computeDistances(makeGeneratedPlan(facts), facts);
}

/** Eine berechnete Session mit Standardwerten; nur die angegebenen Felder weichen ab */
export function session(facts: PlanFacts, overrides: Partial<ComputedSession>): ComputedSession {
  return {
    datum: facts.trainingDays[0].date,
    typ: 'easy',
    rolle: 'mittel',
    distanzM: 3000,
    paceMin: facts.easyFastestSPerKm,
    paceMax: facts.easyFastestSPerKm + 30,
    text: 'Test',
    ...overrides,
  };
}
