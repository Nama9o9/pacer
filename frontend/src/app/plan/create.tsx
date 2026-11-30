import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/Card';
import { RetryScreen } from '@/components/RetryScreen';
import { Palette } from '@/constants/theme';
import { PlanButton } from '@/features/plan/PlanButton';
import { PlanOverview } from '@/features/plan/PlanOverview';
import { PlanScreenLayout } from '@/features/plan/PlanScreenLayout';
import { activatePlan, generatePlan, loadPlan } from '@/features/plan/planApi';
import type { PlanView } from '@/utils/plan';
import { toIsoDate } from '@/utils/validation';

type DraftState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; draft: PlanView | null };

/**
 * Plan mit KI erstellen: Vorschau des Entwurfs, dann übernehmen oder neu generieren.
 * Ein vorhandener Entwurf wird direkt als Vorschau gezeigt. Der Plan wird nie
 * automatisch übernommen; erst „Plan übernehmen“ macht ihn aktiv.
 */
export default function CreatePlanScreen() {
  const [draftState, setDraftState] = useState<DraftState>({ kind: 'loading' });
  const [isGenerating, setIsGenerating] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadDraft = useCallback(async () => {
    try {
      setDraftState({ kind: 'ready', draft: await loadPlan('draft') });
    } catch {
      setDraftState({ kind: 'error' });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadDraft();
    }, [loadDraft]),
  );

  async function handleGenerate() {
    setIsGenerating(true);
    setErrorMessage(null);
    const result = await generatePlan();
    if (result.ok) {
      await loadDraft();
    } else {
      setErrorMessage(result.message);
    }
    setIsGenerating(false);
  }

  async function handleActivate(planId: string) {
    setIsActivating(true);
    setErrorMessage(null);
    const result = await activatePlan(planId);
    setIsActivating(false);
    if (result.ok) {
      router.replace('/plan');
    } else {
      setErrorMessage(result.message);
    }
  }

  if (isGenerating) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Palette.teal} />
        <Text style={styles.loadingTitle}>Dein Plan wird erstellt …</Text>
        <Text style={styles.loadingText}>
          Der Coach plant deine nächsten vier Wochen. Das dauert meist 5 bis 20 Sekunden.
        </Text>
      </View>
    );
  }

  if (draftState.kind === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Palette.teal} />
      </View>
    );
  }

  if (draftState.kind === 'error') {
    return <RetryScreen onRetry={() => { setDraftState({ kind: 'loading' }); loadDraft(); }} />;
  }

  const { draft } = draftState;
  const today = toIsoDate(new Date());
  const busy = isActivating;

  if (!draft) {
    return (
      <PlanScreenLayout title="Plan erstellen" onBack={() => router.back()}>
        <Card title="So funktioniert's">
          <Text style={styles.body}>
            Der Coach erstellt aus deinem Ziel, deiner Laufbasis und deinen Trainingstagen einen Plan: eine
            Phasenübersicht bis zum Wettkampf und konkrete Einheiten für die nächsten vier Wochen.
          </Text>
          <Text style={styles.body}>Du siehst zuerst eine Vorschau und entscheidest dann, ob du ihn übernimmst.</Text>
        </Card>
        {errorMessage && <ErrorNote message={errorMessage} />}
        <PlanButton label={errorMessage ? 'Erneut versuchen' : 'Plan erstellen'} onPress={handleGenerate} />
      </PlanScreenLayout>
    );
  }

  return (
    <PlanScreenLayout
      title="Dein Planvorschlag"
      subtitle="Schau ihn dir in Ruhe an. Aktiv wird er erst, wenn du ihn übernimmst."
      onBack={() => router.back()}
    >
      <PlanOverview plan={draft} today={today} />
      {errorMessage && <ErrorNote message={errorMessage} />}
      <View style={styles.actions}>
        <PlanButton label="Plan übernehmen" onPress={() => handleActivate(draft.planId)} isBusy={isActivating} />
        <PlanButton label="Neu generieren" variant="secondary" onPress={handleGenerate} disabled={busy} />
      </View>
    </PlanScreenLayout>
  );
}

/** Fehlermeldung über den Buttons, z. B. von der Function oder beim Übernehmen */
function ErrorNote({ message }: { message: string }) {
  return (
    <View style={styles.error} accessibilityRole="alert">
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
    backgroundColor: Palette.mist,
  },
  loadingTitle: { fontSize: 20, fontWeight: '700', color: Palette.teal, textAlign: 'center' },
  loadingText: { fontSize: 15, lineHeight: 22, color: Palette.textSecondary, textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, color: Palette.textSecondary },
  actions: { gap: 10 },
  error: { backgroundColor: Palette.coral, borderRadius: 14, padding: 12 },
  errorText: { fontSize: 14, lineHeight: 20, color: Palette.teal },
});
