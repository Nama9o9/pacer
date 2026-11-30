/**
 * generate-plan: erzeugt einen KI-Trainingsplan als Entwurf.
 *
 * Ablauf: Login prüfen → Tageslimit → Daten mit User-JWT laden →
 * Fakten berechnen → Gemini mit Response-Schema → Prüfregeln (ein Retry
 * mit Feedback) → als draft speichern → Plan-ID und Begründung zurückgeben.
 * Aktiv wird der Plan erst, wenn der User ihn übernimmt (RPC activate_training_plan).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { AiError, type GeminiOptions, type GeminiResult } from '../_shared/ai/mod.ts';
import { errorResponse, handleCorsPreflight, HttpError, jsonResponse } from '../_shared/http/mod.ts';
import { DEFAULT_TIME_ZONE, localDateOf } from '../_shared/metrics/mod.ts';
import {
  buildPlanFacts,
  DAILY_GENERATION_LIMIT,
  generatePlan,
  PAIN_WINDOW_DAYS,
  PLAN_PROMPT_VERSION,
  type PlanGenerationStats,
  toSavePayload,
} from '../_shared/plan/mod.ts';
import type { AiWriter } from '../_shared/supabase/mod.ts';
import type { PlanReader } from './data.ts';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Läufe der letzten 5 Wochen laden, damit die letzten 4 Kalenderwochen vollständig sind */
const ACTIVITIES_WINDOW_DAYS = 35;

/** Request-Body: höchstens die goal_id, sonst nichts */
const BODY_SCHEMA = z.object({ goal_id: z.uuid().optional() }).strict();

export type GeneratePlanDeps = {
  /** Aktuelle Zeit in ms; einzige Zeitquelle der Function */
  now: () => number;
  getEnv: (name: string) => string | undefined;
  authenticate: (req: Request) => Promise<{ userId: string; supabase: SupabaseClient }>;
  createReader: (supabase: SupabaseClient) => PlanReader;
  createWriter: (userId: string) => AiWriter;
  callGemini: (options: GeminiOptions) => Promise<GeminiResult>;
  /** Eine Zeile pro Generierung für die Logs */
  log: (entry: Record<string, unknown>) => void;
};

/** Leerer Body ist erlaubt; sonst nur { goal_id } */
async function readGoalId(req: Request): Promise<string | null> {
  const text = await req.text();
  if (text.trim() === '') return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new HttpError('BAD_REQUEST', 'Body ist kein JSON.');
  }
  const result = BODY_SCHEMA.safeParse(json);
  if (!result.success) throw new HttpError('BAD_REQUEST', 'Body darf höchstens goal_id (UUID) enthalten.');
  return result.data.goal_id ?? null;
}

function errorCodeOf(error: unknown): string {
  return error instanceof AiError || error instanceof HttpError ? error.code : 'INTERNAL';
}

/** Zeile für ai_requests: nur Metadaten, keine Trainingsdaten */
function toRequestRow(stats: PlanGenerationStats, model: string | null, errorCode: string | null) {
  return {
    kind: 'plan',
    status: errorCode ? 'error' : 'ok',
    error_code: errorCode,
    prompt_version: PLAN_PROMPT_VERSION,
    ai_model: stats.model ?? model,
    duration_ms: stats.durationMs,
    prompt_tokens: stats.usage.promptTokens,
    output_tokens: stats.usage.outputTokens,
    thoughts_tokens: stats.usage.thoughtsTokens,
    total_tokens: stats.usage.totalTokens,
    generations: stats.generations,
    violation_codes: stats.violationCodes,
  };
}

export function createGeneratePlanHandler(deps: GeneratePlanDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    const preflight = handleCorsPreflight(req);
    if (preflight) return preflight;

    try {
      if (req.method !== 'POST') throw new HttpError('METHOD_NOT_ALLOWED');

      const { userId, supabase } = await deps.authenticate(req);
      const goalId = await readGoalId(req);
      const nowMs = deps.now();
      const today = localDateOf(new Date(nowMs).toISOString(), DEFAULT_TIME_ZONE);
      const reader = deps.createReader(supabase);

      // Tageslimit (rollierend 24 h), zählt auch fehlgeschlagene Generierungen
      const recent = await reader.countPlanRequestsSince(new Date(nowMs - DAY_MS).toISOString());
      if (recent >= DAILY_GENERATION_LIMIT) {
        throw new HttpError('DAILY_LIMIT_REACHED', `${recent} Generierungen in 24 h.`);
      }

      const loaded = await reader.loadPlanInput(
        goalId,
        new Date(nowMs - PAIN_WINDOW_DAYS * DAY_MS).toISOString(),
        new Date(nowMs - ACTIVITIES_WINDOW_DAYS * DAY_MS).toISOString(),
      );
      if (!loaded) throw new HttpError('GOAL_NOT_FOUND');

      const facts = buildPlanFacts({ today, ...loaded });
      const model = deps.getEnv('GEMINI_PLAN_MODEL')?.trim() || undefined;
      const result = await generatePlan(facts, deps.callGemini, model);
      const writer = deps.createWriter(userId);

      let errorCode: string | null = result.ok ? null : errorCodeOf(result.error);
      let planId: string | null = null;
      if (result.ok) {
        try {
          planId = await writer.saveGeneratedPlan(facts.goalId, toSavePayload(result.plan), {
            promptVersion: PLAN_PROMPT_VERSION,
            model: result.stats.model,
          });
        } catch (error) {
          errorCode = errorCodeOf(error);
          await logRequest(deps, writer, result.stats, model, errorCode);
          throw error;
        }
      }

      await logRequest(deps, writer, result.stats, model, errorCode);
      if (!result.ok) throw result.error;

      return jsonResponse({ planId, rationale: result.plan.begruendung });
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/**
 * Protokolliert die Generierung in ai_requests und als Logzeile.
 * Ein Fehler beim Protokollieren darf die Antwort an die App nicht verhindern.
 */
async function logRequest(
  deps: GeneratePlanDeps,
  writer: AiWriter,
  stats: PlanGenerationStats,
  model: string | undefined,
  errorCode: string | null,
): Promise<void> {
  const row = toRequestRow(stats, model ?? null, errorCode);
  deps.log({ event: 'plan_generation', ok: !errorCode, ...row });
  try {
    await writer.insert('ai_requests', [row]);
  } catch (error) {
    const description = error instanceof Error ? error.message : String(error);
    deps.log({ event: 'ai_request_log_failed', description });
  }
}
