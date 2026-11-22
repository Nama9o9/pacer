import { z } from 'zod';

import { MAX_PHASES, SESSION_WINDOW_DAYS } from './limits.ts';

/**
 * Response-Schema für Gemini (strukturierte Ausgabe).
 *
 * Laut Gemini-Doku (Structured output, Stand 22.11.2026):
 * - Gemini garantiert gültiges JSON, aber keine fachlich richtigen Werte.
 *   Deshalb prüfen danach die Regeln in rules.ts.
 * - Regeln gehören in description-Felder und die System-Instruktion,
 *   nicht in komplizierte Schema-Konstrukte.
 * - Kurze Feldnamen und wenige optionale Felder halten das Schema einfach.
 *
 * Ruhetage werden nicht ausgegeben: Tage ohne Session sind Ruhetage.
 */
export const SESSION_TYPES = ['easy', 'long', 'tempo', 'interval', 'race'] as const;

export const PLAN_SCHEMA = z.object({
  begruendung: z
    .string()
    .min(1)
    .max(600)
    .describe('Begründung des Plans für den Läufer: 2–3 Sätze auf Deutsch, per Du'),
  phasen: z
    .array(
      z.object({
        name: z.string().min(1).max(40).describe('Kurzer Name, z. B. Grundlage, Aufbau, Spitze, Tapering'),
        fokus: z.string().min(1).max(200).describe('Worauf es in der Phase ankommt, ein Satz'),
        start: z.iso.date(),
        ende: z.iso.date(),
      }),
    )
    .min(1)
    .max(MAX_PHASES)
    .describe('Chronologisch und lückenlos vom Starttag bis zum Wettkampftag'),
  sessions: z
    .array(
      z.object({
        datum: z.iso.date().describe('Ein Datum aus erlaubteTage oder der Wettkampftag'),
        typ: z.enum(SESSION_TYPES),
        distanzM: z.number().int().positive().describe('Zieldistanz in Metern'),
        dauerS: z.number().int().positive().optional().describe('Optional: Zieldauer in Sekunden'),
        paceMin: z.number().int().positive().describe('Schnelleres Ende des Pace-Bereichs in Sekunden pro km'),
        paceMax: z.number().int().positive().describe('Langsameres Ende des Pace-Bereichs in Sekunden pro km'),
        text: z.string().min(1).max(200).describe('Kurze Beschreibung der Einheit auf Deutsch'),
      }),
    )
    .min(1)
    .max(SESSION_WINDOW_DAYS)
    .describe('Konkrete Einheiten vom Starttag bis sessionFensterEnde, chronologisch'),
});

export type GeneratedPlan = z.infer<typeof PLAN_SCHEMA>;
export type GeneratedSession = GeneratedPlan['sessions'][number];
export type GeneratedPhase = GeneratedPlan['phasen'][number];
