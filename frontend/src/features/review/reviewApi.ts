import { invokeFunction, type ApiFailure } from '@/utils/edgeFunctions';
import { FUNCTION_NETWORK_ERROR } from '@/utils/plan';
import { toPlanReview, type PlanReview } from '@/utils/review';
import { supabase } from '@/utils/supabase';

/** So viele der neuesten Bewertungen reichen, um zu entscheiden, was „Heute“ zeigt */
const RECENT_REVIEWS_LIMIT = 10;

/** Fehlercode von raise exception in den RPCs; deren Meldungen sind für Nutzer formuliert */
const RAISED_EXCEPTION = 'P0001';

/**
 * Lässt den Coach einen Check-in auswerten (Edge Function review-plan).
 * Die KI vergleicht Ist und Soll; ein Vorschlag wird nur gespeichert, nie automatisch übernommen.
 * Fehler kommen als verständliche Meldung zurück, nie als Exception.
 */
export async function requestReview(checkinId: string): Promise<{ ok: true } | ApiFailure> {
  const result = await invokeFunction<{ review: unknown }>('review-plan', { checkin_id: checkinId });
  return result.ok ? { ok: true } : result;
}

/**
 * Lädt die neuesten Bewertungen des Nutzers (RLS liefert nur eigene).
 * Wirft bei Datenbankfehlern; der Aufrufer zeigt dann keine Karte.
 */
export async function loadRecentReviews(): Promise<PlanReview[]> {
  const { data, error } = await supabase
    .from('plan_reviews')
    .select('plan_review_id, action, status, message, changes, created_at')
    .order('created_at', { ascending: false })
    .limit(RECENT_REVIEWS_LIMIT);
  if (error) throw error;
  return data.map(toPlanReview);
}

type DecisionResult = { ok: true } | ApiFailure;

/** Gemeinsamer Ablauf für Annehmen und Ablehnen: RPC aufrufen, Fehler in eine Meldung übersetzen */
async function decide(rpc: 'accept_plan_review' | 'reject_plan_review', planReviewId: string, fallback: string): Promise<DecisionResult> {
  try {
    const { error } = await supabase.rpc(rpc, { p_plan_review_id: planReviewId });
    if (!error) return { ok: true };
    // z. B. „Der Plan hat sich seit dem Vorschlag geändert“
    const message = error.code === RAISED_EXCEPTION && error.message ? `${error.message}.` : fallback;
    return { ok: false, code: error.code ?? null, message };
  } catch {
    return { ok: false, code: null, message: FUNCTION_NETWORK_ERROR };
  }
}

/**
 * Übernimmt einen Vorschlag (RPC accept_plan_review). Die Datenbank prüft vorher,
 * dass die Einheiten noch genau so aussehen wie beim Vorschlag.
 */
export function acceptReview(planReviewId: string): Promise<DecisionResult> {
  return decide('accept_plan_review', planReviewId, 'Der Vorschlag konnte nicht übernommen werden. Bitte versuch es noch einmal.');
}

/** Lehnt einen Vorschlag ab (RPC reject_plan_review); der Plan bleibt unverändert */
export function rejectReview(planReviewId: string): Promise<DecisionResult> {
  return decide('reject_plan_review', planReviewId, 'Der Vorschlag konnte nicht abgelehnt werden. Bitte versuch es noch einmal.');
}
