import { z } from 'zod';

import type { FunctionDeclaration } from '../ai/types.ts';
import { REVIEW_WINDOW_DAYS, SESSION_CHANGES } from './limits.ts';
import type { ChangeKind } from './types.ts';

/**
 * Function Calling für die Ist-Soll-Bewertung: Die KI entscheidet sich für
 * genau eine von drei Aktionen. Es gibt keinen Freitext, den der Code parsen
 * müsste; die Argumente prüft callGemini gegen diese zod-Schemas.
 *
 * Wie bei der Plangenerierung ab plan-v2 nennt die KI keine Meter, sondern
 * wählt pro Einheit eine Änderung aus SESSION_CHANGES. Die neuen Werte
 * rechnet changes.ts aus.
 */
export const ACTIONS = ['adjust_plan', 'give_tip', 'no_action'] as const;
export type ReviewAction = (typeof ACTIONS)[number];

const CHANGE_KEYS = Object.keys(SESSION_CHANGES) as [ChangeKind, ...ChangeKind[]];

export const ADJUST_PLAN_ARGS = z.object({
  begruendung: z
    .string()
    .min(1)
    .max(600)
    .describe('Für den Läufer: was du im Vergleich von Ist und Soll siehst und warum du den Plan änderst. 2–3 Sätze auf Deutsch, per Du'),
  aenderungen: z
    .array(
      z.object({
        einheit: z.string().min(1).max(10).describe('Referenz aus "anpassbareEinheiten", z. B. E2'),
        aenderung: z.enum(CHANGE_KEYS).describe('Eine der "erlaubteAenderungen" dieser Einheit'),
        text: z.string().min(1).max(200).describe('Neue kurze Beschreibung der Einheit auf Deutsch'),
      }),
    )
    .min(1)
    .max(REVIEW_WINDOW_DAYS)
    .describe('Höchstens eine Änderung pro Einheit'),
});

export const GIVE_TIP_ARGS = z.object({
  tipp: z
    .string()
    .min(1)
    .max(600)
    .describe('Hinweis oder Tipp für den Läufer, 1–3 Sätze auf Deutsch, per Du. Der Plan bleibt unverändert'),
});

export const NO_ACTION_ARGS = z.object({
  begruendung: z
    .string()
    .min(1)
    .max(300)
    .describe('Kurze Rückmeldung an den Läufer, 1–2 Sätze auf Deutsch, per Du'),
});

export type AdjustPlanArgs = z.infer<typeof ADJUST_PLAN_ARGS>;
export type ProposedChange = AdjustPlanArgs['aenderungen'][number];

/** Entscheidung der KI nach der Prüfung durch callGemini */
export type ReviewDecision =
  | { action: 'adjust_plan'; args: AdjustPlanArgs }
  | { action: 'give_tip'; args: z.infer<typeof GIVE_TIP_ARGS> }
  | { action: 'no_action'; args: z.infer<typeof NO_ACTION_ARGS> };

/**
 * Die Funktionen, die die KI aufrufen darf. adjust_plan gibt es nur, wenn
 * es überhaupt anpassbare Einheiten gibt; sonst kann die KI nichts ändern.
 */
export function buildReviewFunctions(hasAdjustableSessions: boolean): FunctionDeclaration[] {
  const adjust: FunctionDeclaration = {
    name: 'adjust_plan',
    description:
      'Schlägt Änderungen an kommenden Einheiten vor, weil Ist und Soll so voneinander abweichen, dass der Plan angepasst werden sollte. Der Läufer muss den Vorschlag bestätigen.',
    parameters: ADJUST_PLAN_ARGS,
  };
  const tip: FunctionDeclaration = {
    name: 'give_tip',
    description: 'Gibt einen Hinweis oder Tipp. Der Plan bleibt, wie er ist.',
    parameters: GIVE_TIP_ARGS,
  };
  const none: FunctionDeclaration = {
    name: 'no_action',
    description: 'Alles im Rahmen: kein Hinweis und keine Änderung nötig.',
    parameters: NO_ACTION_ARGS,
  };
  return hasAdjustableSessions ? [adjust, tip, none] : [tip, none];
}
