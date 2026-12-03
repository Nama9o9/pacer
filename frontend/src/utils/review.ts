import type { Tables } from '@/types/database.types';
import { formatSessionTarget, formatShortDate, SESSION_TYPE_LABELS, type SessionType } from '@/utils/plan';
import { toIsoDate } from '@/utils/validation';

/**
 * Reine Funktionen für die Ist-Soll-Bewertung des Coachs (Tabelle plan_reviews).
 * Die Bewertung selbst macht die KI im Backend (review-plan); hier wird nur
 * ausgewählt, was „Heute“ zeigt, und die Änderungen werden lesbar gemacht.
 */

export type PlanReviewRow = Pick<
  Tables<'plan_reviews'>,
  'plan_review_id' | 'action' | 'status' | 'message' | 'changes' | 'created_at'
>;

/** Werte einer Einheit vor bzw. nach der Änderung (Spalten wie in plan_sessions) */
export type SessionValues = {
  session_type: SessionType;
  target_distance_m: number | null;
  target_duration_s: number | null;
  target_pace_min_s_per_km: number | null;
  target_pace_max_s_per_km: number | null;
  description: string | null;
};

export type ReviewChangeKind = 'kuerzen_leicht' | 'kuerzen_stark' | 'verlaengern' | 'lockerer' | 'streichen';

/** Eine vorgeschlagene Änderung; before ist der Stand, gegen den die Datenbank beim Annehmen prüft */
export type ReviewChange = {
  plan_session_id: string;
  session_date: string;
  change: ReviewChangeKind;
  before: SessionValues;
  after: SessionValues;
};

export type PlanReview = Omit<PlanReviewRow, 'changes'> & { changes: ReviewChange[] };

export const CHANGE_LABELS: Record<ReviewChangeKind, string> = {
  kuerzen_leicht: 'Etwas kürzer',
  kuerzen_stark: 'Deutlich kürzer',
  verlaengern: 'Etwas länger',
  lockerer: 'Lockerer',
  streichen: 'Gestrichen',
};

/** Fragen zum Antippen im Popup „Mit dem Coach darüber reden“, passend zur Art der Rückmeldung */
export const REVIEW_CHAT_SUGGESTIONS: Record<PlanReview['action'], string[]> = {
  adjust_plan: ['Warum schlägst du diese Änderung vor?', 'Was passiert, wenn ich den Plan so lasse?'],
  give_tip: ['Kannst du mir den Tipp genauer erklären?', 'Was heißt das für meinen nächsten Lauf?'],
  no_action: ['Worauf sollte ich beim nächsten Lauf achten?', 'Wie läuft mein Training insgesamt?'],
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSessionValues(value: unknown): value is SessionValues {
  return isObject(value) && typeof value.session_type === 'string' && value.session_type in SESSION_TYPE_LABELS;
}

/** Prüft das Format eines Eintrags aus der jsonb-Spalte changes */
function isReviewChange(value: unknown): value is ReviewChange {
  return (
    isObject(value) &&
    typeof value.plan_session_id === 'string' &&
    typeof value.session_date === 'string' &&
    typeof value.change === 'string' &&
    value.change in CHANGE_LABELS &&
    isSessionValues(value.before) &&
    isSessionValues(value.after)
  );
}

/** Datenbankzeile → Bewertung; Einträge in changes mit falschem Format fallen weg */
export function toPlanReview(row: PlanReviewRow): PlanReview {
  const changes = Array.isArray(row.changes) ? row.changes.filter(isReviewChange) : [];
  return { ...row, changes };
}

/** Einheit als kurzer Text, z. B. „Langer Lauf · 9 km · 6:10–6:50 /km“; Ruhetag ohne Zielwerte */
function describeValues(values: SessionValues): string {
  const target = formatSessionTarget(values);
  const label = SESSION_TYPE_LABELS[values.session_type];
  return target === '' ? label : `${label} · ${target}`;
}

/** Eine Änderung lesbar: Datum, Art, vorher und nachher */
export function describeChange(change: ReviewChange): { date: string; label: string; before: string; after: string } {
  return {
    date: formatShortDate(change.session_date),
    label: CHANGE_LABELS[change.change],
    before: describeValues(change.before),
    after: describeValues(change.after),
  };
}

/**
 * Welche Bewertung „Heute“ zeigt:
 * 1. ein offener Vorschlag (status pending), egal von wann; er wartet auf eine Entscheidung
 * 2. sonst die neueste Rückmeldung (Tipp oder „alles im Rahmen“) von heute; sie bleibt den ganzen Tag sichtbar
 * Entschiedene Vorschläge erscheinen nicht.
 *
 * @param today „JJJJ-MM-TT“ in lokaler Zeit
 */
export function pickReviewToShow(reviews: readonly PlanReview[], today: string): PlanReview | null {
  const newestFirst = [...reviews].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const pending = newestFirst.find((review) => review.action === 'adjust_plan' && review.status === 'pending');
  if (pending) return pending;

  return (
    newestFirst.find(
      (review) => review.action !== 'adjust_plan' && toIsoDate(new Date(review.created_at)) === today,
    ) ?? null
  );
}
