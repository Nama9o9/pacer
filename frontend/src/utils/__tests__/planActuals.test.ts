import { formatRunSummary } from '@/utils/activities';
import { toPlanView, weeksWithActuals, type PlanPhaseRow, type PlanRun, type PlanSessionRow } from '@/utils/plan';

/**
 * Soll und Ist im Plan-Screen: Zuordnung von Läufen zu Einheiten und Extra-Läufe.
 * Läufe werden nach dem lokalen Kalendertag eingeordnet. Alle Tests laufen in
 * Europe/Berlin (jest.globalSetup.js), unabhängig von der Zeitzone des Rechners.
 */

// ---------------------------------------------------------------------
// Factories mit realistischen Werten
// ---------------------------------------------------------------------

function makeSession(session_date: string, overrides: Partial<PlanSessionRow> = {}): PlanSessionRow {
  return {
    plan_session_id: `plan-session-${session_date}`,
    session_date,
    session_type: 'easy',
    target_distance_m: 8000,
    target_duration_s: null,
    target_pace_min_s_per_km: 345,
    target_pace_max_s_per_km: 375,
    description: 'Lockerer Dauerlauf im Grundlagentempo',
    status: 'planned',
    ...overrides,
  };
}

/** Lauf mit Start in lokaler Zeit (Europe/Berlin) */
function makeRun(date: string, time: string, distance_m: number, duration_s: number): PlanRun {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return { started_at: new Date(year, month - 1, day, hours, minutes).toISOString(), distance_m, duration_s };
}

function makePhase(start_date: string, end_date: string): PlanPhaseRow {
  return { plan_phase_id: `plan-phase-${start_date}`, position: 1, name: 'Grundlage', focus: 'Umfang aufbauen', start_date, end_date };
}

/**
 * Halbmarathon-Vorbereitung (Ziel 1:55:00 am 12.04.2027), Planstart Mo 15.03.2027.
 * Woche 1: Di easy 8 km, Do tempo 10 km, Sa long 14 km
 * Woche 2: Di easy 8 km, Do tempo 10 km, So long 15 km (28.03., Tag der Zeitumstellung)
 */
function makePlan(sessions: PlanSessionRow[] = [
  makeSession('2027-03-16'),
  makeSession('2027-03-18', { session_type: 'tempo', target_distance_m: 10000, target_pace_min_s_per_km: 310, target_pace_max_s_per_km: 325 }),
  makeSession('2027-03-20', { session_type: 'long', target_distance_m: 14000 }),
  makeSession('2027-03-23'),
  makeSession('2027-03-25', { session_type: 'tempo', target_distance_m: 10000, target_pace_min_s_per_km: 310, target_pace_max_s_per_km: 325 }),
  makeSession('2027-03-28', { session_type: 'long', target_distance_m: 15000 }),
]) {
  return toPlanView(
    { training_plan_id: 'training-plan-hm-2027', status: 'active', rationale: null, created_at: '2027-03-14T18:00:00Z' },
    [makePhase('2027-03-15', '2027-04-12')],
    sessions,
  );
}

const allItems = (weeks: ReturnType<typeof weeksWithActuals>) => weeks.flatMap((week) => week.items);
const itemOn = (weeks: ReturnType<typeof weeksWithActuals>, date: string) => allItems(weeks).filter((item) => item.date === date);

// ---------------------------------------------------------------------
// Happy Path
// ---------------------------------------------------------------------

describe('weeksWithActuals: typische Läufe', () => {
  it('ordnet einen 10-km-Lauf in 52:30 der Tempo-Einheit desselben Tages als Ist zu', () => {
    const plan = makePlan();
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, [makeRun('2027-03-18', '18:15', 10000, 52 * 60 + 30)], '2027-03-19');

    expect(itemOn(weeks, '2027-03-18')).toEqual([
      expect.objectContaining({ kind: 'session', actual: { distanceM: 10000, durationS: 3150, runCount: 1 } }),
    ]);
  });

  it('zeigt eine Woche mit zwei geplanten Läufen und einem Extra-Lauf in zeitlicher Reihenfolge', () => {
    const plan = makePlan();
    const runs = [
      makeRun('2027-03-16', '07:00', 8100, 2880),
      makeRun('2027-03-17', '19:30', 5000, 1650), // Mittwoch, nichts geplant
      makeRun('2027-03-18', '18:15', 10000, 3150),
    ];
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, runs, '2027-03-19');

    expect(weeks[0].items.map((item) => [item.date, item.kind, item.actual?.distanceM ?? null])).toEqual([
      ['2027-03-16', 'session', 8100],
      ['2027-03-17', 'extra', 5000],
      ['2027-03-18', 'session', 10000],
      ['2027-03-20', 'session', null],
    ]);
  });

  it('formatiert das Ist eines 10-km-Laufs in 52:30 mit Pace 5:15 /km', () => {
    expect(formatRunSummary(10000, 52 * 60 + 30)).toBe('10 km in 52:30 (5:15 /km)');
  });
});

// ---------------------------------------------------------------------
// Grenzfälle: leere Daten und fehlende Felder
// ---------------------------------------------------------------------

describe('weeksWithActuals: leere Daten', () => {
  it('liefert ohne Läufe alle Einheiten ohne Ist', () => {
    const plan = makePlan();
    const items = allItems(weeksWithActuals(plan.weeks, plan.startDate, [], '2027-03-29'));

    expect(items).toHaveLength(6);
    expect(items.every((item) => item.kind === 'session' && item.actual === null)).toBe(true);
  });

  it('liefert ohne Planstart (keine Phasen, keine Einheiten) keine Wochen, auch wenn es Läufe gibt', () => {
    const empty = toPlanView({ training_plan_id: 'training-plan-leer', status: 'active', rationale: null, created_at: '' }, [], []);

    expect(weeksWithActuals(empty.weeks, empty.startDate, [makeRun('2027-03-16', '07:00', 8000, 2880)], '2027-03-20')).toEqual([]);
  });

  it('ordnet auch einer Einheit ohne Ziel-Distanz und ohne Pace das Ist zu', () => {
    const plan = makePlan([
      makeSession('2027-03-16', { target_distance_m: null, target_duration_s: 2700, target_pace_min_s_per_km: null, target_pace_max_s_per_km: null }),
    ]);
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, [makeRun('2027-03-16', '07:00', 7600, 2710)], '2027-03-17');

    expect(itemOn(weeks, '2027-03-16')[0]).toMatchObject({ kind: 'session', actual: { distanceM: 7600 } });
  });
});

// ---------------------------------------------------------------------
// Grenzfälle: Zeit und Zeitzonen (Europe/Berlin)
// ---------------------------------------------------------------------

describe('weeksWithActuals: Tagesgrenzen in Europe/Berlin', () => {
  it('zählt einen Lauf um 0:30 Uhr zum Berliner Tag, obwohl er in UTC noch am Vortag liegt', () => {
    const plan = makePlan();
    // 18.03. 00:30 Berlin = 17.03. 23:30 UTC
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, [makeRun('2027-03-18', '00:30', 10000, 3150)], '2027-03-19');

    expect(itemOn(weeks, '2027-03-18')[0]).toMatchObject({ kind: 'session', actual: { distanceM: 10000 } });
    expect(itemOn(weeks, '2027-03-17')).toEqual([]);
  });

  it('trennt Läufe kurz vor und kurz nach Mitternacht auf zwei Tage', () => {
    const plan = makePlan();
    const runs = [makeRun('2027-03-16', '23:59', 8000, 2880), makeRun('2027-03-17', '00:01', 3000, 1080)];
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, runs, '2027-03-19');

    expect(itemOn(weeks, '2027-03-16')[0]).toMatchObject({ kind: 'session', actual: { distanceM: 8000, runCount: 1 } });
    expect(itemOn(weeks, '2027-03-17')[0]).toMatchObject({ kind: 'extra', actual: { distanceM: 3000 } });
  });

  it('ordnet einen Lauf am Abend der Zeitumstellung (So 28.03.2027) noch der alten Planwoche zu', () => {
    const plan = makePlan();
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, [makeRun('2027-03-28', '23:30', 15200, 5700)], '2027-03-29');

    expect(weeks[1].to).toBe('2027-03-28');
    expect(itemOn(weeks, '2027-03-28')[0]).toMatchObject({ kind: 'session', actual: { distanceM: 15200 } });
  });

  it('legt einen Extra-Lauf am Montag nach der Zeitumstellung in die nächste Planwoche', () => {
    const plan = makePlan();
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, [makeRun('2027-03-29', '00:30', 6000, 2100)], '2027-03-29');

    expect(weeks.map((week) => [week.nr, week.from])).toEqual([
      [1, '2027-03-15'],
      [2, '2027-03-22'],
      [3, '2027-03-29'],
    ]);
    expect(weeks[2].items).toEqual([expect.objectContaining({ kind: 'extra', date: '2027-03-29' })]);
  });

  it('zählt Läufe ab 0:00 Uhr des Planstarts, Läufe am Abend davor nicht', () => {
    const plan = makePlan();
    const runs = [makeRun('2027-03-14', '23:59', 5000, 1650), makeRun('2027-03-15', '00:00', 4000, 1400)];
    const items = allItems(weeksWithActuals(plan.weeks, plan.startDate, runs, '2027-03-16'));

    expect(items.filter((item) => item.kind === 'extra').map((item) => item.date)).toEqual(['2027-03-15']);
  });

  it('zählt einen Lauf von heute, aber keinen mit Datum in der Zukunft', () => {
    const plan = makePlan();
    const runs = [makeRun('2027-03-18', '07:00', 10000, 3150), makeRun('2027-03-20', '09:00', 14000, 5040)];
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, runs, '2027-03-18');

    expect(itemOn(weeks, '2027-03-18')[0]).toMatchObject({ actual: { distanceM: 10000 } });
    expect(itemOn(weeks, '2027-03-20')[0]).toMatchObject({ kind: 'session', actual: null });
  });
});

// ---------------------------------------------------------------------
// Grenzfälle: Extremwerte und Rundung
// ---------------------------------------------------------------------

describe('weeksWithActuals und formatRunSummary: Extremwerte', () => {
  it('übernimmt einen 400-m-Lauf und einen 100-km-Ultralauf unverändert als Extra-Läufe', () => {
    const plan = makePlan();
    const runs = [makeRun('2027-03-17', '12:00', 400, 80), makeRun('2027-03-21', '05:00', 100000, 10 * 3600 + 30 * 60)];
    const extras = allItems(weeksWithActuals(plan.weeks, plan.startDate, runs, '2027-03-22')).filter((item) => item.kind === 'extra');

    expect(extras.map((item) => item.actual)).toEqual([
      { distanceM: 400, durationS: 80, runCount: 1 },
      { distanceM: 100000, durationS: 37800, runCount: 1 },
    ]);
  });

  it('formatiert 400 m in 1:20 und 100 km in 10:30:00 lesbar', () => {
    expect(formatRunSummary(400, 80)).toBe('0,4 km in 1:20 (3:20 /km)');
    expect(formatRunSummary(100000, 37800)).toBe('100 km in 10:30:00 (6:18 /km)');
  });

  it('zeigt eine unrealistische Pace unter 2:00 /km als Fakt an, ohne sie zu bewerten oder zu filtern', () => {
    const plan = makePlan();
    const weeks = weeksWithActuals(plan.weeks, plan.startDate, [makeRun('2027-03-16', '07:00', 5000, 540)], '2027-03-17');

    expect(itemOn(weeks, '2027-03-16')[0]).toMatchObject({ actual: { distanceM: 5000, durationS: 540 } });
    expect(formatRunSummary(5000, 540)).toBe('5 km in 9:00 (1:48 /km)');
  });

  it('rundet die Pace auf ganze Sekunden: 5 km in 26:03 ergibt 5:13 /km', () => {
    // 1563 s / 5 km = 312,6 s/km
    expect(formatRunSummary(5000, 26 * 60 + 3)).toBe('5 km in 26:03 (5:13 /km)');
  });
});

// ---------------------------------------------------------------------
// Reine Funktion
// ---------------------------------------------------------------------

describe('weeksWithActuals: Eingaben', () => {
  it('verändert Plan-Wochen und Läufe nicht', () => {
    const plan = makePlan();
    const runs = [makeRun('2027-03-16', '07:00', 8100, 2880), makeRun('2027-03-17', '19:30', 5000, 1650)];
    const weeksBefore = structuredClone(plan.weeks);
    const runsBefore = structuredClone(runs);

    weeksWithActuals(plan.weeks, plan.startDate, runs, '2027-03-19');

    expect(plan.weeks).toEqual(weeksBefore);
    expect(runs).toEqual(runsBefore);
  });
});
