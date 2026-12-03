import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { CardLayout, Palette } from '@/constants/theme';
import { describeChange, type PlanReview } from '@/utils/review';

type ReviewCardProps = {
  review: PlanReview;
  busy: 'accept' | 'reject' | null;
  error: string | null;
  onAccept: () => void;
  onReject: () => void;
  /** Öffnet das Popup, um mit dem Coach über diese Rückmeldung zu reden */
  onAskCoach: () => void;
};

const TITLES: Record<PlanReview['action'], string> = {
  adjust_plan: 'Vorschlag für deinen Plan',
  give_tip: 'Tipp vom Coach',
  no_action: 'Alles im Rahmen',
};

/**
 * Rückmeldung des Coachs nach dem letzten Check-in.
 * Ein Vorschlag (adjust_plan) zeigt alle Änderungen und wird erst übernommen,
 * wenn die Läuferin oder der Läufer zustimmt. Tipps bleiben den Tag über sichtbar.
 * Zu jeder Rückmeldung lässt sich im Chat nachfragen.
 */
export function ReviewCard({ review, busy, error, onAccept, onReject, onAskCoach }: ReviewCardProps) {
  const isProposal = review.action === 'adjust_plan';

  return (
    <View style={styles.card} accessibilityRole="summary">
      <Text style={styles.label}>Coach</Text>
      <Text style={styles.title}>{TITLES[review.action]}</Text>
      <Text style={styles.message}>{review.message}</Text>

      {isProposal && (
        <View style={styles.changes}>
          {review.changes.map((change) => {
            const text = describeChange(change);
            return (
              <View
                key={change.plan_session_id}
                style={styles.change}
                accessibilityLabel={`${text.date}, ${text.label}: vorher ${text.before}, nachher ${text.after}`}
              >
                <Text style={styles.changeHeader}>
                  {text.date} · {text.label}
                </Text>
                <Text style={styles.before}>{text.before}</Text>
                <Text style={styles.after}>→ {text.after}</Text>
              </View>
            );
          })}
          <Text style={styles.hint}>Dein Plan ändert sich nur, wenn du zustimmst.</Text>
        </View>
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      {isProposal && (
        <View style={styles.buttons}>
          <Pressable
            style={[styles.button, styles.primary, busy !== null && styles.disabled]}
            onPress={onAccept}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy !== null, busy: busy === 'accept' }}
          >
            {busy === 'accept' ? <ActivityIndicator color={Palette.meadow} /> : <Text style={styles.primaryText}>Übernehmen</Text>}
          </Pressable>
          <Pressable
            style={[styles.button, styles.secondary, busy !== null && styles.disabled]}
            onPress={onReject}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy !== null, busy: busy === 'reject' }}
          >
            {busy === 'reject' ? <ActivityIndicator color={Palette.teal} /> : <Text style={styles.secondaryText}>Ablehnen</Text>}
          </Pressable>
        </View>
      )}

      <Pressable style={styles.askCoach} onPress={onAskCoach} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.askCoachText}>Mit dem Coach darüber reden →</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // Glacial Sky ist die Farbe des Coachs
  card: { backgroundColor: Palette.sky, borderRadius: CardLayout.radius, padding: CardLayout.padding, gap: 8 },
  label: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Palette.teal,
  },
  title: { fontSize: 18, fontWeight: '700', color: Palette.teal },
  message: { fontSize: 15, lineHeight: 22, color: Palette.teal },
  changes: { gap: 8, marginTop: 4 },
  change: { backgroundColor: Palette.card, borderRadius: 12, padding: 10, gap: 2 },
  changeHeader: { fontSize: 14, fontWeight: '700', color: Palette.teal },
  before: { fontSize: 13, color: Palette.textSecondary, textDecorationLine: 'line-through' },
  after: { fontSize: 14, fontWeight: '600', color: Palette.teal },
  hint: { fontSize: 12, color: Palette.teal },
  error: { fontSize: 14, color: Palette.teal, backgroundColor: Palette.coral, borderRadius: 10, padding: 8 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 4 },
  button: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  primary: { backgroundColor: Palette.teal },
  primaryText: { fontSize: 15, fontWeight: '700', color: Palette.meadow },
  secondary: { backgroundColor: Palette.card, borderWidth: 1, borderColor: Palette.teal },
  secondaryText: { fontSize: 15, fontWeight: '700', color: Palette.teal },
  disabled: { opacity: 0.6 },
  askCoach: { alignSelf: 'flex-start', paddingVertical: 4 },
  askCoachText: { fontSize: 14, fontWeight: '700', color: Palette.teal, textDecorationLine: 'underline' },
});
