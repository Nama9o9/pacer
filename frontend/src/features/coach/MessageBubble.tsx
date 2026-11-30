import { StyleSheet, Text, View } from 'react-native';

import { Palette } from '@/constants/theme';

type MessageBubbleProps = {
  role: 'user' | 'assistant';
  content: string;
  /** z. B. „14:05“; fehlt bei Nachrichten, die noch gesendet werden */
  time?: string;
  /** Nachricht ist noch unterwegs (blasser) */
  isPending?: boolean;
};

/** Sprechblase: eigene Nachrichten rechts in Teal, Coach links in Weiß */
export function MessageBubble({ role, content, time, isPending = false }: MessageBubbleProps) {
  const isUser = role === 'user';
  return (
    <View
      style={[styles.row, isUser ? styles.rowUser : styles.rowCoach]}
      accessibilityLabel={`${isUser ? 'Du' : 'Coach'}${time ? ` um ${time}` : ''}: ${content}`}
    >
      <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleCoach, isPending && styles.pending]}>
        {!isUser && <Text style={styles.sender}>Coach</Text>}
        <Text style={[styles.text, isUser ? styles.textUser : styles.textCoach]}>{content}</Text>
        {time && <Text style={[styles.time, isUser ? styles.timeUser : styles.timeCoach]}>{time}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginVertical: 4 },
  rowUser: { justifyContent: 'flex-end' },
  rowCoach: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '85%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  bubbleUser: { backgroundColor: Palette.teal, borderBottomRightRadius: 6 },
  bubbleCoach: { backgroundColor: Palette.card, borderWidth: 1, borderColor: Palette.line, borderBottomLeftRadius: 6 },
  pending: { opacity: 0.6 },
  sender: { fontSize: 12, fontWeight: '700', color: Palette.textSecondary },
  text: { fontSize: 15, lineHeight: 21 },
  textUser: { color: Palette.mist },
  textCoach: { color: Palette.teal },
  time: { fontSize: 11, alignSelf: 'flex-end' },
  timeUser: { color: Palette.sky },
  timeCoach: { color: Palette.textSecondary },
});
