import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RetryScreen } from '@/components/RetryScreen';
import { CardLayout, MaxContentWidth, Palette } from '@/constants/theme';
import { AskCoachDialog } from '@/features/review/AskCoachDialog';
import { ReviewCard } from '@/features/review/ReviewCard';
import { usePlanReview } from '@/features/review/usePlanReview';
import { GoalHeroCard } from '@/features/today/GoalHeroCard';
import { TodayCard } from '@/features/today/TodayCard';
import { useTodayData } from '@/features/today/useTodayData';
import { WeekStrip } from '@/features/today/WeekStrip';
import { formatRunSummary } from '@/utils/activities';
import {
  assessGoal,
  buildWeek,
  formatLongDate,
  greetingFor,
  greetingWithName,
  isTrainingDay,
  runDaysInWeek,
  runsOnDay,
  sumRuns,
  weekTrainingDays,
} from '@/utils/today';
import type { PlanReview } from '@/utils/review';

/**
 * Screen „Heute“: Ziel, heutiger Tag und Woche auf einen Blick.
 * Mit aktivem Plan zeigt die Karte „Heute“ die geplante Session.
 */
export default function TodayScreen() {
  const data = useTodayData();
  // Nach dem Annehmen eines Vorschlags „Heute“ neu laden: heutige Einheit und Woche können sich geändert haben
  const planReview = usePlanReview(data.reload);
  // Rückmeldung, über die gerade im Popup gesprochen werden soll
  const [askingAbout, setAskingAbout] = useState<PlanReview | null>(null);

  function handleAskCoach(review: PlanReview, question: string) {
    setAskingAbout(null);
    // Coach-Tab startet damit einen neuen Chat, oben steht die Rückmeldung
    router.navigate({ pathname: '/coach', params: { ask: question, review: review.plan_review_id, tip: review.message } });
  }

  if (data.status === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Palette.teal} />
      </View>
    );
  }

  if (data.status === 'error') {
    return <RetryScreen onRetry={data.reload} />;
  }

  if (data.status === 'missing') {
    return (
      <RetryScreen
        message="Dein Ziel oder deine Laufbasis wurde nicht gefunden."
        onRetry={data.reload}
      />
    );
  }

  // Zeitpunkt des Ladens gilt als „jetzt“, damit alle Karten denselben Tag nutzen
  const { goal, baseline, weekRuns, loadedAt: now, displayName, hasActivePlan, todaySession, weekSessions } = data;
  const todayTotal = sumRuns(runsOnDay(now, weekRuns));
  const runDays = runDaysInWeek(now, weekRuns.map((run) => run.started_at));

  return (
    // Unten kein Safe-Area-Abstand: Die Tab-Leiste liegt darunter und übernimmt den Rand
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.date}>{formatLongDate(now)}</Text>
            <Text style={styles.greeting}>{greetingWithName(greetingFor(now), displayName)}</Text>
          </View>
        </View>

        <GoalHeroCard goal={goal} assessment={assessGoal(goal, baseline)} today={now} />
        <TodayCard
          isTrainingDay={isTrainingDay(now, baseline.available_days)}
          hasActivePlan={hasActivePlan}
          todaySession={todaySession}
          todayRunSummary={todayTotal && formatRunSummary(todayTotal.distanceM, todayTotal.durationS)}
          onAddRun={() => router.push('/run/new')}
          onCreatePlan={() => router.push('/plan/create')}
        />
        {planReview.review && (
          <ReviewCard
            review={planReview.review}
            busy={planReview.busy}
            error={planReview.error}
            onAccept={planReview.accept}
            onReject={planReview.reject}
            onAskCoach={() => setAskingAbout(planReview.review)}
          />
        )}
        <AskCoachDialog
          key={askingAbout?.plan_review_id ?? 'closed'}
          review={askingAbout}
          onCancel={() => setAskingAbout(null)}
          onAsk={(question) => askingAbout && handleAskCoach(askingAbout, question)}
        />
        <WeekStrip
          week={buildWeek(now, weekTrainingDays(now, baseline.available_days, weekSessions), runDays)}
          onOpenPlan={() => router.push('/plan')}
        />

        <Text style={styles.disclaimer}>Pacer ersetzt keine ärztliche Beratung.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.mist },
  safeArea: { flex: 1, backgroundColor: Palette.mist },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: CardLayout.padding,
    gap: CardLayout.gap,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 4,
  },
  headerText: { gap: 2 },
  date: { fontSize: 14, color: Palette.textSecondary },
  greeting: { fontSize: 28, fontWeight: '700', color: Palette.teal },
  disclaimer: { fontSize: 12, color: Palette.textSecondary, textAlign: 'center', marginTop: 8 },
});
