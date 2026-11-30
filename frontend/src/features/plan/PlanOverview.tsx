import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/Card';
import { Palette } from '@/constants/theme';
import {
  formatSessionTarget,
  formatShortDate,
  phaseOnDate,
  SESSION_TYPE_LABELS,
  type PlanSessionRow,
  type PlanView,
} from '@/utils/plan';

type PlanOverviewProps = {
  plan: PlanView;
  /** Heutiges Datum „JJJJ-MM-TT“: hebt heute hervor, vergangene Tage werden blasser */
  today: string;
};

/** Begründung, Phasenübersicht und Sessions nach Wochen; für Vorschau und Plan-Screen */
export function PlanOverview({ plan, today }: PlanOverviewProps) {
  const currentPhase = phaseOnDate(plan.phases, today);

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

      {plan.weeks.map((week) => (
        <Card key={week.nr} title={`Woche ${week.nr} · ${formatShortDate(week.from)} – ${formatShortDate(week.to)}`}>
          {week.sessions.map((session) => (
            <SessionRow key={session.plan_session_id} session={session} today={today} />
          ))}
        </Card>
      ))}

      <Text style={styles.hint}>Tage ohne Einheit sind Ruhetage.</Text>
    </View>
  );
}

function SessionRow({ session, today }: { session: PlanSessionRow; today: string }) {
  const isToday = session.session_date === today;
  const isPast = session.session_date < today;
  const target = formatSessionTarget(session);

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
        {target !== '' && <Text style={styles.meta}>{target}</Text>}
        {session.description && <Text style={styles.body}>{session.description}</Text>}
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
  sessionDate: { width: 72, fontSize: 14, fontWeight: '600', color: Palette.teal },
  sessionText: { flex: 1, gap: 2 },
  sessionType: { fontSize: 15, fontWeight: '700', color: Palette.teal },
});
