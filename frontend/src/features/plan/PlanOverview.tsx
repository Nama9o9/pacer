import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/Card';
import { Palette } from '@/constants/theme';
import { formatRunSummary } from '@/utils/activities';
import {
  formatSessionTarget,
  formatShortDate,
  phaseOnDate,
  SESSION_TYPE_LABELS,
  weeksWithActuals,
  type DayActual,
  type PlanRun,
  type PlanSessionRow,
  type PlanView,
} from '@/utils/plan';

type PlanOverviewProps = {
  plan: PlanView;
  /**
   * Eingetragene Läufe ab Planstart. Mit Läufen zeigt die Übersicht Soll und Ist
   * und markiert Extra-Läufe; ohne (Vorschau eines Entwurfs) nur das Soll.
   */
  runs?: readonly PlanRun[];
  /** Heutiges Datum „JJJJ-MM-TT“: hebt heute hervor, vergangene Tage werden blasser */
  today: string;
};

/** Ist eines Tages als Text, z. B. „Ist: 5,2 km in 28:30 (5:29 /km)“ */
function describeActual(actual: DayActual): string {
  const runs = actual.runCount > 1 ? ` · ${actual.runCount} Läufe` : '';
  return `Ist: ${formatRunSummary(actual.distanceM, actual.durationS)}${runs}`;
}

/** Begründung, Phasenübersicht und Sessions nach Wochen; für Vorschau und Plan-Screen */
export function PlanOverview({ plan, runs, today }: PlanOverviewProps) {
  const currentPhase = phaseOnDate(plan.phases, today);
  const showActuals = runs !== undefined;
  const weeks = weeksWithActuals(plan.weeks, plan.startDate, runs ?? [], today);

  return (
    <View style={styles.container}>
      {plan.rationale && (
        <Card title="Warum dieser Plan">
          <Text style={styles.body}>{plan.rationale}</Text>
        </Card>
      )}

      <Card title="Phasen bis zum Wettkampf">
        {plan.phases.map((phase) => {
          const isCurrent = phase.plan_phase_id === currentPhase?.plan_phase_id;
          return (
            <View key={phase.plan_phase_id} style={[styles.phase, isCurrent && styles.phaseCurrent]}>
              <Text style={styles.phaseName}>
                {phase.name}
                {isCurrent ? '  · jetzt' : ''}
              </Text>
              <Text style={styles.meta}>
                {formatShortDate(phase.start_date)} – {formatShortDate(phase.end_date)}
              </Text>
              {phase.focus && <Text style={styles.body}>{phase.focus}</Text>}
            </View>
          );
        })}
      </Card>

      {weeks.map((week) => (
        <Card key={week.nr} title={`Woche ${week.nr} · ${formatShortDate(week.from)} – ${formatShortDate(week.to)}`}>
          {week.items.map((item) =>
            item.kind === 'session' ? (
              <SessionRow
                key={item.session.plan_session_id}
                session={item.session}
                actual={item.actual}
                showActual={showActuals}
                today={today}
              />
            ) : (
              <ExtraRunRow key={`extra-${item.date}`} date={item.date} actual={item.actual} today={today} />
            ),
          )}
        </Card>
      ))}

      <Text style={styles.hint}>
        Tage ohne Einheit sind Ruhetage.
        {showActuals ? ' Blau markiert sind Extra-Läufe an Tagen ohne geplante Einheit.' : ''}
      </Text>
    </View>
  );
}

type SessionRowProps = {
  session: PlanSessionRow;
  /** Läufe des Tages, null ohne Lauf oder in der Zukunft */
  actual: DayActual | null;
  /** Ist-Zeile anzeigen (nur im Plan-Screen, nicht in der Vorschau) */
  showActual: boolean;
  today: string;
};

function SessionRow({ session, actual, showActual, today }: SessionRowProps) {
  const isToday = session.session_date === today;
  const isPast = session.session_date < today;
  const target = formatSessionTarget(session);
  // Nur Fakten: Ist oder „kein Lauf“, keine Bewertung der Abweichung
  const actualText = !showActual || session.session_type === 'rest'
    ? null
    : actual
      ? describeActual(actual)
      : isPast
        ? 'Kein Lauf eingetragen'
        : null;

  return (
    <View
      style={[styles.session, isToday && styles.sessionToday, isPast && styles.sessionPast]}
      accessibilityLabel={`${formatShortDate(session.session_date)}, ${SESSION_TYPE_LABELS[session.session_type]}, ${target}${isToday ? ', heute' : ''}`}
    >
      <Text style={styles.sessionDate}>{formatShortDate(session.session_date)}</Text>
      <View style={styles.sessionText}>
        <Text style={styles.sessionType}>
          {SESSION_TYPE_LABELS[session.session_type]}
          {isToday ? '  · heute' : ''}
        </Text>
        {target !== '' && <Text style={styles.meta}>Soll: {target}</Text>}
        {session.description && <Text style={styles.body}>{session.description}</Text>}
        {actualText && <Text style={styles.actual}>{actualText}</Text>}
      </View>
    </View>
  );
}

/** Lauf an einem Tag ohne geplante Einheit, farblich abgesetzt */
function ExtraRunRow({ date, actual, today }: { date: string; actual: DayActual; today: string }) {
  const isToday = date === today;
  const text = describeActual(actual);

  return (
    <View
      style={[styles.session, styles.sessionExtra]}
      accessibilityLabel={`${formatShortDate(date)}, Extra-Lauf ohne geplante Einheit, ${text}${isToday ? ', heute' : ''}`}
    >
      <Text style={styles.sessionDate}>{formatShortDate(date)}</Text>
      <View style={styles.sessionText}>
        <Text style={styles.sessionType}>
          Extra-Lauf
          {isToday ? '  · heute' : ''}
        </Text>
        <Text style={styles.actual}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  body: { fontSize: 14, lineHeight: 20, color: Palette.textSecondary },
  meta: { fontSize: 13, color: Palette.textSecondary },
  hint: { fontSize: 12, color: Palette.textSecondary, textAlign: 'center' },
  phase: { gap: 2, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 12 },
  phaseCurrent: { backgroundColor: Palette.mist, borderWidth: 1, borderColor: Palette.meadow },
  phaseName: { fontSize: 16, fontWeight: '700', color: Palette.teal },
  session: { flexDirection: 'row', gap: 12, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12 },
  sessionToday: { backgroundColor: Palette.meadow },
  sessionPast: { opacity: 0.55 },
  sessionExtra: { backgroundColor: Palette.sky },
  sessionDate: { width: 72, fontSize: 14, fontWeight: '600', color: Palette.teal },
  sessionText: { flex: 1, gap: 2 },
  sessionType: { fontSize: 15, fontWeight: '700', color: Palette.teal },
  actual: { fontSize: 13, fontWeight: '600', color: Palette.teal },
});
