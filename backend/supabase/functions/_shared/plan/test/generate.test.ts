import { assert, assertEquals, assertInstanceOf } from '@std/assert';

import { AiError } from '../../ai/errors.ts';
import type { GeminiOptions, GeminiResult } from '../../ai/types.ts';
import { generatePlan, toSavePayload } from '../generate.ts';
import { PLAN_TIMEOUT_MS } from '../limits.ts';
import { PLAN_SCHEMA } from '../schema.ts';
import type { GeneratedPlan } from '../schema.ts';
import { clonePlan, FIXTURES, factsFor, makeValidPlan } from './helpers.ts';

const facts = factsFor(FIXTURES.beginner);
const validPlan = makeValidPlan(facts);

/** Plan mit einer Session am Montag (kein Trainingstag) */
function invalidPlan(): GeneratedPlan {
  const plan = clonePlan(validPlan);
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

Deno.test('generatePlan: gültig beim ersten Versuch → ein Aufruf mit Schema, Timeout und Modell', async () => {
  const gemini = fakeGemini(validPlan);

  const result = await generatePlan(facts, gemini.call, 'gemini-3.8-flash');

  assert(result.ok);
  assertEquals(result.plan, validPlan);
  assertEquals(result.stats.generations, 1);
  assertEquals(result.stats.violationCodes, []);
  assertEquals(gemini.calls.length, 1);
  assertEquals(gemini.calls[0].timeoutMs, PLAN_TIMEOUT_MS);
  assertEquals(gemini.calls[0].model, 'gemini-3.8-flash');
  assertEquals(gemini.calls[0].label, 'generate-plan');
});

Deno.test('generatePlan: erste Antwort verletzt eine Regel, zweite ist gültig → Plan mit Retry', async () => {
  const gemini = fakeGemini(invalidPlan(), validPlan);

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

Deno.test('generatePlan: zweimal ungültig → AI_INVALID_OUTPUT mit allen Codes', async () => {
  const second = invalidPlan();
  second.sessions[1].distanzM = 99999; // zusätzlich LONG_RUN und WEEKLY_VOLUME
  const gemini = fakeGemini(invalidPlan(), second);

  const result = await generatePlan(facts, gemini.call);

  assert(!result.ok);
  assertInstanceOf(result.error, AiError);
  assertEquals((result.error as AiError).code, 'AI_INVALID_OUTPUT');
  assertEquals(result.stats.generations, 2);
  assertEquals(new Set(result.stats.violationCodes), new Set(['UNAVAILABLE_DAY', 'WEEKLY_VOLUME', 'LONG_RUN']));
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

Deno.test('toSavePayload: Spaltennamen wie im RPC save_generated_plan', () => {
  const plan = PLAN_SCHEMA.parse(validPlan);
  plan.sessions[0].dauerS = 1800;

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
    target_distance_m: plan.sessions[0].distanzM,
    target_duration_s: 1800,
    target_pace_min_s_per_km: 420,
    target_pace_max_s_per_km: 450,
    description: 'Locker laufen',
  });
  assertEquals(payload.sessions[1].target_duration_s, null);
});
