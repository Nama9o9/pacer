/**
 * Lesezugriffe für coach-chat, alle mit dem User-JWT (RLS greift).
 * Die Trainingsdaten kommen nie aus dem Request-Body.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import { CHAT_MAX_REVIEWS, type ChatInput, type StoredMessage } from '../_shared/chat/mod.ts';
import { loadRecentPains, type PainRow } from '../_shared/supabase/pains.ts';

export type ChatReader = {
  /** Anzahl der Chat-Aufrufe des Users seit sinceIso (für das Tageslimit) */
  countChatRequestsSince(sinceIso: string): Promise<number>;
  /** Unterhaltung des Users (RLS), null wenn es sie nicht gibt oder sie einem anderen gehört */
  findConversation(conversationId: string): Promise<{ coach_conversation_id: string; title: string } | null>;
  /** Rückmeldung des Coachs (RLS), null wenn es sie nicht gibt oder sie einem anderen gehört */
  findPlanReview(planReviewId: string): Promise<{ message: string; created_at: string } | null>;
  /** Die letzten limit Nachrichten einer Unterhaltung (neueste zuerst) */
  loadHistory(conversationId: string, limit: number): Promise<StoredMessage[]>;
  /**
   * Ziel, Baseline, aktiver Plan, Läufe mit Check-ins, Beschwerden und Rückmeldungen des Coachs;
   * fehlende Teile sind null bzw. leer
   */
  loadChatInput(runsSinceIso: string, painSinceIso: string, reviewsSinceIso: string): Promise<Omit<ChatInput, 'today'>>;
};

type GoalRow = { distance_m: number; target_time_s: number; race_date: string };
type BaselineRow = { baseline_id: string; km_per_week: number | string; recent_5k_time_s: number; available_days: number[] };
type PhaseRow = { name: string; focus: string | null; start_date: string; end_date: string };
type SessionRow = {
  session_date: string;
  session_type: string;
  target_distance_m: number | null;
  target_pace_min_s_per_km: number | null;
  target_pace_max_s_per_km: number | null;
  description: string | null;
  status: string;
};
type CheckinRow = { rpe: number; mood: number; motivation: number; note: string | null };
type RunRow = {
  started_at: string;
  distance_m: number;
  duration_s: number;
  /** Eingebettete Relation: je nach Erkennung durch PostgREST Objekt oder Liste */
  checkins: CheckinRow | CheckinRow[] | null;
};

type ReviewRow = { action: string; status: string | null; message: string; changes: unknown; created_at: string };

/** Einträge der jsonb-Spalte plan_reviews.changes → Datum und Art; Einträge mit falschem Format fallen weg */
function toReviewChanges(changes: unknown): ChatInput['reviews'][number]['changes'] {
  if (!Array.isArray(changes)) return [];
  return changes.flatMap((entry) =>
    typeof entry?.session_date === 'string' && typeof entry?.change === 'string'
      ? [{ date: entry.session_date, change: entry.change }]
      : []
  );
}

/** Datenbankzeilen → ChatInput (ohne heute); reine Funktion */
export function toChatInput(rows: {
  goal: GoalRow | null;
  baseline: BaselineRow | null;
  phases: PhaseRow[] | null;
  sessions: SessionRow[] | null;
  runs: RunRow[];
  pains: PainRow[];
  reviews: ReviewRow[];
}): Omit<ChatInput, 'today'> {
  return {
    goal: rows.goal && { distanceM: rows.goal.distance_m, targetTimeS: rows.goal.target_time_s, raceDate: rows.goal.race_date },
    baseline: rows.baseline && {
      // numeric-Spalten können als String ankommen
      kmPerWeek: Number(rows.baseline.km_per_week),
      recent5kTimeS: rows.baseline.recent_5k_time_s,
      availableDays: rows.baseline.available_days,
    },
    plan: rows.phases && rows.sessions
      ? {
        phases: rows.phases.map((phase) => ({
          name: phase.name,
          focus: phase.focus,
          startDate: phase.start_date,
          endDate: phase.end_date,
        })),
        sessions: rows.sessions.map((session) => ({
          date: session.session_date,
          type: session.session_type,
          distanceM: session.target_distance_m,
          paceMinSPerKm: session.target_pace_min_s_per_km,
          paceMaxSPerKm: session.target_pace_max_s_per_km,
          description: session.description,
          status: session.status,
        })),
      }
      : null,
    runs: rows.runs.map((run) => {
      const checkin = Array.isArray(run.checkins) ? run.checkins[0] ?? null : run.checkins;
      return {
        startedAt: run.started_at,
        distanceM: run.distance_m,
        durationS: run.duration_s,
        checkin: checkin && { rpe: checkin.rpe, mood: checkin.mood, motivation: checkin.motivation, note: checkin.note },
      };
    }),
    pains: rows.pains.map((pain) => ({
      location: pain.location,
      level: pain.level,
      source: pain.checkin_id ? 'checkin' : 'onboarding',
    })),
    reviews: rows.reviews.map((review) => ({
      createdAt: review.created_at,
      action: review.action,
      status: review.status,
      message: review.message,
      changes: toReviewChanges(review.changes),
    })),
  };
}

/** Wirft bei Datenbankfehlern; die Meldung enthält keine Zeileninhalte */
function check<T>(result: { data: T; error: { code?: string; message: string } | null }, what: string): T {
  if (result.error) {
    throw new Error(`Laden von ${what} fehlgeschlagen (${result.error.code ?? '?'}: ${result.error.message}).`);
  }
  return result.data;
}

export function createChatReader(supabase: SupabaseClient): ChatReader {
  return {
    async countChatRequestsSince(sinceIso) {
      const result = await supabase
        .from('ai_requests')
        .select('ai_request_id', { count: 'exact', head: true })
        .eq('kind', 'chat')
        .gte('created_at', sinceIso);
      check(result, 'ai_requests');
      return result.count ?? 0;
    },

    async findConversation(conversationId) {
      const result = await supabase
        .from('coach_conversations')
        .select('coach_conversation_id, title')
        .eq('coach_conversation_id', conversationId)
        .maybeSingle();
      return check(result, 'coach_conversations') as { coach_conversation_id: string; title: string } | null;
    },

    async findPlanReview(planReviewId) {
      const result = await supabase
        .from('plan_reviews')
        .select('message, created_at')
        .eq('plan_review_id', planReviewId)
        .maybeSingle();
      return check(result, 'plan_reviews') as { message: string; created_at: string } | null;
    },

    async loadHistory(conversationId, limit) {
      const result = await supabase
        .from('coach_messages')
        .select('role, content, created_at')
        .eq('coach_conversation_id', conversationId)
        .order('created_at', { ascending: false })
        .limit(limit);
      return (check(result, 'coach_messages') ?? []) as StoredMessage[];
    },

    async loadChatInput(runsSinceIso, painSinceIso, reviewsSinceIso) {
      const [goalResult, baselineResult, planResult, runsResult, reviewsResult] = await Promise.all([
        supabase.from('goals').select('distance_m, target_time_s, race_date').eq('is_active', true).maybeSingle(),
        supabase
          .from('baselines')
          .select('baseline_id, km_per_week, recent_5k_time_s, available_days')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from('training_plans').select('training_plan_id').eq('status', 'active').maybeSingle(),
        supabase
          .from('activities')
          .select('started_at, distance_m, duration_s, checkins(rpe, mood, motivation, note)')
          .gte('started_at', runsSinceIso)
          .order('started_at', { ascending: false }),
        supabase
          .from('plan_reviews')
          .select('action, status, message, changes, created_at')
          .gte('created_at', reviewsSinceIso)
          .order('created_at', { ascending: false })
          .limit(CHAT_MAX_REVIEWS),
      ]);
      const goal = check(goalResult, 'goals') as GoalRow | null;
      const baseline = check(baselineResult, 'baselines') as BaselineRow | null;
      const plan = check(planResult, 'training_plans') as { training_plan_id: string } | null;
      const runs = (check(runsResult, 'activities') ?? []) as RunRow[];
      const reviews = (check(reviewsResult, 'plan_reviews') ?? []) as ReviewRow[];

      const [phasesResult, sessionsResult, pains] = await Promise.all([
        plan
          ? supabase.from('plan_phases').select('name, focus, start_date, end_date').eq('training_plan_id', plan.training_plan_id)
          : Promise.resolve({ data: null, error: null }),
        plan
          ? supabase
            .from('plan_sessions')
            .select('session_date, session_type, target_distance_m, target_pace_min_s_per_km, target_pace_max_s_per_km, description, status')
            .eq('training_plan_id', plan.training_plan_id)
          : Promise.resolve({ data: null, error: null }),
        loadRecentPains(supabase, baseline?.baseline_id ?? null, painSinceIso),
      ]);

      return toChatInput({
        goal,
        baseline,
        phases: check(phasesResult, 'plan_phases') as PhaseRow[] | null,
        sessions: check(sessionsResult, 'plan_sessions') as SessionRow[] | null,
        runs,
        pains,
        reviews,
      });
    },
  };
}
