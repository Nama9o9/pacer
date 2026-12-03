import { assert, assertEquals, assertFalse } from '@std/assert';

import { AiError } from '../../ai/errors.ts';
import type { GeminiOptions, GeminiResult } from '../../ai/types.ts';
import { applyChange, toSessionValues } from '../changes.ts';
import { buildReviewFacts } from '../facts.ts';
import { buildReviewUserMessage, toReviewContext } from '../prompt.ts';
import { reviewPlan } from '../review.ts';
import { validateDecision } from '../rules.ts';
import type { ReviewDecision } from '../schema.ts';
import { geminiCall, makeInput, SESSIONS, TIP, TODAY, VALID_ADJUST } from './helpers.ts';

const KNEE_PAIN = [{ location: 'knee_right', level: 6, source: 'checkin' as const }];

function adjust(...aenderungen: { einheit: string; aenderung: string; text?: string }[]): ReviewDecision {
  return {
    action: 'adjust_plan',
    args: {
      begruendung: 'Test',
      aenderungen: aenderungen.map((item) => ({ text: 'Neu', ...item })),
    },
  } as ReviewDecision;
}

const codesOf = (decision: ReviewDecision, facts = buildReviewFacts(makeInput())) =>
  validateDecision(decision, facts).map((violation) => violation.code);

// ---------------------------------------------------------------------
// Fakten
// ---------------------------------------------------------------------

Deno.test('buildReviewFacts: Fenster von morgen bis +7 Tage, Einheiten als E1… in zeitlicher Reihenfolge', () => {
  const facts = buildReviewFacts(makeInput());

  assertEquals(facts.windowStart, '2026-12-04');
  assertEquals(facts.windowEnd, '2026-12-10');
  assertEquals(
    facts.adjustable.map((item) => [item.ref, item.session.planSessionId]),
    [['E1', 's-6'], ['E2', 's-7'], ['E3', 's-8']],
  );
});

Deno.test('buildReviewFacts: Wettkampf, Ruhetage und erledigte Einheiten sind nicht anpassbar', () => {
  const sessions = structuredClone(SESSIONS);
  sessions[5].type = 'race';
  sessions[6].status = 'skipped';
  const facts = buildReviewFacts(makeInput({ plan: { trainingPlanId: 'plan-1', startDate: '2026-11-23', sessions } }));

  assertEquals(facts.adjustable.map((item) => item.session.planSessionId), ['s-8']);
});

Deno.test('buildReviewFacts: Soll und Ist je Planwoche, Ist nur bis heute', () => {
  const facts = buildReviewFacts(makeInput());

  assertEquals(facts.weeks.map(({ nr, plannedM, actualM, isComplete }) => ({ nr, plannedM, actualM, isComplete })), [
    { nr: 1, plannedM: 18000, actualM: 18000, isComplete: true },
    { nr: 2, plannedM: 19000, actualM: 10000, isComplete: false },
    { nr: 3, plannedM: 20000, actualM: 0, isComplete: false },
  ]);
});

Deno.test('buildReviewFacts: geplante Einheit am Tag des Laufs, Grenzen aus der Baseline', () => {
  const facts = buildReviewFacts(makeInput());

  assertEquals(facts.trigger.date, TODAY);
  assertEquals(facts.trigger.plannedSession?.planSessionId, 's-5');
  assertEquals(facts.easyPace, { min: 360, max: 420 });
  assertEquals(facts.longRunCapM, 9900);
  assertFalse(facts.painLimitReached);
});

Deno.test('buildReviewFacts: erlaubte Änderungen je Einheit, inklusive Wochenregel', () => {
  const facts = buildReviewFacts(makeInput());
  const allowed = Object.fromEntries(facts.adjustable.map((item) => [item.ref, item.allowedChanges]));

  // E1: Verlängern würde Woche 2 auf 19,9 km bringen, erlaubt sind 19,8 km
  assertEquals(allowed.E1, ['kuerzen_leicht', 'kuerzen_stark', 'streichen']);
  assertEquals(allowed.E2, ['kuerzen_leicht', 'kuerzen_stark', 'verlaengern', 'streichen']);
  assertEquals(allowed.E3, ['kuerzen_leicht', 'kuerzen_stark', 'verlaengern', 'lockerer', 'streichen']);
});

Deno.test('buildReviewFacts: bei Schmerz ab 6 nirgends Verlängern', () => {
  const facts = buildReviewFacts(makeInput({ pains: KNEE_PAIN }));

  assert(facts.painLimitReached);
  assert(facts.adjustable.every((item) => !item.allowedChanges.includes('verlaengern')));
});

Deno.test('buildReviewFacts: verändert die Eingabe nicht', () => {
  const input = makeInput();
  const copy = structuredClone(input);
  buildReviewFacts(input);
  assertEquals(input, copy);
});

// ---------------------------------------------------------------------
// Änderungen
// ---------------------------------------------------------------------

Deno.test('applyChange: Kürzen und Verlängern rechnen der Code, abgerundet auf 100 m', () => {
  const facts = buildReviewFacts(makeInput());
  const long = SESSIONS[5]; // 9 km
  const easy = SESSIONS[6]; // 5,5 km

  assertEquals(applyChange(long, 'kuerzen_leicht', 'x', facts).distanceM, 7200);
  assertEquals(applyChange(long, 'kuerzen_stark', 'x', facts).distanceM, 5400);
  assertEquals(applyChange(easy, 'verlaengern', 'x', facts).distanceM, 6000); // 6050 → 6000
});

Deno.test('applyChange: lockerer setzt easy und easy-Pace, Distanz bleibt', () => {
  const facts = buildReviewFacts(makeInput());
  const after = applyChange(SESSIONS[7], 'lockerer', 'Lockerer Lauf', facts);

  assertEquals([after.type, after.distanceM, after.paceMinSPerKm, after.paceMaxSPerKm], ['easy', 5000, 360, 420]);
  assertEquals(after.description, 'Lockerer Lauf');
});

Deno.test('applyChange: streichen macht einen Ruhetag ohne Zielwerte und verändert die Eingabe nicht', () => {
  const facts = buildReviewFacts(makeInput());
  const before = structuredClone(SESSIONS[5]);
  const after = applyChange(SESSIONS[5], 'streichen', 'Ruhetag', facts);

  assertEquals(toSessionValues(after), {
    session_type: 'rest',
    target_distance_m: null,
    target_duration_s: null,
    target_pace_min_s_per_km: null,
    target_pace_max_s_per_km: null,
    description: 'Ruhetag',
  });
  assertEquals(SESSIONS[5], before);
});

// ---------------------------------------------------------------------
// Prüfregeln
// ---------------------------------------------------------------------

Deno.test('validateDecision: gültiger Vorschlag, give_tip und no_action ohne Verstöße', () => {
  assertEquals(codesOf({ action: 'adjust_plan', args: VALID_ADJUST.args } as ReviewDecision), []);
  assertEquals(codesOf({ action: 'give_tip', args: { tipp: 'x' } }), []);
  assertEquals(codesOf({ action: 'no_action', args: { begruendung: 'x' } }), []);
});

Deno.test('validateDecision: unbekannte und doppelte Einheiten', () => {
  assertEquals(codesOf(adjust({ einheit: 'E9', aenderung: 'streichen' })), ['UNKNOWN_SESSION']);
  assertEquals(
    codesOf(adjust({ einheit: 'E2', aenderung: 'streichen' }, { einheit: 'E2', aenderung: 'kuerzen_leicht' })),
    ['DUPLICATE_SESSION'],
  );
});

Deno.test('validateDecision: lockerer nur für Tempo und Intervalle', () => {
  assertEquals(codesOf(adjust({ einheit: 'E2', aenderung: 'lockerer' })), ['CHANGE_NOT_ALLOWED']);
});

Deno.test('validateDecision: Wochenregel für einzelne Änderung und für die Kombination', () => {
  assertEquals(codesOf(adjust({ einheit: 'E1', aenderung: 'verlaengern' })), ['WEEKLY_VOLUME']);
  // Einzeln erlaubt, zusammen 21 km > 20,9 km in Woche 3
  assertEquals(codesOf(adjust({ einheit: 'E2', aenderung: 'verlaengern' })), []);
  assertEquals(
    codesOf(adjust({ einheit: 'E2', aenderung: 'verlaengern' }, { einheit: 'E3', aenderung: 'verlaengern' })),
    ['WEEKLY_VOLUME', 'WEEKLY_VOLUME'],
  );
});

Deno.test('validateDecision: Kürzen in der Vorwoche senkt die Grenze der Folgewoche', () => {
  // E1 −40 % → Woche 2 hat 15,4 km Soll → Woche 3 darf nur 16,9 km haben
  const codes = codesOf(adjust({ einheit: 'E1', aenderung: 'kuerzen_stark' }, { einheit: 'E2', aenderung: 'verlaengern' }));
  assertEquals(codes, ['WEEKLY_VOLUME']);
});

Deno.test('validateDecision: bei Schmerz ab 6 kein Verlängern', () => {
  const facts = buildReviewFacts(makeInput({ pains: KNEE_PAIN }));
  assertEquals(codesOf(adjust({ einheit: 'E2', aenderung: 'verlaengern' }), facts), ['PAIN_NO_INCREASE']);
  assertEquals(codesOf(adjust({ einheit: 'E2', aenderung: 'kuerzen_stark' }), facts), []);
});

Deno.test('validateDecision: Einheit nicht länger als der Long-Run-Deckel', () => {
  // Längster Lauf 8 km → Deckel 8,8 km; 9 km × 1,1 = 9,9 km
  const facts = buildReviewFacts(makeInput({ baseline: { kmPerWeek: 30, longestRunKm: 8, recent5kTimeS: 1650 } }));
  assertEquals(codesOf(adjust({ einheit: 'E1', aenderung: 'verlaengern' }), facts), ['LONG_RUN', 'WEEKLY_VOLUME']);
});

// ---------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------

Deno.test('Prompt: enthält Referenzen statt IDs und keine Plan- oder Check-in-ID', () => {
  const message = buildReviewUserMessage(buildReviewFacts(makeInput()));

  for (const id of ['s-6', 'plan-1', 'checkin-1']) assertFalse(message.includes(`"${id}"`), id);
  assert(message.includes('"ref": "E1"'));
});

Deno.test('Prompt: Soll und Ist des auslösenden Laufs fertig formatiert', () => {
  const context = toReviewContext(buildReviewFacts(makeInput()));

  assertEquals(context.anlass.ist, { distanz: '5 km', dauer: '28:20', pace: '5:40 /km' });
  assertEquals(context.anlass.abweichungZumSoll, { distanz: '±0 km', pace: 'im geplanten Bereich' });
  assertEquals(context.anlass.checkin.anstrengungRpe0bis10, 9);
  // Vorwoche, laufende Woche und die Woche mit anpassbaren Einheiten
  assertEquals(context.planwochen.map((week) => [week.nr, week.zeitlich]), [
    [1, 'abgeschlossen'],
    [2, 'laufend'],
    [3, 'kommend'],
  ]);
});

// ---------------------------------------------------------------------
// Ablauf mit gemocktem Gemini
// ---------------------------------------------------------------------

function mockGemini(responses: (GeminiResult | Error)[]) {
  const calls: GeminiOptions[] = [];
  const callGemini = (options: GeminiOptions) => {
    // Kopie der Nachrichten, weil reviewPlan die Liste für den Retry erweitert
    calls.push({ ...options, messages: structuredClone(options.messages) });
    const next = responses[calls.length - 1];
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  };
  return { calls, callGemini };
}

Deno.test('reviewPlan: Tipp im ersten Versuch, Function Calling erzwungen', async () => {
  const { calls, callGemini } = mockGemini([geminiCall(TIP)]);
  const result = await reviewPlan(buildReviewFacts(makeInput()), callGemini);

  assert(result.ok);
  assertEquals(result.outcome, { action: 'give_tip', message: TIP.args.tipp, changes: [] });
  assertEquals(result.stats.generations, 1);
  assertEquals(calls[0].functionCallingMode, 'ANY');
  assertEquals(calls[0].functionDeclarations?.map((d) => d.name), ['adjust_plan', 'give_tip', 'no_action']);
});

Deno.test('reviewPlan: adjust_plan liefert berechnete Änderungen mit Snapshot', async () => {
  const { callGemini } = mockGemini([geminiCall(VALID_ADJUST)]);
  const result = await reviewPlan(buildReviewFacts(makeInput()), callGemini);

  assert(result.ok);
  assertEquals(result.outcome.action, 'adjust_plan');
  const [first, second] = result.outcome.changes;
  assertEquals([first.plan_session_id, first.change, first.before.target_distance_m, first.after.target_distance_m], [
    's-6',
    'kuerzen_leicht',
    9000,
    7200,
  ]);
  assertEquals([second.plan_session_id, second.before.session_type, second.after.session_type], ['s-8', 'interval', 'easy']);
});

Deno.test('reviewPlan: Regelverstoß → Retry mit Feedback, dann gültig', async () => {
  const invalid = { name: 'adjust_plan', args: { begruendung: 'x', aenderungen: [{ einheit: 'E1', aenderung: 'verlaengern', text: 'x' }] } };
  const { calls, callGemini } = mockGemini([geminiCall(invalid), geminiCall(TIP)]);
  const result = await reviewPlan(buildReviewFacts(makeInput()), callGemini);

  assert(result.ok);
  assertEquals(result.stats.generations, 2);
  assertEquals(result.stats.violationCodes, ['WEEKLY_VOLUME']);
  assertEquals(result.stats.usage.totalTokens, 2200);
  const retryMessages = calls[1].messages;
  assertEquals(retryMessages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert(retryMessages[2].content.includes('[WEEKLY_VOLUME]'));
});

Deno.test('reviewPlan: zweimal ungültig → verworfen, nicht repariert', async () => {
  const unknown = { name: 'adjust_plan', args: { begruendung: 'x', aenderungen: [{ einheit: 'E7', aenderung: 'streichen', text: 'x' }] } };
  const { callGemini } = mockGemini([geminiCall(unknown), geminiCall(unknown)]);
  const result = await reviewPlan(buildReviewFacts(makeInput()), callGemini);

  assertFalse(result.ok);
  assert(result.error instanceof AiError && result.error.code === 'AI_INVALID_OUTPUT');
  assertEquals(result.stats.violationCodes, ['UNKNOWN_SESSION']);
});

Deno.test('reviewPlan: kein oder mehrere Funktionsaufrufe zählen als Verstoß', async () => {
  const { callGemini } = mockGemini([geminiCall(), geminiCall(TIP, TIP)]);
  const result = await reviewPlan(buildReviewFacts(makeInput()), callGemini);

  assertFalse(result.ok);
  assertEquals(result.stats.violationCodes, ['NO_FUNCTION_CALL', 'MULTIPLE_CALLS']);
});

Deno.test('reviewPlan: ohne anpassbare Einheiten gibt es kein adjust_plan', async () => {
  const sessions = SESSIONS.filter((session) => session.date <= TODAY);
  const facts = buildReviewFacts(makeInput({ plan: { trainingPlanId: 'plan-1', startDate: '2026-11-23', sessions } }));
  const { calls, callGemini } = mockGemini([geminiCall({ name: 'no_action', args: { begruendung: 'Passt.' } })]);
  const result = await reviewPlan(facts, callGemini);

  assert(result.ok);
  assertEquals(calls[0].functionDeclarations?.map((d) => d.name), ['give_tip', 'no_action']);
});

Deno.test('reviewPlan: Fehler von Gemini wird mit Kennzahlen zurückgegeben', async () => {
  const { callGemini } = mockGemini([new AiError('AI_TIMEOUT', 'zu langsam')]);
  const result = await reviewPlan(buildReviewFacts(makeInput()), callGemini);

  assertFalse(result.ok);
  assertEquals(result.stats.generations, 1);
});
