/**
 * Grenzwerte für den Coach-Chat.
 * VORSCHLAG, noch festzulegen (siehe AGENTS.md: Grenzwerte nicht selbst entscheiden).
 */

/** Höchstens so viele Chat-Nachrichten pro User in 24 Stunden (auch fehlgeschlagene) */
export const CHAT_DAILY_LIMIT = 30;

/** So viele frühere Nachrichten gehen als Verlauf an Gemini (Rest bleibt gespeichert) */
export const CHAT_HISTORY_MESSAGES = 20;

/** Maximale Länge einer Nachricht des Users (die Datenbank erlaubt 4000 Zeichen) */
export const CHAT_MAX_MESSAGE_CHARS = 1000;

/** Läufe der letzten 14 Tage gehen in den Kontext, höchstens 10 */
export const CHAT_RECENT_RUN_DAYS = 14;
export const CHAT_MAX_RECENT_RUNS = 10;

/** Rückmeldungen des Coachs (plan_reviews) der letzten 7 Tage gehen in den Kontext, höchstens 3 */
export const CHAT_REVIEW_DAYS = 7;
export const CHAT_MAX_REVIEWS = 3;

/** Beschwerden aus Check-ins zählen, wenn sie höchstens so alt sind */
export const CHAT_PAIN_WINDOW_DAYS = 14;

/** Timeout pro Gemini-Versuch; eine Chat-Antwort ist kurz */
export const CHAT_TIMEOUT_MS = 20_000;
