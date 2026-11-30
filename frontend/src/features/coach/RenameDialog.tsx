import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CardLayout, Palette } from '@/constants/theme';
import { CONVERSATION_TITLE_MAX_CHARS, validateConversationTitle } from '@/utils/chat';

type RenameDialogProps = {
  /** Offen, solange ein Titel gesetzt ist */
  initialTitle: string | null;
  onCancel: () => void;
  /** Gibt bei Erfolg nichts zurück, bei einem Fehler die Meldung */
  onSave: (title: string) => Promise<string | null>;
};

/**
 * Dialog zum Umbenennen eines Chats. Eigenes Modal statt Alert.prompt,
 * weil Alert.prompt nur auf iOS existiert.
 * Der Aufrufer setzt einen key je Chat, damit der Dialog beim Öffnen frisch mit dem Titel startet.
 */
export function RenameDialog({ initialTitle, onCancel, onSave }: RenameDialogProps) {
  const [title, setTitle] = useState(initialTitle ?? '');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSave() {
    const checked = validateConversationTitle(title);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setIsSaving(true);
    const saveError = await onSave(checked.title);
    setIsSaving(false);
    if (saveError) setError(saveError);
  }

  return (
    <Modal visible={initialTitle !== null} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <View style={styles.dialog}>
          <Text style={styles.title}>Chat umbenennen</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            maxLength={CONVERSATION_TITLE_MAX_CHARS}
            autoFocus
            selectTextOnFocus
            accessibilityLabel="Neuer Titel"
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <View style={styles.actions}>
            <Pressable style={styles.button} onPress={onCancel} accessibilityRole="button">
              <Text style={styles.buttonText}>Abbrechen</Text>
            </Pressable>
            <Pressable
              style={[styles.button, styles.primary, isSaving && styles.disabled]}
              onPress={handleSave}
              disabled={isSaving}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, styles.primaryText]}>Speichern</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(32, 70, 84, 0.4)', justifyContent: 'center', padding: 24 },
  dialog: { backgroundColor: Palette.card, borderRadius: CardLayout.radius, padding: CardLayout.padding, gap: 12 },
  title: { fontSize: 18, fontWeight: '700', color: Palette.teal },
  input: {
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
