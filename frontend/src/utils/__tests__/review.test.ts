import {
  describeChange,
  pickReviewToShow,
  toPlanReview,
  type PlanReview,
  type PlanReviewRow,
  type ReviewChange,
} from '@/utils/review';

// Alle Zeiten in Europe/Berlin (jest.globalSetup.js); heute ist Do, 03.12.2026
const TODAY = '2026-12-03';

function makeChange(overrides: Partial<ReviewChange> = {}): ReviewChange {
  return {
    plan_session_id: 'plan-session-2026-12-05',
    session_date: '2026-12-05',
    change: 'kuerzen_leicht',
    before: {
      session_type: 'long',
      target_distance_m: 9000,
      target_duration_s: null,
      target_pace_min_s_per_km: 370,
      target_pace_max_s_per_km: 410,
      description: 'Langer Lauf im Grundlagentempo',
    },
    after: {
      session_type: 'long',
      target_distance_m: 7200,
      target_duration_s: null,
      target_pace_min_s_per_km: 370,
      target_pace_max_s_per_km: 410,
      description: 'Langer Lauf, etwas kürzer',
    },
    ...overrides,
  };
}

function makeRow(overrides: Partial<PlanReviewRow> = {}): PlanReviewRow {
  return {
    plan_review_id: 'plan-review-1',
    action: 'give_tip',
    status: null,
    message: 'Nimm den nächsten Lauf etwas ruhiger, dein RPE war heute sehr hoch.',
    changes: [],
    created_at: '2026-12-03T17:45:00.000Z',
    ...overrides,
  };
}

const makeReview = (overrides: Partial<PlanReviewRow> = {}): PlanReview => toPlanReview(makeRow(overrides));

describe('toPlanReview', () => {
  it('übernimmt die Änderungen eines Vorschlags aus der jsonb-Spalte', () => {
    const review = toPlanReview(makeRow({ action: 'adjust_plan', status: 'pending', changes: [makeChange()] }));

    expect(review.changes).toEqual([makeChange()]);
  });

  it('verwirft Einträge in changes, die nicht das erwartete Format haben', () => {
    const review = toPlanReview(makeRow({
      action: 'adjust_plan',
      status: 'pending',
      changes: [makeChange(), { plan_session_id: 'unvollständig' }, null, 'kaputt'],
    }));

    expect(review.changes).toHaveLength(1);
  });

  it('liefert eine leere Liste, wenn changes kein Array ist', () => {
    expect(toPlanReview(makeRow({ changes: { kaputt: true } })).changes).toEqual([]);
  });
});

describe('describeChange', () => {
  it('beschreibt einen gekürzten langen Lauf mit Datum, Art der Änderung, vorher und nachher', () => {
    expect(describeChange(makeChange())).toEqual({
      date: 'Sa, 05.12.',
      label: 'Etwas kürzer',
      before: 'Langer Lauf · 9 km · 6:10–6:50 /km',
      after: 'Langer Lauf · 7,2 km · 6:10–6:50 /km',
    });
  });

  it('zeigt eine gestrichene Einheit als Ruhetag ohne Zielwerte', () => {
    const change = makeChange({
      change: 'streichen',
      after: {
        session_type: 'rest',
        target_distance_m: null,
        target_duration_s: null,
        target_pace_min_s_per_km: null,
        target_pace_max_s_per_km: null,
        description: 'Ruhetag zur Erholung',
      },
    });

    expect(describeChange(change)).toMatchObject({ label: 'Gestrichen', after: 'Ruhetag' });
  });

  it('zeigt Intervalle, die zum lockeren Lauf werden, mit neuer Pace', () => {
    const change = makeChange({
      session_date: '2026-12-10',
      change: 'lockerer',
      before: { ...makeChange().before, session_type: 'interval', target_distance_m: 5000, target_pace_min_s_per_km: 320, target_pace_max_s_per_km: 340 },
      after: { ...makeChange().after, session_type: 'easy', target_distance_m: 5000, target_pace_min_s_per_km: 360, target_pace_max_s_per_km: 420 },
    });

    expect(describeChange(change)).toEqual({
      date: 'Do, 10.12.',
      label: 'Lockerer',
      before: 'Intervalle · 5 km · 5:20–5:40 /km',
      after: 'Lockerer Lauf · 5 km · 6:00–7:00 /km',
    });
  });
});

describe('pickReviewToShow', () => {
  it('zeigt einen offenen Vorschlag vor allem anderen, auch wenn er von gestern ist', () => {
    const pending = makeReview({ plan_review_id: 'vorschlag', action: 'adjust_plan', status: 'pending', changes: [makeChange()], created_at: '2026-12-02T18:00:00.000Z' });
    const tip = makeReview({ plan_review_id: 'tipp-heute' });

    expect(pickReviewToShow([tip, pending], TODAY)?.plan_review_id).toBe('vorschlag');
  });

  it('zeigt sonst die neueste Rückmeldung von heute', () => {
    const older = makeReview({ plan_review_id: 'morgens', action: 'no_action', created_at: '2026-12-03T06:30:00.000Z' });
    const newer = makeReview({ plan_review_id: 'abends', created_at: '2026-12-03T17:45:00.000Z' });

    expect(pickReviewToShow([older, newer], TODAY)?.plan_review_id).toBe('abends');
  });

  it('zeigt keine Tipps von gestern mehr', () => {
    const yesterday = makeReview({ created_at: '2026-12-02T20:00:00.000Z' });

    expect(pickReviewToShow([yesterday], TODAY)).toBeNull();
  });

  it('zählt einen Tipp um 0:30 Uhr Berliner Zeit zu heute, obwohl er in UTC noch gestern ist', () => {
    const justAfterMidnight = makeReview({ created_at: '2026-12-02T23:30:00.000Z' });

    expect(pickReviewToShow([justAfterMidnight], TODAY)).not.toBeNull();
  });

  it('zeigt angenommene, abgelehnte oder abgelöste Vorschläge nicht mehr', () => {
    const decided = (['accepted', 'rejected', 'superseded'] as const).map((status, index) =>
      makeReview({ plan_review_id: `vorschlag-${index}`, action: 'adjust_plan', status, changes: [makeChange()] }),
    );

    expect(pickReviewToShow(decided, TODAY)).toBeNull();
  });

  it('liefert ohne Bewertungen null', () => {
    expect(pickReviewToShow([], TODAY)).toBeNull();
  });
});
