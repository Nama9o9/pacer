import type { ChatMessage } from '../ai/types.ts';
import { CHAT_HISTORY_MESSAGES } from './limits.ts';

/** Zeile aus coach_messages (nur die nötigen Spalten) */
export type StoredMessage = { role: 'user' | 'assistant'; content: string; created_at: string };

/**
 * Verlauf für Gemini: die letzten CHAT_HISTORY_MESSAGES Nachrichten in
 * zeitlicher Reihenfolge, dahinter die neue Nachricht des Users.
 * Ein Verlauf beginnt immer mit einer User-Nachricht; abgeschnittene
 * Coach-Antworten am Anfang werden deshalb weggelassen.
 * Reine Funktion; die Reihenfolge der Eingabe ist egal.
 */
export function buildChatHistory(stored: readonly StoredMessage[], newMessage: string): ChatMessage[] {
  const recent = [...stored]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .slice(-CHAT_HISTORY_MESSAGES);
  const firstUser = recent.findIndex((message) => message.role === 'user');
  const history = firstUser === -1 ? [] : recent.slice(firstUser);

  return [
    ...history.map((message) => ({ role: message.role, content: message.content })),
    { role: 'user', content: newMessage },
  ];
}
