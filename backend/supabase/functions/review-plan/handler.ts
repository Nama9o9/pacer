/**
 * review-plan: Die KI vergleicht nach einem Check-in Ist und Soll.
 *
 * Ablauf: Login prüfen → Check-in laden (RLS) → schon bewertet? dann die
 * gespeicherte Bewertung zurückgeben → Tageslimit → Daten laden → Fakten
 * berechnen → Gemini mit Function Calling (adjust_plan / give_tip /
 * no_action) → Prüfregeln (ein Retry mit Feedback) → speichern.
 *
 * Code rechnet → KI interpretiert → Code prüft → Nutzer bestätigt:
 * adjust_plan wird als 'pending' gespeichert und nie automatisch übernommen.
 * Annehmen und Ablehnen laufen über die RPCs accept_plan_review und
 * reject_plan_review.
 *
 * Ohne aktiven Plan gibt es nichts zu vergleichen: Antwort ohne KI-Aufruf.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { AiError, type GeminiOptions, type GeminiResult } from '../_shared/ai/mod.ts';
import { errorResponse, handleCorsPreflight, HttpError, jsonResponse } from '../_shared/http/mod.ts';
import { DEFAULT_TIME_ZONE, localDateOf } from '../_shared/metrics/mod.ts';
import { PAIN_WINDOW_DAYS } from '../_shared/plan/mod.ts';
import {
  buildReviewFacts,
  REVIEW_DAILY_LIMIT,
  REVIEW_PROMPT_VERSION,
  reviewPlan,
  type ReviewStats,
} from '../_shared/review/mod.ts';
import type { AiWriter } from '../_shared/supabase/mod.ts';
import { type ReviewReader, type StoredReview, toReviewInput } from './data.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Läufe der letzten 3 Wochen: deckt die Vorwoche jeder anpassbaren Planwoche ab */
const RUNS_WINDOW_DAYS = 21;

const BODY_SCHEMA = z.object({ checkin_id: z.uuid() }).strict();

export type ReviewPlanDeps = {
  /** Aktuelle Zeit in ms; einzige Zeitquelle der Function */
  now: () => number;
  getEnv: (name: string) => string | undefined;
  authenticate: (req: Request) => Promise<{ userId: string; supabase: SupabaseClient }>;
  createReader: (supabase: SupabaseClient) => ReviewReader;
  createWriter: (userId: string) => AiWriter;
  callGemini: (options: GeminiOptions) => Promise<GeminiResult>;
  /** Eine Zeile pro Bewertung für die Logs */
  log: (entry: Record<string, unknown>) => void;
};

/** Antwort an die App: die Bewertung, oder null mit Grund, wenn nichts zu bewerten war */
export type ReviewResponse = { review: StoredReview } | { review: null; reason: 'NO_ACTIVE_PLAN' };

async function readCheckinId(req: Request): Promise<string> {
  let json: unknown;
  try {
    json = JSON.parse(await req.text());
  } catch {
    throw new HttpError('BAD_REQUEST', 'Body ist kein JSON.');
  }
  const result = BODY_SCHEMA.safeParse(json);
  if (!result.success) throw new HttpError('BAD_REQUEST', 'Body muss genau checkin_id (UUID) enthalten.');
  return result.data.checkin_id;
}

function errorCodeOf(error: unknown): string {
  return error instanceof AiError || error instanceof HttpError ? error.code : 'INTERNAL';
}

/** Zeile für ai_requests: nur Metadaten, keine Trainingsdaten */
function toRequestRow(stats: ReviewStats, model: string | null, errorCode: string | null) {
  return {
    kind: 'review',
    status: errorCode ? 'error' : 'ok',
    error_code: errorCode,
    prompt_version: REVIEW_PROMPT_VERSION,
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

export function createReviewPlanHandler(deps: ReviewPlanDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    const preflight = handleCorsPreflight(req);
    if (preflight) return preflight;

    try {
      if (req.method !== 'POST') throw new HttpError('METHOD_NOT_ALLOWED');

      const { userId, supabase } = await deps.authenticate(req);
      const checkinId = await readCheckinId(req);
      const nowMs = deps.now();
      const today = localDateOf(new Date(nowMs).toISOString(), DEFAULT_TIME_ZONE);
      const reader = deps.createReader(supabase);

      const trigger = await reader.findCheckin(checkinId);
      if (!trigger) throw new HttpError('CHECKIN_NOT_FOUND');

      // Pro Check-in genau eine Bewertung: Wiederholte Aufrufe kosten keinen KI-Aufruf
      const existing = await reader.findReviewForCheckin(checkinId);
      if (existing) return jsonResponse({ review: existing } satisfies ReviewResponse);

      // Tageslimit (rollierend 24 h), zählt auch fehlgeschlagene Bewertungen
      const recent = await reader.countReviewRequestsSince(new Date(nowMs - DAY_MS).toISOString());
      if (recent >= REVIEW_DAILY_LIMIT) {
        throw new HttpError('REVIEW_LIMIT_REACHED', `${recent} Bewertungen in 24 h.`);
      }

      const rows = await reader.loadReviewRows(
        trigger,
        new Date(nowMs - RUNS_WINDOW_DAYS * DAY_MS).toISOString(),
        new Date(nowMs - PAIN_WINDOW_DAYS * DAY_MS).toISOString(),
      );
      const input = toReviewInput(rows, today);
      if (!input) {
        deps.log({ event: 'plan_review_skipped', reason: 'NO_ACTIVE_PLAN' });
        return jsonResponse({ review: null, reason: 'NO_ACTIVE_PLAN' } satisfies ReviewResponse);
      }

      const facts = buildReviewFacts(input);
      const model = deps.getEnv('GEMINI_REVIEW_MODEL')?.trim() || undefined;
      const result = await reviewPlan(facts, deps.callGemini, model);
      const writer = deps.createWriter(userId);

      if (!result.ok) {
        await logRequest(deps, writer, result.stats, model, errorCodeOf(result.error));
        throw result.error;
      }

      const { outcome } = result;
      let planReviewId: string;
      try {
        planReviewId = await writer.savePlanReview({
          trainingPlanId: facts.trainingPlanId,
          checkinId,
          action: outcome.action,
          message: outcome.message,
          changes: outcome.changes,
          promptVersion: REVIEW_PROMPT_VERSION,
          model: result.stats.model,
        });
      } catch (error) {
        await logRequest(deps, writer, result.stats, model, errorCodeOf(error));
        throw error;
      }
      await logRequest(deps, writer, result.stats, model, null);

      const review: StoredReview = {
        plan_review_id: planReviewId,
        action: outcome.action,
        status: outcome.action === 'adjust_plan' ? 'pending' : null,
        message: outcome.message,
        changes: outcome.changes,
      };
      return jsonResponse({ review } satisfies ReviewResponse);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/**
 * Protokolliert die Bewertung in ai_requests und als Logzeile.
 * Ein Fehler beim Protokollieren darf die Antwort an die App nicht verhindern.
 */
async function logRequest(
  deps: ReviewPlanDeps,
  writer: AiWriter,
  stats: ReviewStats,
  model: string | undefined,
  errorCode: string | null,
): Promise<void> {
  const row = toRequestRow(stats, model ?? null, errorCode);
  deps.log({ event: 'plan_review', ok: !errorCode, ...row });
  try {
    await writer.insert('ai_requests', [row]);
  } catch (error) {
    const description = error instanceof Error ? error.message : String(error);
    deps.log({ event: 'ai_request_log_failed', description });
  }
}
