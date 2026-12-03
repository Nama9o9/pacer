/**
 * Ablauf der Ist-Soll-Bewertung: Gemini mit Function Calling (genau eine
 * von drei Aktionen) → Prüfregeln → bei Verstößen genau ein Retry mit den
 * Verstößen als Feedback → Code rechnet die neuen Werte.
 *
 * Reine Ablaufsteuerung: Gemini wird übergeben (in Tests gemockt),
 * gespeichert wird woanders.
 */
import { AiError } from '../ai/errors.ts';
import type { ChatMessage, GeminiOptions, GeminiResult, TokenUsage } from '../ai/types.ts';
import { applyChange, type ComputedChange, toSessionValues } from './changes.ts';
import { REVIEW_MAX_GENERATIONS, REVIEW_TIMEOUT_MS } from './limits.ts';
import { buildReviewFeedbackMessage, buildReviewUserMessage, REVIEW_SYSTEM_INSTRUCTION } from './prompt.ts';
import { validateDecision } from './rules.ts';
import { buildReviewFunctions, type ReviewAction, type ReviewDecision } from './schema.ts';
import type { ReviewFacts, ReviewViolation, ReviewViolationCode } from './types.ts';

/** Kennzahlen für Logs und ai_requests; keine Trainingsdaten */
export type ReviewStats = {
  generations: number;
  violationCodes: ReviewViolationCode[];
  usage: TokenUsage;
  durationMs: number;
  model: string | null;
};

/** Geprüftes Ergebnis, bereit zum Speichern */
export type ReviewOutcome = {
  action: ReviewAction;
  /** Text für den Läufer: Begründung bzw. Tipp */
  message: string;
  /** Nur bei adjust_plan, sonst leer */
  changes: ComputedChange[];
};

export type ReviewResult =
  | { ok: true; outcome: ReviewOutcome; stats: ReviewStats }
  | { ok: false; error: unknown; stats: ReviewStats };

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
 * Liest genau einen Funktionsaufruf aus der Antwort. Die Argumente hat
 * callGemini schon gegen das Schema der Funktion geprüft.
 */
export function readDecision(result: GeminiResult): ReviewDecision | ReviewViolation {
  if (result.functionCalls.length === 0) {
    return { code: 'NO_FUNCTION_CALL', message: 'Du hast keine Funktion aufgerufen.' };
  }
  if (result.functionCalls.length > 1) {
    return { code: 'MULTIPLE_CALLS', message: 'Du hast mehrere Funktionen aufgerufen, erlaubt ist genau eine.' };
  }
  const [call] = result.functionCalls;
  return { action: call.name, args: call.args } as ReviewDecision;
}

/** Geprüfte Entscheidung → Ergebnis mit berechneten Änderungen */
export function toOutcome(decision: ReviewDecision, facts: ReviewFacts): ReviewOutcome {
  switch (decision.action) {
    case 'adjust_plan':
      return {
        action: 'adjust_plan',
        message: decision.args.begruendung,
        changes: decision.args.aenderungen.map((proposal) => {
          // validateDecision hat sichergestellt, dass es die Referenz gibt
          const { session } = facts.adjustable.find((item) => item.ref === proposal.einheit.trim())!;
          return {
            plan_session_id: session.planSessionId,
            session_date: session.date,
            change: proposal.aenderung,
            before: toSessionValues(session),
            after: toSessionValues(applyChange(session, proposal.aenderung, proposal.text, facts)),
          };
        }),
      };
    case 'give_tip':
      return { action: 'give_tip', message: decision.args.tipp, changes: [] };
    case 'no_action':
      return { action: 'no_action', message: decision.args.begruendung, changes: [] };
  }
}

/**
 * Bewertet Ist gegen Soll und liefert ein geprüftes Ergebnis oder den Fehler
 * samt Kennzahlen. Wirft nie, damit der Aufrufer auch im Fehlerfall
 * protokollieren kann. Ungültige Vorschläge werden verworfen, nicht repariert.
 *
 * @param model optional, z. B. aus GEMINI_REVIEW_MODEL
 */
export async function reviewPlan(
  facts: ReviewFacts,
  callGemini: (options: GeminiOptions) => Promise<GeminiResult>,
  model?: string,
): Promise<ReviewResult> {
  const messages: ChatMessage[] = [{ role: 'user', content: buildReviewUserMessage(facts) }];
  const functionDeclarations = buildReviewFunctions(facts.adjustable.length > 0);
  const violationCodes = new Set<ReviewViolationCode>();
  const stats: ReviewStats = { generations: 0, violationCodes: [], usage: EMPTY_USAGE, durationMs: 0, model: null };
  const finish = () => ({ ...stats, violationCodes: [...violationCodes] });

  for (let generation = 1; generation <= REVIEW_MAX_GENERATIONS; generation++) {
    stats.generations = generation;

    let result: GeminiResult;
    try {
      result = await callGemini({
        label: 'review-plan',
        systemInstruction: REVIEW_SYSTEM_INSTRUCTION,
        messages,
        functionDeclarations,
        // Erzwingt einen Funktionsaufruf statt einer Textantwort
        functionCallingMode: 'ANY',
        timeoutMs: REVIEW_TIMEOUT_MS,
        model,
      });
    } catch (error) {
      return { ok: false, error, stats: finish() };
    }

    stats.usage = addUsage(stats.usage, result.usage);
    stats.durationMs += result.durationMs;
    stats.model = result.model;

    const decision = readDecision(result);
    const violations = 'code' in decision ? [decision] : validateDecision(decision, facts);
    if (violations.length === 0 && !('code' in decision)) {
      return { ok: true, outcome: toOutcome(decision, facts), stats: finish() };
    }

    violations.forEach((violation) => violationCodes.add(violation.code));
    // Für den Retry: eigene Entscheidung als Text + Liste der Verstöße
    const ownAnswer = result.functionCalls.length > 0
      ? JSON.stringify(result.functionCalls.map((call) => ({ funktion: call.name, argumente: call.args })))
      : result.text;
    messages.push({ role: 'assistant', content: ownAnswer }, { role: 'user', content: buildReviewFeedbackMessage(violations) });
  }

  const codes = [...violationCodes].join(', ');
  return {
    ok: false,
    error: new AiError('AI_INVALID_OUTPUT', `Vorschlag verletzt auch nach dem Retry Prüfregeln (${codes}).`),
    stats: finish(),
  };
}
