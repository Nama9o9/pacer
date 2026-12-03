import type { IsoDate } from '../metrics/types.ts';

/**
 * Alle Daten, aus denen der Kontext für den Coach entsteht. Die Function
 * lädt sie mit dem User-JWT. Bewusst ohne Namen, E-Mail oder IDs.
 * Jeder Teil darf fehlen (z. B. noch kein Plan), der Chat funktioniert trotzdem.
 */
export type ChatInput = {
  /** Heutiges Datum in Europe/Berlin, von außen übergeben */
  today: IsoDate;
  goal: { distanceM: number; targetTimeS: number; raceDate: IsoDate } | null;
  baseline: { kmPerWeek: number; recent5kTimeS: number; availableDays: number[] } | null;
  /** Aktiver Plan, null ohne Plan */
  plan: {
    phases: { name: string; focus: string | null; startDate: IsoDate; endDate: IsoDate }[];
    sessions: {
      date: IsoDate;
      type: string;
      distanceM: number | null;
      paceMinSPerKm: number | null;
      paceMaxSPerKm: number | null;
      description: string | null;
      status: string;
    }[];
  } | null;
  /** Läufe der letzten Tage, mit Check-in, falls vorhanden */
  runs: {
    startedAt: string;
    distanceM: number;
    durationS: number;
    checkin: { rpe: number; mood: number; motivation: number; note: string | null } | null;
  }[];
  pains: { location: string; level: number; source: 'onboarding' | 'checkin' }[];
  /** Letzte Rückmeldungen des Coachs nach Check-ins (Tabelle plan_reviews), neueste zuerst */
  reviews: {
    createdAt: string;
    action: string;
    /** nur bei Vorschlägen (adjust_plan), sonst null */
    status: string | null;
    message: string;
    changes: { date: IsoDate; change: string }[];
  }[];
};
