/**
 * Lädt die aktuellen Beschwerden eines Users mit seinem JWT (RLS greift):
 * die aus dem neuesten Onboarding-Fragebogen und die aus Check-ins seit sinceIso.
 * Gemeinsam genutzt von generate-plan und coach-chat.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type PainRow = { location: string; level: number; checkin_id: string | null };

export async function loadRecentPains(
  supabase: SupabaseClient,
  baselineId: string | null,
  sinceIso: string,
): Promise<PainRow[]> {
  const [onboarding, checkins] = await Promise.all([
    baselineId
      ? supabase.from('pain_reports').select('location, level, checkin_id').eq('baseline_id', baselineId)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('pain_reports')
      .select('location, level, checkin_id')
      .not('checkin_id', 'is', null)
      .gte('created_at', sinceIso),
  ]);
  for (const result of [onboarding, checkins]) {
    if (result.error) {
      throw new Error(`Laden von pain_reports fehlgeschlagen (${result.error.code ?? '?'}: ${result.error.message}).`);
    }
  }
  return [...((onboarding.data ?? []) as PainRow[]), ...((checkins.data ?? []) as PainRow[])];
}
