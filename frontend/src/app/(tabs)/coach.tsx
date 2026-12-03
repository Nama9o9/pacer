import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RetryScreen } from '@/components/RetryScreen';
import { CardLayout, MaxContentWidth, Palette } from '@/constants/theme';
import { MessageBubble } from '@/features/coach/MessageBubble';
import { useCoachChat } from '@/features/coach/useCoachChat';
import { CHAT_MAX_MESSAGE_CHARS, CHAT_SUGGESTIONS, formatMessageTime, type ChatMessage } from '@/utils/chat';

/**
 * Coach-Chat: Gespräch mit dem KI-Coach, mehrere Chats wie in einer Chat-App.
 * Beim Öffnen der App startet ein neuer Chat; „Neu“ startet jederzeit einen
 * leeren, „Chats“ zeigt alle bisherigen (umbenennen, löschen). Der Coach kennt in jedem Chat Ziel, Plan und
 * letzte Läufe (Kontext baut die Edge Function coach-chat).
 * Mit ?ask=…&review=…&tip=… (aus dem Popup der Coach-Karte auf „Heute“) startet ein neuer Chat,
 * der mit dem Tipp des Coachs beginnt, gefolgt von der Frage. Der Tipp steht sofort da,
 * nicht erst nach der Antwort.
 */
export default function CoachScreen() {
  const chat = useCoachChat();
  const { openConversationById, refresh } = chat;
  const params = useLocalSearchParams<{ conversation?: string; ask?: string; review?: string; tip?: string }>();
  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList<ChatMessage>>(null);

  // Aus der Chat-Liste gewählter Chat (Parameter ?conversation=…)
  useEffect(() => {
    if (params.conversation) {
      openConversationById(params.conversation);
      // Parameter zurücksetzen, damit „Neu“ den Chat nicht wieder öffnet
      router.setParams({ conversation: undefined });
    }
  }, [params.conversation, openConversationById]);

  // Frage aus dem Popup der Coach-Karte: neuer Chat, Frage gleich senden
  useEffect(() => {
    if (!params.ask) return;
    const question = params.ask;
    const intro = params.review && params.tip ? { planReviewId: params.review, message: params.tip } : null;
    // Parameter zurücksetzen, damit die Frage nicht ein zweites Mal gesendet wird
    router.setParams({ ask: undefined, review: undefined, tip: undefined });
    if (intro) chat.startWithIntro(intro);
    else void chat.openConversation(null);
    void handleSend(question);
    // Nur auf eine neue Frage reagieren; handleSend ändert sich mit jedem Render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.ask]);

  useFocusEffect(
    useCallback(() => {
      // Kommt gerade ein Chat aus der Liste, öffnet ihn der Effekt oben
      if (!params.conversation) refresh();
      // Nur beim Fokus auslösen, nicht bei jeder Parameter-Änderung
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refresh]),
  );

  // Öffnet sich die Tastatur, bleibt die letzte Nachricht sichtbar
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => listRef.current?.scrollToEnd({ animated: true }));
    return () => subscription.remove();
  }, []);

  async function handleSend(text: string) {
    setDraft('');
    const sent = await chat.send(text);
    // Nichts geht verloren: Bei einem Fehler kommt die Nachricht zurück ins Eingabefeld
    if (!sent) setDraft(text);
  }

  function handleNewChat() {
    setDraft('');
    chat.openConversation(null);
  }

  if (chat.state.kind === 'error') {
    return <RetryScreen onRetry={() => chat.openConversation(chat.conversation)} />;
  }

  const now = new Date();
  const isEmpty = chat.state.kind === 'ready' && chat.messages.length === 0 && !chat.pending && !chat.intro;

  return (
    // Unten kein Safe-Area-Abstand: Die Tab-Leiste liegt darunter und übernimmt den Rand
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      {/*
        'padding' auch auf Android: Expo SDK 58 läuft dort immer edge-to-edge,
        das Fenster wird beim Öffnen der Tastatur nicht mehr verkleinert.
        Ohne Ausgleich läge das Eingabefeld unter der Tastatur.
      */}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Coach</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {chat.conversation?.title ?? 'Neuer Chat'}
            </Text>
          </View>
          <Pressable style={styles.headerButton} onPress={() => router.push('/chats')} accessibilityRole="button">
            <Text style={styles.headerButtonText}>Chats</Text>
          </Pressable>
          <Pressable
            style={[styles.headerButton, styles.headerButtonPrimary]}
            onPress={handleNewChat}
            disabled={!!chat.pending}
            accessibilityRole="button"
            accessibilityLabel="Neuen Chat starten"
          >
            <Text style={[styles.headerButtonText, styles.headerButtonTextPrimary]}>＋ Neu</Text>
          </Pressable>
        </View>

        {chat.state.kind === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator color={Palette.teal} />
          </View>
        ) : isEmpty ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Was möchtest du wissen?</Text>
            <Text style={styles.emptyText}>
              Der Coach kennt dein Ziel, deinen Plan und deine letzten Läufe. Frag ihn einfach.
            </Text>
            {CHAT_SUGGESTIONS.map((suggestion) => (
              <Pressable
                key={suggestion}
                style={styles.suggestion}
                onPress={() => handleSend(suggestion)}
                accessibilityRole="button"
              >
                <Text style={styles.suggestionText}>{suggestion}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <FlatList
            ref={listRef}
            style={styles.flex}
            contentContainerStyle={styles.list}
            data={chat.messages}
            keyExtractor={(item) => item.coach_message_id}
            renderItem={({ item }) => (
              <MessageBubble role={item.role} content={item.content} time={formatMessageTime(item.created_at, now)} />
            )}
            // Tipp, mit dem der neue Chat beginnt: sofort sichtbar, bis er gespeichert zurückkommt
            ListHeaderComponent={chat.intro ? <MessageBubble role="assistant" content={chat.intro.message} /> : undefined}
            ListFooterComponent={
              chat.pending ? (
                <View>
                  <MessageBubble role="user" content={chat.pending} isPending />
                  <View style={styles.typing}>
                    <ActivityIndicator size="small" color={Palette.textSecondary} />
                    <Text style={styles.typingText}>Coach schreibt …</Text>
                  </View>
                </View>
              ) : undefined
            }
            // Neue Nachrichten unten: nach dem Laden und Senden ans Ende scrollen
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          />
        )}

        {chat.errorMessage && (
          <View style={styles.error} accessibilityRole="alert">
            <Text style={styles.errorText}>{chat.errorMessage}</Text>
          </View>
        )}

        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="Nachricht an den Coach"
            placeholderTextColor={Palette.textSecondary}
            multiline
            maxLength={CHAT_MAX_MESSAGE_CHARS}
            editable={!chat.pending}
            accessibilityLabel="Nachricht an den Coach"
          />
          <Pressable
            style={[styles.send, (!draft.trim() || !!chat.pending) && styles.sendDisabled]}
            onPress={() => handleSend(draft)}
            disabled={!draft.trim() || !!chat.pending}
            accessibilityRole="button"
            accessibilityLabel="Senden"
          >
            <Text style={styles.sendText}>Senden</Text>
          </Pressable>
        </View>
        <Text style={styles.disclaimer}>Der Coach ist eine KI und ersetzt keine ärztliche Beratung.</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  safeArea: { flex: 1, backgroundColor: Palette.mist },
  header: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: CardLayout.padding,
    paddingTop: 8,
    paddingBottom: 8,
  },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 28, fontWeight: '700', color: Palette.teal },
  subtitle: { fontSize: 14, color: Palette.textSecondary },
  headerButton: {
    borderWidth: 1.5,
    borderColor: Palette.teal,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  headerButtonPrimary: { backgroundColor: Palette.teal },
  headerButtonText: { fontSize: 14, fontWeight: '700', color: Palette.teal },
  headerButtonTextPrimary: { color: Palette.meadow },
  list: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: CardLayout.padding,
    paddingVertical: 8,
  },
  empty: { flex: 1, padding: CardLayout.padding, gap: 10, justifyContent: 'center' },
  emptyTitle: { fontSize: 20, fontWeight: '700', color: Palette.teal, textAlign: 'center' },
  emptyText: { fontSize: 15, lineHeight: 22, color: Palette.textSecondary, textAlign: 'center', marginBottom: 8 },
  suggestion: {
    backgroundColor: Palette.card,
    borderWidth: 1,
    borderColor: Palette.line,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  suggestionText: { fontSize: 15, color: Palette.teal, fontWeight: '600' },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  typingText: { fontSize: 13, color: Palette.textSecondary },
  error: { marginHorizontal: CardLayout.padding, backgroundColor: Palette.coral, borderRadius: 14, padding: 10 },
  errorText: { fontSize: 14, lineHeight: 20, color: Palette.teal },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: CardLayout.padding,
    paddingTop: 8,
  },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 120,
    backgroundColor: Palette.card,
    borderWidth: 1,
    borderColor: Palette.line,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Palette.teal,
  },
  send: { backgroundColor: Palette.teal, borderRadius: 16, paddingHorizontal: 16, height: 46, justifyContent: 'center' },
  sendDisabled: { opacity: 0.4 },
  sendText: { fontSize: 15, fontWeight: '700', color: Palette.meadow },
  disclaimer: { fontSize: 11, color: Palette.textSecondary, textAlign: 'center', paddingVertical: 6 },
});
