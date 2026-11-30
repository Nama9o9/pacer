import { assert, assertEquals, assertFalse } from '@std/assert';

import { buildFeedbackMessage, buildPlanUserMessage, PLAN_SYSTEM_INSTRUCTION, toPromptContext } from '../prompt.ts';
import { FIXTURES, factsFor } from './helpers.ts';

Deno.test('toPromptContext: keine IDs im Kontext', () => {
  const message = buildPlanUserMessage(factsFor(FIXTURES.kneePain));

  assertFalse(message.includes('fixture-knee-pain'), 'goal_id darf nicht an Gemini gehen');
  assertFalse(message.includes('goalId'));
});

Deno.test('toPromptContext: Wochentage fertig berechnet, Grenzen als absolute Zahlen', () => {
  const context = toPromptContext(factsFor(FIXTURES.beginner));

  assertEquals(context.erlaubteTage[0], { datum: '2026-11-24', wochentag: 'Di' });
  assertEquals(context.grenzen.maxUmfangProWocheM, [8800, 9600, 10600, 11700]);
  assertEquals(context.grenzen.maxSteigerungProWocheProzent, 10);
  assertEquals(context.grenzen.pace, { schnellsteSProKm: 370, langsamsteSProKm: 570, easyNichtSchnellerAls: 420 });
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
