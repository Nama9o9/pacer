import type { ChatConversation, ChatMessage } from '@/utils/chat';
import { invokeFunction, type ApiFailure } from '@/utils/edgeFunctions';
import { FUNCTION_NETWORK_ERROR } from '@/utils/plan';
import { supabase } from '@/utils/supabase';

/** So viele Nachrichten zeigt ein Chat beim Öffnen, so viele Chats die Liste */
const VISIBLE_MESSAGES = 50;
const VISIBLE_CONVERSATIONS = 50;

/**
 * Alle Chats des Users, zuletzt genutzter zuerst. RLS liefert nur die eigenen.
 * Wirft bei Fehlern (der Screen zeigt „Erneut versuchen“).
 */
export async function loadConversations(): Promise<ChatConversation[]> {
  const { data, error } = await supabase
    .from('coach_conversations')
    .select('coach_conversation_id, title, last_message_at')
    .order('last_message_at', { ascending: false })
    .limit(VISIBLE_CONVERSATIONS);
  if (error) throw error;
  return data;
}

/** Ein Chat, null wenn es ihn nicht (mehr) gibt */
export async function loadConversation(conversationId: string): Promise<ChatConversation | null> {
  const { data, error } = await supabase
    .from('coach_conversations')
    .select('coach_conversation_id, title, last_message_at')
    .eq('coach_conversation_id', conversationId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Die letzten Nachrichten eines Chats (älteste zuerst) */
export async function loadMessages(conversationId: string): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('coach_messages')
    .select('coach_message_id, role, content, created_at')
    .eq('coach_conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(VISIBLE_MESSAGES);
  if (error) throw error;
  return [...data].reverse();
}

/**
 * Schickt eine Nachricht an den Coach (Edge Function coach-chat).
 * Ohne conversationId startet ein neuer Chat; mit planReviewId beginnt er mit dieser
 * Rückmeldung des Coachs (Frage zu einem Tipp auf „Heute“). Zurück kommen der Chat
 * sowie alle gespeicherten Nachrichten; die App schreibt nie selbst.
 */
export async function sendMessage(
  message: string,
  conversationId: string | null,
  planReviewId: string | null = null,
): Promise<{ ok: true; conversation: Pick<ChatConversation, 'coach_conversation_id' | 'title'>; messages: ChatMessage[] } | ApiFailure> {
  const body = conversationId
    ? { message, conversation_id: conversationId }
    : planReviewId
      ? { message, plan_review_id: planReviewId }
      : { message };
  const result = await invokeFunction<{
    conversation: Pick<ChatConversation, 'coach_conversation_id' | 'title'>;
    messages: ChatMessage[];
  }>('coach-chat', body);
  return result.ok ? { ok: true, ...result.data } : result;
}

/** Benennt einen Chat um (RPC; die Datenbank prüft, dass er dem User gehört) */
export async function renameConversation(conversationId: string, title: string): Promise<{ ok: true } | ApiFailure> {
  try {
    const { error } = await supabase.rpc('rename_coach_conversation', {
      p_coach_conversation_id: conversationId,
      p_title: title,
    });
    if (!error) return { ok: true };
    return { ok: false, code: error.code ?? null, message: 'Der Chat konnte nicht umbenannt werden. Bitte versuch es noch einmal.' };
  } catch {
    return { ok: false, code: null, message: FUNCTION_NETWORK_ERROR };
  }
}

/** Löscht einen Chat mit allen Nachrichten endgültig (RPC) */
export async function deleteConversation(conversationId: string): Promise<{ ok: true } | ApiFailure> {
  try {
    const { error } = await supabase.rpc('delete_coach_conversation', { p_coach_conversation_id: conversationId });
    if (!error) return { ok: true };
    return { ok: false, code: error.code ?? null, message: 'Der Chat konnte nicht gelöscht werden. Bitte versuch es noch einmal.' };
  } catch {
    return { ok: false, code: null, message: FUNCTION_NETWORK_ERROR };
  }
}
