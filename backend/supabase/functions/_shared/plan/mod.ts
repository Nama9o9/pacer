// Einstiegspunkt für Edge Functions: Functions importieren dieses Modul statt der Einzeldateien.
// Hinweis: Hier kein Beispiel-Import mit from und Anführungszeichen hinschreiben. Die Supabase CLI
// liest Importe per Textsuche und würde ihn sonst auch im Kommentar auflösen.
export * from './limits.ts';
export { buildPlanFacts } from './facts.ts';
export { PLAN_SCHEMA } from './schema.ts';
export type { ComputedPlan, ComputedSession, GeneratedPlan, GeneratedPhase, GeneratedSession } from './schema.ts';
export { checkWeeks, computeDistances } from './distances.ts';
export { validatePlan } from './rules.ts';
export { PLAN_PROMPT_VERSION } from './prompt.ts';
export { generatePlan, toSavePayload } from './generate.ts';
export type { PlanGenerationResult, PlanGenerationStats, SavePlanPayload } from './generate.ts';
export type * from './types.ts';
