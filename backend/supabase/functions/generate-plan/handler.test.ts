import { assert, assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';

import { AiError, type GeminiOptions, type GeminiResult } from '../_shared/ai/mod.ts';
import { HttpError } from '../_shared/http/mod.ts';
import { buildPlanFacts, DAILY_GENERATION_LIMIT, type GeneratedPlan, PLAN_PROMPT_VERSION } from '../_shared/plan/mod.ts';
import { clonePlan, FIXTURES, makeGeneratedPlan } from '../_shared/plan/test/helpers.ts';
import type { AiWriter } from '../_shared/supabase/mod.ts';
import type { PlanReader } from './data.ts';
import { toPlanInput } from './data.ts';
import { createGeneratePlanHandler, type GeneratePlanDeps } from './handler.ts';

// 22.11.2026, 11:00 Uhr in Berlin → heute = 2026-11-22, Start = 2026-11-23
const NOW = Date.parse('2026-11-22T10:00:00Z');
const { today: _today, ...LOADED } = FIXTURES.beginner.input;
const FACTS = buildPlanFacts(FIXTURES.beginner.input);
const VALID_PLAN = makeGeneratedPlan(FACTS);

function invalidPlan(): GeneratedPlan {
  const plan = clonePlan(VALID_PLAN);
  plan.sessions[0].datum = '2026-11-23'; // Montag ist kein Trainingstag
  return plan;
}

function geminiResult(plan: GeneratedPlan): GeminiResult {
  return {
    text: JSON.stringify(plan),
    data: plan,
    functionCalls: [],
    model: 'gemini-test-001',
    usage: { promptTokens: 1000, outputTokens: 500, thoughtsTokens: 0, totalTokens: 1500 },
    durationMs: 2000,
    attempts: 1,
  };
}

type Setup = {
  responses?: (GeneratedPlan | Error)[];
  recentRequests?: number;
  loaded?: typeof LOADED | null;
  env?: Record<string, string>;
};

/** Testumgebung mit gemocktem Gemini, Reader und Writer; zeichnet alles auf */
function setup({ responses = [VALID_PLAN], recentRequests = 0, loaded = LOADED, env = {} }: Setup = {}) {
  const geminiCalls: GeminiOptions[] = [];
  const saved: { goalId: string; payload: Record<string, unknown>; meta: unknown }[] = [];
  const requestRows: Record<string, unknown>[] = [];
  const logs: Record<string, unknown>[] = [];
  const readerCalls: unknown[][] = [];

  const reader: PlanReader = {
    countPlanRequestsSince: (sinceIso) => {
      readerCalls.push(['count', sinceIso]);
      return Promise.resolve(recentRequests);
    },
    loadPlanInput: (...args) => {
      readerCalls.push(['load', ...args]);
      return Promise.resolve(loaded ? structuredClone(loaded) : null);
    },
  };
  const writer: AiWriter = {
    insert: (table, rows) => {
      if (table === 'ai_requests') requestRows.push(...rows);
      return Promise.resolve(rows);
    },
    saveGeneratedPlan: (goalId, payload, meta) => {
      saved.push({ goalId, payload, meta });
      return Promise.resolve('plan-123');
    },
    savePlanReview: () => Promise.reject(new Error('nicht erwartet')),
  };

  const deps: GeneratePlanDeps = {
    now: () => NOW,
    getEnv: (name) => env[name],
    authenticate: () => Promise.resolve({ userId: 'user-1', supabase: {} as SupabaseClient }),
    createReader: () => reader,
    createWriter: () => writer,
    callGemini: (options) => {
      geminiCalls.push(options);
      const next = responses[geminiCalls.length - 1];
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(geminiResult(next));
    },
    log: (entry) => logs.push(entry),
  };

  return { handler: createGeneratePlanHandler(deps), geminiCalls, saved, requestRows, logs, readerCalls };
}

const post = (body?: unknown) =>
  new Request('http://localhost/generate-plan', {
    method: 'POST',
    headers: { Authorization: 'Bearer x' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// ---------------------------------------------------------------------
// Erfolg
// ---------------------------------------------------------------------

Deno.test('generate-plan: gültiger Plan wird als Entwurf gespeichert, Antwort mit ID und Begründung', async () => {
  const { handler, saved, requestRows, logs, geminiCalls } = setup();

  const response = await handler(post());

  assertEquals(response.status, 200);
  assertEquals(await response.json(), { planId: 'plan-123', rationale: VALID_PLAN.begruendung });
  assertEquals(geminiCalls.length, 1);
  assertEquals(saved.length, 1);
  assertEquals(saved[0].goalId, 'fixture-beginner');
  assertEquals(saved[0].meta, { promptVersion: PLAN_PROMPT_VERSION, model: 'gemini-test-001' });
  assertEquals(requestRows, [{
    kind: 'plan',
    status: 'ok',
    error_code: null,
    prompt_version: PLAN_PROMPT_VERSION,
    ai_model: 'gemini-test-001',
    duration_ms: 2000,
    prompt_tokens: 1000,
    output_tokens: 500,
    thoughts_tokens: 0,
    total_tokens: 1500,
    generations: 1,
    violation_codes: [],
  }]);
  assertEquals(logs[0].event, 'plan_generation');
});

Deno.test('generate-plan: erste Antwort verletzt eine Regel, zweite ist gültig → Plan wird gespeichert', async () => {
  const { handler, saved, requestRows, geminiCalls } = setup({ responses: [invalidPlan(), VALID_PLAN] });

  const response = await handler(post());

  assertEquals(response.status, 200);
  assertEquals(geminiCalls.length, 2);
  assertEquals(saved.length, 1);
  assertEquals(requestRows[0].generations, 2);
  assertEquals(requestRows[0].violation_codes, ['UNAVAILABLE_DAY']);
  assertEquals(requestRows[0].status, 'ok');
});

Deno.test('generate-plan: zweimal ungültig → AI_INVALID_OUTPUT, nichts gespeichert, Aufruf protokolliert', async () => {
  const { handler, saved, requestRows } = setup({ responses: [invalidPlan(), invalidPlan()] });

  const response = await handler(post());

  assertEquals(response.status, 502);
  assertEquals((await response.json()).error.code, 'AI_INVALID_OUTPUT');
  assertEquals(saved.length, 0);
  assertEquals(requestRows.length, 1);
  assertEquals(requestRows[0].status, 'error');
  assertEquals(requestRows[0].error_code, 'AI_INVALID_OUTPUT');
  assertEquals(requestRows[0].violation_codes, ['UNAVAILABLE_DAY']);
});

Deno.test('generate-plan: Gemini-Timeout → AI_TIMEOUT, protokolliert', async () => {
  const { handler, saved, requestRows } = setup({ responses: [new AiError('AI_TIMEOUT', 'zu langsam')] });

  const response = await handler(post());

  assertEquals(response.status, 504);
  assertEquals(saved.length, 0);
  assertEquals(requestRows[0].error_code, 'AI_TIMEOUT');
});

Deno.test('generate-plan: GEMINI_PLAN_MODEL wird an Gemini weitergegeben', async () => {
  const { handler, geminiCalls } = setup({ env: { GEMINI_PLAN_MODEL: 'gemini-3.8-flash' } });

  await (await handler(post())).body?.cancel();

  assertEquals(geminiCalls[0].model, 'gemini-3.8-flash');
});

// ---------------------------------------------------------------------
// Vorbedingungen
// ---------------------------------------------------------------------

Deno.test('generate-plan: Tageslimit erreicht → DAILY_LIMIT_REACHED, Gemini wird nicht aufgerufen', async () => {
  const { handler, geminiCalls, readerCalls } = setup({ recentRequests: DAILY_GENERATION_LIMIT });

  const response = await handler(post());

  assertEquals(response.status, 429);
  assertEquals((await response.json()).error.code, 'DAILY_LIMIT_REACHED');
  assertEquals(geminiCalls.length, 0);
  // Zählt rollierend die letzten 24 Stunden
  assertEquals(readerCalls[0], ['count', '2026-11-21T10:00:00.000Z']);
});

Deno.test('generate-plan: kein aktives Ziel → GOAL_NOT_FOUND', async () => {
  const { handler, geminiCalls } = setup({ loaded: null });

  const response = await handler(post());

  assertEquals(response.status, 404);
  assertEquals((await response.json()).error.code, 'GOAL_NOT_FOUND');
  assertEquals(geminiCalls.length, 0);
});

Deno.test('generate-plan: Wettkampf heute → RACE_TOO_SOON', async () => {
  const loaded = structuredClone(LOADED);
  loaded.goal.raceDate = '2026-11-22';
  const { handler } = setup({ loaded });

  const response = await handler(post());

  assertEquals(response.status, 422);
  assertEquals((await response.json()).error.code, 'RACE_TOO_SOON');
});

Deno.test('generate-plan: Body mit goal_id wird an den Reader gegeben, Zeitfenster aus now()', async () => {
  const goalId = '10000000-0000-4000-8000-000000000001';
  const { handler, readerCalls } = setup();

  await (await handler(post({ goal_id: goalId }))).body?.cancel();

  assertEquals(readerCalls[1], ['load', goalId, '2026-11-08T10:00:00.000Z', '2026-10-18T10:00:00.000Z']);
});

Deno.test('generate-plan: Trainingsdaten im Body werden abgelehnt → BAD_REQUEST', async () => {
  const { handler, geminiCalls } = setup();

  const response = await handler(post({ goal_id: '10000000-0000-4000-8000-000000000001', kmPerWeek: 100 }));

  assertEquals(response.status, 400);
  assertEquals((await response.json()).error.code, 'BAD_REQUEST');
  assertEquals(geminiCalls.length, 0);
});

Deno.test('generate-plan: ohne Login → 401, GET → 405', async () => {
  const { handler } = setup();
  const unauthenticated = createGeneratePlanHandler({
    ...({} as GeneratePlanDeps),
    authenticate: () => Promise.reject(new HttpError('AUTH_REQUIRED')),
  });

  const noLogin = await unauthenticated(post());
  assertEquals(noLogin.status, 401);
  await noLogin.body?.cancel();

  const get = await handler(new Request('http://localhost/generate-plan'));
  assertEquals(get.status, 405);
  await get.body?.cancel();
});

// ---------------------------------------------------------------------
// toPlanInput
// ---------------------------------------------------------------------

Deno.test('toPlanInput: Datenbankzeilen → PlanInput, numeric als String wird zur Zahl', () => {
  const input = toPlanInput(
    { goal_id: 'g1', distance_m: 10000, target_time_s: 3600, race_date: '2027-03-14', feasibility: 'realistic' },
    {
      baseline_id: 'b1',
      runs_per_week: 3,
      km_per_week: '20.5',
      longest_run_km: '10.0',
      recent_5k_time_s: 1740,
      running_since_months: 24,
      available_days: [1, 3, 6],
    },
    [{ location: 'knee_right', level: 6, checkin_id: null }, { location: 'calf', level: 3, checkin_id: 'c1' }],
    [],
  );

  assertEquals(input.baseline.kmPerWeek, 20.5);
  assertEquals(input.baseline.longestRunKm, 10);
  assertEquals(input.pains, [
    { location: 'knee_right', level: 6, source: 'onboarding' },
    { location: 'calf', level: 3, source: 'checkin' },
  ]);
  assert(input.goal.goalId === 'g1');
});
