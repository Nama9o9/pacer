import { useCallback, useRef, useState } from 'react';

import { mergeMessages, validateChatMessage, type ChatConversation, type ChatMessage } from '@/utils/chat';

import { loadConversation, loadMessages, sendMessage } from './chatApi';

/** Offener Chat: null = neuer Chat, der erst mit der ersten Nachricht entsteht */
export type OpenConversation = Pick<ChatConversation, 'coach_conversation_id' | 'title'> | null;

export type ChatState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready' };

/** Rückmeldung des Coachs, mit der ein neuer Chat beginnt (Frage zu einem Tipp auf „Heute“) */
export type ChatIntro = { planReviewId: string; message: string };

/**
 * Zustand des Coach-Chats: welcher Chat offen ist, seine Nachrichten,
 * Senden mit „Coach schreibt …“ und Fehlermeldungen.
 * Gespeichert wird nur von der Edge Function; der Hook lädt und zeigt an.
 */
export function useCoachChat() {
  // Beim Öffnen der App startet immer ein neuer, leerer Chat; alte gibt es unter „Chats“
  const [state, setState] = useState<ChatState>({ kind: 'ready' });
  const [conversation, setConversation] = useState<OpenConversation>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** Nachricht, die gerade gesendet wird; bis zur Antwort blass sichtbar */
  const [pending, setPending] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  /**
   * Tipp, mit dem der neue Chat beginnt. Wird sofort oben angezeigt, ohne auf Gemini zu warten;
   * nach der Antwort kommt er gespeichert mit den Nachrichten zurück. State zum Anzeigen,
   * Ref fürs Senden (send kann direkt nach startWithIntro laufen, vor dem nächsten Render).
   */
  const [intro, setIntro] = useState<ChatIntro | null>(null);
  const introRef = useRef<ChatIntro | null>(null);
  /** Schützt vor veralteten Antworten, wenn während des Ladens ein anderer Chat geöffnet wird */
  const openedIdRef = useRef<string | null>(null);

  /** Öffnet einen Chat (oder mit null einen neuen) und lädt seine Nachrichten */
  const openConversation = useCallback(async (next: OpenConversation) => {
    openedIdRef.current = next?.coach_conversation_id ?? null;
    introRef.current = null;
    setIntro(null);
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

  /** Startet einen neuen Chat, der mit diesem Tipp des Coachs beginnt; die erste Frage folgt mit send */
  const startWithIntro = useCallback(
    (next: ChatIntro) => {
      void openConversation(null);
      introRef.current = next;
      setIntro(next);
    },
    [openConversation],
  );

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
   * Beim erneuten Fokus (z. B. zurück aus der Chat-Liste) den offenen Chat aktualisieren:
   * neuer Titel nach dem Umbenennen, neue Nachrichten; wurde er gelöscht, startet ein neuer Chat.
   */
  const refresh = useCallback(async () => {
    const openId = openedIdRef.current;
    if (!openId) return;
    try {
      const [found, loaded] = await Promise.all([loadConversation(openId), loadMessages(openId)]);
      if (openedIdRef.current !== openId) return;
      if (!found) {
        await openConversation(null);
        return;
      }
      setConversation(found);
      setMessages((current) => mergeMessages(current, loaded));
    } catch {
      // Beim Nachladen still bleiben: Die angezeigten Nachrichten sind noch gültig
    }
  }, [openConversation]);

  /** Sendet eine Nachricht; im neuen Chat mit Tipp (startWithIntro) beginnt der Chat mit diesem Tipp */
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
      const planReviewId = sentFor ? null : (introRef.current?.planReviewId ?? null);
      const result = await sendMessage(checked.message, sentFor, planReviewId);
      setPending(null);

      if (!result.ok) {
        setErrorMessage(result.message);
        return false;
      }
      // Während des Wartens wurde ein anderer Chat geöffnet: Antwort ist gespeichert, aber nicht hier anzeigen
      if (openedIdRef.current !== sentFor) return true;

      openedIdRef.current = result.conversation.coach_conversation_id;
      // Der Tipp ist jetzt gespeichert und steht in result.messages
      introRef.current = null;
      setIntro(null);
      setConversation(result.conversation);
      setMessages((current) => mergeMessages(current, result.messages));
      return true;
    },
    [pending],
  );

  return {
    state,
    conversation,
    messages,
    pending,
    intro,
    errorMessage,
    openConversation,
    openConversationById,
    startWithIntro,
    refresh,
    send,
  };
}
