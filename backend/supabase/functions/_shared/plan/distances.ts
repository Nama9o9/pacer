/**
 * Rechnet die Trainingsentscheidungen der KI in Meter um (deterministisch).
 *
 * Die KI wählt pro Woche eine Entwicklung (halten, steigern …) und pro
 * Session eine Rolle (kurz, mittel, lang). Der Code macht daraus:
 *   1. Wochenumfang = Umfang der Vorwoche × (1 + Stufe), Woche 1 ab der Baseline
 *   2. Distanz je Session = Wochenumfang × Gewicht der Rolle / Summe der Gewichte
 * Alles wird auf volle 100 m abgerundet, damit keine Grenze überschritten wird.
 *
 * „Vorwoche“ ist die tatsächlich geplante Summe der Vorwoche. So gilt die
 * Regel „höchstens +10 % gegenüber der Vorwoche“ (rules.ts) automatisch.
 */
import { planWeekIndex } from './facts.ts';
import { DISTANCE_ROUNDING_M, SESSION_ROLE_WEIGHTS, WEEK_PROGRESSIONS } from './limits.ts';
import type { ComputedPlan, ComputedSession, GeneratedPlan, WeekProgression } from './schema.ts';
import type { PlanFacts, Violation } from './types.ts';

/** Index der Planwoche oder null bei ungültigem Datum (das meldet dann checkSessionDates) */
function safeWeekIndex(startDate: string, date: string): number | null {
  try {
    return planWeekIndex(startDate, date);
  } catch {
    return null;
  }
}

/** Auf volle 100 m abrunden */
export function roundDown(meters: number): number {
  return Math.floor(meters / DISTANCE_ROUNDING_M) * DISTANCE_ROUNDING_M;
}

/**
 * Bezugswert für die Folgewoche: die geplante Summe, bei einer leeren
 * Woche der bisherige Bezugswert. Dieselbe Funktion nutzt die Prüfregel.
 */
export function nextReference(previousReference: number, weekTotal: number): number {
  return weekTotal > 0 ? weekTotal : previousReference;
}

/**
 * Prüft, dass die KI für jede Planwoche genau eine Entwicklung gewählt hat.
 * Ohne vollständige Wochen lassen sich keine Distanzen berechnen.
 */
export function checkWeeks(plan: GeneratedPlan, facts: PlanFacts): Violation[] {
  const expected = facts.weeks.map((week) => week.nr);
  const given = plan.wochen.map((week) => week.nr);
  const missing = expected.filter((nr) => !given.includes(nr));
  const unknown = given.filter((nr) => !expected.includes(nr));
  const duplicates = given.filter((nr, index) => given.indexOf(nr) !== index);

  if (missing.length === 0 && unknown.length === 0 && duplicates.length === 0) return [];
  const details = [
    missing.length > 0 && `fehlend: ${missing.join(', ')}`,
    unknown.length > 0 && `unbekannt: ${unknown.join(', ')}`,
    duplicates.length > 0 && `doppelt: ${[...new Set(duplicates)].join(', ')}`,
  ].filter(Boolean).join('; ');
  return [{
    code: 'WEEKS_INVALID',
    message: `"wochen" muss genau einen Eintrag für jede Woche 1 bis ${expected.length} enthalten (${details}).`,
  }];
}

/**
 * Berechnet Wochenumfänge und Distanzen. Voraussetzung: checkWeeks ohne Verstöße.
 * Die race-Session bekommt die Zieldistanz; Sessions außerhalb des Fensters
 * bekommen 0 m (sie verletzen ohnehin DATE_OUT_OF_RANGE).
 */
export function computeDistances(plan: GeneratedPlan, facts: PlanFacts): ComputedPlan {
  const progressionByWeek = new Map<number, WeekProgression>(plan.wochen.map((week) => [week.nr, week.entwicklung]));
  const distances = new Map<number, number>();
  const wochenUmfangM: number[] = [];
  let reference = facts.baseWeeklyVolumeM;

  for (const week of facts.weeks) {
    const progression = progressionByWeek.get(week.nr) ?? 'halten';
    const volume = roundDown(reference * (1 + WEEK_PROGRESSIONS[progression]));
    wochenUmfangM.push(volume);

    // Indizes der Trainings-Sessions dieser Woche (ohne Wettkampf)
    const indices = plan.sessions
      .map((session, index) => ({ session, index }))
      .filter(({ session }) => session.typ !== 'race' && safeWeekIndex(facts.startDate, session.datum) === week.nr - 1)
      .map(({ index }) => index);
    const totalWeight = indices.reduce((sum, index) => sum + SESSION_ROLE_WEIGHTS[plan.sessions[index].rolle], 0);

    let weekTotal = 0;
    for (const index of indices) {
      const distance = roundDown((volume * SESSION_ROLE_WEIGHTS[plan.sessions[index].rolle]) / totalWeight);
      distances.set(index, distance);
      weekTotal += distance;
    }
    reference = nextReference(reference, weekTotal);
  }

  const sessions: ComputedSession[] = plan.sessions.map((session, index) => ({
    ...session,
    distanzM: session.typ === 'race' ? facts.goalDistanceM : distances.get(index) ?? 0,
  }));

  return { ...plan, sessions, wochenUmfangM };
}
