/**
 * Prüfregeln für Vorschläge der KI (Schritt 3: Code prüft).
 *
 * Harte Sicherheitsgrenzen, die unabhängig von der KI gelten. Sie bewerten
 * nicht den Lauf, sondern nur, ob ein Vorschlag erlaubt ist. Ungültige
 * Vorschläge werden verworfen, nicht repariert; die Verstöße gehen als
 * Feedback an die KI (ein Retry).
 *
 * Alle Funktionen sind rein und verändern ihre Eingaben nicht.
 */
import { formatKm } from '../chat/format.ts';
import { MAX_WEEKLY_INCREASE } from '../plan/limits.ts';
import { applyChange, scaledDistance, sessionsAfter } from './changes.ts';
import { INCREASING_CHANGES } from './limits.ts';
import type { ReviewDecision } from './schema.ts';
import type { ChangeKind, PlanSession, ReviewFacts, ReviewViolation } from './types.ts';

/** Teil der Fakten, den die Regeln brauchen; facts.ts ruft sie auf, bevor adjustable feststeht */
export type RuleFacts = Pick<
  ReviewFacts,
  'weeks' | 'baseWeeklyVolumeM' | 'longRunCapM' | 'painLimitReached' | 'easyPace'
>;

const isIncreasing = (kind: ChangeKind) => (INCREASING_CHANGES as readonly string[]).includes(kind);

/** Geplanter Umfang ohne Wettkampf und Ruhetage zwischen from und to (einschließlich) */
export function plannedVolumeM(sessions: readonly PlanSession[], from: string, to: string): number {
  return sessions
    .filter((session) => session.date >= from && session.date <= to && session.type !== 'race' && session.type !== 'rest')
    .reduce((sum, session) => sum + (session.distanceM ?? 0), 0);
}

/** Planwoche, in der das Datum liegt, sonst undefined */
function weekOf(date: string, facts: RuleFacts) {
  return facts.weeks.find((week) => week.from <= date && date <= week.to);
}

/**
 * Bezugsumfang für die Wochenregel („Vorwoche“):
 * - Planwoche 1: Ausgangsumfang aus dem Onboarding, wie bei der Plangenerierung
 * - Vorwoche abgeschlossen: tatsächlich gelaufener Umfang (Ist)
 * - Vorwoche läuft noch oder liegt in der Zukunft: geplanter Umfang (Soll)
 */
export function referenceVolumeM(weekNr: number, sessions: readonly PlanSession[], facts: RuleFacts): number {
  if (weekNr <= 1) return facts.baseWeeklyVolumeM;
  const previous = facts.weeks[weekNr - 2];
  return previous.isComplete ? previous.actualM : plannedVolumeM(sessions, previous.from, previous.to);
}

/** Änderungen, die zum Typ der Einheit passen (ohne Wochen- und Schmerzregel) */
export function changesForType(session: PlanSession): ChangeKind[] {
  const kinds: ChangeKind[] = [];
  const hasDistance = session.distanceM !== null;
  if (hasDistance && scaledDistance(session.distanceM, 'kuerzen_leicht') !== null) kinds.push('kuerzen_leicht');
  if (hasDistance && scaledDistance(session.distanceM, 'kuerzen_stark') !== null) kinds.push('kuerzen_stark');
  if (hasDistance) kinds.push('verlaengern');
  if (session.type === 'tempo' || session.type === 'interval') kinds.push('lockerer');
  kinds.push('streichen');
  return kinds;
}

/**
 * Regeln für Änderungen, die den Umfang erhöhen: kein Steigern bei Schmerz
 * ab PAIN_THRESHOLD, keine Einheit über longRunCapM, Wochenumfang höchstens
 * MAX_WEEKLY_INCREASE über dem Bezugsumfang.
 * @param after die geänderte Einheit
 * @param allSessions alle Einheiten des Plans mit allen Änderungen
 */
function checkIncrease(
  ref: string,
  after: PlanSession,
  allSessions: readonly PlanSession[],
  facts: RuleFacts,
): ReviewViolation[] {
  const violations: ReviewViolation[] = [];
  if (facts.painLimitReached) {
    violations.push({
      code: 'PAIN_NO_INCREASE',
      message: `${ref}: Wegen der Beschwerden darf der Umfang nicht steigen. Wähle eine reduzierende Änderung oder give_tip.`,
    });
  }
  if (after.distanceM !== null && after.distanceM > facts.longRunCapM) {
    violations.push({
      code: 'LONG_RUN',
      message: `${ref}: Nach dem Verlängern wäre die Einheit ${formatKm(after.distanceM)} lang, erlaubt sind höchstens ${formatKm(facts.longRunCapM)}.`,
    });
  }
  const week = weekOf(after.date, facts);
  if (week) {
    const planned = plannedVolumeM(allSessions, week.from, week.to);
    const limit = Math.floor(referenceVolumeM(week.nr, allSessions, facts) * (1 + MAX_WEEKLY_INCREASE));
    if (planned > limit) {
      violations.push({
        code: 'WEEKLY_VOLUME',
        message: `${ref}: Planwoche ${week.nr} hätte dann ${formatKm(planned)}, erlaubt sind höchstens ${formatKm(limit)} (+${Math.round(MAX_WEEKLY_INCREASE * 100)} % gegenüber der Vorwoche).`,
      });
    }
  }
  return violations;
}

/**
 * Erlaubte Änderungen einer Einheit, jeweils für die Änderung allein geprüft.
 * Steht im Kontext, damit die KI nur Erlaubtes wählt; validateDecision prüft
 * danach trotzdem die Kombination aller Änderungen.
 */
export function allowedChanges(
  session: PlanSession,
  sessions: readonly PlanSession[],
  facts: RuleFacts,
): ChangeKind[] {
  return changesForType(session).filter((kind) => {
    if (!isIncreasing(kind)) return true;
    // Text ist für die Prüfung egal
    const after = applyChange(session, kind, '', facts);
    return checkIncrease('', after, sessionsAfter(sessions, [after]), facts).length === 0;
  });
}

/**
 * Prüft die Entscheidung der KI. Leere Liste = Vorschlag ist erlaubt.
 * give_tip und no_action ändern nichts und sind immer erlaubt.
 */
export function validateDecision(decision: ReviewDecision, facts: ReviewFacts): ReviewViolation[] {
  if (decision.action !== 'adjust_plan') return [];

  const violations: ReviewViolation[] = [];
  const seen = new Set<string>();
  const changed: { ref: string; kind: ChangeKind; after: PlanSession }[] = [];

  for (const proposal of decision.args.aenderungen) {
    const ref = proposal.einheit.trim();
    const adjustable = facts.adjustable.find((item) => item.ref === ref);
    if (!adjustable) {
      const refs = facts.adjustable.map((item) => item.ref).join(', ');
      violations.push({ code: 'UNKNOWN_SESSION', message: `${ref} gibt es nicht. Anpassbar sind nur: ${refs}.` });
      continue;
    }
    if (seen.has(ref)) {
      violations.push({ code: 'DUPLICATE_SESSION', message: `${ref} kommt mehrfach vor. Höchstens eine Änderung pro Einheit.` });
      continue;
    }
    seen.add(ref);

    const forType = changesForType(adjustable.session);
    if (!forType.includes(proposal.aenderung)) {
      violations.push({
        code: 'CHANGE_NOT_ALLOWED',
        message: `${ref}: "${proposal.aenderung}" passt nicht zu dieser Einheit. Möglich sind: ${forType.join(', ')}.`,
      });
      continue;
    }
    changed.push({ ref, kind: proposal.aenderung, after: applyChange(adjustable.session, proposal.aenderung, proposal.text, facts) });
  }

  const allSessions = sessionsAfter(facts.sessions, changed.map((item) => item.after));
  for (const item of changed) {
    if (isIncreasing(item.kind)) violations.push(...checkIncrease(item.ref, item.after, allSessions, facts));
  }
  return violations;
}
