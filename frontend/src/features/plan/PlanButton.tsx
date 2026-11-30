import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { Palette } from '@/constants/theme';

type PlanButtonProps = {
  label: string;
  onPress: () => void;
  /** primary: Teal gefüllt, secondary: nur Rahmen */
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  /** Zeigt einen Spinner statt des Texts */
  isBusy?: boolean;
};

/** Button der Plan-Screens im Stil der übrigen App */
export function PlanButton({ label, onPress, variant = 'primary', disabled = false, isBusy = false }: PlanButtonProps) {
  const isPrimary = variant === 'primary';
  return (
    <Pressable
      style={[styles.button, isPrimary ? styles.primary : styles.secondary, (disabled || isBusy) && styles.disabled]}
      onPress={onPress}
      disabled={disabled || isBusy}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || isBusy, busy: isBusy }}
    >
      {isBusy ? (
        <ActivityIndicator color={isPrimary ? Palette.meadow : Palette.teal} />
      ) : (
        <Text style={[styles.text, isPrimary ? styles.textPrimary : styles.textSecondary]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { borderRadius: 14, paddingVertical: 14, alignItems: 'center', minHeight: 50, justifyContent: 'center' },
  primary: { backgroundColor: Palette.teal },
  secondary: { borderWidth: 1.5, borderColor: Palette.teal, backgroundColor: Palette.card },
  disabled: { opacity: 0.5 },
  text: { fontSize: 16, fontWeight: '700' },
  textPrimary: { color: Palette.meadow },
  textSecondary: { color: Palette.teal },
});
