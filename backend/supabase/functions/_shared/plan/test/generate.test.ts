import { assert, assertEquals, assertInstanceOf } from '@std/assert';

import { AiError } from '../../ai/errors.ts';
import type { GeminiOptions, GeminiResult } from '../../ai/types.ts';
import { generatePlan, toSavePayload } from '../generate.ts';
import { PLAN_TIMEOUT_MS } from '../limits.ts';
import type { GeneratedPlan } from '../schema.ts';
import { clonePlan, FIXTURES, factsFor, makeGeneratedPlan, makeValidPlan } from './helpers.ts';

const facts = factsFor(FIXTURES.beginner);
const generatedPlan = makeGeneratedPlan(facts);

/** KI-Antwort mit einer Session am Montag (kein Trainingstag) */
function invalidPlan(): GeneratedPlan {
  const plan = clonePlan(generatedPlan);
  plan.sessions[0].datum = '2026-11-23';
  return plan;
}

function geminiResult(plan: GeneratedPlan): GeminiResult {
  return {
    text: JSON.stringify(plan),
    data: plan,
    functionCalls: [],
    model: 'gemini-test-001',
    usage: { promptTokens: 1000, outputTokens: 500, thoughtsTokens: 0, totalTokens: 1500 },
    durationMs: 3000,
    attempts: 1,
  };
}

/** Gemini-Mock: liefert der Reihe nach die Antworten bzw. wirft Fehler */
function fakeGemini(...responses: (GeneratedPlan | Error)[]) {
  const calls: GeminiOptions[] = [];
  const call = (options: GeminiOptions) => {
    calls.push(structuredClone({ ...options, responseSchema: undefined }));
    const next = responses[calls.length - 1];
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(geminiResult(next));
  };
  return { call, calls };
}

Deno.test('generatePlan: gültig beim ersten Versuch → Plan mit berechneten Metern', async () => {
  const gemini = fakeGemini(generatedPlan);

  const result = await generatePlan(facts, gemini.call, 'gemini-3.8-flash');

  assert(result.ok);
  // Alles „halten“, zwei „mittel“-Sessions pro Woche: je 4000 m
  assertEquals(result.plan.wochenUmfangM, [8000, 8000, 8000, 8000]);
  assertEquals(result.plan.sessions.map((session) => session.distanzM), [4000, 4000, 4000, 4000, 4000, 4000, 4000, 4000]);
  assertEquals(result.stats.generations, 1);
  assertEquals(result.stats.violationCodes, []);
  assertEquals(gemini.calls.length, 1);
  assertEquals(gemini.calls[0].timeoutMs, PLAN_TIMEOUT_MS);
  assertEquals(gemini.calls[0].model, 'gemini-3.8-flash');
  assertEquals(gemini.calls[0].label, 'generate-plan');
});

Deno.test('generatePlan: erste Antwort verletzt eine Regel, zweite ist gültig → Plan mit Retry', async () => {
  const gemini = fakeGemini(invalidPlan(), generatedPlan);

  const result = await generatePlan(facts, gemini.call);

  assert(result.ok);
  assertEquals(result.stats.generations, 2);
  assertEquals(result.stats.violationCodes, ['UNAVAILABLE_DAY']);
  assertEquals(result.stats.usage.totalTokens, 3000);
  assertEquals(result.stats.durationMs, 6000);

  // Retry: eigene Antwort + Feedback mit den Verstößen
  const retryMessages = gemini.calls[1].messages;
  assertEquals(retryMessages.map((message) => message.role), ['user', 'assistant', 'user']);
  assert(retryMessages[2].content.includes('[UNAVAILABLE_DAY]'));
});

Deno.test('generatePlan: unvollständige Wochen → WEEKS_INVALID, Meter werden nicht berechnet', async () => {
  const withoutWeek3 = clonePlan(generatedPlan);
  withoutWeek3.wochen = withoutWeek3.wochen.filter((week) => week.nr !== 3);
  const gemini = fakeGemini(withoutWeek3, generatedPlan);

  const result = await generatePlan(facts, gemini.call);

  assert(result.ok);
  assertEquals(result.stats.violationCodes, ['WEEKS_INVALID']);
  assert(gemini.calls[1].messages[2].content.includes('fehlend: 3'));
});

Deno.test('generatePlan: zweimal ungültig → AI_INVALID_OUTPUT mit allen Codes', async () => {
  const second = invalidPlan();
  second.sessions[1].typ = 'tempo';
  second.sessions[1].paceMin = 300; // schneller als erlaubt → PACE_RANGE
  const gemini = fakeGemini(invalidPlan(), second);

  const result = await generatePlan(facts, gemini.call);

  assert(!result.ok);
  assertInstanceOf(result.error, AiError);
  assertEquals((result.error as AiError).code, 'AI_INVALID_OUTPUT');
  assertEquals(result.stats.generations, 2);
  assertEquals(new Set(result.stats.violationCodes), new Set(['UNAVAILABLE_DAY', 'PACE_RANGE']));
  assertEquals(gemini.calls.length, 2);
});

Deno.test('generatePlan: Gemini-Fehler wird mit Kennzahlen zurückgegeben, nicht geworfen', async () => {
  const gemini = fakeGemini(invalidPlan(), new AiError('AI_TIMEOUT', 'zu langsam'));

  const result = await generatePlan(facts, gemini.call);

  assert(!result.ok);
  assertEquals((result.error as AiError).code, 'AI_TIMEOUT');
  assertEquals(result.stats.generations, 2);
  assertEquals(result.stats.usage.totalTokens, 1500);
  assertEquals(result.stats.violationCodes, ['UNAVAILABLE_DAY']);
});

Deno.test('toSavePayload: Spaltennamen wie im RPC save_generated_plan, Distanz vom Code', () => {
  const plan = makeValidPlan(facts);

  const payload = toSavePayload(plan);

  assertEquals(payload.rationale, plan.begruendung);
  assertEquals(payload.phases[0], {
    name: 'Grundlage',
    focus: 'Ruhige Kilometer',
    start_date: '2026-11-23',
    end_date: plan.phasen[0].ende,
  });
  assertEquals(payload.sessions[0], {
    session_date: '2026-11-24',
    session_type: 'easy',
    target_distance_m: 4000,
    target_duration_s: null,
    target_pace_min_s_per_km: 420,
    target_pace_max_s_per_km: 450,
    description: 'Locker laufen',
  });
});
