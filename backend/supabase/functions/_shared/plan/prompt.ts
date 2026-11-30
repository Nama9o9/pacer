/**
 * Prompt für die Plangenerierung.
 *
 * PLAN_PROMPT_VERSION wird mit jedem Plan (training_plans.prompt_version)
 * und jedem Aufruf (ai_requests.prompt_version) gespeichert. Bei jeder
 * inhaltlichen Änderung an SYSTEM_INSTRUCTION oder am Kontext hochzählen,
 * damit sich Versionen im Arbeitsbericht vergleichen lassen.
 */
import { MAX_WEEKLY_INCREASE } from './limits.ts';
import type { PlanFacts, Violation } from './types.ts';

export const PLAN_PROMPT_VERSION = 'plan-v1';

export const PLAN_SYSTEM_INSTRUCTION = `Du bist ein erfahrener Lauftrainer. Du erstellst einen Trainingsplan ausschließlich auf Grundlage der Daten im Kontext.

Regeln:
- Verwende nur Zahlen, die im Kontext stehen oder innerhalb der dort angegebenen Grenzen liegen. Erfinde keine Werte wie Herzfrequenzen, Bestzeiten oder Laufhistorie.
- Plane Trainings-Sessions nur an Daten aus "erlaubteTage". Höchstens eine Session pro Tag. Tage ohne Session sind Ruhetage.
- Konkrete Sessions nur von "start" bis "sessionFensterEnde".
- Halte die Wochenumfänge (7-Tage-Blöcke ab "start") unter "grenzen.maxUmfangProWocheM". Steigere den Umfang von Woche zu Woche höchstens um "grenzen.maxSteigerungProWocheProzent" Prozent gegenüber der stärksten Vorwoche.
- Keine einzelne Session länger als "grenzen.maxDistanzProSessionM" (außer dem Wettkampf).
- Paces in Sekunden pro km: paceMin ist das schnellere, paceMax das langsamere Ende. Bleib innerhalb von "grenzen.pace". Sessions vom Typ "easy" und "long" nicht schneller als "grenzen.pace.easyNichtSchnellerAls".
- Die Phasen decken lückenlos und ohne Überschneidung den Zeitraum von "start" bis "wettkampf" ab, z. B. Grundlage, Aufbau, Spitze, Tapering. Bei kurzer Vorbereitung reichen weniger Phasen.
- Ist "wettkampfImFenster" true, plane am Wettkampftag genau eine Session vom Typ "race" mit der Zieldistanz. Sonst keine Session vom Typ "race".
- Ist "grenzen.keineIntensitaetBis" gesetzt, plane bis einschließlich zu diesem Datum keine Sessions vom Typ "tempo" oder "interval".
- Du stellst keine medizinischen Diagnosen und gibst keine Behandlungstipps. Gibt es Beschwerden, plane vorsichtig und empfiehl in der Begründung, die Beschwerden ärztlich abklären zu lassen.
- Ist "ziel.machbarkeit" "unrealistic", sag das in der Begründung freundlich und plane trotzdem sinnvoll für die Distanz.
- Die Begründung hat 2 bis 3 Sätze auf Deutsch und spricht den Läufer mit Du an.
- Antworte ausschließlich im vorgegebenen JSON-Format.`;

const WEEKDAY_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const LOCATION_LABELS: Record<string, string> = {
  knee_left: 'Knie (links)',
  knee_right: 'Knie (rechts)',
  shin: 'Schienbein',
  achilles: 'Achillessehne',
  calf: 'Wade',
  foot: 'Fuß',
  hip: 'Hüfte',
  back: 'Rücken',
  other: 'Andere',
};

/**
 * Kontext für Gemini: nur Trainingsdaten, keine Namen, E-Mails oder IDs.
 * Alle Zahlen sind vom Code berechnet; Wochentage stehen fertig dabei,
 * damit das Modell sie nicht selbst aus dem Datum ableiten muss.
 */
export function toPromptContext(facts: PlanFacts) {
  return {
    heute: facts.today,
    start: facts.startDate,
    wettkampf: facts.raceDate,
    sessionFensterEnde: facts.windowEnd,
    wettkampfImFenster: facts.raceInWindow,
    tageBisWettkampf: facts.daysUntilRace,
    wochenBisWettkampf: facts.weeksUntilRace,
    ziel: {
      distanzM: facts.goalDistanceM,
      zielzeitS: facts.targetTimeS,
      zielPaceSProKm: facts.goalPaceSPerKm,
      machbarkeit: facts.feasibility,
    },
    basis: {
      laeufeProWoche: facts.runsPerWeek,
      wochenumfangM: facts.baseWeeklyVolumeM,
      laengsterLaufM: facts.longestRunM,
      zeit5kS: facts.recent5kTimeS,
      pace5kSProKm: facts.pace5kSPerKm,
      laeuftSeitMonaten: facts.runningSinceMonths,
      prognoseZielzeitS: facts.predictedTimeS,
      prognosePaceSProKm: facts.predictedPaceSPerKm,
    },
    letzteWochen: facts.recentWeeks.map((week) => ({
      wocheAb: week.weekStart,
      umfangM: week.totalDistanceM,
      laeufe: week.runCount,
      laengsterLaufM: week.longestRunM,
    })),
    beschwerden: facts.pains.map((pain) => ({
      ort: LOCATION_LABELS[pain.location] ?? pain.location,
      staerke: pain.level,
    })),
    erlaubteTage: facts.trainingDays.map((day) => ({ datum: day.date, wochentag: WEEKDAY_NAMES[day.weekday - 1] })),
    grenzen: {
      maxUmfangProWocheM: facts.weeklyVolumeCapsM,
      maxSteigerungProWocheProzent: Math.round(MAX_WEEKLY_INCREASE * 100),
      maxDistanzProSessionM: facts.longRunCapM,
      keineIntensitaetBis: facts.noIntensityUntil,
      pace: {
        schnellsteSProKm: facts.paceFastestSPerKm,
        langsamsteSProKm: facts.paceSlowestSPerKm,
        easyNichtSchnellerAls: facts.easyFastestSPerKm,
      },
    },
  };
}

/** Erste Nachricht an Gemini mit dem Kontext als JSON */
export function buildPlanUserMessage(facts: PlanFacts): string {
  return `Erstelle einen Trainingsplan auf Grundlage dieses Kontexts:\n${JSON.stringify(toPromptContext(facts), null, 2)}`;
}

/** Nachricht für den Retry: die Verstöße als Liste */
export function buildFeedbackMessage(violations: readonly Violation[]): string {
  const list = violations.map((violation) => `- [${violation.code}] ${violation.message}`).join('\n');
  return `Dein Plan verletzt diese Regeln:\n${list}\n\nErstelle den kompletten Plan neu und halte dabei alle Regeln aus der Anweisung ein.`;
}
