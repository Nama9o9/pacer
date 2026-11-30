import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RetryScreen } from '@/components/RetryScreen';
import { CardLayout, MaxContentWidth, Palette } from '@/constants/theme';
import { loadConversations } from '@/features/coach/chatApi';
import { formatMessageTime, type ChatConversation } from '@/utils/chat';

type ListState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; conversations: ChatConversation[] };

/** Alle bisherigen Chats mit dem Coach, zuletzt genutzter zuerst; ein Tipp öffnet den Chat */
export default function ChatsScreen() {
  const [state, setState] = useState<ListState>({ kind: 'loading' });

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
          <Pressable
            style={styles.item}
            onPress={() => openChat(item.coach_conversation_id)}
            accessibilityRole="button"
            accessibilityLabel={`Chat ${item.title}, zuletzt ${formatMessageTime(item.last_message_at, now)}`}
          >
            <Text style={styles.itemTitle} numberOfLines={2}>
              {item.title}
            </Text>
            <Text style={styles.itemMeta}>{formatMessageTime(item.last_message_at, now)}</Text>
          </Pressable>
        )}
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
    backgroundColor: Palette.card,
    borderWidth: 1,
    borderColor: Palette.line,
    borderRadius: CardLayout.radius,
    padding: CardLayout.padding,
    gap: 4,
  },
  itemTitle: { fontSize: 16, fontWeight: '600', color: Palette.teal },
  itemMeta: { fontSize: 13, color: Palette.textSecondary },
});
