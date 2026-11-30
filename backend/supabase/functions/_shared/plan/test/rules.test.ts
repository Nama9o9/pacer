import { assertEquals } from '@std/assert';

import {
  checkAvailableDays,
  checkEasyPace,
  checkLongRun,
  checkPaceRanges,
  checkPainIntensity,
  checkPhases,
  checkRace,
  checkSessionDates,
  checkWeeklyVolume,
  validatePlan,
  weeklyTotals,
} from '../rules.ts';
import type { ComputedPlan } from '../schema.ts';
import type { Violation } from '../types.ts';
import { clonePlan, FIXTURES, factsFor, makeValidPlan, session } from './helpers.ts';

// Anfänger: Di + Sa, Start Mo 23.11.2026, Fenster bis 20.12.2026, Wettkampf 14.02.2027
// Basis 8000 m, Long-Run-Grenze 5500 m, 5-km-Pace 390 s/km
// Die Regeln laufen auf dem berechneten Plan (mit Metern); Tests setzen distanzM direkt.
const facts = factsFor(FIXTURES.beginner);
const validPlan = makeValidPlan(facts);

// Wettkampf in 3 Wochen: Wettkampftag 13.12.2026 liegt im Fenster
const raceFacts = factsFor(FIXTURES.raceSoon);
const validRacePlan = makeValidPlan(raceFacts);

const codes = (violations: Violation[]) => violations.map((violation) => violation.code);

/** Plan mit genau diesen Sessions (Phasen gültig) */
function withSessions(sessions: ComputedPlan['sessions']): ComputedPlan {
  return { ...clonePlan(validPlan), sessions };
}

Deno.test('validatePlan: regelkonformer Plan hat keine Verstöße', () => {
  assertEquals(validatePlan(validPlan, facts), []);
  assertEquals(validatePlan(validRacePlan, raceFacts), []);
});

// ---------------------------------------------------------------------
// checkSessionDates
// ---------------------------------------------------------------------

Deno.test('checkSessionDates: erster und letzter Tag des Fensters sind erlaubt', () => {
  const plan = withSessions([session(facts, { datum: '2026-11-23' }), session(facts, { datum: '2026-12-20' })]);
  assertEquals(checkSessionDates(plan, facts), []);
});

Deno.test('checkSessionDates: vor dem Start und nach dem Fenster → DATE_OUT_OF_RANGE', () => {
  const plan = withSessions([session(facts, { datum: '2026-11-22' }), session(facts, { datum: '2026-12-21' })]);
  assertEquals(codes(checkSessionDates(plan, facts)), ['DATE_OUT_OF_RANGE', 'DATE_OUT_OF_RANGE']);
});

Deno.test('checkSessionDates: zwei Sessions am selben Tag → DUPLICATE_DAY', () => {
  const plan = withSessions([session(facts, { datum: '2026-11-24' }), session(facts, { datum: '2026-11-24' })]);
  assertEquals(codes(checkSessionDates(plan, facts)), ['DUPLICATE_DAY']);
});

Deno.test('checkSessionDates: nicht existierendes Datum → INVALID_DATE', () => {
  const plan = withSessions([session(facts, { datum: '2026-11-31' })]);
  assertEquals(codes(checkSessionDates(plan, facts)), ['INVALID_DATE']);
});

// ---------------------------------------------------------------------
// checkAvailableDays
// ---------------------------------------------------------------------

Deno.test('checkAvailableDays: Di und Sa sind erlaubt', () => {
  const plan = withSessions([session(facts, { datum: '2026-11-24' }), session(facts, { datum: '2026-11-28' })]);
  assertEquals(checkAvailableDays(plan, facts), []);
});

Deno.test('checkAvailableDays: Montag ist kein Trainingstag → UNAVAILABLE_DAY', () => {
  const violations = checkAvailableDays(withSessions([session(facts, { datum: '2026-11-23' })]), facts);
  assertEquals(codes(violations), ['UNAVAILABLE_DAY']);
  assertEquals(violations[0].message.includes('Di, Sa'), true);
});

Deno.test('checkAvailableDays: Wettkampf darf auf einem nicht verfügbaren Tag liegen', () => {
  const input = structuredClone(FIXTURES.raceSoon.input);
  input.baseline.availableDays = [2, 4, 6]; // Sonntag (Wettkampftag) nicht verfügbar
  const otherFacts = factsFor({ ...FIXTURES.raceSoon, input });

  assertEquals(checkAvailableDays(makeValidPlan(otherFacts), otherFacts), []);
});

// ---------------------------------------------------------------------
// checkPhases
// ---------------------------------------------------------------------

Deno.test('checkPhases: lückenlose Phasen vom Start bis zum Wettkampf sind gültig', () => {
  assertEquals(checkPhases(validPlan, facts), []);
});

Deno.test('checkPhases: erste Phase beginnt zu spät → PHASE_BOUNDS', () => {
  const plan = clonePlan(validPlan);
  plan.phasen[0].start = '2026-11-24';
  assertEquals(codes(checkPhases(plan, facts)), ['PHASE_BOUNDS']);
});

Deno.test('checkPhases: letzte Phase endet vor dem Wettkampf → PHASE_BOUNDS', () => {
  const plan = clonePlan(validPlan);
  plan.phasen[1].ende = '2027-02-13';
  assertEquals(codes(checkPhases(plan, facts)), ['PHASE_BOUNDS']);
});

Deno.test('checkPhases: Lücke zwischen zwei Phasen → PHASE_GAP', () => {
  const plan = clonePlan(validPlan);
  plan.phasen[1].start = '2027-01-05';
  assertEquals(codes(checkPhases(plan, facts)), ['PHASE_GAP']);
});

Deno.test('checkPhases: Überschneidung → PHASE_OVERLAP', () => {
  const plan = clonePlan(validPlan);
  plan.phasen[1].start = plan.phasen[0].ende;
  assertEquals(codes(checkPhases(plan, facts)), ['PHASE_OVERLAP']);
});

Deno.test('checkPhases: Phase endet vor ihrem Start → PHASE_BOUNDS', () => {
  const plan = clonePlan(validPlan);
  plan.phasen = [
    { name: 'A', fokus: 'x', start: '2026-11-23', ende: '2026-11-22' },
    { name: 'B', fokus: 'x', start: '2026-11-23', ende: '2027-02-14' },
  ];
  assertEquals(codes(checkPhases(plan, facts)).includes('PHASE_BOUNDS'), true);
});

// ---------------------------------------------------------------------
// checkRace
// ---------------------------------------------------------------------

Deno.test('checkRace: Wettkampf im Fenster mit race-Session ist gültig', () => {
  assertEquals(checkRace(validRacePlan, raceFacts), []);
});

Deno.test('checkRace: Wettkampf im Fenster ohne race-Session → RACE_MISSING', () => {
  const plan = clonePlan(validRacePlan);
  plan.sessions = plan.sessions.filter((item) => item.typ !== 'race');
  assertEquals(codes(checkRace(plan, raceFacts)), ['RACE_MISSING']);
});

Deno.test('checkRace: falsches Datum oder falsche Distanz → RACE_WRONG', () => {
  const plan = clonePlan(validRacePlan);
  const race = plan.sessions.find((item) => item.typ === 'race')!;
  race.datum = '2026-12-12';
  race.distanzM = 10000;
  assertEquals(codes(checkRace(plan, raceFacts)), ['RACE_WRONG', 'RACE_WRONG']);
});

Deno.test('checkRace: zwei race-Sessions → RACE_WRONG', () => {
  const plan = clonePlan(validRacePlan);
  plan.sessions.push(session(raceFacts, { datum: '2026-12-12', typ: 'race', distanzM: 5000 }));
  assertEquals(codes(checkRace(plan, raceFacts)).includes('RACE_WRONG'), true);
});

Deno.test('checkRace: Wettkampf außerhalb des Fensters, aber race-Session → RACE_WRONG', () => {
  const plan = withSessions([session(facts, { datum: '2026-12-19', typ: 'race', distanzM: 10000 })]);
  assertEquals(codes(checkRace(plan, facts)), ['RACE_WRONG']);
});

Deno.test('checkRace: Wettkampf außerhalb des Fensters ohne race-Session ist gültig', () => {
  assertEquals(checkRace(validPlan, facts), []);
});

// ---------------------------------------------------------------------
// checkWeeklyVolume
// ---------------------------------------------------------------------

/** Plan mit je zwei Sessions pro Woche (Di + Sa), Wochensummen wie angegeben */
function planWithWeeklyTotals(totals: number[]): ComputedPlan {
  const sessions = facts.trainingDays.map((day, index) => {
    const week = Math.floor(index / 2);
    return session(facts, { datum: day.date, distanzM: totals[week] / 2 });
  });
  return withSessions(sessions);
}

Deno.test('weeklyTotals: summiert je Planwoche, ohne Wettkampf', () => {
  assertEquals(weeklyTotals(planWithWeeklyTotals([4000, 6000, 8000, 8000]), facts), [4000, 6000, 8000, 8000]);
  // Die race-Session zählt nicht mit
  assertEquals(weeklyTotals(validRacePlan, raceFacts).every((total) => total <= raceFacts.baseWeeklyVolumeM), true);
});

Deno.test('checkWeeklyVolume: genau 10 % pro Woche ist erlaubt', () => {
  assertEquals(checkWeeklyVolume(planWithWeeklyTotals([8800, 9680, 10648, 10648]), facts), []);
});

Deno.test('checkWeeklyVolume: Woche 1 über Basis + 10 % → WEEKLY_VOLUME', () => {
  const violations = checkWeeklyVolume(planWithWeeklyTotals([9000, 9000, 9000, 9000]), facts);
  assertEquals(codes(violations), ['WEEKLY_VOLUME']);
  assertEquals(violations[0].message.includes('Woche 1'), true);
});

Deno.test('checkWeeklyVolume: gemessen an der Vorwoche – Sprung nach einer leichten Woche ist ein Verstoß', () => {
  // Woche 1 mit 4000 m: Woche 2 darf höchstens 4400 m haben
  const violations = checkWeeklyVolume(planWithWeeklyTotals([4000, 9000, 9900, 9900]), facts);
  assertEquals(codes(violations), ['WEEKLY_VOLUME']);
  assertEquals(violations[0].message.includes('Woche 2'), true);
});

Deno.test('checkWeeklyVolume: nach einer Entlastungswoche gilt die Entlastungswoche als Bezug', () => {
  // Woche 3 mit 6000 m: Woche 4 darf höchstens 6600 m haben
  assertEquals(checkWeeklyVolume(planWithWeeklyTotals([8800, 9680, 6000, 6600]), facts), []);
  assertEquals(codes(checkWeeklyVolume(planWithWeeklyTotals([8800, 9680, 6000, 6800]), facts)), ['WEEKLY_VOLUME']);
});

Deno.test('checkWeeklyVolume: eine leere Woche übernimmt den letzten Bezugswert', () => {
  // Woche 2 ohne Sessions: Woche 3 bezieht sich weiter auf Woche 1 (8800 m, also höchstens 9680 m)
  const plan = planWithWeeklyTotals([8800, 0, 9680, 9680]);
  plan.sessions = plan.sessions.filter((item) => item.distanzM > 0);
  assertEquals(checkWeeklyVolume(plan, facts), []);
});

// ---------------------------------------------------------------------
// checkLongRun
// ---------------------------------------------------------------------

Deno.test('checkLongRun: genau an der Grenze ist erlaubt, darüber → LONG_RUN', () => {
  assertEquals(checkLongRun(withSessions([session(facts, { distanzM: 5500 })]), facts), []);
  assertEquals(codes(checkLongRun(withSessions([session(facts, { distanzM: 5600, typ: 'long' })]), facts)), ['LONG_RUN']);
});

Deno.test('checkLongRun: der Wettkampf ist ausgenommen', () => {
  assertEquals(checkLongRun(validRacePlan, raceFacts), []);
});

// ---------------------------------------------------------------------
// checkPainIntensity
// ---------------------------------------------------------------------

const painFacts = factsFor(FIXTURES.kneePain); // keine Intensität bis 06.12.2026; Mo, Mi, Sa

Deno.test('checkPainIntensity: tempo in den ersten 14 Tagen → PAIN_INTENSITY', () => {
  const plan = withSessions([
    session(painFacts, { datum: '2026-11-25', typ: 'tempo' }),
    session(painFacts, { datum: '2026-12-05', typ: 'interval' }),
  ]);
  assertEquals(codes(checkPainIntensity(plan, painFacts)), ['PAIN_INTENSITY', 'PAIN_INTENSITY']);
});

Deno.test('checkPainIntensity: tempo nach der Schonzeit und easy davor sind erlaubt', () => {
  const plan = withSessions([
    session(painFacts, { datum: '2026-11-25', typ: 'easy' }),
    session(painFacts, { datum: '2026-12-07', typ: 'tempo' }),
  ]);
  assertEquals(checkPainIntensity(plan, painFacts), []);
});

Deno.test('checkPainIntensity: ohne Beschwerden ist tempo sofort erlaubt', () => {
  assertEquals(checkPainIntensity(withSessions([session(facts, { typ: 'tempo' })]), facts), []);
});

// ---------------------------------------------------------------------
// checkPaceRanges und checkEasyPace
// ---------------------------------------------------------------------

Deno.test('checkPaceRanges: Bereich innerhalb der Grenzen ist gültig', () => {
  const plan = withSessions([session(facts, { typ: 'tempo', paceMin: 370, paceMax: 400 })]);
  assertEquals(checkPaceRanges(plan, facts), []);
});

Deno.test('checkPaceRanges: min > max → PACE_RANGE', () => {
  assertEquals(codes(checkPaceRanges(withSessions([session(facts, { paceMin: 450, paceMax: 430 })]), facts)), ['PACE_RANGE']);
});

Deno.test('checkPaceRanges: breiter als 60 s/km → PACE_RANGE', () => {
  assertEquals(codes(checkPaceRanges(withSessions([session(facts, { paceMin: 430, paceMax: 491 })]), facts)), ['PACE_RANGE']);
});

Deno.test('checkPaceRanges: schneller als 5-km-Pace − 20 oder langsamer als + 180 → PACE_RANGE', () => {
  const plan = withSessions([
    session(facts, { typ: 'interval', paceMin: 369, paceMax: 380 }),
    session(facts, { datum: '2026-11-28', paceMin: 540, paceMax: 571 }),
  ]);
  assertEquals(codes(checkPaceRanges(plan, facts)), ['PACE_RANGE', 'PACE_RANGE']);
});

Deno.test('checkPaceRanges: Wettkampf darf schneller sein, aber min ≤ max gilt auch dort', () => {
  const plan = clonePlan(validRacePlan);
  const race = plan.sessions.find((item) => item.typ === 'race')!;
  race.paceMin = 250;
  race.paceMax = 250;
  assertEquals(checkPaceRanges(plan, raceFacts), []);

  race.paceMax = 240;
  assertEquals(codes(checkPaceRanges(plan, raceFacts)), ['PACE_RANGE']);
});

Deno.test('checkEasyPace: easy schneller als 5-km-Pace + 30 → EASY_TOO_FAST, tempo nicht betroffen', () => {
  const plan = withSessions([
    session(facts, { typ: 'easy', paceMin: 419, paceMax: 440 }),
    session(facts, { datum: '2026-11-28', typ: 'tempo', paceMin: 380, paceMax: 400 }),
  ]);
  assertEquals(codes(checkEasyPace(plan, facts)), ['EASY_TOO_FAST']);
});

Deno.test('checkEasyPace: easy genau an der Grenze ist erlaubt', () => {
  assertEquals(checkEasyPace(withSessions([session(facts, { paceMin: 420, paceMax: 450 })]), facts), []);
});
