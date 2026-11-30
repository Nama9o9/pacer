import {
  formatPaceRange,
  formatSessionTarget,
  formatShortDate,
  FUNCTION_ERROR_FALLBACK,
  functionErrorMessage,
  groupSessionsByWeek,
  phaseOnDate,
  sessionOnDate,
  toPlanView,
  type PlanPhaseRow,
  type PlanSessionRow,
} from '@/utils/plan';

function session(date: string, overrides: Partial<PlanSessionRow> = {}): PlanSessionRow {
  return {
    plan_session_id: `s-${date}`,
    session_date: date,
    session_type: 'easy',
    target_distance_m: 4000,
    target_duration_s: null,
    target_pace_min_s_per_km: 420,
    target_pace_max_s_per_km: 450,
    description: 'Locker laufen',
    status: 'planned',
    ...overrides,
  };
}

const PHASES: PlanPhaseRow[] = [
  { plan_phase_id: 'p2', position: 2, name: 'Aufbau', focus: 'Tempo', start_date: '2027-01-04', end_date: '2027-02-14' },
  { plan_phase_id: 'p1', position: 1, name: 'Grundlage', focus: 'Ruhig', start_date: '2026-11-23', end_date: '2027-01-03' },
];

describe('formatShortDate', () => {
  it('zeigt Wochentag und Datum', () => {
    expect(formatShortDate('2026-11-24')).toBe('Di, 24.11.');
    expect(formatShortDate('2027-01-03')).toBe('So, 03.01.');
  });
});

describe('formatPaceRange', () => {
  it('zeigt einen Bereich oder eine einzelne Pace', () => {
    expect(formatPaceRange(420, 450)).toBe('7:00–7:30 /km');
    expect(formatPaceRange(300, 300)).toBe('5:00 /km');
  });
});

describe('formatSessionTarget', () => {
  it('verbindet Distanz und Pace', () => {
    expect(formatSessionTarget(session('2026-11-24', { target_distance_m: 5300 }))).toBe('5,3 km · 7:00–7:30 /km');
  });

  it('lässt fehlende Teile weg', () => {
    expect(formatSessionTarget(session('2026-11-24', { target_pace_min_s_per_km: null, target_pace_max_s_per_km: null })))
      .toBe('4 km');
    expect(formatSessionTarget(session('2026-11-24', { target_distance_m: null }))).toBe('7:00–7:30 /km');
  });
});

describe('groupSessionsByWeek', () => {
  it('gruppiert in 7-Tage-Blöcke ab dem Planstart, auch über den Monatswechsel', () => {
    const weeks = groupSessionsByWeek(
      [session('2026-11-24'), session('2026-11-28'), session('2026-12-01'), session('2026-12-19')],
      '2026-11-23',
    );

    expect(weeks.map((week) => [week.nr, week.from, week.to, week.sessions.length])).toEqual([
      [1, '2026-11-23', '2026-11-29', 2],
      [2, '2026-11-30', '2026-12-06', 1],
      [4, '2026-12-14', '2026-12-20', 1],
    ]);
  });

  it('liefert ohne Sessions eine leere Liste', () => {
    expect(groupSessionsByWeek([], '2026-11-23')).toEqual([]);
  });
});

describe('toPlanView', () => {
  it('sortiert Phasen nach Position und Sessions nach Datum, Wochen ab der ersten Phase', () => {
    const view = toPlanView(
      { training_plan_id: 'plan-1', status: 'draft', rationale: 'Ruhig starten.', created_at: '2026-11-22T10:00:00Z' },
      PHASES,
      [session('2026-12-01'), session('2026-11-24')],
    );

    expect(view.planId).toBe('plan-1');
    expect(view.phases.map((phase) => phase.name)).toEqual(['Grundlage', 'Aufbau']);
    expect(view.weeks.map((week) => week.sessions.map((item) => item.session_date))).toEqual([
      ['2026-11-24'],
      ['2026-12-01'],
    ]);
  });

  it('ohne Phasen und Sessions gibt es keine Wochen', () => {
    const view = toPlanView({ training_plan_id: 'p', status: 'active', rationale: null, created_at: '' }, [], []);
    expect(view.weeks).toEqual([]);
  });
});

describe('sessionOnDate und phaseOnDate', () => {
  it('findet die Session des Tages, sonst null', () => {
    const sessions = [session('2026-11-24'), session('2026-11-28')];
    expect(sessionOnDate(sessions, '2026-11-28')?.plan_session_id).toBe('s-2026-11-28');
    expect(sessionOnDate(sessions, '2026-11-25')).toBeNull();
  });

  it('findet die Phase, in der ein Tag liegt (Grenzen eingeschlossen)', () => {
    expect(phaseOnDate(PHASES, '2027-01-03')?.name).toBe('Grundlage');
    expect(phaseOnDate(PHASES, '2027-01-04')?.name).toBe('Aufbau');
    expect(phaseOnDate(PHASES, '2027-03-01')).toBeNull();
  });
});

describe('functionErrorMessage', () => {
  it('übernimmt Code und deutsche Meldung aus dem Fehlerformat der Function', () => {
    expect(functionErrorMessage({ error: { code: 'DAILY_LIMIT_REACHED', message: 'Bitte morgen wieder.' } })).toEqual({
      code: 'DAILY_LIMIT_REACHED',
      message: 'Bitte morgen wieder.',
    });
  });

  it('nutzt einen allgemeinen Text, wenn das Format nicht passt', () => {
    expect(functionErrorMessage(null)).toEqual({ code: null, message: FUNCTION_ERROR_FALLBACK });
    expect(functionErrorMessage('Bad Gateway')).toEqual({ code: null, message: FUNCTION_ERROR_FALLBACK });
    expect(functionErrorMessage({ error: { code: 'X', message: '  ' } })).toEqual({ code: 'X', message: FUNCTION_ERROR_FALLBACK });
  });
});
