import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RetryScreen } from '@/components/RetryScreen';
import { CardLayout, MaxContentWidth, Palette } from '@/constants/theme';
import { deleteConversation, loadConversations, renameConversation } from '@/features/coach/chatApi';
import { RenameDialog } from '@/features/coach/RenameDialog';
import { formatMessageTime, type ChatConversation } from '@/utils/chat';

type ListState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; conversations: ChatConversation[] };

/**
 * Alle bisherigen Chats mit dem Coach, zuletzt genutzter zuerst.
 * Ein Tipp öffnet den Chat, „⋯“ bietet Umbenennen und Löschen.
 */
export default function ChatsScreen() {
  const [state, setState] = useState<ListState>({ kind: 'loading' });
  /** Chat, der gerade umbenannt wird; null = Dialog geschlossen */
  const [renaming, setRenaming] = useState<ChatConversation | null>(null);

  const load = useCallback(async () => {
    try {
      setState({ kind: 'ready', conversations: await loadConversations() });
    } catch {
      setState({ kind: 'error' });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  function openChat(conversationId: string) {
    router.navigate({ pathname: '/coach', params: { conversation: conversationId } });
  }

  function showActions(conversation: ChatConversation) {
    Alert.alert(conversation.title, undefined, [
      { text: 'Umbenennen', onPress: () => setRenaming(conversation) },
      { text: 'Löschen', style: 'destructive', onPress: () => confirmDelete(conversation) },
      { text: 'Abbrechen', style: 'cancel' },
    ]);
  }

  function confirmDelete(conversation: ChatConversation) {
    Alert.alert('Chat löschen?', `„${conversation.title}“ wird mit allen Nachrichten endgültig gelöscht.`, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          const result = await deleteConversation(conversation.coach_conversation_id);
          if (result.ok) load();
          else Alert.alert('Das hat nicht geklappt', result.message);
        },
      },
    ]);
  }

  /** Speichert den neuen Titel; gibt bei einem Fehler die Meldung für den Dialog zurück */
  async function saveTitle(title: string): Promise<string | null> {
    if (!renaming) return null;
    const result = await renameConversation(renaming.coach_conversation_id, title);
    if (!result.ok) return result.message;
    setRenaming(null);
    load();
    return null;
  }

  if (state.kind === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Palette.teal} />
      </View>
    );
  }

  if (state.kind === 'error') {
    return <RetryScreen onRetry={() => { setState({ kind: 'loading' }); load(); }} />;
  }

  const now = new Date();

  return (
    <SafeAreaView style={styles.safeArea}>
      <FlatList
        contentContainerStyle={styles.content}
        data={state.conversations}
        keyExtractor={(item) => item.coach_conversation_id}
        ListHeaderComponent={
          <View style={styles.header}>
            <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" style={styles.back}>
              <Text style={styles.backText}>‹ Zurück</Text>
            </Pressable>
            <Text style={styles.title}>Chats</Text>
          </View>
        }
        ListEmptyComponent={<Text style={styles.empty}>Noch keine Chats. Schreib dem Coach deine erste Frage.</Text>}
        renderItem={({ item }) => (
          <View style={styles.item}>
            <Pressable
              style={styles.itemMain}
              onPress={() => openChat(item.coach_conversation_id)}
              onLongPress={() => showActions(item)}
              accessibilityRole="button"
              accessibilityLabel={`Chat ${item.title}, zuletzt ${formatMessageTime(item.last_message_at, now)}`}
            >
              <Text style={styles.itemTitle} numberOfLines={2}>
                {item.title}
              </Text>
              <Text style={styles.itemMeta}>{formatMessageTime(item.last_message_at, now)}</Text>
            </Pressable>
            <Pressable
              style={styles.more}
              onPress={() => showActions(item)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Aktionen für ${item.title}`}
            >
              <Text style={styles.moreText}>⋯</Text>
            </Pressable>
          </View>
        )}
      />
      <RenameDialog
        key={renaming?.coach_conversation_id ?? 'geschlossen'}
        initialTitle={renaming?.title ?? null}
        onCancel={() => setRenaming(null)}
        onSave={saveTitle}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.mist },
  safeArea: { flex: 1, backgroundColor: Palette.mist },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: CardLayout.padding, gap: 10 },
  header: { gap: 8, marginBottom: 6 },
  back: { alignSelf: 'flex-start' },
  backText: { fontSize: 15, color: Palette.textSecondary },
  title: { fontSize: 28, fontWeight: '700', color: Palette.teal, marginTop: 8 },
  empty: { fontSize: 15, lineHeight: 22, color: Palette.textSecondary, textAlign: 'center', marginTop: 24 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.card,
    borderWidth: 1,
    borderColor: Palette.line,
    borderRadius: CardLayout.radius,
  },
  itemMain: { flex: 1, padding: CardLayout.padding, gap: 4 },
  more: { paddingHorizontal: 16, alignSelf: 'stretch', justifyContent: 'center' },
  moreText: { fontSize: 22, fontWeight: '700', color: Palette.textSecondary },
  itemTitle: { fontSize: 16, fontWeight: '600', color: Palette.teal },
  itemMeta: { fontSize: 13, color: Palette.textSecondary },
});
