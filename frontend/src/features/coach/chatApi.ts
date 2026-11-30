import type { ChatMessage } from '@/utils/chat';
import { invokeFunction, type ApiFailure } from '@/utils/edgeFunctions';
import { supabase } from '@/utils/supabase';

/** So viele Nachrichten zeigt der Chat beim Öffnen */
const VISIBLE_MESSAGES = 50;

/**
 * Lädt die letzten Nachrichten (älteste zuerst). RLS liefert nur die des
 * eingeloggten Nutzers. Wirft bei Fehlern (der Screen zeigt „Erneut versuchen“).
 */
export async function loadMessages(): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('coach_messages')
    .select('coach_message_id, role, content, created_at')
    .order('created_at', { ascending: false })
    .limit(VISIBLE_MESSAGES);
  if (error) throw error;
  return [...data].reverse();
}

/**
 * Schickt eine Nachricht an den Coach (Edge Function coach-chat).
 * Zurück kommen die gespeicherte Nachricht und die Antwort des Coachs;
 * die App schreibt coach_messages nie selbst.
 */
export async function sendMessage(message: string): Promise<{ ok: true; messages: ChatMessage[] } | ApiFailure> {
  const result = await invokeFunction<{ messages: ChatMessage[] }>('coach-chat', { message });
  return result.ok ? { ok: true, messages: result.data.messages } : result;
}
