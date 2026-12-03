import { loadPlan, loadRunsSince } from '@/features/plan/planApi';
import { supabase } from '@/utils/supabase';

/**
 * Datenschicht des Plan-Screens. Der Supabase-Client ist komplett gemockt:
 * keine echten Aufrufe, keine Keys, kein Projekt.
 */
jest.mock('@/utils/supabase', () => ({
  supabase: { from: jest.fn(), rpc: jest.fn(), functions: { invoke: jest.fn() } },
}));

type QueryResult = { data: unknown; error: { code: string; message: string } | null };
type Call = [method: string, ...args: unknown[]];

/**
 * Nachbau des Query-Builders von supabase-js: Jede Methode gibt den Builder
 * zurück und zeichnet den Aufruf auf; await bzw. maybeSingle liefern result.
 */
function makeQuery(result: QueryResult) {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'gte', 'order', 'limit']) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    };
  }
  builder.maybeSingle = () => Promise.resolve(result);
  builder.then = (resolve: (value: QueryResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return { builder, calls };
}

/** Pro Tabelle eine Antwort; zeichnet auf, welche Tabellen abgefragt wurden */
function mockTables(results: Record<string, QueryResult>) {
  const queries: Record<string, Call[]> = {};
  jest.mocked(supabase.from).mockImplementation(((table: string) => {
    const result = results[table];
    if (!result) throw new Error(`Unerwartete Tabelle: ${table}`);
    const { builder, calls } = makeQuery(result);
    queries[table] = calls;
    return builder;
  }) as unknown as typeof supabase.from);
  return queries;
}

const DB_ERROR = { code: '57014', message: 'canceling statement due to statement timeout' };

function makeSessionRow(session_date: string) {
  return {
    plan_session_id: `plan-session-${session_date}`,
    session_date,
    session_type: 'easy',
    target_distance_m: 8000,
    target_duration_s: null,
    target_pace_min_s_per_km: 345,
    target_pace_max_s_per_km: 375,
    description: 'Lockerer Dauerlauf',
    status: 'planned',
  };
}

const ACTIVE_PLAN = {
  training_plan_id: 'training-plan-hm-2027',
  status: 'active',
  rationale: 'Ruhiger Aufbau bis zum Halbmarathon.',
  created_at: '2027-03-14T18:00:00Z',
};

beforeEach(() => {
  jest.mocked(supabase.from).mockReset();
});

describe('loadRunsSince', () => {
  it('lädt Läufe ab 0:00 Uhr Berliner Zeit des Planstarts, nach Startzeit sortiert', async () => {
    const runs = [{ started_at: '2027-03-16T06:00:00.000Z', distance_m: 8100, duration_s: 2880 }];
    const queries = mockTables({ activities: { data: runs, error: null } });

    await expect(loadRunsSince('2027-03-15')).resolves.toEqual(runs);
    expect(queries.activities).toEqual([
      ['select', 'started_at, distance_m, duration_s'],
      // 15.03.2027 0:00 Uhr in Berlin (MEZ, UTC+1) = 14.03. 23:00 UTC
      ['gte', 'started_at', '2027-03-14T23:00:00.000Z'],
      ['order', 'started_at'],
    ]);
  });

  it('nimmt nach der Zeitumstellung den Sommerzeit-Versatz (UTC+2)', async () => {
    const queries = mockTables({ activities: { data: [], error: null } });

    await loadRunsSince('2027-03-29');

    expect(queries.activities).toContainEqual(['gte', 'started_at', '2027-03-28T22:00:00.000Z']);
  });

  it('wirft bei einem Datenbankfehler, damit der Screen „Erneut versuchen“ zeigen kann', async () => {
    mockTables({ activities: { data: null, error: DB_ERROR } });

    await expect(loadRunsSince('2027-03-15')).rejects.toEqual(DB_ERROR);
  });
});

describe('loadPlan', () => {
  it('liefert den aktiven Plan mit Planstart aus der ersten Phase', async () => {
    mockTables({
      training_plans: { data: ACTIVE_PLAN, error: null },
      plan_phases: {
        data: [{ plan_phase_id: 'plan-phase-1', position: 1, name: 'Grundlage', focus: null, start_date: '2027-03-15', end_date: '2027-04-12' }],
        error: null,
      },
      plan_sessions: { data: [makeSessionRow('2027-03-18'), makeSessionRow('2027-03-16')], error: null },
    });

    const plan = await loadPlan('active');

    expect(plan?.planId).toBe('training-plan-hm-2027');
    expect(plan?.startDate).toBe('2027-03-15');
    expect(plan?.weeks[0].sessions.map((session) => session.session_date)).toEqual(['2027-03-16', '2027-03-18']);
  });

  it('liefert null ohne aktiven Plan und fragt dann keine Phasen oder Einheiten ab', async () => {
    const queries = mockTables({ training_plans: { data: null, error: null } });

    await expect(loadPlan('active')).resolves.toBeNull();
    expect(Object.keys(queries)).toEqual(['training_plans']);
  });

  it('wirft, wenn der Plan nicht geladen werden kann', async () => {
    mockTables({ training_plans: { data: null, error: DB_ERROR } });

    await expect(loadPlan('active')).rejects.toEqual(DB_ERROR);
  });

  it('wirft, wenn die Einheiten nicht geladen werden können', async () => {
    mockTables({
      training_plans: { data: ACTIVE_PLAN, error: null },
      plan_phases: { data: [], error: null },
      plan_sessions: { data: null, error: DB_ERROR },
    });

    await expect(loadPlan('active')).rejects.toEqual(DB_ERROR);
  });
});
