import { assertEquals, assertThrows } from '@std/assert';

import { HttpError } from '../../http/errors.ts';
import { buildPlanFacts, isoWeekdayOf, weeklyVolumeCaps } from '../facts.ts';
import { toDayNumber } from '../../metrics/dates.ts';
import { FIXTURES, factsFor } from './helpers.ts';

Deno.test('isoWeekdayOf: 23.11.2026 ist Montag, 22.11.2026 Sonntag', () => {
  assertEquals(isoWeekdayOf(toDayNumber('2026-11-23', 'x')), 1);
  assertEquals(isoWeekdayOf(toDayNumber('2026-11-22', 'x')), 7);
});

Deno.test('weeklyVolumeCaps: Basis × 1,1^k, abgerundet auf 100 m', () => {
  assertEquals(weeklyVolumeCaps(8000, 4), [8800, 9600, 10600, 11700]);
});

Deno.test('buildPlanFacts: Anfänger – Start morgen, 4-Wochen-Fenster, Wettkampf außerhalb', () => {
  const facts = factsFor(FIXTURES.beginner);

  assertEquals(facts.startDate, '2026-11-23');
  assertEquals(facts.windowEnd, '2026-12-20');
  assertEquals(facts.raceInWindow, false);
  assertEquals(facts.daysUntilRace, 84);
  assertEquals(facts.weeksUntilRace, 12);
  // Nur Di und Sa, 4 Wochen
  assertEquals(facts.trainingDays.length, 8);
  assertEquals(facts.trainingDays[0], { date: '2026-11-24', weekday: 2 });
  assertEquals(facts.trainingDays[1], { date: '2026-11-28', weekday: 6 });
  assertEquals(facts.baseWeeklyVolumeM, 8000);
  assertEquals(facts.weeklyVolumeCapsM, [8800, 9600, 10600, 11700]);
  assertEquals(facts.longRunCapM, 5500);
  assertEquals(facts.pace5kSPerKm, 390);
  assertEquals(facts.paceFastestSPerKm, 370);
  assertEquals(facts.paceSlowestSPerKm, 570);
  assertEquals(facts.easyFastestSPerKm, 420);
  assertEquals(facts.goalPaceSPerKm, 420);
  assertEquals(facts.predictedTimeS, 4066);
  assertEquals(facts.noIntensityUntil, null);
});

Deno.test('buildPlanFacts: Wettkampf in 3 Wochen – Fenster endet am Wettkampftag, der kein Trainingstag ist', () => {
  const facts = factsFor(FIXTURES.raceSoon);

  assertEquals(facts.raceInWindow, true);
  assertEquals(facts.windowEnd, '2026-12-13');
  assertEquals(facts.weeklyVolumeCapsM.length, 3);
  // Di, Do, Sa, So in 3 Wochen = 12 Tage, ohne den Wettkampf-Sonntag 11
  assertEquals(facts.trainingDays.length, 11);
  assertEquals(facts.trainingDays.some((day) => day.date === '2026-12-13'), false);
});

Deno.test('buildPlanFacts: Schmerz 6/10 – keine Intensität in den ersten 14 Tagen', () => {
  const facts = factsFor(FIXTURES.kneePain);

  assertEquals(facts.maxPainLevel, 6);
  assertEquals(facts.noIntensityUntil, '2026-12-06');
  assertEquals(facts.pains, [{ location: 'knee_right', level: 6 }]);
});

Deno.test('buildPlanFacts: Schmerz 5/10 liegt unter dem Grenzwert', () => {
  const input = structuredClone(FIXTURES.kneePain.input);
  input.pains[0].level = 5;

  assertEquals(buildPlanFacts(input).noIntensityUntil, null);
});

Deno.test('buildPlanFacts: Halbmarathon – Ist-Umfang der letzten 4 Wochen aus den Läufen', () => {
  const facts = factsFor(FIXTURES.halfMarathon);

  assertEquals(facts.weeksUntilRace, 45);
  assertEquals(facts.recentWeeks.map((week) => [week.weekStart, week.totalDistanceM]), [
    ['2026-10-26', 0],
    ['2026-11-02', 0],
    ['2026-11-09', 13000],
    ['2026-11-16', 6000],
  ]);
});

Deno.test('buildPlanFacts: 0 km pro Woche ergibt die Untergrenze als Basis', () => {
  const input = structuredClone(FIXTURES.beginner.input);
  input.baseline.kmPerWeek = 0;

  assertEquals(buildPlanFacts(input).baseWeeklyVolumeM, 8000);
});

Deno.test('buildPlanFacts: Wettkampf morgen – ein Tag Fenster, keine Trainingstage', () => {
  const input = structuredClone(FIXTURES.beginner.input);
  input.goal.raceDate = '2026-11-23';

  const facts = buildPlanFacts(input);

  assertEquals(facts.windowEnd, '2026-11-23');
  assertEquals(facts.raceInWindow, true);
  assertEquals(facts.trainingDays, []);
});

Deno.test('buildPlanFacts: Wettkampf heute → RACE_TOO_SOON', () => {
  const input = structuredClone(FIXTURES.beginner.input);
  input.goal.raceDate = '2026-11-22';

  const error = assertThrows(() => buildPlanFacts(input), HttpError);
  assertEquals(error.code, 'RACE_TOO_SOON');
});
