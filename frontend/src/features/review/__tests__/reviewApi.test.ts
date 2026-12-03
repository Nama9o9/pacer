import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { acceptReview, loadRecentReviews, rejectReview, requestReview } from '@/features/review/reviewApi';
import { FUNCTION_NETWORK_ERROR } from '@/utils/plan';
import { supabase } from '@/utils/supabase';

/**
 * Datenschicht der Coach-Bewertung. Supabase (Datenbank, RPCs, Edge Functions)
 * ist komplett gemockt: keine echten Aufrufe, keine Keys, kein Projekt.
 */
jest.mock('@/utils/supabase', () => ({
  supabase: { from: jest.fn(), rpc: jest.fn(), functions: { invoke: jest.fn() } },
}));

const CHECKIN_ID = '7d1c0f4e-3b9a-4f1e-8a7b-2c5d6e7f8a9b';
const PLAN_REVIEW_ID = 'b3e1f2a4-5c6d-4e7f-8a9b-0c1d2e3f4a5b';

function makeReviewRow(overrides: Record<string, unknown> = {}) {
  return {
    plan_review_id: PLAN_REVIEW_ID,
    action: 'adjust_plan',
    status: 'pending',
    message: 'Dein Tempolauf war mit RPE 9 sehr hart. Ich nehme am Samstag etwas Umfang raus.',
    changes: [
      {
        plan_session_id: 'plan-session-2026-12-05',
        session_date: '2026-12-05',
        change: 'kuerzen_leicht',
        before: { session_type: 'long', target_distance_m: 9000, target_duration_s: null, target_pace_min_s_per_km: 370, target_pace_max_s_per_km: 410, description: 'Langer Lauf' },
        after: { session_type: 'long', target_distance_m: 7200, target_duration_s: null, target_pace_min_s_per_km: 370, target_pace_max_s_per_km: 410, description: 'Langer Lauf, kürzer' },
      },
    ],
    created_at: '2026-12-03T17:45:00.000Z',
    ...overrides,
  };
}

/** Antwort der Edge Function mit Fehlerformat { error: { code, message } } */
function functionError(status: number, code: string, message: string) {
  return new FunctionsHttpError(
    new Response(JSON.stringify({ error: { code, message } }), { status, headers: { 'Content-Type': 'application/json' } }),
  );
}

beforeEach(() => {
  jest.mocked(supabase.from).mockReset();
  jest.mocked(supabase.rpc).mockReset();
  jest.mocked(supabase.functions.invoke).mockReset();
});

describe('requestReview', () => {
  it('ruft review-plan mit der checkin_id auf', async () => {
    jest.mocked(supabase.functions.invoke).mockResolvedValue({ data: { review: makeReviewRow() }, error: null } as never);

    await expect(requestReview(CHECKIN_ID)).resolves.toEqual({ ok: true });
    expect(supabase.functions.invoke).toHaveBeenCalledWith('review-plan', { body: { checkin_id: CHECKIN_ID } });
  });

  it('gilt ohne aktiven Plan (review: null) als Erfolg, ohne Fehlermeldung', async () => {
    jest.mocked(supabase.functions.invoke).mockResolvedValue({ data: { review: null, reason: 'NO_ACTIVE_PLAN' }, error: null } as never);

    await expect(requestReview(CHECKIN_ID)).resolves.toEqual({ ok: true });
  });

  it('gibt die deutsche Meldung der Function weiter, wenn Gemini nicht antwortet', async () => {
    const message = 'Der Coach braucht gerade zu lange. Bitte versuch es gleich noch einmal.';
    jest.mocked(supabase.functions.invoke).mockResolvedValue({ data: null, error: functionError(504, 'AI_TIMEOUT', message) } as never);

    await expect(requestReview(CHECKIN_ID)).resolves.toEqual({ ok: false, code: 'AI_TIMEOUT', message });
  });

  it('meldet bei einem Netzwerkfehler, dass keine Verbindung besteht', async () => {
    jest.mocked(supabase.functions.invoke).mockResolvedValue({ data: null, error: new FunctionsFetchError(new Error('Network request failed')) } as never);

    await expect(requestReview(CHECKIN_ID)).resolves.toEqual({ ok: false, code: null, message: FUNCTION_NETWORK_ERROR });
  });
});

describe('loadRecentReviews', () => {
  function mockReviewQuery(result: { data: unknown; error: unknown }) {
    const calls: unknown[][] = [];
    const builder = {
      select: (...args: unknown[]) => (calls.push(['select', ...args]), builder),
      order: (...args: unknown[]) => (calls.push(['order', ...args]), builder),
      limit: (...args: unknown[]) => (calls.push(['limit', ...args]), Promise.resolve(result)),
    };
    jest.mocked(supabase.from).mockReturnValue(builder as never);
    return calls;
  }

  it('lädt die neuesten Bewertungen und liest die Änderungen aus der jsonb-Spalte', async () => {
    const calls = mockReviewQuery({ data: [makeReviewRow()], error: null });

    const reviews = await loadRecentReviews();

    expect(supabase.from).toHaveBeenCalledWith('plan_reviews');
    expect(calls).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(reviews[0].changes[0]).toMatchObject({ change: 'kuerzen_leicht', after: { target_distance_m: 7200 } });
  });

  it('wirft bei einem Datenbankfehler', async () => {
    const error = { code: '42501', message: 'permission denied for table plan_reviews' };
    mockReviewQuery({ data: null, error });

    await expect(loadRecentReviews()).rejects.toEqual(error);
  });
});

describe('acceptReview und rejectReview', () => {
  it('übernimmt einen Vorschlag über den RPC accept_plan_review', async () => {
    jest.mocked(supabase.rpc).mockResolvedValue({ data: null, error: null } as never);

    await expect(acceptReview(PLAN_REVIEW_ID)).resolves.toEqual({ ok: true });
    expect(supabase.rpc).toHaveBeenCalledWith('accept_plan_review', { p_plan_review_id: PLAN_REVIEW_ID });
  });

  it('zeigt die Meldung der Datenbank, wenn sich der Plan seit dem Vorschlag geändert hat', async () => {
    jest.mocked(supabase.rpc).mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'Der Plan hat sich seit dem Vorschlag geändert' },
    } as never);

    await expect(acceptReview(PLAN_REVIEW_ID)).resolves.toEqual({
      ok: false,
      code: 'P0001',
      message: 'Der Plan hat sich seit dem Vorschlag geändert.',
    });
  });

  it('zeigt bei technischen Datenbankfehlern einen allgemeinen Text statt der Postgres-Meldung', async () => {
    jest.mocked(supabase.rpc).mockResolvedValue({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } } as never);

    const result = await acceptReview(PLAN_REVIEW_ID);

    expect(result).toMatchObject({ ok: false, code: '57014' });
    expect(result.ok === false && result.message).not.toContain('statement');
  });

  it('meldet bei einer Exception (z. B. kein Netz) fehlende Verbindung', async () => {
    jest.mocked(supabase.rpc).mockRejectedValue(new TypeError('Network request failed'));

    await expect(rejectReview(PLAN_REVIEW_ID)).resolves.toEqual({ ok: false, code: null, message: FUNCTION_NETWORK_ERROR });
  });

  it('lehnt einen Vorschlag über den RPC reject_plan_review ab', async () => {
    jest.mocked(supabase.rpc).mockResolvedValue({ data: null, error: null } as never);

    await expect(rejectReview(PLAN_REVIEW_ID)).resolves.toEqual({ ok: true });
    expect(supabase.rpc).toHaveBeenCalledWith('reject_plan_review', { p_plan_review_id: PLAN_REVIEW_ID });
  });
});
