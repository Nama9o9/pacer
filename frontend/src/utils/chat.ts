import type { Tables } from '@/types/database.types';
import { daysUntil } from '@/utils/today';

/**
 * Reine Funktionen für den Coach-Chat. Keine Bewertung, nur Prüfen und Formatieren.
 */

/** Muss zu CHAT_MAX_MESSAGE_CHARS im Backend passen (_shared/chat/limits.ts) */
export const CHAT_MAX_MESSAGE_CHARS = 1000;

export type ChatMessage = Pick<Tables<'coach_messages'>, 'coach_message_id' | 'role' | 'content' | 'created_at'>;
export type ChatConversation = Pick<Tables<'coach_conversations'>, 'coach_conversation_id' | 'title' | 'last_message_at'>;

/** Vorschläge für den Einstieg, wenn noch keine Nachricht existiert */
export const CHAT_SUGGESTIONS = [
  'Was steht heute an?',
  'Wie lief meine letzte Woche?',
  'Wie bereite ich mich auf den langen Lauf vor?',
];

/** Prüft eine Nachricht vor dem Senden; gibt den getrimmten Text oder eine Meldung zurück */
export function validateChatMessage(text: string): { ok: true; message: string } | { ok: false; error: string } {
  const message = text.trim();
  if (message.length === 0) return { ok: false, error: 'Schreib zuerst eine Nachricht.' };
  if (message.length > CHAT_MAX_MESSAGE_CHARS) {
    return { ok: false, error: `Deine Nachricht ist zu lang (höchstens ${CHAT_MAX_MESSAGE_CHARS} Zeichen).` };
  }
  return { ok: true, message };
}

/** Höchstlänge eines Chat-Titels, wie im RPC rename_coach_conversation */
export const CONVERSATION_TITLE_MAX_CHARS = 100;

/** Prüft einen neuen Chat-Titel; Leerraum wird wie in der Datenbank zusammengefasst */
export function validateConversationTitle(text: string): { ok: true; title: string } | { ok: false; error: string } {
  const title = text.replace(/\s+/g, ' ').trim();
  if (title.length === 0) return { ok: false, error: 'Der Titel darf nicht leer sein.' };
  if (title.length > CONVERSATION_TITLE_MAX_CHARS) {
    return { ok: false, error: `Der Titel ist zu lang (höchstens ${CONVERSATION_TITLE_MAX_CHARS} Zeichen).` };
  }
  return { ok: true, title };
}

/** Fügt neue Nachrichten hinzu: ohne Doppelte (nach ID), zeitlich sortiert */
export function mergeMessages(existing: readonly ChatMessage[], added: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of [...existing, ...added]) byId.set(message.coach_message_id, message);
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

const WEEKDAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/**
 * Zeitangabe einer Nachricht in lokaler Zeit: heute nur „14:05“,
 * gestern „Gestern 14:05“, sonst „Di, 24.11. 14:05“.
 */
export function formatMessageTime(createdAt: string, now: Date): string {
  const date = new Date(createdAt);
  const pad = (n: number) => n.toString().padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const daysAgo = -daysUntil(date, now);
  if (daysAgo === 0) return time;
  if (daysAgo === 1) return `Gestern ${time}`;
  return `${WEEKDAY_SHORT[date.getDay()]}, ${pad(date.getDate())}.${pad(date.getMonth() + 1)}. ${time}`;
}
