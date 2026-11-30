import { useCallback, useRef, useState } from 'react';

import { mergeMessages, validateChatMessage, type ChatConversation, type ChatMessage } from '@/utils/chat';

import { loadConversation, loadConversations, loadMessages, sendMessage } from './chatApi';

/** Offener Chat: null = neuer Chat, der erst mit der ersten Nachricht entsteht */
export type OpenConversation = Pick<ChatConversation, 'coach_conversation_id' | 'title'> | null;

export type ChatState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready' };

/**
 * Zustand des Coach-Chats: welcher Chat offen ist, seine Nachrichten,
 * Senden mit „Coach schreibt …“ und Fehlermeldungen.
 * Gespeichert wird nur von der Edge Function; der Hook lädt und zeigt an.
 */
export function useCoachChat() {
  const [state, setState] = useState<ChatState>({ kind: 'loading' });
  const [conversation, setConversation] = useState<OpenConversation>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** Nachricht, die gerade gesendet wird; bis zur Antwort blass sichtbar */
  const [pending, setPending] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  /** Nach dem ersten Laden nicht mehr automatisch den neuesten Chat öffnen */
  const hasOpenedRef = useRef(false);
  /** Schützt vor veralteten Antworten, wenn während des Ladens ein anderer Chat geöffnet wird */
  const openedIdRef = useRef<string | null>(null);

  /** Öffnet einen Chat (oder mit null einen neuen) und lädt seine Nachrichten */
  const openConversation = useCallback(async (next: OpenConversation) => {
    hasOpenedRef.current = true;
    openedIdRef.current = next?.coach_conversation_id ?? null;
    setConversation(next);
    setMessages([]);
    setErrorMessage(null);
    if (!next) {
      setState({ kind: 'ready' });
      return;
    }
    setState({ kind: 'loading' });
    try {
      const loaded = await loadMessages(next.coach_conversation_id);
      if (openedIdRef.current !== next.coach_conversation_id) return;
      setMessages(loaded);
      setState({ kind: 'ready' });
    } catch {
      if (openedIdRef.current === next.coach_conversation_id) setState({ kind: 'error' });
    }
  }, []);

  /** Öffnet einen Chat per ID (z. B. aus der Chat-Liste); gibt es ihn nicht, startet ein neuer */
  const openConversationById = useCallback(
    async (conversationId: string) => {
      try {
        const found = await loadConversation(conversationId);
        await openConversation(found);
        if (!found) setErrorMessage('Diesen Chat gibt es nicht mehr. Hier kannst du einen neuen starten.');
      } catch {
        setState({ kind: 'error' });
      }
    },
    [openConversation],
  );

  /**
   * Beim ersten Öffnen des Tabs: den zuletzt genutzten Chat zeigen (oder einen neuen).
   * Danach lädt ein erneuter Fokus nur die Nachrichten des offenen Chats nach.
   */
  const refresh = useCallback(async () => {
    if (!hasOpenedRef.current) {
      try {
        const [latest] = await loadConversations();
        if (!hasOpenedRef.current) await openConversation(latest ?? null);
      } catch {
        setState({ kind: 'error' });
      }
      return;
    }
    const openId = openedIdRef.current;
    if (!openId) return;
    try {
      const loaded = await loadMessages(openId);
      if (openedIdRef.current === openId) setMessages((current) => mergeMessages(current, loaded));
    } catch {
      // Beim Nachladen still bleiben: Die angezeigten Nachrichten sind noch gültig
    }
  }, [openConversation]);

  const send = useCallback(
    async (text: string): Promise<boolean> => {
      if (pending) return false;
      const checked = validateChatMessage(text);
      if (!checked.ok) {
        setErrorMessage(checked.error);
        return false;
      }

      setErrorMessage(null);
      setPending(checked.message);
      const sentFor = openedIdRef.current;
      const result = await sendMessage(checked.message, sentFor);
      setPending(null);

      if (!result.ok) {
        setErrorMessage(result.message);
        return false;
      }
      // Während des Wartens wurde ein anderer Chat geöffnet: Antwort ist gespeichert, aber nicht hier anzeigen
      if (openedIdRef.current !== sentFor) return true;

      openedIdRef.current = result.conversation.coach_conversation_id;
      setConversation(result.conversation);
      setMessages((current) => mergeMessages(current, result.messages));
      return true;
    },
    [pending],
  );

  return { state, conversation, messages, pending, errorMessage, openConversation, openConversationById, refresh, send };
}
