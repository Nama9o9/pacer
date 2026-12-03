import { assert, assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';

import { AiError, type GeminiOptions, type GeminiResult } from '../_shared/ai/mod.ts';
import { HttpError } from '../_shared/http/mod.ts';
import { REVIEW_DAILY_LIMIT, REVIEW_PROMPT_VERSION } from '../_shared/review/mod.ts';
import { geminiCall, TIP, VALID_ADJUST } from '../_shared/review/test/helpers.ts';
import type { AiWriter, PlanReviewRecord } from '../_shared/supabase/mod.ts';
import { type ReviewReader, type ReviewRows, type StoredReview, toReviewInput } from './data.ts';
import { createReviewPlanHandler, type ReviewPlanDeps } from './handler.ts';

// 03.12.2026, 19:00 Uhr in Berlin → heute = 2026-12-03 (wie in den Testdaten)
const NOW = Date.parse('2026-12-03T18:00:00Z');
const CHECKIN_ID = '7d1c0f4e-3b9a-4f1e-8a7b-2c5d6e7f8a9b';

const EASY = { target_pace_min_s_per_km: 370, target_pace_max_s_per_km: 410 };
const TEMPO = { target_pace_min_s_per_km: 320, target_pace_max_s_per_km: 340 };

function sessionRow(id: string, date: string, type: string, distance: number, pace: typeof EASY, status = 'planned') {
  return {
    plan_session_id: id,
    session_date: date,
    session_type: type,
    target_distance_m: distance,
    target_duration_s: null,
    ...pace,
    description: `${type} ${distance / 1000} km`,
    status,
  };
}

const TRIGGER = {
  checkin_id: CHECKIN_ID,
  rpe: 9,
  mood: 2,
  motivation: 3,
  note: 'Sehr schwer heute',
  activities: { started_at: '2026-12-03T06:00:00Z', distance_m: 5000, duration_s: 1700 },
  pain_reports: [],
};

/** Datenbankzeilen wie in _shared/review/test/helpers.ts beschrieben */
function makeRows(): ReviewRows {
  return {
    trigger: structuredClone(TRIGGER),
    goal: { distance_m: 10000, target_time_s: 3300, race_date: '2027-02-14' },
    // numeric-Spalten kommen teils als String
    baseline: { baseline_id: 'b-1', km_per_week: '15', longest_run_km: '9.0', recent_5k_time_s: 1650 },
    plan: { training_plan_id: 'plan-1', start_date: '2026-11-23' },
    sessions: [
      sessionRow('s-1', '2026-11-24', 'easy', 5000, EASY, 'completed'),
      sessionRow('s-2', '2026-11-26', 'tempo', 5000, TEMPO, 'completed'),
      sessionRow('s-3', '2026-11-28', 'long', 8000, EASY, 'completed'),
      sessionRow('s-4', '2026-12-01', 'easy', 5000, EASY, 'completed'),
      sessionRow('s-5', '2026-12-03', 'tempo', 5000, TEMPO),
      sessionRow('s-6', '2026-12-05', 'long', 9000, EASY),
      sessionRow('s-7', '2026-12-08', 'easy', 5500, EASY),
      sessionRow('s-8', '2026-12-10', 'interval', 5000, TEMPO),
      sessionRow('s-9', '2026-12-12', 'long', 9500, EASY),
    ],
    runs: [
      { started_at: '2026-11-24T06:00:00Z', distance_m: 5000, duration_s: 1900, checkins: [] },
      { started_at: '2026-11-26T06:00:00Z', distance_m: 5000, duration_s: 1650, checkins: null },
      { started_at: '2026-11-28T08:00:00Z', distance_m: 8000, duration_s: 3100, checkins: null },
      { started_at: '2026-12-01T06:00:00Z', distance_m: 5000, duration_s: 1900, checkins: null },
      {
        started_at: '2026-12-03T06:00:00Z',
        distance_m: 5000,
        duration_s: 1700,
        checkins: [{ rpe: 9, mood: 2, motivation: 3, note: 'Sehr schwer heute' }],
      },
    ],
    pains: [],
  };
}

type Setup = {
  responses?: (GeminiResult | Error)[];
  trigger?: typeof TRIGGER | null;
  existing?: StoredReview | null;
  recentRequests?: number;
  rows?: ReviewRows;
  saveError?: Error;
};

/** Testumgebung mit gemocktem Gemini, Reader und Writer; zeichnet alles auf */
function setup({ responses = [geminiCall(TIP)], trigger = TRIGGER, existing = null, recentRequests = 0, rows = makeRows(), saveError }: Setup = {}) {
  const geminiCalls: GeminiOptions[] = [];
  const saved: PlanReviewRecord[] = [];
  const requestRows: Record<string, unknown>[] = [];
  const logs: Record<string, unknown>[] = [];

  const reader: ReviewReader = {
    findCheckin: () => Promise.resolve(trigger ? structuredClone(trigger) : null),
    findReviewForCheckin: () => Promise.resolve(existing),
    countReviewRequestsSince: () => Promise.resolve(recentRequests),
    loadReviewRows: () => Promise.resolve(structuredClone(rows)),
  };
  const writer: AiWriter = {
    insert: (table, inserted) => {
      if (table === 'ai_requests') requestRows.push(...inserted);
      return Promise.resolve(inserted);
    },
    saveGeneratedPlan: () => Promise.reject(new Error('nicht erwartet')),
    savePlanReview: (record) => {
      if (saveError) return Promise.reject(saveError);
      saved.push(record);
      return Promise.resolve('review-1');
    },
  };

  const deps: ReviewPlanDeps = {
    now: () => NOW,
    getEnv: () => undefined,
    authenticate: () => Promise.resolve({ userId: 'user-1', supabase: {} as SupabaseClient }),
    createReader: () => reader,
    createWriter: () => writer,
    callGemini: (options) => {
      geminiCalls.push(options);
      const next = responses[geminiCalls.length - 1];
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    log: (entry) => logs.push(entry),
  };

  return { handler: createReviewPlanHandler(deps), geminiCalls, saved, requestRows, logs };
}

const post = (body: unknown = { checkin_id: CHECKIN_ID }) =>
  new Request('http://localhost/review-plan', { method: 'POST', body: JSON.stringify(body) });

Deno.test('review-plan: Tipp wird gespeichert und protokolliert', async () => {
  const { handler, saved, requestRows } = setup();
  const response = await handler(post());

  assertEquals(response.status, 200);
  assertEquals(await response.json(), {
    review: { plan_review_id: 'review-1', action: 'give_tip', status: null, message: TIP.args.tipp, changes: [] },
  });
  assertEquals(saved.length, 1);
  assertEquals([saved[0].trainingPlanId, saved[0].checkinId, saved[0].promptVersion], ['plan-1', CHECKIN_ID, REVIEW_PROMPT_VERSION]);
  assertEquals([requestRows[0].kind, requestRows[0].status, requestRows[0].generations], ['review', 'ok', 1]);
});

Deno.test('review-plan: adjust_plan kommt als pending mit Snapshot zurück', async () => {
  const { handler, saved } = setup({ responses: [geminiCall(VALID_ADJUST)] });
  const response = await handler(post());
  const { review } = await response.json();

  assertEquals(review.status, 'pending');
  assertEquals(review.changes.length, 2);
  assertEquals(review.changes[0].before.target_distance_m, 9000);
  assertEquals(review.changes[0].after.target_distance_m, 7200);
  assertEquals(saved[0].action, 'adjust_plan');
});

Deno.test('review-plan: vorhandene Bewertung wird ohne KI-Aufruf zurückgegeben', async () => {
  const existing: StoredReview = { plan_review_id: 'old', action: 'no_action', status: null, message: 'Passt.', changes: [] };
  const { handler, geminiCalls, saved } = setup({ existing });
  const response = await handler(post());

  assertEquals(await response.json(), { review: existing });
  assertEquals(geminiCalls.length, 0);
  assertEquals(saved.length, 0);
});

Deno.test('review-plan: ohne aktiven Plan keine Bewertung und kein KI-Aufruf', async () => {
  const rows = makeRows();
  rows.plan = null;
  const { handler, geminiCalls } = setup({ rows });
  const response = await handler(post());

  assertEquals(response.status, 200);
  assertEquals(await response.json(), { review: null, reason: 'NO_ACTIVE_PLAN' });
  assertEquals(geminiCalls.length, 0);
});

Deno.test('review-plan: unbekannter Check-in → 404', async () => {
  const { handler } = setup({ trigger: null });
  const response = await handler(post());

  assertEquals(response.status, 404);
  assertEquals((await response.json()).error.code, 'CHECKIN_NOT_FOUND');
});

Deno.test('review-plan: Tageslimit → 429 ohne KI-Aufruf', async () => {
  const { handler, geminiCalls } = setup({ recentRequests: REVIEW_DAILY_LIMIT });
  const response = await handler(post());

  assertEquals(response.status, 429);
  assertEquals((await response.json()).error.code, 'REVIEW_LIMIT_REACHED');
  assertEquals(geminiCalls.length, 0);
});

Deno.test('review-plan: ungültiger Body → 400', async () => {
  const { handler } = setup();
  for (const body of [{}, { checkin_id: 'keine-uuid' }, { checkin_id: CHECKIN_ID, extra: 1 }]) {
    assertEquals((await handler(post(body))).status, 400);
  }
});

Deno.test('review-plan: Fehler von Gemini → verständliche Meldung, Fehler protokolliert, nichts gespeichert', async () => {
  const { handler, saved, requestRows } = setup({ responses: [new AiError('AI_TIMEOUT', 'zu langsam')] });
  const response = await handler(post());

  assertEquals(response.status, 504);
  assertEquals(saved.length, 0);
  assertEquals([requestRows[0].status, requestRows[0].error_code], ['error', 'AI_TIMEOUT']);
});

Deno.test('review-plan: zweimal Regelverstoß → verworfen, Verstöße protokolliert', async () => {
  const invalid = { name: 'adjust_plan', args: { begruendung: 'x', aenderungen: [{ einheit: 'E1', aenderung: 'verlaengern', text: 'x' }] } };
  const { handler, saved, requestRows } = setup({ responses: [geminiCall(invalid), geminiCall(invalid)] });
  const response = await handler(post());

  assertEquals(response.status, 502);
  assertEquals(saved.length, 0);
  assertEquals(requestRows[0].violation_codes, ['WEEKLY_VOLUME']);
  assertEquals(requestRows[0].generations, 2);
});

Deno.test('review-plan: Fehler beim Speichern wird protokolliert', async () => {
  const { handler, requestRows } = setup({ saveError: new Error('P0001: Plan ist nicht aktiv') });
  const response = await handler(post());

  assertEquals(response.status, 500);
  assertEquals([requestRows[0].status, requestRows[0].error_code], ['error', 'INTERNAL']);
});

Deno.test('review-plan: ohne Login → 401, GET → 405', async () => {
  const { handler } = setup();
  assertEquals((await handler(new Request('http://localhost/review-plan'))).status, 405);

  const unauthorized = createReviewPlanHandler({
    now: () => NOW,
    getEnv: () => undefined,
    authenticate: () => Promise.reject(new HttpError('AUTH_REQUIRED')),
    createReader: () => {
      throw new Error('nicht erwartet');
    },
    createWriter: () => {
      throw new Error('nicht erwartet');
    },
    callGemini: () => Promise.reject(new Error('nicht erwartet')),
    log: () => {},
  });
  assertEquals((await unauthorized(post())).status, 401);
});

Deno.test('toReviewInput: Datenbankzeilen → ReviewInput, numeric als String, eingebettete Listen', () => {
  const input = toReviewInput(makeRows(), '2026-12-03');

  assert(input);
  assertEquals(input.baseline, { kmPerWeek: 15, longestRunKm: 9, recent5kTimeS: 1650 });
  assertEquals(input.trigger.checkin, { rpe: 9, mood: 2, motivation: 3, note: 'Sehr schwer heute' });
  assertEquals(input.runs[0].checkin, null);
  assertEquals(input.runs[4].checkin?.rpe, 9);
  assertEquals(input.plan.sessions[5].planSessionId, 's-6');
});

Deno.test('toReviewInput: ohne Phasen ist die erste Einheit der Planstart; ohne Ziel null', () => {
  const rows = makeRows();
  rows.plan = { training_plan_id: 'plan-1', start_date: null };
  assertEquals(toReviewInput(rows, '2026-12-03')?.plan.startDate, '2026-11-24');

  rows.goal = null;
  assertEquals(toReviewInput(rows, '2026-12-03'), null);
});
