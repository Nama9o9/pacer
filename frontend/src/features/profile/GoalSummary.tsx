import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { Palette } from '@/constants/theme';
import { daysUntil, formatCountdown, parseIsoDate } from '@/utils/today';
import { calculatePace, distanceLabel, formatDuration, formatGermanDate, formatPace } from '@/utils/validation';

import { InfoRow } from './InfoRow';
import type { ProfileGoalState } from './types';

type GoalSummaryProps = {
  goalState: ProfileGoalState;
  onRetry: () => void;
  /** „Jetzt“ für den Countdown, vom Screen übergeben */
  today: Date;
};

/** Inhalt der Karte „Mein Ziel“ je nach Ladezustand */
export function GoalSummary({ goalState, onRetry, today }: GoalSummaryProps) {
  if (goalState.status === 'loading') {
    return <ActivityIndicator color={Palette.teal} style={styles.loading} />;
  }

  if (goalState.status === 'error' || goalState.status === 'missing') {
    const message =
      goalState.status === 'error'
        ? 'Dein Ziel konnte nicht geladen werden. Prüfe deine Internetverbindung.'
        : 'Es wurde kein aktives Ziel gefunden.';
    return (
      <>
        <Text style={styles.message}>{message}</Text>
        <Pressable onPress={onRetry} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.retry}>Erneut versuchen</Text>
        </Pressable>
      </>
    );
  }

  const { goal } = goalState;
  const raceDate = parseIsoDate(goal.race_date);
  return (
    <>
      <InfoRow label="Distanz" value={distanceLabel(goal.distance_m)} />
      <InfoRow label="Zielzeit" value={formatDuration(goal.target_time_s)} />
      <InfoRow label="Wettkampf" value={formatGermanDate(raceDate)} />
      <InfoRow label="Zielpace" value={`${formatPace(calculatePace(goal.distance_m, goal.target_time_s))} min/km`} />
      <Text style={styles.countdown}>{formatCountdown(daysUntil(raceDate, today))}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 12 },
  message: { fontSize: 15, lineHeight: 21, color: Palette.textSecondary },
  retry: { fontSize: 15, fontWeight: '600', color: Palette.teal },
  countdown: { fontSize: 15, fontWeight: '600', color: Palette.teal },
});
