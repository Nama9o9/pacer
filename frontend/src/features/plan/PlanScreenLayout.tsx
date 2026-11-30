import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CardLayout, MaxContentWidth, Palette } from '@/constants/theme';

type PlanScreenLayoutProps = {
  title: string;
  subtitle?: string;
  onBack: () => void;
  children: ReactNode;
};

/** Rahmen der Plan-Screens: „‹ Zurück“, Titel, scrollbarer Inhalt im Pacer-Stil */
export function PlanScreenLayout({ title, subtitle, onBack, children }: PlanScreenLayoutProps) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" style={styles.back}>
          <Text style={styles.backText}>‹ Zurück</Text>
        </Pressable>
        <Text style={styles.title}>{title}</Text>
        {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
        {children}
        <Text style={styles.disclaimer}>Pacer ersetzt keine ärztliche Beratung.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Palette.mist },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: CardLayout.padding,
    gap: CardLayout.gap,
  },
  back: { alignSelf: 'flex-start' },
  backText: { fontSize: 15, color: Palette.textSecondary },
  title: { fontSize: 28, fontWeight: '700', color: Palette.teal, marginTop: 8 },
  subtitle: { fontSize: 15, lineHeight: 22, color: Palette.textSecondary, marginTop: -8 },
  disclaimer: { fontSize: 12, color: Palette.textSecondary, textAlign: 'center', marginTop: 8 },
});
