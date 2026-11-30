import { useFocusEffect } from 'expo-router';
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
import { loadMessages, sendMessage } from '@/features/coach/chatApi';
import { MessageBubble } from '@/features/coach/MessageBubble';
import {
  CHAT_MAX_MESSAGE_CHARS,
  CHAT_SUGGESTIONS,
  formatMessageTime,
  mergeMessages,
  validateChatMessage,
  type ChatMessage,
} from '@/utils/chat';

type HistoryState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready' };

/**
 * Coach-Chat: Gespräch mit dem KI-Coach. Der Coach kennt Ziel, Plan und
 * letzte Läufe (Kontext baut die Edge Function coach-chat). Gespeichert
 * werden Nachrichten nur von der Function; die App liest sie.
 */
export default function CoachScreen() {
  const [historyState, setHistoryState] = useState<HistoryState>({ kind: 'loading' });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  /** Nachricht, die gerade gesendet wird; wird bis zur Antwort blass angezeigt */
  const [pending, setPending] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);

  // Öffnet sich die Tastatur, bleibt die letzte Nachricht sichtbar
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => listRef.current?.scrollToEnd({ animated: true }));
    return () => subscription.remove();
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const loaded = await loadMessages();
      setMessages((current) => mergeMessages(current, loaded));
      setHistoryState({ kind: 'ready' });
    } catch {
      setHistoryState((current) => (current.kind === 'ready' ? current : { kind: 'error' }));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadHistory();
    }, [loadHistory]),
  );

  async function handleSend(text: string) {
    if (pending) return;
    const checked = validateChatMessage(text);
    if (!checked.ok) {
      setErrorMessage(checked.error);
      return;
    }

    setErrorMessage(null);
    setPending(checked.message);
    setDraft('');
    const result = await sendMessage(checked.message);
    setPending(null);

    if (result.ok) {
      setMessages((current) => mergeMessages(current, result.messages));
    } else {
      // Nichts geht verloren: Die Nachricht kommt zurück ins Eingabefeld
      setDraft(checked.message);
      setErrorMessage(result.message);
    }
  }

  if (historyState.kind === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Palette.teal} />
      </View>
    );
  }

  if (historyState.kind === 'error') {
    return (
      <RetryScreen
        onRetry={() => {
          setHistoryState({ kind: 'loading' });
          loadHistory();
        }}
      />
    );
  }

  const now = new Date();
  const isEmpty = messages.length === 0 && !pending;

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
          <Text style={styles.title}>Coach</Text>
          <Text style={styles.subtitle}>Fragen zu deinem Training, deinem Plan und deinen Läufen</Text>
        </View>

        {isEmpty ? (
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
            data={messages}
            keyExtractor={(item) => item.coach_message_id}
            renderItem={({ item }) => (
              <MessageBubble role={item.role} content={item.content} time={formatMessageTime(item.created_at, now)} />
            )}
            ListFooterComponent={
              pending ? (
                <View>
                  <MessageBubble role="user" content={pending} isPending />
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

        {errorMessage && (
          <View style={styles.error} accessibilityRole="alert">
            <Text style={styles.errorText}>{errorMessage}</Text>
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
            editable={!pending}
            accessibilityLabel="Nachricht an den Coach"
          />
          <Pressable
            style={[styles.send, (!draft.trim() || !!pending) && styles.sendDisabled]}
            onPress={() => handleSend(draft)}
            disabled={!draft.trim() || !!pending}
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.mist },
  safeArea: { flex: 1, backgroundColor: Palette.mist },
  header: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: CardLayout.padding,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 2,
  },
  title: { fontSize: 28, fontWeight: '700', color: Palette.teal },
  subtitle: { fontSize: 14, color: Palette.textSecondary },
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
