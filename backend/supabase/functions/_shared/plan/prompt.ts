/**
 * Prompt für die Plangenerierung.
 *
 * PLAN_PROMPT_VERSION wird mit jedem Plan (training_plans.prompt_version)
 * und jedem Aufruf (ai_requests.prompt_version) gespeichert. Bei jeder
 * inhaltlichen Änderung an SYSTEM_INSTRUCTION oder am Kontext hochzählen,
 * damit sich Versionen im Arbeitsbericht vergleichen lassen.
 *
 * Versionen:
 * - plan-v1: Die KI wählte Distanzen in Metern selbst und musste Wochensummen
 *   einhalten. Häufige Verstöße gegen WEEKLY_VOLUME (Rechenfehler) und
 *   PACE_RANGE (die 60-s/km-Grenze fehlte im Prompt).
 * - plan-v2: Die KI wählt pro Woche eine Entwicklung und pro Session eine
 *   Rolle, der Code rechnet die Meter (distances.ts). Wochen kommen fertig
 *   mit Datum und Trainingstagen, alle Pace-Grenzen stehen im Kontext.
 */
import { MAX_WEEKLY_INCREASE, PACE_RANGE_MAX_WIDTH_S, SESSION_ROLE_WEIGHTS, WEEK_PROGRESSIONS } from './limits.ts';
import type { PlanFacts, Violation } from './types.ts';

export const PLAN_PROMPT_VERSION = 'plan-v2';

/** z. B. "steigern (+10 %), halten (0 %), entlasten (−20 %)" – aus den Konstanten erzeugt */
function describeProgressions(): string {
  return Object.entries(WEEK_PROGRESSIONS)
    .map(([name, value]) => {
      const percent = Math.round(value * 100);
      return `"${name}" (${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent)} %)`;
    })
    .join(', ');
}

/** z. B. "kurz" (Gewicht 1), "lang" (Gewicht 2) */
function describeRoles(): string {
  return Object.entries(SESSION_ROLE_WEIGHTS)
    .map(([name, weight]) => `"${name}" (Gewicht ${String(weight).replace('.', ',')})`)
    .join(', ');
}

export const PLAN_SYSTEM_INSTRUCTION = `Du bist ein erfahrener Lauftrainer. Du erstellst einen Trainingsplan ausschließlich auf Grundlage der Daten im Kontext. Du triffst die Trainingsentscheidungen; die Distanzen in Metern berechnet anschließend ein Programm aus deinen Entscheidungen. Rechne deshalb selbst keine Meter aus.

Deine Entscheidungen:
- "phasen": Die Phasen decken lückenlos und ohne Überschneidung den Zeitraum von "start" bis "wettkampf" ab, z. B. Grundlage, Aufbau, Spitze, Tapering. Bei kurzer Vorbereitung reichen weniger Phasen, bei langer Vorbereitung plane mehrere.
- "wochen": Für jede Woche aus "wochen" im Kontext genau ein Eintrag mit "entwicklung". Sie legt den Umfang der Woche gegenüber der Vorwoche fest (Woche 1 gegenüber dem aktuellen Wochenumfang): ${describeProgressions()}. Plane Entlastungswochen, wo es fachlich sinnvoll ist.
- "sessions": Höchstens eine Session pro Tag, nur an den Trainingstagen aus "wochen". Tage ohne Session sind Ruhetage. Die "rolle" legt den Anteil der Session am Wochenumfang fest: ${describeRoles()}. Beispiel: Eine Woche mit "kurz" und "lang" teilt den Umfang 1 : 2. Wird ein langer Lauf länger als "grenzen.maxDistanzProSessionM", lehnt das Programm den Plan ab; wähle dann eine kleinere Rolle oder eine geringere Entwicklung.

Regeln:
- Verwende nur Zahlen, die im Kontext stehen oder innerhalb der dort angegebenen Grenzen liegen. Erfinde keine Werte wie Herzfrequenzen, Bestzeiten oder Laufhistorie.
- Paces in Sekunden pro km: paceMin ist das schnellere, paceMax das langsamere Ende. Ein Pace-Bereich ist höchstens "grenzen.pace.maxBreiteSProKm" breit und liegt zwischen "grenzen.pace.schnellsteSProKm" und "grenzen.pace.langsamsteSProKm". Sessions vom Typ "easy" und "long" nicht schneller als "grenzen.pace.easyNichtSchnellerAls".
- Ist "wettkampfImFenster" true, plane am Wettkampftag genau eine Session vom Typ "race" (die Distanz setzt das Programm). Sonst keine Session vom Typ "race".
- Ist "grenzen.keineIntensitaetBis" gesetzt, plane bis einschließlich zu diesem Datum keine Sessions vom Typ "tempo" oder "interval".
- Du stellst keine medizinischen Diagnosen und gibst keine Behandlungstipps. Gibt es Beschwerden, plane vorsichtig und empfiehl in der Begründung, die Beschwerden ärztlich abklären zu lassen.
- Ist "ziel.machbarkeit" "unrealistic", sag das in der Begründung freundlich und plane trotzdem sinnvoll für die Distanz.
- Die Begründung hat 2 bis 3 Sätze auf Deutsch, spricht den Läufer mit Du an und erklärt, warum der Plan so aufgebaut ist.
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
 * Alle Zahlen sind vom Code berechnet; Wochen und Wochentage stehen fertig
 * dabei, damit das Modell sie nicht selbst aus dem Datum ableiten muss.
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
    wochen: facts.weeks.map((week) => ({
      nr: week.nr,
      von: week.from,
      bis: week.to,
      trainingstage: week.trainingDays.map((day) => ({ datum: day.date, wochentag: WEEKDAY_NAMES[day.weekday - 1] })),
    })),
    grenzen: {
      maxSteigerungProWocheProzent: Math.round(MAX_WEEKLY_INCREASE * 100),
      maxDistanzProSessionM: facts.longRunCapM,
      keineIntensitaetBis: facts.noIntensityUntil,
      pace: {
        schnellsteSProKm: facts.paceFastestSPerKm,
        langsamsteSProKm: facts.paceSlowestSPerKm,
        easyNichtSchnellerAls: facts.easyFastestSPerKm,
        maxBreiteSProKm: PACE_RANGE_MAX_WIDTH_S,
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
