import { z } from 'zod';

import { MAX_PHASES, SESSION_ROLE_WEIGHTS, SESSION_WINDOW_DAYS, WEEK_PROGRESSIONS } from './limits.ts';

/**
 * Response-Schema für Gemini (strukturierte Ausgabe), ab plan-v2.
 *
 * Grundsatz „Code rechnet, KI interpretiert“: Die KI wählt keine Meter,
 * sondern trifft Trainingsentscheidungen aus festen Listen:
 * - pro Woche die Entwicklung (WEEK_PROGRESSIONS: halten, steigern …)
 * - pro Session die Rolle (SESSION_ROLE_WEIGHTS: kurz, mittel, lang)
 * Die Distanzen rechnet danach distances.ts aus. In plan-v1 hat die KI
 * Meter selbst gewählt und sich bei den Wochensummen oft verrechnet.
 *
 * Laut Gemini-Doku (Structured output, Stand 22.11.2026):
 * - Gemini garantiert gültiges JSON, aber keine fachlich richtigen Werte.
 *   Deshalb prüfen danach die Regeln in rules.ts.
 * - Regeln gehören in description-Felder und die System-Instruktion.
 * - Kurze Feldnamen und wenige optionale Felder halten das Schema einfach.
 *
 * Ruhetage werden nicht ausgegeben: Tage ohne Session sind Ruhetage.
 */
export const SESSION_TYPES = ['easy', 'long', 'tempo', 'interval', 'race'] as const;

const PROGRESSION_KEYS = Object.keys(WEEK_PROGRESSIONS) as [keyof typeof WEEK_PROGRESSIONS, ...(keyof typeof WEEK_PROGRESSIONS)[]];
const ROLE_KEYS = Object.keys(SESSION_ROLE_WEIGHTS) as [keyof typeof SESSION_ROLE_WEIGHTS, ...(keyof typeof SESSION_ROLE_WEIGHTS)[]];

export type WeekProgression = keyof typeof WEEK_PROGRESSIONS;
export type SessionRole = keyof typeof SESSION_ROLE_WEIGHTS;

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
  wochen: z
    .array(
      z.object({
        nr: z.number().int().min(1).describe('Nummer der Woche aus "wochen" im Kontext'),
        entwicklung: z.enum(PROGRESSION_KEYS).describe('Umfang dieser Woche gegenüber der Vorwoche'),
      }),
    )
    .min(1)
    .max(5)
    .describe('Genau ein Eintrag für jede Woche aus "wochen" im Kontext'),
  sessions: z
    .array(
      z.object({
        datum: z.iso.date().describe('Ein Trainingstag aus "wochen" oder der Wettkampftag'),
        typ: z.enum(SESSION_TYPES),
        rolle: z.enum(ROLE_KEYS).describe('Anteil am Wochenumfang: kurz, mittel oder lang'),
        paceMin: z.number().int().positive().describe('Schnelleres Ende des Pace-Bereichs in Sekunden pro km'),
        paceMax: z.number().int().positive().describe('Langsameres Ende des Pace-Bereichs in Sekunden pro km'),
        text: z.string().min(1).max(200).describe('Kurze Beschreibung der Einheit auf Deutsch'),
      }),
    )
    .min(1)
    .max(SESSION_WINDOW_DAYS)
    .describe('Konkrete Einheiten vom Starttag bis sessionFensterEnde, chronologisch'),
});

/** Antwort der KI, wie sie Gemini liefert (ohne Meter) */
export type GeneratedPlan = z.infer<typeof PLAN_SCHEMA>;
export type GeneratedSession = GeneratedPlan['sessions'][number];
export type GeneratedPhase = GeneratedPlan['phasen'][number];

/** Session nach der Berechnung durch den Code: mit Distanz in Metern */
export type ComputedSession = GeneratedSession & { distanzM: number };

/** Plan nach der Berechnung durch den Code; darauf laufen die Prüfregeln */
export type ComputedPlan = Omit<GeneratedPlan, 'sessions'> & {
  sessions: ComputedSession[];
  /** Vom Code berechneter Zielumfang je Planwoche */
  wochenUmfangM: number[];
};
