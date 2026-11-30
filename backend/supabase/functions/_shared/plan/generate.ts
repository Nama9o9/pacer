/**
 * Ablauf der Plangenerierung: Gemini mit Response-Schema (Entscheidungen) →
 * Code rechnet die Meter (distances.ts) → Prüfregeln → bei Verstößen genau
 * ein Retry mit den Verstößen als Feedback.
 *
 * Reine Ablaufsteuerung: Gemini wird übergeben (in Tests gemockt),
 * gespeichert wird woanders.
 */
import { AiError } from '../ai/errors.ts';
import type { ChatMessage, GeminiOptions, GeminiResult, TokenUsage } from '../ai/types.ts';
import { MAX_GENERATIONS, PLAN_TIMEOUT_MS } from './limits.ts';
import { buildFeedbackMessage, buildPlanUserMessage, PLAN_SYSTEM_INSTRUCTION } from './prompt.ts';
import { checkWeeks, computeDistances } from './distances.ts';
import { validatePlan } from './rules.ts';
import { type ComputedPlan, type GeneratedPlan, PLAN_SCHEMA } from './schema.ts';
import type { PlanFacts, ViolationCode } from './types.ts';

/** Kennzahlen für Logs und ai_requests; keine Trainingsdaten */
export type PlanGenerationStats = {
  /** Anzahl der Gemini-Aufrufe, die eine Antwort geliefert haben oder versucht wurden */
  generations: number;
  /** Codes aller verletzten Regeln über alle Generierungen, ohne Duplikate */
  violationCodes: ViolationCode[];
  usage: TokenUsage;
  durationMs: number;
  /** Modellversion laut letzter Antwort, null wenn keine Antwort kam */
  model: string | null;
};

export type PlanGenerationResult =
  | { ok: true; plan: ComputedPlan; stats: PlanGenerationStats }
  | { ok: false; error: unknown; stats: PlanGenerationStats };

const EMPTY_USAGE: TokenUsage = { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 };

function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    thoughtsTokens: a.thoughtsTokens + b.thoughtsTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

/**
 * Erzeugt einen geprüften Plan oder liefert den Fehler samt Kennzahlen.
 * Wirft nie, damit der Aufrufer auch im Fehlerfall protokollieren kann.
 *
 * @param model optional, z. B. aus GEMINI_PLAN_MODEL
 */
export async function generatePlan(
  facts: PlanFacts,
  callGemini: (options: GeminiOptions) => Promise<GeminiResult>,
  model?: string,
): Promise<PlanGenerationResult> {
  const messages: ChatMessage[] = [{ role: 'user', content: buildPlanUserMessage(facts) }];
  const violationCodes = new Set<ViolationCode>();
  const stats: PlanGenerationStats = { generations: 0, violationCodes: [], usage: EMPTY_USAGE, durationMs: 0, model: null };
  const finish = () => ({ ...stats, violationCodes: [...violationCodes] });

  for (let generation = 1; generation <= MAX_GENERATIONS; generation++) {
    stats.generations = generation;

    let result: GeminiResult;
    try {
      result = await callGemini({
        label: 'generate-plan',
        systemInstruction: PLAN_SYSTEM_INSTRUCTION,
        messages,
        responseSchema: PLAN_SCHEMA,
        timeoutMs: PLAN_TIMEOUT_MS,
        model,
      });
    } catch (error) {
      return { ok: false, error, stats: finish() };
    }

    stats.usage = addUsage(stats.usage, result.usage);
    stats.durationMs += result.durationMs;
    stats.model = result.model;

    // callGemini hat die Antwort schon gegen PLAN_SCHEMA geprüft
    const generated = result.data as GeneratedPlan;
    // Ohne vollständige Wochen lassen sich keine Meter berechnen
    const weekViolations = checkWeeks(generated, facts);
    const plan = weekViolations.length === 0 ? computeDistances(generated, facts) : null;
    const violations = plan ? validatePlan(plan, facts) : weekViolations;
    if (plan && violations.length === 0) {
      return { ok: true, plan, stats: finish() };
    }

    violations.forEach((violation) => violationCodes.add(violation.code));
    // Für den Retry: eigene Antwort + Liste der Verstöße
    messages.push({ role: 'assistant', content: result.text }, { role: 'user', content: buildFeedbackMessage(violations) });
  }

  const codes = [...violationCodes].join(', ');
  return {
    ok: false,
    error: new AiError('AI_INVALID_OUTPUT', `Plan verletzt auch nach dem Retry Prüfregeln (${codes}).`),
    stats: finish(),
  };
}

/** Plan im Format für den RPC save_generated_plan (Spaltennamen wie in der Datenbank) */
export function toSavePayload(plan: ComputedPlan) {
  return {
    rationale: plan.begruendung,
    phases: plan.phasen.map((phase) => ({
      name: phase.name,
      focus: phase.fokus,
      start_date: phase.start,
      end_date: phase.ende,
    })),
    sessions: plan.sessions.map((session) => ({
      session_date: session.datum,
      session_type: session.typ,
      target_distance_m: session.distanzM,
      // Ab plan-v2 nur Distanz und Pace; die Dauer ergibt sich daraus
      target_duration_s: null,
      target_pace_min_s_per_km: session.paceMin,
      target_pace_max_s_per_km: session.paceMax,
      description: session.text,
    })),
  };
}

export type SavePlanPayload = ReturnType<typeof toSavePayload>;
