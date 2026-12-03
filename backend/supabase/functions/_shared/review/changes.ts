/**
 * Rechnet die Änderungen der KI in neue Werte um (deterministisch, ohne KI).
 * Die KI wählt nur die Art der Änderung (SESSION_CHANGES), der Code
 * berechnet Distanz, Dauer und Pace.
 */
import { DISTANCE_ROUNDING_M } from '../plan/limits.ts';
import { SESSION_CHANGES } from './limits.ts';
import type { ChangeKind, PlanSession, ReviewFacts, SessionType } from './types.ts';

/** Die Spalten von plan_sessions, die eine Änderung betrifft (Namen wie in der Datenbank) */
export type SessionValues = {
  session_type: SessionType;
  target_distance_m: number | null;
  target_duration_s: number | null;
  target_pace_min_s_per_km: number | null;
  target_pace_max_s_per_km: number | null;
  description: string | null;
};

/**
 * Eine berechnete Änderung mit altem und neuem Stand. before ist der
 * Snapshot: Beim Annehmen prüft die Datenbank, dass die Einheit noch genau
 * so aussieht, und setzt dann after.
 */
export type ComputedChange = {
  plan_session_id: string;
  session_date: string;
  change: ChangeKind;
  before: SessionValues;
  after: SessionValues;
};

/** Auf volle 100 m abrunden (nie aufrunden, damit keine Grenze überschritten wird) */
function roundDownDistance(distanceM: number): number {
  return Math.floor(distanceM / DISTANCE_ROUNDING_M) * DISTANCE_ROUNDING_M;
}

/**
 * Neue Distanz nach Kürzen oder Verlängern; null, wenn die Einheit keine
 * Distanz hat oder nach dem Kürzen keine 100 m mehr übrig blieben.
 */
export function scaledDistance(distanceM: number | null, kind: ChangeKind): number | null {
  if (distanceM === null) return null;
  const result = roundDownDistance(distanceM * SESSION_CHANGES[kind].factor);
  return result > 0 ? result : null;
}

/** Einheit nach der Änderung; verändert die übergebene Einheit nicht */
export function applyChange(
  session: PlanSession,
  kind: ChangeKind,
  text: string,
  facts: Pick<ReviewFacts, 'easyPace'>,
): PlanSession {
  switch (kind) {
    case 'kuerzen_leicht':
    case 'kuerzen_stark':
    case 'verlaengern': {
      const factor = SESSION_CHANGES[kind].factor;
      return {
        ...session,
        distanceM: scaledDistance(session.distanceM, kind),
        durationS: session.durationS === null ? null : Math.round(session.durationS * factor),
        description: text,
      };
    }
    case 'lockerer':
      return {
        ...session,
        type: 'easy',
        paceMinSPerKm: facts.easyPace.min,
        paceMaxSPerKm: facts.easyPace.max,
        description: text,
      };
    case 'streichen':
      // Ruhetage haben laut Constraint keine Zielwerte
      return {
        ...session,
        type: 'rest',
        distanceM: null,
        durationS: null,
        paceMinSPerKm: null,
        paceMaxSPerKm: null,
        description: text,
      };
  }
}

/** PlanSession → Spaltenwerte für den Snapshot */
export function toSessionValues(session: PlanSession): SessionValues {
  return {
    session_type: session.type,
    target_distance_m: session.distanceM,
    target_duration_s: session.durationS,
    target_pace_min_s_per_km: session.paceMinSPerKm,
    target_pace_max_s_per_km: session.paceMaxSPerKm,
    description: session.description,
  };
}

/** Alle Einheiten des Plans, wobei die geänderten durch ihren neuen Stand ersetzt sind */
export function sessionsAfter(sessions: readonly PlanSession[], changed: readonly PlanSession[]): PlanSession[] {
  const byId = new Map(changed.map((session) => [session.planSessionId, session]));
  return sessions.map((session) => byId.get(session.planSessionId) ?? session);
}
