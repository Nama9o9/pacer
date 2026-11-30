import { assert, assertEquals } from '@std/assert';

import { checkWeeks, computeDistances, nextReference, roundDown } from '../distances.ts';
import { MAX_WEEKLY_INCREASE, WEEK_PROGRESSIONS } from '../limits.ts';
import { checkWeeklyVolume, weeklyTotals } from '../rules.ts';
import type { GeneratedPlan } from '../schema.ts';
import { clonePlan, FIXTURES, factsFor, makeGeneratedPlan } from './helpers.ts';

// Anfänger: Basis 8000 m, Di + Sa, 4 Wochen, Long-Run-Grenze 5500 m
const facts = factsFor(FIXTURES.beginner);

/** KI-Antwort mit gewählten Entwicklungen und Rollen (je Woche: Di, Sa) */
function planWith(entwicklungen: GeneratedPlan['wochen'][number]['entwicklung'][], rollen: [string, string][]): GeneratedPlan {
  const plan = clonePlan(makeGeneratedPlan(facts));
  plan.wochen = entwicklungen.map((entwicklung, index) => ({ nr: index + 1, entwicklung }));
  plan.sessions.forEach((session, index) => {
    session.rolle = rollen[Math.floor(index / 2)][index % 2] as GeneratedPlan['sessions'][number]['rolle'];
  });
  return plan;
}

Deno.test('Konstanten: keine Stufe steigert stärker als die Sicherheitsgrenze erlaubt', () => {
  assert(Object.values(WEEK_PROGRESSIONS).every((value) => value <= MAX_WEEKLY_INCREASE));
});

Deno.test('roundDown: rundet auf volle 100 m ab, nie auf', () => {
  assertEquals(roundDown(5333.3), 5300);
  assertEquals(roundDown(5399.9), 5300);
  assertEquals(roundDown(5400), 5400);
});

Deno.test('nextReference: Summe der Woche, bei leerer Woche der bisherige Bezug', () => {
  assertEquals(nextReference(8000, 7900), 7900);
  assertEquals(nextReference(8000, 0), 8000);
});

Deno.test('computeDistances: Beispiel aus dem Entwurf (halten, steigern, steigern, entlasten)', () => {
  const plan = planWith(
    ['halten', 'steigern', 'steigern', 'entlasten'],
    [['kurz', 'lang'], ['mittel', 'lang'], ['mittel', 'lang'], ['kurz', 'lang']],
  );

  const computed = computeDistances(plan, facts);

  // Woche 1: 8000 m → kurz 1/3, lang 2/3 → 2600 + 5300 = 7900 m
  // Woche 2: 7900 × 1,1 = 8690 → 8600 m → mittel 1,5/3,5, lang 2/3,5 → 3600 + 4900 = 8500 m
  // Woche 3: 8500 × 1,1 = 9350 → 9300 m → 3900 + 5300 = 9200 m
  // Woche 4: 9200 × 0,8 = 7360 → 7300 m → kurz/lang → 2400 + 4800 = 7200 m
  assertEquals(computed.wochenUmfangM, [8000, 8600, 9300, 7300]);
  assertEquals(computed.sessions.map((session) => session.distanzM), [2600, 5300, 3600, 4900, 3900, 5300, 2400, 4800]);
  assertEquals(weeklyTotals(computed, facts), [7900, 8500, 9200, 7200]);
});

Deno.test('computeDistances: jede Woche nur „steigern“ hält die 10-%-Regel automatisch ein', () => {
  const plan = planWith(['steigern', 'steigern', 'steigern', 'steigern'], [['mittel', 'mittel'], ['mittel', 'mittel'], ['mittel', 'mittel'], ['mittel', 'mittel']]);

  const computed = computeDistances(plan, facts);

  assertEquals(checkWeeklyVolume(computed, facts), []);
  // Wochensummen liegen nie über ihrem berechneten Umfang
  weeklyTotals(computed, facts).forEach((total, index) => assert(total <= computed.wochenUmfangM[index]));
});

Deno.test('computeDistances: race-Session bekommt immer die Zieldistanz', () => {
  const raceFacts = factsFor(FIXTURES.raceSoon);

  const computed = computeDistances(makeGeneratedPlan(raceFacts), raceFacts);

  const race = computed.sessions.find((session) => session.typ === 'race');
  assertEquals(race?.distanzM, 5000);
});

Deno.test('computeDistances: Session außerhalb des Fensters bekommt 0 m (wird von den Regeln abgelehnt)', () => {
  const plan = clonePlan(makeGeneratedPlan(facts));
  plan.sessions[0].datum = '2027-01-05';

  assertEquals(computeDistances(plan, facts).sessions[0].distanzM, 0);
});

Deno.test('computeDistances: ungültiges Datum bricht nicht ab', () => {
  const plan = clonePlan(makeGeneratedPlan(facts));
  plan.sessions[0].datum = '2026-11-31';

  assertEquals(computeDistances(plan, facts).sessions[0].distanzM, 0);
});

Deno.test('checkWeeks: vollständige Wochen sind gültig', () => {
  assertEquals(checkWeeks(makeGeneratedPlan(facts), facts), []);
});

Deno.test('checkWeeks: fehlende, doppelte und unbekannte Wochen → WEEKS_INVALID', () => {
  const plan = clonePlan(makeGeneratedPlan(facts));
  plan.wochen = [
    { nr: 1, entwicklung: 'halten' },
    { nr: 1, entwicklung: 'steigern' },
    { nr: 2, entwicklung: 'halten' },
    { nr: 7, entwicklung: 'halten' },
  ];

  const violations = checkWeeks(plan, facts);

  assertEquals(violations.map((violation) => violation.code), ['WEEKS_INVALID']);
  assert(violations[0].message.includes('fehlend: 3, 4'));
  assert(violations[0].message.includes('unbekannt: 7'));
  assert(violations[0].message.includes('doppelt: 1'));
});
