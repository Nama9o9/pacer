import { assertEquals } from '@std/assert';

import { toPromptContext } from '../prompt.ts';
import { validatePlan } from '../rules.ts';
import { PLAN_SCHEMA } from '../schema.ts';
import { computeDistances } from '../distances.ts';
import { FIXTURES, factsFor, makeGeneratedPlan, makeValidPlan } from './helpers.ts';

// Für jeden Testdatensatz: Fakten berechnen, regelkonformer Plan besteht Schema und alle Regeln
for (const [name, fixture] of Object.entries(FIXTURES)) {
  Deno.test(`Fixture ${name}: regelkonforme KI-Antwort besteht Schema, Berechnung und alle Prüfregeln`, () => {
    const facts = factsFor(fixture);
    const generated = PLAN_SCHEMA.parse(makeGeneratedPlan(facts));

    assertEquals(validatePlan(computeDistances(generated, facts), facts), []);
  });
}

Deno.test('Fixture Anfänger: nur 2 Trainingstage pro Woche im Kontext', () => {
  const context = toPromptContext(factsFor(FIXTURES.beginner));

  const weekdays = context.wochen.flatMap((week) => week.trainingstage.map((day) => day.wochentag));

  assertEquals(new Set(weekdays), new Set(['Di', 'Sa']));
});

Deno.test('Fixture Halbmarathon: Wettkampf weit außerhalb, Phasen über 45 Wochen', () => {
  const facts = factsFor(FIXTURES.halfMarathon);

  assertEquals(facts.raceInWindow, false);
  assertEquals(facts.weeksUntilRace, 45);
  assertEquals(makeValidPlan(facts).phasen.at(-1)?.ende, '2027-10-03');
});

Deno.test('Fixture Wettkampf in 3 Wochen: race-Session ist Pflicht', () => {
  const context = toPromptContext(factsFor(FIXTURES.raceSoon));

  assertEquals(context.wettkampfImFenster, true);
  assertEquals(context.sessionFensterEnde, '2026-12-13');
});

Deno.test('Fixture Knieschmerz: Schmerz und Schonzeit im Kontext', () => {
  const context = toPromptContext(factsFor(FIXTURES.kneePain));

  assertEquals(context.beschwerden, [{ ort: 'Knie (rechts)', staerke: 6 }]);
  assertEquals(context.grenzen.keineIntensitaetBis, '2026-12-06');
});

Deno.test('Fixture unrealistische Zielzeit: Machbarkeit und Prognose im Kontext', () => {
  const context = toPromptContext(factsFor(FIXTURES.unrealistic));

  assertEquals(context.ziel.machbarkeit, 'unrealistic');
  assertEquals(context.ziel.zielPaceSProKm, 240);
  // Prognose aus 30:00 auf 5 km: deutlich langsamer als die Zielpace
  assertEquals(context.basis.prognosePaceSProKm > 360, true);
});
