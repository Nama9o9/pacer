import {
  CHAT_MAX_MESSAGE_CHARS,
  CONVERSATION_TITLE_MAX_CHARS,
  formatMessageTime,
  mergeMessages,
  validateChatMessage,
  validateConversationTitle,
  type ChatMessage,
} from '@/utils/chat';

function message(id: string, createdAt: string, role: ChatMessage['role'] = 'user'): ChatMessage {
  return { coach_message_id: id, role, content: `Text ${id}`, created_at: createdAt };
}

describe('validateChatMessage', () => {
  it('gibt den getrimmten Text zurück', () => {
    expect(validateChatMessage('  Wie lief meine Woche?  ')).toEqual({ ok: true, message: 'Wie lief meine Woche?' });
  });

  it('lehnt leere Nachrichten ab', () => {
    expect(validateChatMessage('   ')).toEqual({ ok: false, error: 'Schreib zuerst eine Nachricht.' });
  });

  it('erlaubt genau die Höchstlänge, lehnt mehr ab', () => {
    expect(validateChatMessage('x'.repeat(CHAT_MAX_MESSAGE_CHARS)).ok).toBe(true);
    expect(validateChatMessage('x'.repeat(CHAT_MAX_MESSAGE_CHARS + 1)).ok).toBe(false);
  });
});

describe('mergeMessages', () => {
  it('sortiert zeitlich und ersetzt Doppelte', () => {
    const existing = [message('b', '2026-11-30T10:01:00Z', 'assistant'), message('a', '2026-11-30T10:00:00Z')];
    const added = [message('c', '2026-11-30T10:05:00Z'), message('b', '2026-11-30T10:01:00Z', 'assistant')];

    expect(mergeMessages(existing, added).map((item) => item.coach_message_id)).toEqual(['a', 'b', 'c']);
  });

  it('verändert die Eingaben nicht', () => {
    const existing = [message('b', '2026-11-30T10:01:00Z'), message('a', '2026-11-30T10:00:00Z')];
    mergeMessages(existing, []);
    expect(existing.map((item) => item.coach_message_id)).toEqual(['b', 'a']);
  });
});

describe('formatMessageTime', () => {
  // Montag, 30.11.2026, 18:00 Uhr lokale Zeit
  const now = new Date(2026, 10, 30, 18, 0);

  it('zeigt heute nur die Uhrzeit', () => {
    expect(formatMessageTime(new Date(2026, 10, 30, 14, 5).toISOString(), now)).toBe('14:05');
  });

  it('zeigt gestern mit „Gestern“', () => {
    expect(formatMessageTime(new Date(2026, 10, 29, 9, 30).toISOString(), now)).toBe('Gestern 09:30');
  });

  it('zeigt ältere Nachrichten mit Wochentag und Datum', () => {
    expect(formatMessageTime(new Date(2026, 10, 24, 7, 0).toISOString(), now)).toBe('Di, 24.11. 07:00');
  });
});

describe('validateConversationTitle', () => {
  it('fasst Leerraum zusammen wie die Datenbank', () => {
    expect(validateConversationTitle('  Dienstreise   im Dezember ')).toEqual({ ok: true, title: 'Dienstreise im Dezember' });
  });

  it('lehnt leere und zu lange Titel ab', () => {
    expect(validateConversationTitle('   ').ok).toBe(false);
    expect(validateConversationTitle('x'.repeat(CONVERSATION_TITLE_MAX_CHARS)).ok).toBe(true);
    expect(validateConversationTitle('x'.repeat(CONVERSATION_TITLE_MAX_CHARS + 1)).ok).toBe(false);
  });
});
