import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { pickReviewToShow, type PlanReview } from '@/utils/review';
import { toIsoDate } from '@/utils/validation';

import { acceptReview, loadRecentReviews, rejectReview } from './reviewApi';

export type PlanReviewState = {
  /** Bewertung, die „Heute“ zeigen soll, sonst null */
  review: PlanReview | null;
  /** Läuft gerade Annehmen oder Ablehnen? */
  busy: 'accept' | 'reject' | null;
  /** Verständliche Meldung, wenn Annehmen oder Ablehnen fehlgeschlagen ist */
  error: string | null;
  accept: () => void;
  reject: () => void;
};

/**
 * Lädt die Bewertungen des Coachs, wenn „Heute“ in den Fokus kommt, und wählt
 * die anzuzeigende aus (offener Vorschlag vor Tipp von heute).
 * Ladefehler blenden die Karte nur aus: Die Bewertung ist eine Ergänzung,
 * „Heute“ soll deswegen nicht als Fehler erscheinen.
 *
 * @param onPlanChanged nach dem Annehmen aufgerufen, damit „Heute“ den geänderten Plan neu lädt
 */
export function usePlanReview(onPlanChanged: () => void): PlanReviewState {
  const [reviews, setReviews] = useState<PlanReview[]>([]);
  const [busy, setBusy] = useState<PlanReviewState['busy']>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      loadRecentReviews()
        .then((loaded) => {
          if (isCurrent) setReviews(loaded);
        })
        .catch(() => {
          if (isCurrent) setReviews([]);
        });
      return () => {
        isCurrent = false;
      };
      // reloadCount wird nicht gelesen, soll den Callback aber neu erzeugen
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reloadCount]),
  );

  const review = pickReviewToShow(reviews, toIsoDate(new Date()));

  const decide = async (kind: 'accept' | 'reject') => {
    if (!review || busy) return;
    setBusy(kind);
    setError(null);
    const result = kind === 'accept' ? await acceptReview(review.plan_review_id) : await rejectReview(review.plan_review_id);
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setReloadCount((count) => count + 1);
    if (kind === 'accept') onPlanChanged();
  };

  return {
    review,
    busy,
    error,
    accept: () => void decide('accept'),
    reject: () => void decide('reject'),
  };
}
