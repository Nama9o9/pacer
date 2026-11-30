/** Höchstlänge des Titels einer Unterhaltung (ohne „…“) */
export const CONVERSATION_TITLE_MAX_CHARS = 60;

/**
 * Titel einer neuen Unterhaltung aus der ersten Frage, ohne KI:
 * Leerraum zusammengefasst, bei Überlänge an einer Wortgrenze gekürzt und mit „…“.
 */
export function conversationTitle(firstMessage: string): string {
  const text = firstMessage.replace(/\s+/g, ' ').trim();
  if (text.length <= CONVERSATION_TITLE_MAX_CHARS) return text;

  const cut = text.slice(0, CONVERSATION_TITLE_MAX_CHARS);
  const lastSpace = cut.lastIndexOf(' ');
  // Nur an einer Wortgrenze kürzen, wenn dabei nicht zu viel wegfällt
  const shortened = lastSpace >= CONVERSATION_TITLE_MAX_CHARS / 2 ? cut.slice(0, lastSpace) : cut;
  return `${shortened.replace(/[\s.,;:!?-]+$/, '')}…`;
}
