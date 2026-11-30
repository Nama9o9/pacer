import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Palette } from '@/constants/theme';
import { formatSessionTarget, SESSION_TYPE_LABELS, type PlanSessionRow } from '@/utils/plan';

import { todayStyles } from './styles';

type TodayCardProps = {
  /** Verfügbarer Trainingstag laut Onboarding; nur ohne aktiven Plan relevant */
  isTrainingDay: boolean;
  /** Gibt es einen aktiven Trainingsplan? */
  hasActivePlan: boolean;
  /** Geplante Session für heute, null an Ruhetagen bzw. ohne Plan */
  todaySession: PlanSessionRow | null;
  /** Zusammenfassung der heutigen Läufe, z. B. „8,5 km in 52:10 (6:08 /km)“; null ohne Lauf */
  todayRunSummary: string | null;
  onAddRun: () => void;
  onCreatePlan: () => void;
};

/**
 * Was heute ansteht: mit aktivem Plan die geplante Session oder ein Ruhetag,
 * ohne Plan der verfügbare Trainingstag und der Weg zum Plan.
 */
export function TodayCard({
  isTrainingDay,
  hasActivePlan,
  todaySession,
  todayRunSummary,
  onAddRun,
  onCreatePlan,
}: TodayCardProps) {
  const isSessionDay = hasActivePlan ? todaySession !== null : isTrainingDay;
  const title = hasActivePlan
    ? todaySession
      ? SESSION_TYPE_LABELS[todaySession.session_type]
      : 'Ruhetag'
    : isTrainingDay
      ? 'Trainingstag'
      : 'Ruhetag';

  return (
    <View style={todayStyles.card}>
      <Text style={todayStyles.label}>Heute</Text>
      <View style={styles.row}>
        <View style={[styles.dot, isSessionDay ? styles.dotTraining : styles.dotRest]} />
        <Text style={todayStyles.title}>{title}</Text>
      </View>

      {todaySession && <PlannedSession session={todaySession} />}

      {todayRunSummary ? (
        <Text style={styles.done}>Heute gelaufen: {todayRunSummary}</Text>
      ) : (
        <Text style={todayStyles.body}>{bodyText(hasActivePlan, todaySession !== null)}</Text>
      )}

      <Pressable style={styles.button} onPress={onAddRun} accessibilityRole="button">
        <Text style={styles.buttonText}>Lauf eintragen</Text>
      </Pressable>
      {!hasActivePlan && (
        <Pressable style={styles.secondaryButton} onPress={onCreatePlan} accessibilityRole="button">
          <Text style={styles.secondaryButtonText}>Plan erstellen</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Text unter dem Titel, wenn heute noch nicht gelaufen wurde */
function bodyText(hasActivePlan: boolean, hasSession: boolean): string {
  if (!hasActivePlan) return 'Lass dir vom Coach einen Trainingsplan erstellen.';
  return hasSession ? 'Viel Spaß bei deiner Einheit!' : 'Heute ist laut Plan frei. Erholung gehört zum Training.';
}

/** Ziel und Beschreibung der geplanten Session */
function PlannedSession({ session }: { session: PlanSessionRow }) {
  const target = formatSessionTarget(session);
  return (
    <View style={styles.session}>
      {target !== '' && <Text style={styles.target}>{target}</Text>}
      {session.description && <Text style={todayStyles.body}>{session.description}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  dotTraining: { backgroundColor: Palette.meadow, borderWidth: 1, borderColor: Palette.teal },
  dotRest: { backgroundColor: Palette.line },
  session: { gap: 2 },
  target: { fontSize: 16, fontWeight: '600', color: Palette.teal },
  done: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: Palette.teal },
  button: {
    marginTop: 10,
    backgroundColor: Palette.teal,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  buttonText: { fontSize: 15, fontWeight: '700', color: Palette.meadow },
  secondaryButton: {
    borderWidth: 1.5,
    borderColor: Palette.teal,
    borderRadius: 14,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryButtonText: { fontSize: 15, fontWeight: '700', color: Palette.teal },
});
