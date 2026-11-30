import { assert, assertEquals, assertFalse } from '@std/assert';

import { buildFeedbackMessage, buildPlanUserMessage, PLAN_SYSTEM_INSTRUCTION, toPromptContext } from '../prompt.ts';
import { FIXTURES, factsFor } from './helpers.ts';

Deno.test('toPromptContext: keine IDs im Kontext', () => {
  const message = buildPlanUserMessage(factsFor(FIXTURES.kneePain));

  assertFalse(message.includes('fixture-knee-pain'), 'goal_id darf nicht an Gemini gehen');
  assertFalse(message.includes('goalId'));
});

Deno.test('toPromptContext: Wochen mit Datum und Wochentagen fertig vorgegeben, keine Meter-Grenzen pro Woche', () => {
  const context = toPromptContext(factsFor(FIXTURES.beginner));

  assertEquals(context.wochen.length, 4);
  assertEquals(context.wochen[0], {
    nr: 1,
    von: '2026-11-23',
    bis: '2026-11-29',
    trainingstage: [{ datum: '2026-11-24', wochentag: 'Di' }, { datum: '2026-11-28', wochentag: 'Sa' }],
  });
  assertEquals(context.grenzen.maxSteigerungProWocheProzent, 10);
  // plan-v2: auch die maximale Breite des Pace-Bereichs steht im Kontext
  assertEquals(context.grenzen.pace, {
    schnellsteSProKm: 370,
    langsamsteSProKm: 570,
    easyNichtSchnellerAls: 420,
    maxBreiteSProKm: 60,
  });
});

Deno.test('PLAN_SYSTEM_INSTRUCTION: Stufen und Rollen stammen aus den Konstanten', () => {
  assert(PLAN_SYSTEM_INSTRUCTION.includes('"steigern" (+10 %)'));
  assert(PLAN_SYSTEM_INSTRUCTION.includes('"entlasten" (−20 %)'));
  assert(PLAN_SYSTEM_INSTRUCTION.includes('"lang" (Gewicht 2)'));
  assert(PLAN_SYSTEM_INSTRUCTION.includes('Rechne deshalb selbst keine Meter aus'));
});

Deno.test('PLAN_SYSTEM_INSTRUCTION: enthält Pflichtregeln (keine Diagnosen, keine erfundenen Zahlen)', () => {
  assert(PLAN_SYSTEM_INSTRUCTION.includes('keine medizinischen Diagnosen'));
  assert(PLAN_SYSTEM_INSTRUCTION.includes('ärztlich abklären'));
  assert(PLAN_SYSTEM_INSTRUCTION.includes('Erfinde keine Werte'));
});

Deno.test('buildFeedbackMessage: listet Codes und Meldungen', () => {
  const message = buildFeedbackMessage([
    { code: 'WEEKLY_VOLUME', message: 'Woche 1 hat 9000 m, erlaubt sind höchstens 8800 m.' },
    { code: 'UNAVAILABLE_DAY', message: '2026-11-23 ist kein verfügbarer Trainingstag.' },
  ]);

  assert(message.includes('- [WEEKLY_VOLUME] Woche 1 hat 9000 m'));
  assert(message.includes('- [UNAVAILABLE_DAY]'));
  assert(message.includes('kompletten Plan neu'));
});
