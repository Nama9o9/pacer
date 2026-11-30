import { assert, assertEquals, assertFalse } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';

import { AiError, type GeminiOptions, type GeminiResult } from '../_shared/ai/mod.ts';
import { CHAT_DAILY_LIMIT, type ChatInput, type StoredMessage } from '../_shared/chat/mod.ts';
import { HttpError } from '../_shared/http/mod.ts';
import type { AiWriter } from '../_shared/supabase/mod.ts';
import { type ChatReader, toChatInput } from './data.ts';
import { type CoachChatDeps, createCoachChatHandler } from './handler.ts';

// Mittwoch, 25.11.2026, 11:00 Uhr in Berlin
const NOW = Date.parse('2026-11-25T10:00:00Z');
const ANSWERED = NOW + 2500;

const INPUT: Omit<ChatInput, 'today'> = {
  goal: { distanceM: 10000, targetTimeS: 4200, raceDate: '2027-02-14' },
  baseline: { kmPerWeek: 8, recent5kTimeS: 1950, availableDays: [2, 6] },
  plan: null,
  runs: [{ startedAt: '2026-11-24T17:00:00Z', distanceM: 4300, durationS: 1849, checkin: null }],
  pains: [],
};

const HISTORY: StoredMessage[] = [
  { role: 'assistant', content: 'Gern geschehen!', created_at: '2026-11-24T09:01:00Z' },
  { role: 'user', content: 'Danke für den Plan', created_at: '2026-11-24T09:00:00Z' },
];

function geminiResult(text: string): GeminiResult {
  return {
    text,
    data: undefined,
    functionCalls: [],
    model: 'gemini-test-001',
    usage: { promptTokens: 900, outputTokens: 60, thoughtsTokens: 0, totalTokens: 960 },
    durationMs: 1800,
    attempts: 1,
  };
}

const CONVERSATION_ID = '20000000-0000-4000-8000-000000000001';
const CONVERSATION = { coach_conversation_id: CONVERSATION_ID, title: 'Danke für den Plan' };

type Setup = { reply?: string | Error; recentRequests?: number; conversation?: typeof CONVERSATION | null };

function setup(
  { reply = 'Dein Lauf am Dienstag lag genau im Plan. Weiter so!', recentRequests = 0, conversation = CONVERSATION }:
    Setup = {},
) {
  const geminiCalls: GeminiOptions[] = [];
  const inserts: { table: string; rows: Record<string, unknown>[] }[] = [];
  const logs: Record<string, unknown>[] = [];
  const readerCalls: unknown[][] = [];
  let clock = 0;

  const reader: ChatReader = {
    countChatRequestsSince: (sinceIso) => {
      readerCalls.push(['count', sinceIso]);
      return Promise.resolve(recentRequests);
    },
    findConversation: (id) => {
      readerCalls.push(['conversation', id]);
      return Promise.resolve(conversation && id === conversation.coach_conversation_id ? { ...conversation } : null);
    },
    loadHistory: (id, limit) => {
      readerCalls.push(['history', id, limit]);
      return Promise.resolve(structuredClone(HISTORY));
    },
    loadChatInput: (...args) => {
      readerCalls.push(['input', ...args]);
      return Promise.resolve(structuredClone(INPUT));
    },
  };
  const writer: AiWriter = {
    insert: (table, rows) => {
      inserts.push({ table, rows });
      // Wie die Datenbank: gespeicherte Zeilen mit ID zurückgeben
      const idColumn = table === 'coach_conversations' ? 'coach_conversation_id' : 'coach_message_id';
      return Promise.resolve(rows.map((row, index) => ({ [idColumn]: `${table}-${index + 1}`, ...row })));
    },
    saveGeneratedPlan: () => Promise.reject(new Error('nicht erwartet')),
  };

  const deps: CoachChatDeps = {
    // Erster Aufruf = Zeitpunkt der Anfrage, danach = Zeitpunkt der Antwort
    now: () => (clock++ === 0 ? NOW : ANSWERED),
    authenticate: () => Promise.resolve({ userId: 'user-1', supabase: {} as SupabaseClient }),
    createReader: () => reader,
    createWriter: () => writer,
    callGemini: (options) => {
      geminiCalls.push(options);
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(geminiResult(reply));
    },
    log: (entry) => logs.push(entry),
  };
  return { handler: createCoachChatHandler(deps), geminiCalls, inserts, logs, readerCalls };
}

const post = (body: unknown) =>
  new Request('http://localhost/coach-chat', {
    method: 'POST',
    headers: { Authorization: 'Bearer x' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const messagesOf = (inserts: { table: string; rows: Record<string, unknown>[] }[]) =>
  inserts.filter((insert) => insert.table === 'coach_messages');
const requestRowsOf = (inserts: { table: string; rows: Record<string, unknown>[] }[]) =>
  inserts.filter((insert) => insert.table === 'ai_requests').flatMap((insert) => insert.rows);

// ---------------------------------------------------------------------
// Erfolg
// ---------------------------------------------------------------------

Deno.test('coach-chat: bestehender Chat – Antwort, beide Nachrichten in zeitlicher Reihenfolge in diesem Chat', async () => {
  const { handler, inserts } = setup();

  const response = await handler(post({ message: '  Wie lief mein Lauf gestern?  ', conversation_id: CONVERSATION_ID }));

  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.conversation, CONVERSATION);
  assertEquals(body.messages, [
    {
      coach_message_id: 'coach_messages-1',
      role: 'user',
      content: 'Wie lief mein Lauf gestern?',
      created_at: '2026-11-25T10:00:00.000Z',
    },
    {
      coach_message_id: 'coach_messages-2',
      role: 'assistant',
      content: 'Dein Lauf am Dienstag lag genau im Plan. Weiter so!',
      created_at: '2026-11-25T10:00:02.500Z',
    },
  ]);
  assertEquals(messagesOf(inserts).length, 1, 'beide Nachrichten in einem Insert');
  assertEquals(messagesOf(inserts)[0].rows.map((row) => row.coach_conversation_id), [CONVERSATION_ID, CONVERSATION_ID]);
  assertEquals(inserts.filter((insert) => insert.table === 'coach_conversations'), [], 'kein neuer Chat');
});

Deno.test('coach-chat: ohne conversation_id → neuer Chat mit Titel aus der Frage, ohne alten Verlauf', async () => {
  const { handler, inserts, geminiCalls, readerCalls } = setup();

  const response = await handler(post({ message: 'Wie bereite ich mich auf den langen Lauf vor?' }));

  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.conversation, {
    coach_conversation_id: 'coach_conversations-1',
    title: 'Wie bereite ich mich auf den langen Lauf vor?',
  });
  const created = inserts.find((insert) => insert.table === 'coach_conversations');
  assertEquals(created?.rows, [{
    title: 'Wie bereite ich mich auf den langen Lauf vor?',
    created_at: '2026-11-25T10:00:00.000Z',
    last_message_at: '2026-11-25T10:00:00.000Z',
  }]);
  assertEquals(messagesOf(inserts)[0].rows[0].coach_conversation_id, 'coach_conversations-1');
  // Neuer Chat: Gemini bekommt nur die neue Frage, kein Verlauf wird geladen
  assertEquals(geminiCalls[0].messages, [{ role: 'user', content: 'Wie bereite ich mich auf den langen Lauf vor?' }]);
  assertFalse(readerCalls.some((entry) => entry[0] === 'history'));
});

Deno.test('coach-chat: fremder oder gelöschter Chat → CONVERSATION_NOT_FOUND, Gemini wird nicht aufgerufen', async () => {
  const { handler, geminiCalls } = setup({ conversation: null });

  const response = await handler(post({ message: 'Hallo', conversation_id: CONVERSATION_ID }));

  assertEquals(response.status, 404);
  assertEquals((await response.json()).error.code, 'CONVERSATION_NOT_FOUND');
  assertEquals(geminiCalls.length, 0);
});

Deno.test('coach-chat: Gemini-Fehler im neuen Chat → kein leerer Chat wird angelegt', async () => {
  const { handler, inserts } = setup({ reply: new AiError('AI_TIMEOUT', 'zu langsam') });

  const response = await handler(post({ message: 'Hallo' }));

  assertEquals(response.status, 504);
  assertEquals(inserts.filter((insert) => insert.table !== 'ai_requests'), []);
});

Deno.test('coach-chat: Gemini bekommt Kontext in der System-Instruktion und den Verlauf in Reihenfolge', async () => {
  const { handler, geminiCalls, readerCalls } = setup();

  await (await handler(post({ message: 'Wie lief mein Lauf gestern?', conversation_id: CONVERSATION_ID }))).body?.cancel();

  const call = geminiCalls[0];
  assertEquals(call.label, 'coach-chat');
  assert(call.systemInstruction.includes('"heute": "2026-11-25"'));
  assert(call.systemInstruction.includes('"distanz": "4,3 km"'));
  assertFalse(call.systemInstruction.includes('user-1'), 'keine User-ID im Prompt');
  assertEquals(call.messages, [
    { role: 'user', content: 'Danke für den Plan' },
    { role: 'assistant', content: 'Gern geschehen!' },
    { role: 'user', content: 'Wie lief mein Lauf gestern?' },
  ]);
  // Läufe und Beschwerden der letzten 14 Tage, Verlauf nur aus diesem Chat
  assert(readerCalls.some((entry) => entry[0] === 'input' && entry[1] === '2026-11-11T10:00:00.000Z'));
  assert(readerCalls.some((entry) => entry[0] === 'history' && entry[1] === CONVERSATION_ID && entry[2] === 20));
});

Deno.test('coach-chat: Aufruf wird in ai_requests protokolliert (ohne Nachrichtentext)', async () => {
  const { handler, inserts, logs } = setup();

  await (await handler(post({ message: 'Wie lief mein Lauf gestern?' }))).body?.cancel();

  assertEquals(requestRowsOf(inserts), [{
    kind: 'chat',
    status: 'ok',
    error_code: null,
    prompt_version: 'chat-v1',
    ai_model: 'gemini-test-001',
    duration_ms: 1800,
    prompt_tokens: 900,
    output_tokens: 60,
    thoughts_tokens: 0,
    total_tokens: 960,
    generations: 1,
    violation_codes: [],
  }]);
  assertFalse(JSON.stringify(logs).includes('Lauf gestern'), 'kein Nachrichtentext im Log');
});

// ---------------------------------------------------------------------
// Fehler
// ---------------------------------------------------------------------

Deno.test('coach-chat: Gemini-Fehler → verständliche Meldung, nichts gespeichert, protokolliert', async () => {
  const { handler, inserts } = setup({ reply: new AiError('AI_UNAVAILABLE', 'down') });

  const response = await handler(post({ message: 'Hallo' }));

  assertEquals(response.status, 503);
  assertEquals((await response.json()).error.code, 'AI_UNAVAILABLE');
  assertEquals(messagesOf(inserts), []);
  assertEquals(requestRowsOf(inserts)[0].error_code, 'AI_UNAVAILABLE');
});

Deno.test('coach-chat: zu lange Antwort → AI_INVALID_OUTPUT, nichts gespeichert', async () => {
  const { handler, inserts } = setup({ reply: 'x'.repeat(4001) });

  const response = await handler(post({ message: 'Hallo' }));

  assertEquals(response.status, 502);
  assertEquals(messagesOf(inserts), []);
});

Deno.test('coach-chat: Tageslimit erreicht → CHAT_LIMIT_REACHED, Gemini wird nicht aufgerufen', async () => {
  const { handler, geminiCalls, readerCalls } = setup({ recentRequests: CHAT_DAILY_LIMIT });

  const response = await handler(post({ message: 'Hallo' }));

  assertEquals(response.status, 429);
  assertEquals((await response.json()).error.code, 'CHAT_LIMIT_REACHED');
  assertEquals(geminiCalls.length, 0);
  assertEquals(readerCalls[0], ['count', '2026-11-24T10:00:00.000Z']);
});

Deno.test('coach-chat: leere oder zu lange Nachricht → MESSAGE_INVALID', async () => {
  const { handler, geminiCalls } = setup();

  for (const message of ['   ', 'x'.repeat(1001)]) {
    const response = await handler(post({ message }));
    assertEquals(response.status, 400);
    assertEquals((await response.json()).error.code, 'MESSAGE_INVALID');
  }
  assertEquals(geminiCalls.length, 0);
});

Deno.test('coach-chat: weitere Felder oder kein JSON → BAD_REQUEST', async () => {
  const { handler } = setup();

  for (const body of [{ message: 'Hallo', role: 'assistant' }, { message: 'Hallo', conversation_id: 'abc' }, 'kein json']) {
    const response = await handler(post(body));
    assertEquals(response.status, 400);
    assertEquals((await response.json()).error.code, 'BAD_REQUEST');
  }
});

Deno.test('coach-chat: ohne Login → 401, GET → 405', async () => {
  const { handler } = setup();
  const unauthenticated = createCoachChatHandler({
    ...({} as CoachChatDeps),
    authenticate: () => Promise.reject(new HttpError('AUTH_REQUIRED')),
  });

  const noLogin = await unauthenticated(post({ message: 'Hallo' }));
  assertEquals(noLogin.status, 401);
  await noLogin.body?.cancel();

  const get = await handler(new Request('http://localhost/coach-chat'));
  assertEquals(get.status, 405);
  await get.body?.cancel();
});

// ---------------------------------------------------------------------
// toChatInput
// ---------------------------------------------------------------------

Deno.test('toChatInput: Check-in als Objekt oder Liste, numeric als String, ohne Plan null', () => {
  const input = toChatInput({
    goal: null,
    baseline: { baseline_id: 'b1', km_per_week: '12.5', recent_5k_time_s: 1800, available_days: [1, 3] },
    phases: null,
    sessions: null,
    runs: [
      { started_at: 'a', distance_m: 5000, duration_s: 1800, checkins: { rpe: 5, mood: 4, motivation: 3, note: null } },
      { started_at: 'b', distance_m: 6000, duration_s: 2100, checkins: [{ rpe: 6, mood: 3, motivation: 4, note: 'müde' }] },
      { started_at: 'c', distance_m: 7000, duration_s: 2500, checkins: [] },
    ],
    pains: [{ location: 'calf', level: 4, checkin_id: 'c1' }],
  });

  assertEquals(input.baseline?.kmPerWeek, 12.5);
  assertEquals(input.plan, null);
  assertEquals(input.runs.map((run) => run.checkin?.rpe ?? null), [5, 6, null]);
  assertEquals(input.pains, [{ location: 'calf', level: 4, source: 'checkin' }]);
});
