/**
 * coach-chat: Chat mit dem KI-Coach.
 *
 * Ablauf: Login prüfen → Nachricht prüfen → Tageslimit → Kontext und Verlauf
 * der Unterhaltung mit User-JWT laden → Gemini (Kontext in der System-Instruktion,
 * Verlauf als Gesprächshistorie) → ggf. neue Unterhaltung anlegen → Nachricht
 * des Users und Antwort des Coachs speichern → Unterhaltung und beide
 * gespeicherten Nachrichten zurückgeben.
 *
 * Ohne conversation_id beginnt eine neue Unterhaltung; sie wird erst nach der
 * Antwort von Gemini angelegt, damit keine leeren Chats entstehen.
 * Mit plan_review_id (Frage zu einem Tipp auf „Heute“) beginnt der neue Chat
 * mit dieser Rückmeldung als erster Nachricht des Coachs. Inhaltlich kennt der
 * Coach seine letzten Rückmeldungen ohnehin aus dem Kontext.
 *
 * Gespeichert wird nur, wenn Gemini geantwortet hat. So enthält der Verlauf
 * nie eine Frage ohne Antwort; die App behält die Nachricht im Eingabefeld.
 * Beide Nachrichten schreibt die Function (Secret Key, siehe aiWriter.ts),
 * der Client darf coach_messages nur lesen.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { AiError, type GeminiOptions, type GeminiResult, type TokenUsage } from '../_shared/ai/mod.ts';
import {
  buildChatContext,
  buildChatHistory,
  buildChatSystemInstruction,
  CHAT_DAILY_LIMIT,
  conversationTitle,
  CHAT_HISTORY_MESSAGES,
  CHAT_MAX_MESSAGE_CHARS,
  CHAT_PAIN_WINDOW_DAYS,
  CHAT_PROMPT_VERSION,
  CHAT_RECENT_RUN_DAYS,
  CHAT_REVIEW_DAYS,
  CHAT_TIMEOUT_MS,
} from '../_shared/chat/mod.ts';
import { errorResponse, handleCorsPreflight, HttpError, jsonResponse } from '../_shared/http/mod.ts';
import { DEFAULT_TIME_ZONE, localDateOf } from '../_shared/metrics/mod.ts';
import type { AiWriter } from '../_shared/supabase/mod.ts';
import type { ChatReader } from './data.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Obergrenze der Datenbank für coach_messages.content */
const MAX_STORED_CHARS = 4000;

/**
 * Request-Body: die Nachricht und optional die Unterhaltung (ohne: neuer Chat)
 * oder die Rückmeldung des Coachs, mit der ein neuer Chat beginnt (nicht beides)
 */
const BODY_SCHEMA = z
  .object({ message: z.string(), conversation_id: z.uuid().optional(), plan_review_id: z.uuid().optional() })
  .strict()
  .refine((body) => !(body.conversation_id && body.plan_review_id));

export type CoachChatDeps = {
  /** Aktuelle Zeit in ms; einzige Zeitquelle der Function */
  now: () => number;
  authenticate: (req: Request) => Promise<{ userId: string; supabase: SupabaseClient }>;
  createReader: (supabase: SupabaseClient) => ChatReader;
  createWriter: (userId: string) => AiWriter;
  callGemini: (options: GeminiOptions) => Promise<GeminiResult>;
  log: (entry: Record<string, unknown>) => void;
};

/** Liest und prüft den Body; leere oder zu lange Nachricht → MESSAGE_INVALID */
async function readBody(
  req: Request,
): Promise<{ message: string; conversationId: string | null; planReviewId: string | null }> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError('BAD_REQUEST', 'Body ist kein JSON.');
  }
  const result = BODY_SCHEMA.safeParse(json);
  if (!result.success) {
    throw new HttpError(
      'BAD_REQUEST',
      'Body darf nur message (Text) und entweder conversation_id oder plan_review_id (UUID) enthalten.',
    );
  }
  const message = result.data.message.trim();
  if (message.length === 0 || message.length > CHAT_MAX_MESSAGE_CHARS) {
    throw new HttpError('MESSAGE_INVALID', `Nachricht mit ${message.length} Zeichen.`);
  }
  return { message, conversationId: result.data.conversation_id ?? null, planReviewId: result.data.plan_review_id ?? null };
}

function errorCodeOf(error: unknown): string {
  return error instanceof AiError || error instanceof HttpError ? error.code : 'INTERNAL';
}

const NO_USAGE: TokenUsage = { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 };

/** Zeile für ai_requests: nur Metadaten, keine Nachrichten */
function toRequestRow(result: GeminiResult | null, errorCode: string | null) {
  const usage = result?.usage ?? NO_USAGE;
  return {
    kind: 'chat',
    status: errorCode ? 'error' : 'ok',
    error_code: errorCode,
    prompt_version: CHAT_PROMPT_VERSION,
    ai_model: result?.model ?? null,
    duration_ms: result?.durationMs ?? null,
    prompt_tokens: usage.promptTokens,
    output_tokens: usage.outputTokens,
    thoughts_tokens: usage.thoughtsTokens,
    total_tokens: usage.totalTokens,
    generations: 1,
    violation_codes: [],
  };
}

export function createCoachChatHandler(deps: CoachChatDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    const preflight = handleCorsPreflight(req);
    if (preflight) return preflight;

    try {
      if (req.method !== 'POST') throw new HttpError('METHOD_NOT_ALLOWED');

      const { userId, supabase } = await deps.authenticate(req);
      const { message, conversationId, planReviewId } = await readBody(req);
      const requestMs = deps.now();
      const today = localDateOf(new Date(requestMs).toISOString(), DEFAULT_TIME_ZONE);
      const reader = deps.createReader(supabase);

      // Tageslimit (rollierend 24 h), zählt auch fehlgeschlagene Aufrufe
      const recent = await reader.countChatRequestsSince(new Date(requestMs - DAY_MS).toISOString());
      if (recent >= CHAT_DAILY_LIMIT) throw new HttpError('CHAT_LIMIT_REACHED', `${recent} Nachrichten in 24 h.`);

      // Bestehende Unterhaltung: muss dem User gehören (RLS), sonst CONVERSATION_NOT_FOUND
      const existing = conversationId ? await reader.findConversation(conversationId) : null;
      if (conversationId && !existing) throw new HttpError('CONVERSATION_NOT_FOUND');

      // Frage zu einer Rückmeldung: muss dem User gehören (RLS), sonst REVIEW_NOT_FOUND
      const review = planReviewId ? await reader.findPlanReview(planReviewId) : null;
      if (planReviewId && !review) throw new HttpError('REVIEW_NOT_FOUND');

      const [input, stored] = await Promise.all([
        reader.loadChatInput(
          new Date(requestMs - CHAT_RECENT_RUN_DAYS * DAY_MS).toISOString(),
          new Date(requestMs - CHAT_PAIN_WINDOW_DAYS * DAY_MS).toISOString(),
          new Date(requestMs - CHAT_REVIEW_DAYS * DAY_MS).toISOString(),
        ),
        existing ? reader.loadHistory(existing.coach_conversation_id, CHAT_HISTORY_MESSAGES) : Promise.resolve([]),
      ]);

      const writer = deps.createWriter(userId);
      let result: GeminiResult | null = null;
      try {
        result = await deps.callGemini({
          label: 'coach-chat',
          systemInstruction: buildChatSystemInstruction(buildChatContext({ today, ...input })),
          messages: buildChatHistory(stored, message),
          timeoutMs: CHAT_TIMEOUT_MS,
        });
        const reply = result.text.trim();
        if (reply.length > MAX_STORED_CHARS) {
          throw new AiError('AI_INVALID_OUTPUT', `Antwort mit ${reply.length} Zeichen ist zu lang.`);
        }

        // Neuer Chat: erst jetzt anlegen, Titel aus der ersten Frage
        const conversation = existing ?? await createConversation(writer, message, requestMs);

        // Eigene Zeitstempel, damit die Reihenfolge Frage → Antwort eindeutig ist
        const answeredMs = Math.max(deps.now(), requestMs + 1);
        const conversationColumn = { coach_conversation_id: conversation.coach_conversation_id };
        // Rückmeldung zuerst, mit ihrem eigenen Zeitpunkt: So steht sie oben im Chat
        const reviewMessage = review
          ? [{ ...conversationColumn, role: 'assistant', content: review.message, created_at: review.created_at }]
          : [];
        const saved = await writer.insert('coach_messages', [
          ...reviewMessage,
          { ...conversationColumn, role: 'user', content: message, created_at: new Date(requestMs).toISOString() },
          { ...conversationColumn, role: 'assistant', content: reply, created_at: new Date(answeredMs).toISOString() },
        ]);

        await logRequest(deps, writer, result, null);
        return jsonResponse({
          conversation,
          messages: saved.map((row) => ({
            coach_message_id: row.coach_message_id,
            role: row.role,
            content: row.content,
            created_at: row.created_at,
          })),
        });
      } catch (error) {
        await logRequest(deps, writer, result, errorCodeOf(error));
        throw error;
      }
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** Legt eine neue Unterhaltung an (Secret Key über den Writer) */
async function createConversation(writer: AiWriter, firstMessage: string, requestMs: number) {
  const iso = new Date(requestMs).toISOString();
  const [row] = await writer.insert('coach_conversations', [
    { title: conversationTitle(firstMessage), created_at: iso, last_message_at: iso },
  ]);
  return { coach_conversation_id: row.coach_conversation_id as string, title: row.title as string };
}

/**
 * Protokolliert den Aufruf in ai_requests und als Logzeile.
 * Ein Fehler beim Protokollieren darf die Antwort an die App nicht verhindern.
 */
async function logRequest(deps: CoachChatDeps, writer: AiWriter, result: GeminiResult | null, errorCode: string | null) {
  const row = toRequestRow(result, errorCode);
  deps.log({ event: 'chat_message', ok: !errorCode, ...row });
  try {
    await writer.insert('ai_requests', [row]);
  } catch (error) {
    deps.log({ event: 'ai_request_log_failed', description: error instanceof Error ? error.message : String(error) });
  }
}
