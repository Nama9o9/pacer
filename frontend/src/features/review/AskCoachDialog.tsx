import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { CardLayout, Palette } from '@/constants/theme';
import { CHAT_MAX_MESSAGE_CHARS, validateChatMessage } from '@/utils/chat';
import { REVIEW_CHAT_SUGGESTIONS, type PlanReview } from '@/utils/review';

type AskCoachDialogProps = {
  /** Rückmeldung, über die gesprochen werden soll; offen, solange gesetzt */
  review: PlanReview | null;
  onCancel: () => void;
  /** Bekommt die geprüfte Frage; der Aufrufer öffnet damit den Coach-Chat */
  onAsk: (question: string) => void;
};

/**
 * Popup von der Coach-Karte auf „Heute“ in den Chat: Die Rückmeldung steht oben,
 * darunter passende Fragen zum Antippen oder ein eigenes Eingabefeld.
 * Die Antwort kommt im Coach-Tab in einem neuen Chat; der Coach kennt seine
 * letzten Rückmeldungen aus dem Kontext der Edge Function coach-chat.
 * Der Aufrufer setzt einen key je Rückmeldung, damit das Eingabefeld beim Öffnen leer ist.
 */
export function AskCoachDialog({ review, onCancel, onAsk }: AskCoachDialogProps) {
  const [question, setQuestion] = useState('');
  const [error, setError] = useState<string | null>(null);

  function handleAsk(text: string) {
    const checked = validateChatMessage(text);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    onAsk(checked.message);
  }

  return (
    <Modal visible={review !== null} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <View style={styles.dialog}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Mit dem Coach darüber reden</Text>
            {review && (
              <View style={styles.quote}>
                <Text style={styles.quoteText}>{review.message}</Text>
              </View>
            )}

            {review &&
              REVIEW_CHAT_SUGGESTIONS[review.action].map((suggestion) => (
                <Pressable
                  key={suggestion}
                  style={styles.suggestion}
                  onPress={() => handleAsk(suggestion)}
                  accessibilityRole="button"
                >
                  <Text style={styles.suggestionText}>{suggestion}</Text>
                </Pressable>
              ))}

            <TextInput
              style={styles.input}
              value={question}
              onChangeText={(text) => {
                setQuestion(text);
                setError(null);
              }}
              placeholder="Oder stell deine eigene Frage"
              placeholderTextColor={Palette.textSecondary}
              multiline
              maxLength={CHAT_MAX_MESSAGE_CHARS}
              accessibilityLabel="Eigene Frage an den Coach"
            />
            {error && <Text style={styles.error}>{error}</Text>}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable style={styles.button} onPress={onCancel} accessibilityRole="button">
              <Text style={styles.buttonText}>Abbrechen</Text>
            </Pressable>
            <Pressable
              style={[styles.button, styles.primary, !question.trim() && styles.disabled]}
              onPress={() => handleAsk(question)}
              disabled={!question.trim()}
              accessibilityRole="button"
              accessibilityState={{ disabled: !question.trim() }}
            >
              <Text style={[styles.buttonText, styles.primaryText]}>Fragen</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(32, 70, 84, 0.4)', justifyContent: 'center', padding: 24 },
  dialog: {
    maxHeight: '90%',
    backgroundColor: Palette.card,
    borderRadius: CardLayout.radius,
    padding: CardLayout.padding,
    gap: 12,
  },
  content: { gap: 10 },
  title: { fontSize: 18, fontWeight: '700', color: Palette.teal },
  // Glacial Sky ist die Farbe des Coachs, wie auf der Karte
  quote: { backgroundColor: Palette.sky, borderRadius: 12, padding: 10 },
  quoteText: { fontSize: 14, lineHeight: 20, color: Palette.teal },
  suggestion: {
    borderWidth: 1,
    borderColor: Palette.line,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  suggestionText: { fontSize: 15, fontWeight: '600', color: Palette.teal },
  input: {
    minHeight: 46,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: Palette.line,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: Palette.teal,
  },
  error: { fontSize: 13, color: '#991B1B' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  button: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
  primary: { backgroundColor: Palette.teal },
  disabled: { opacity: 0.5 },
  buttonText: { fontSize: 15, fontWeight: '700', color: Palette.teal },
  primaryText: { color: Palette.meadow },
});
