import { assert, assertEquals, assertFalse } from '@std/assert';

import { buildChatContext, currentPlanWeek, paceOffsetFromRange } from '../context.ts';
import { conversationTitle } from '../conversation.ts';
import { formatDistanceDiff, formatDuration, formatKm, formatPace, formatPaceOffset } from '../format.ts';
import { buildChatHistory, type StoredMessage } from '../history.ts';
import { CHAT_HISTORY_MESSAGES } from '../limits.ts';
import { buildChatSystemInstruction, CHAT_SYSTEM_INSTRUCTION } from '../prompt.ts';
import type { ChatInput } from '../types.ts';

// Mittwoch, 25.11.2026; Plan startet Mo 23.11.2026
const INPUT: ChatInput = {
  today: '2026-11-25',
  goal: { distanceM: 10000, targetTimeS: 4200, raceDate: '2027-02-14' },
  baseline: { kmPerWeek: 8, recent5kTimeS: 1950, availableDays: [6, 2] },
  plan: {
    phases: [
      { name: 'Aufbau', focus: 'Länger laufen', startDate: '2027-01-04', endDate: '2027-02-14' },
      { name: 'Grundlage', focus: 'Ruhige Kilometer', startDate: '2026-11-23', endDate: '2027-01-03' },
    ],
    sessions: [
      { date: '2026-11-28', type: 'long', distanceM: 5300, paceMinSPerKm: 440, paceMaxSPerKm: 490, description: 'Langer Lauf', status: 'planned' },
      { date: '2026-11-24', type: 'easy', distanceM: 4000, paceMinSPerKm: 420, paceMaxSPerKm: 450, description: 'Locker', status: 'planned' },
      { date: '2026-12-01', type: 'easy', distanceM: 4000, paceMinSPerKm: 420, paceMaxSPerKm: 450, description: 'Locker', status: 'planned' },
    ],
  },
  runs: [
    // Di 24.11., 18:00 Uhr in Berlin: 4,3 km in 30:49 → 7:10 /km
    {
      startedAt: '2026-11-24T17:00:00Z',
      distanceM: 4300,
      durationS: 1849,
      checkin: { rpe: 4, mood: 4, motivation: 5, note: 'Knie leicht gezwickt' },
    },
    // Älter als 14 Tage: nicht in „letzteLaeufe“
    { startedAt: '2026-11-08T09:00:00Z', distanceM: 6000, durationS: 2400, checkin: null },
  ],
  pains: [{ location: 'knee_right', level: 3, source: 'checkin' }],
  reviews: [],
};

/** Rückmeldung des Coachs nach einem Check-in, wie sie aus plan_reviews kommt */
function makeReview(overrides: Partial<ChatInput['reviews'][number]> = {}): ChatInput['reviews'][number] {
  return {
    createdAt: '2026-11-24T17:45:00Z',
    action: 'give_tip',
    status: null,
    message: 'Dein Knie hat gezwickt. Lauf am Samstag lieber etwas ruhiger und achte darauf, ob es besser wird.',
    changes: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------
// Formatierung
// ---------------------------------------------------------------------

Deno.test('format: km, Pace, Dauer und Abweichungen als Text', () => {
  assertEquals(formatKm(5300), '5,3 km');
  assertEquals(formatKm(10000), '10 km');
  assertEquals(formatPace(430), '7:10 /km');
  assertEquals(formatPace(419.6), '7:00 /km');
  assertEquals(formatDuration(1849), '30:49');
  assertEquals(formatDuration(4500), '1:15:00');
  assertEquals(formatDistanceDiff(300), '+0,3 km');
  assertEquals(formatDistanceDiff(-1200), '−1,2 km');
  assertEquals(formatDistanceDiff(0), '±0 km');
  assertEquals(formatPaceOffset(0), 'im geplanten Bereich');
  assertEquals(formatPaceOffset(12), '12 s/km langsamer als geplant');
  assertEquals(formatPaceOffset(-8), '8 s/km schneller als geplant');
});

Deno.test('paceOffsetFromRange: 0 im Bereich, positiv langsamer, negativ schneller, null ohne Werte', () => {
  assertEquals(paceOffsetFromRange(430, 420, 450), 0);
  assertEquals(paceOffsetFromRange(462, 420, 450), 12);
  assertEquals(paceOffsetFromRange(412, 420, 450), -8);
  assertEquals(paceOffsetFromRange(null, 420, 450), null);
  assertEquals(paceOffsetFromRange(430, null, null), null);
});

Deno.test('currentPlanWeek: Woche mit heute, vor dem Start Woche 1', () => {
  assertEquals(currentPlanWeek('2026-11-23', '2026-11-25'), { nr: 1, from: '2026-11-23', to: '2026-11-29' });
  assertEquals(currentPlanWeek('2026-11-23', '2026-12-02'), { nr: 2, from: '2026-11-30', to: '2026-12-06' });
  assertEquals(currentPlanWeek('2026-11-23', '2026-11-20'), { nr: 1, from: '2026-11-23', to: '2026-11-29' });
});

// ---------------------------------------------------------------------
// Kontext
// ---------------------------------------------------------------------

Deno.test('buildChatContext: Soll und Ist der aktuellen Woche, fertig formatiert', () => {
  const context = buildChatContext(INPUT);
  const week = context.plan!.aktuelleWoche;

  assertEquals(context.wochentag, 'Mi');
  assertEquals(context.plan!.aktuellePhase?.name, 'Grundlage');
  assertEquals([week.nr, week.von, week.bis], [1, '2026-11-23', '2026-11-29']);
  assertEquals(week.sollUmfang, '9,3 km');
  assertEquals(week.istUmfangBisHeute, '4,3 km');

  // Dienstag: gelaufen, Ist mit Abweichung zum Soll
  assertEquals(week.einheiten[0], {
    datum: '2026-11-24',
    wochentag: 'Di',
    typ: 'Lockerer Lauf',
    soll: { distanz: '4 km', pace: '7:00–7:30 /km', beschreibung: 'Locker' },
    status: 'geplant',
    zeitlich: 'vergangen',
    ist: {
      distanz: '4,3 km',
      dauer: '30:49',
      pace: '7:10 /km',
      distanzAbweichung: '+0,3 km',
      paceImVergleichZumPlan: 'im geplanten Bereich',
    },
  });
  // Samstag: kommt noch, also kein Ist
  assertEquals(week.einheiten[1].zeitlich, 'kommend');
  assertEquals(week.einheiten[1].ist, null);
  assertEquals(context.plan!.naechsteEinheitNachHeute?.datum, '2026-11-28');
  assertEquals(context.plan!.naechsteEinheitNachHeute?.typ, 'Langer Lauf');
  // Mittwoch ist laut Plan frei; Woche 1 hat keine Vorwoche
  assertEquals(context.plan!.heuteLautPlan, 'Ruhetag (heute ist keine Einheit geplant)');
  assertEquals(context.plan!.vorwoche, null);
});

Deno.test('buildChatContext: Einheit von heute im eigenen Feld, Vorwoche mit Soll und Ist', () => {
  // Dienstag, 01.12. (Woche 2): heute steht ein lockerer Lauf an
  const input = structuredClone(INPUT);
  input.today = '2026-12-01';

  const context = buildChatContext(input);

  const heute = context.plan!.heuteLautPlan;
  assert(typeof heute === 'object');
  assertEquals([heute.datum, heute.typ, heute.zeitlich], ['2026-12-01', 'Lockerer Lauf', 'heute']);
  assertEquals(context.plan!.naechsteEinheitNachHeute, null);

  // Vorwoche (23.–29.11.): Soll 9,3 km, gelaufen 4,3 km am Dienstag
  const vorwoche = context.plan!.vorwoche!;
  assertEquals([vorwoche.nr, vorwoche.von, vorwoche.bis], [1, '2026-11-23', '2026-11-29']);
  assertEquals(vorwoche.sollUmfang, '9,3 km');
  assertEquals(vorwoche.istUmfangBisHeute, '4,3 km');
  assertEquals(vorwoche.einheiten.map((einheit) => [einheit.datum, einheit.ist?.distanz ?? null]), [
    ['2026-11-24', '4,3 km'],
    ['2026-11-28', null],
  ]);
});

Deno.test('buildChatContext: letzte Läufe der 14 Tage mit Check-in, Beschwerden mit Quelle', () => {
  const context = buildChatContext(INPUT);

  assertEquals(context.letzteLaeufe, [{
    datum: '2026-11-24',
    wochentag: 'Di',
    distanz: '4,3 km',
    dauer: '30:49',
    pace: '7:10 /km',
    checkin: { anstrengungRpe0bis10: 4, stimmung1bis5: 4, motivation1bis5: 5, notiz: 'Knie leicht gezwickt' },
  }]);
  assertEquals(context.beschwerden, [{ ort: 'Knie (rechts)', staerke0bis10: 3, quelle: 'Check-in nach einem Lauf' }]);
  assertEquals(context.basis?.verfuegbareTage, ['Di', 'Sa']);
  assertEquals(context.ziel?.zielPace, '7:00 /km');
  assertEquals(context.ziel?.tageBisWettkampf, 81);
});

Deno.test('buildChatContext: ohne Plan, Ziel und Läufe gibt es null bzw. leere Listen', () => {
  const context = buildChatContext({
    today: '2026-11-25',
    goal: null,
    baseline: null,
    plan: null,
    runs: [],
    pains: [],
    reviews: [],
  });

  assertEquals(context.plan, null);
  assertEquals(context.deineRueckmeldungenNachCheckins, []);
  assertEquals(context.ziel, null);
  assertEquals(context.letzteLaeufe, []);
  assertEquals(context.beschwerden, []);
});

Deno.test('buildChatContext: Rückmeldungen des Coachs mit Datum, Art, Status und Änderungen', () => {
  const proposal = makeReview({
    createdAt: '2026-11-24T18:00:00Z',
    action: 'adjust_plan',
    status: 'pending',
    message: 'Ich würde den langen Lauf am Samstag etwas kürzen.',
    changes: [{ date: '2026-11-28', change: 'kuerzen_leicht' }],
  });

  const context = buildChatContext({ ...INPUT, reviews: [proposal] });

  assertEquals(context.deineRueckmeldungenNachCheckins, [{
    datum: '2026-11-24',
    wochentag: 'Di',
    art: 'Vorschlag, den Plan zu ändern',
    status: 'offen, der Läufer hat noch nicht entschieden',
    nachricht: 'Ich würde den langen Lauf am Samstag etwas kürzen.',
    aenderungen: [{ datum: '2026-11-28', wochentag: 'Sa', aenderung: 'etwas kürzer' }],
  }]);
});

Deno.test('buildChatContext: Rückmeldungen neueste zuerst, höchstens drei', () => {
  const reviews = ['2026-11-20T18:00:00Z', '2026-11-24T18:00:00Z', '2026-11-21T18:00:00Z', '2026-11-22T18:00:00Z']
    .map((createdAt) => makeReview({ createdAt }));

  const context = buildChatContext({ ...INPUT, reviews });

  assertEquals(context.deineRueckmeldungenNachCheckins.map((review) => review.datum), ['2026-11-24', '2026-11-22', '2026-11-21']);
  // Ein Tipp hat keinen Status
  assertEquals(context.deineRueckmeldungenNachCheckins[0].status, null);
});

Deno.test('buildChatContext: Rückmeldung kurz nach Mitternacht zählt zum Berliner Datum', () => {
  const context = buildChatContext({ ...INPUT, reviews: [makeReview({ createdAt: '2026-11-24T23:30:00Z' })] });

  assertEquals(context.deineRueckmeldungenNachCheckins[0].datum, '2026-11-25');
});

// ---------------------------------------------------------------------
// Verlauf und Prompt
// ---------------------------------------------------------------------

function stored(index: number, role: StoredMessage['role']): StoredMessage {
  return { role, content: `Nachricht ${index}`, created_at: `2026-11-25T10:${String(index).padStart(2, '0')}:00Z` };
}

Deno.test('buildChatHistory: zeitlich sortiert, neue Nachricht zuletzt', () => {
  const history = buildChatHistory([stored(2, 'assistant'), stored(1, 'user')], 'Wie lief meine Woche?');

  assertEquals(history, [
    { role: 'user', content: 'Nachricht 1' },
    { role: 'assistant', content: 'Nachricht 2' },
    { role: 'user', content: 'Wie lief meine Woche?' },
  ]);
});

Deno.test('buildChatHistory: nur die letzten Nachrichten, Beginn immer mit dem User', () => {
  const many = Array.from({ length: 30 }, (_, index) => stored(index, index % 2 === 0 ? 'user' : 'assistant'));

  const history = buildChatHistory(many, 'Neu');

  // 20 letzte = Index 10–29; Index 10 ist user, also bleibt alles
  assertEquals(history.length, CHAT_HISTORY_MESSAGES + 1);
  assertEquals(history[0], { role: 'user', content: 'Nachricht 10' });

  // Fängt der Ausschnitt mit einer Coach-Antwort an, fällt sie weg
  const shifted = buildChatHistory(many.slice(1), 'Neu');
  assertEquals(shifted[0].role, 'user');
});

Deno.test('buildChatHistory: leerer Verlauf ergibt nur die neue Nachricht', () => {
  assertEquals(buildChatHistory([], 'Hallo'), [{ role: 'user', content: 'Hallo' }]);
});

Deno.test('Prompt: Pflichtregeln enthalten, Kontext ohne IDs angehängt', () => {
  assert(CHAT_SYSTEM_INSTRUCTION.includes('keine medizinischen Diagnosen'));
  assert(CHAT_SYSTEM_INSTRUCTION.includes('ärztlich abklären'));
  assert(CHAT_SYSTEM_INSTRUCTION.includes('rechne nichts selbst um'));
  assert(CHAT_SYSTEM_INSTRUCTION.includes('Trainingsplan nicht selbst ändern'));
  assert(CHAT_SYSTEM_INSTRUCTION.includes('deineRueckmeldungenNachCheckins'));

  const instruction = buildChatSystemInstruction(buildChatContext(INPUT));
  assert(instruction.includes('"istUmfangBisHeute": "4,3 km"'));
  assertFalse(/[0-9a-f]{8}-[0-9a-f]{4}-/.test(instruction), 'keine UUIDs im Prompt');
});

Deno.test('conversationTitle: kurze Frage bleibt, lange wird an einer Wortgrenze gekürzt', () => {
  assertEquals(conversationTitle('  Wie lief   meine Woche?  '), 'Wie lief meine Woche?');
  assertEquals(
    conversationTitle('Ich bin nächste Woche auf Dienstreise und kann nur zweimal laufen, was soll ich tun?'),
    'Ich bin nächste Woche auf Dienstreise und kann nur zweimal…',
  );
  // Ohne Leerzeichen wird hart abgeschnitten
  assertEquals(conversationTitle('x'.repeat(80)), `${'x'.repeat(60)}…`);
});
