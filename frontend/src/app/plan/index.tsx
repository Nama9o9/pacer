import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/Card';
import { RetryScreen } from '@/components/RetryScreen';
import { Palette } from '@/constants/theme';
import { PlanButton } from '@/features/plan/PlanButton';
import { PlanOverview } from '@/features/plan/PlanOverview';
import { PlanScreenLayout } from '@/features/plan/PlanScreenLayout';
import { usePlan } from '@/features/plan/usePlan';
import { toIsoDate } from '@/utils/validation';

/** Trainingsplan, wird aus „Heute“ geöffnet: zeigt den aktiven Plan */
export default function PlanScreen() {
  const plan = usePlan('active');

  if (plan.status === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Palette.teal} />
      </View>
    );
  }

  if (plan.status === 'error') {
    return <RetryScreen onRetry={plan.reload} />;
  }

  if (!plan.plan) {
    return (
      <PlanScreenLayout title="Trainingsplan" onBack={() => router.back()}>
        <Card title="Noch kein Plan">
          <Text style={styles.body}>
            Du hast noch keinen aktiven Trainingsplan. Der Coach erstellt dir einen Vorschlag passend zu deinem Ziel.
          </Text>
        </Card>
        <PlanButton label="Plan erstellen" onPress={() => router.push('/plan/create')} />
      </PlanScreenLayout>
    );
  }

  return (
    <PlanScreenLayout title="Trainingsplan" onBack={() => router.back()}>
      <PlanOverview plan={plan.plan} runs={plan.runs} today={toIsoDate(new Date())} />
      <PlanButton label="Neuen Plan erstellen" variant="secondary" onPress={() => router.push('/plan/create')} />
    </PlanScreenLayout>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.mist },
  body: { fontSize: 15, lineHeight: 22, color: Palette.textSecondary },
});
