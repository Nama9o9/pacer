/**
 * Testdaten für die Ist-Soll-Bewertung.
 *
 * Heute ist Donnerstag, 03.12.2026. Der Plan startet am Montag, 23.11.2026
 * (Planwochen Mo–So), Trainingstage Di, Do, Sa:
 *
 *   Woche 1 (23.11.–29.11.): easy 5 km, tempo 5 km, long 8 km = 18 km, alles gelaufen
 *   Woche 2 (30.11.–06.12.): easy 5 km, tempo 5 km (heute), long 9 km = 19 km
 *   Woche 3 (07.12.–13.12.): easy 5,5 km, interval 5 km, long 9,5 km = 20 km
 *
 * Anpassbar (morgen bis +7 Tage): E1 = Sa 05.12. long, E2 = Di 08.12. easy,
 * E3 = Do 10.12. interval.
 * Wochenregel: Woche 2 darf höchstens 18 km × 1,1 = 19,8 km haben (Woche 1
 * ist abgeschlossen, Bezug ist das Ist), Woche 3 höchstens 19 km × 1,1 =
 * 20,9 km (Woche 2 läuft noch, Bezug ist das Soll).
 */
import type { GeminiResult } from '../../ai/types.ts';
import type { PlanSession, ReviewInput, SessionType } from '../types.ts';

export const TODAY = '2026-12-03';

function session(
  id: string,
  date: string,
  type: SessionType,
  distanceM: number,
  pace: [number, number],
  status = 'planned',
): PlanSession {
  return {
    planSessionId: id,
    date,
    type,
    distanceM,
    durationS: null,
    paceMinSPerKm: pace[0],
    paceMaxSPerKm: pace[1],
    description: `${type} ${distanceM / 1000} km`,
    status,
  };
}

const EASY: [number, number] = [370, 410];
const TEMPO: [number, number] = [320, 340];

export const SESSIONS: PlanSession[] = [
  session('s-1', '2026-11-24', 'easy', 5000, EASY, 'completed'),
  session('s-2', '2026-11-26', 'tempo', 5000, TEMPO, 'completed'),
  session('s-3', '2026-11-28', 'long', 8000, EASY, 'completed'),
  session('s-4', '2026-12-01', 'easy', 5000, EASY, 'completed'),
  session('s-5', '2026-12-03', 'tempo', 5000, TEMPO),
  session('s-6', '2026-12-05', 'long', 9000, EASY),
  session('s-7', '2026-12-08', 'easy', 5500, EASY),
  session('s-8', '2026-12-10', 'interval', 5000, TEMPO),
  session('s-9', '2026-12-12', 'long', 9500, EASY),
];

const TRIGGER_RUN = { startedAt: '2026-12-03T06:00:00Z', distanceM: 5000, durationS: 1700 };
const TRIGGER_CHECKIN = { rpe: 9, mood: 2, motivation: 3, note: 'Sehr schwer heute' };

/** Eine frische, unabhängige Kopie der Testdaten; overrides ersetzen Teile davon */
export function makeInput(overrides: Partial<ReviewInput> = {}): ReviewInput {
  return structuredClone({
    today: TODAY,
    goal: { distanceM: 10000, targetTimeS: 3300, raceDate: '2027-02-14' },
    baseline: { kmPerWeek: 15, longestRunKm: 9, recent5kTimeS: 1650 },
    plan: { trainingPlanId: 'plan-1', startDate: '2026-11-23', sessions: SESSIONS },
    trigger: { ...TRIGGER_RUN, checkinId: 'checkin-1', checkin: TRIGGER_CHECKIN, pains: [] },
    runs: [
      { startedAt: '2026-11-24T06:00:00Z', distanceM: 5000, durationS: 1900, checkin: null },
      { startedAt: '2026-11-26T06:00:00Z', distanceM: 5000, durationS: 1650, checkin: null },
      { startedAt: '2026-11-28T08:00:00Z', distanceM: 8000, durationS: 3100, checkin: null },
      { startedAt: '2026-12-01T06:00:00Z', distanceM: 5000, durationS: 1900, checkin: null },
      { ...TRIGGER_RUN, checkin: TRIGGER_CHECKIN },
    ],
    pains: [],
    ...overrides,
  });
}

/** Antwort von Gemini mit genau den angegebenen Funktionsaufrufen */
export function geminiCall(...calls: { name: string; args: unknown }[]): GeminiResult {
  return {
    text: '',
    data: undefined,
    functionCalls: calls,
    model: 'gemini-test-001',
    usage: { promptTokens: 1000, outputTokens: 100, thoughtsTokens: 0, totalTokens: 1100 },
    durationMs: 1500,
    attempts: 1,
  };
}

export const TIP = { name: 'give_tip', args: { tipp: 'Nimm den Tempolauf am Donnerstag etwas ruhiger.' } };

export const VALID_ADJUST = {
  name: 'adjust_plan',
  args: {
    begruendung: 'Der Tempolauf war sehr anstrengend. Wir nehmen etwas Druck raus.',
    aenderungen: [
      { einheit: 'E1', aenderung: 'kuerzen_leicht', text: 'Langer Lauf, etwas kürzer' },
      { einheit: 'E3', aenderung: 'lockerer', text: 'Lockerer Lauf statt Intervalle' },
    ],
  },
};
