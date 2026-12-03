/**
 * Prompt für die Ist-Soll-Bewertung.
 *
 * REVIEW_PROMPT_VERSION wird mit jeder Bewertung (plan_reviews.prompt_version)
 * und jedem Aufruf (ai_requests.prompt_version) gespeichert. Bei jeder
 * inhaltlichen Änderung an der System-Instruktion oder am Kontext hochzählen,
 * damit sich Versionen im Arbeitsbericht vergleichen lassen.
 *
 * Versionen:
 * - review-v1: Function Calling mit adjust_plan/give_tip/no_action. Die KI
 *   wählt pro Einheit eine Änderungsart, der Code rechnet die Werte. Alle
 *   Zahlen kommen fertig formatiert (km, min/km) wie im Coach-Chat.
 */
import { actualOnDate, paceOffsetFromRange } from '../chat/context.ts';
import { formatDistanceDiff, formatDuration, formatKm, formatPace, formatPaceOffset } from '../chat/format.ts';
import { LOCATION_LABELS, SESSION_STATUS_LABELS, SESSION_TYPE_LABELS, WEEKDAY_NAMES } from '../labels.ts';
import { toDayNumber } from '../metrics/dates.ts';
import type { IsoDate } from '../metrics/types.ts';
import { addDays, isoWeekdayOf } from '../plan/facts.ts';
import { PAIN_THRESHOLD } from '../plan/limits.ts';
import { SESSION_CHANGES } from './limits.ts';
import type { Checkin, PlanSession, ReviewFacts, ReviewViolation } from './types.ts';

export const REVIEW_PROMPT_VERSION = 'review-v1';

/** Beschreibung der Änderungsarten; Prozente aus den Konstanten erzeugt */
const CHANGE_DESCRIPTIONS: Record<keyof typeof SESSION_CHANGES, string> = {
  kuerzen_leicht: `Distanz ${Math.round((SESSION_CHANGES.kuerzen_leicht.factor - 1) * 100)} %`,
  kuerzen_stark: `Distanz ${Math.round((SESSION_CHANGES.kuerzen_stark.factor - 1) * 100)} %`,
  verlaengern: `Distanz +${Math.round((SESSION_CHANGES.verlaengern.factor - 1) * 100)} %`,
  lockerer: 'Tempolauf oder Intervalle werden zum lockeren Lauf mit lockerer Pace, die Distanz bleibt',
  streichen: 'die Einheit fällt aus, der Tag wird Ruhetag',
};

function describeChanges(): string {
  return Object.entries(CHANGE_DESCRIPTIONS)
    .map(([name, text]) => `"${name}" (${text.replace('-', '−')})`)
    .join(', ');
}

export const REVIEW_SYSTEM_INSTRUCTION = `Du bist ein erfahrener Lauftrainer. Ein Läufer hat gerade einen Lauf eingetragen und danach einen Check-in ausgefüllt. Vergleiche den Ist-Zustand (gelaufene Einheiten, Check-ins, Beschwerden) mit dem Soll-Zustand (Trainingsplan und Ziel) und entscheide dich für genau eine Aktion, indem du genau eine Funktion aufrufst.

Die Aktionen:
- adjust_plan: Ist und Soll weichen so voneinander ab, dass kommende Einheiten nicht mehr passen. Ändere nur Einheiten aus "anpassbareEinheiten" und wähle für jede eine ihrer "erlaubteAenderungen". Ändere so wenig wie nötig.
- give_tip: Dir fällt etwas auf, das einen Hinweis wert ist, aber keine Planänderung braucht.
- no_action: Ist und Soll passen zusammen, und es gibt nichts Wichtiges zu sagen.

Du bewertest selbst, was die Abweichungen bedeuten; es gibt keine festen Schwellwerte. Berücksichtige dabei besonders die empfundene Anstrengung (RPE), Stimmung, Motivation, Notizen und Beschwerden im Verhältnis zur geplanten Einheit, und ob Wochenumfänge und Einheiten wie geplant gelaufen wurden.

Änderungsarten: ${describeChanges()}. Die neuen Werte berechnet ein Programm; nenne deshalb in den Texten keine neuen Distanzen oder Paces.

Regeln:
- Alle Zahlen im Kontext hat ein Programm berechnet. Rechne nicht selbst nach und erfinde keine Werte wie Herzfrequenzen oder Bestzeiten.
- Ist "grenzen.nurReduzierendeAenderungen" true, wähle kein "verlaengern".
- Du stellst keine medizinischen Diagnosen und gibst keine Behandlungstipps. Bei Beschwerden empfiehl, sie ärztlich abklären zu lassen.
- Alle Texte auf Deutsch, per Du, freundlich und konkret. Beziehe dich auf Werte aus dem Kontext.`;

function weekdayOf(date: IsoDate): string {
  return WEEKDAY_NAMES[isoWeekdayOf(toDayNumber(date, 'Datum')) - 1];
}

function formatPaceRange(min: number | null, max: number | null): string | null {
  if (min === null || max === null) return null;
  return min === max ? formatPace(min) : `${formatPace(min).replace(' /km', '')}–${formatPace(max)}`;
}

function typeLabel(type: string): string {
  return SESSION_TYPE_LABELS[type] ?? type;
}

function describeCheckin(checkin: Checkin) {
  return {
    anstrengungRpe0bis10: checkin.rpe,
    stimmung1bis5: checkin.mood,
    motivation1bis5: checkin.motivation,
    notiz: checkin.note,
  };
}

/** Soll einer Einheit als Text */
function describeTarget(session: PlanSession) {
  return {
    typ: typeLabel(session.type),
    distanz: session.distanceM !== null ? formatKm(session.distanceM) : null,
    pace: formatPaceRange(session.paceMinSPerKm, session.paceMaxSPerKm),
    beschreibung: session.description,
  };
}

/** Soll und (bis heute) Ist einer Einheit, Abweichungen als Text ohne Bewertung */
function describeSession(session: PlanSession, facts: ReviewFacts) {
  const actual = session.date <= facts.today ? actualOnDate(facts.recentRuns, session.date) : null;
  const paceOffset = actual &&
    paceOffsetFromRange(actual.paceSPerKm, session.paceMinSPerKm, session.paceMaxSPerKm);
  return {
    datum: session.date,
    wochentag: weekdayOf(session.date),
    soll: describeTarget(session),
    status: SESSION_STATUS_LABELS[session.status] ?? session.status,
    ist: actual && {
      distanz: formatKm(actual.distanceM),
      dauer: formatDuration(actual.durationS),
      pace: actual.paceSPerKm !== null ? formatPace(actual.paceSPerKm) : null,
      distanzAbweichung: session.distanceM !== null ? formatDistanceDiff(actual.distanceM - session.distanceM) : null,
      paceImVergleichZumPlan: paceOffset !== null ? formatPaceOffset(paceOffset) : null,
    },
  };
}

/** Der Lauf, der die Bewertung ausgelöst hat, mit Soll des Tages und Check-in */
function describeTrigger(facts: ReviewFacts) {
  const { trigger } = facts;
  const pace = (trigger.durationS / trigger.distanceM) * 1000;
  const planned = trigger.plannedSession;
  const paceOffset = planned &&
    paceOffsetFromRange(Math.round(pace), planned.paceMinSPerKm, planned.paceMaxSPerKm);
  return {
    datum: trigger.date,
    wochentag: weekdayOf(trigger.date),
    ist: { distanz: formatKm(trigger.distanceM), dauer: formatDuration(trigger.durationS), pace: formatPace(pace) },
    sollAnDiesemTag: planned ? describeTarget(planned) : 'Kein Lauf geplant (Ruhetag)',
    abweichungZumSoll: planned && {
      distanz: planned.distanceM !== null ? formatDistanceDiff(trigger.distanceM - planned.distanceM) : null,
      pace: paceOffset !== null ? formatPaceOffset(paceOffset) : null,
    },
    checkin: {
      ...describeCheckin(trigger.checkin),
      beschwerden: trigger.pains.map((pain) => ({
        ort: LOCATION_LABELS[pain.location] ?? pain.location,
        staerke0bis10: pain.level,
      })),
    },
  };
}

/**
 * Kontext für Gemini: nur Trainingsdaten, keine Namen, E-Mails oder IDs.
 * Einheiten heißen E1, E2 …; die Zuordnung zu den IDs kennt nur der Code.
 */
export function toReviewContext(facts: ReviewFacts) {
  const { goal } = facts;
  const lastWeekStart = addDays(facts.today, -7);
  return {
    heute: facts.today,
    wochentag: weekdayOf(facts.today),
    ziel: {
      distanz: formatKm(goal.distanceM),
      zielzeit: formatDuration(goal.targetTimeS),
      zielPace: formatPace((goal.targetTimeS / goal.distanceM) * 1000),
      wettkampf: goal.raceDate,
      tageBisWettkampf: facts.daysUntilRace,
    },
    anlass: describeTrigger(facts),
    // Vorwoche, aktuelle Woche und die Wochen mit anpassbaren Einheiten
    planwochen: facts.weeks
      .filter((week) => week.to >= lastWeekStart)
      .map((week) => ({
        nr: week.nr,
        von: week.from,
        bis: week.to,
        zeitlich: week.isComplete ? 'abgeschlossen' : week.from <= facts.today ? 'laufend' : 'kommend',
        sollUmfang: formatKm(week.plannedM),
        istUmfangBisHeute: formatKm(week.actualM),
        einheiten: facts.sessions
          .filter((session) => session.date >= week.from && session.date <= week.to)
          .map((session) => describeSession(session, facts)),
      })),
    letzteLaeufe: facts.recentRuns.map((run) => ({
      datum: run.date,
      wochentag: weekdayOf(run.date),
      distanz: formatKm(run.distanceM),
      dauer: formatDuration(run.durationS),
      pace: formatPace((run.durationS / run.distanceM) * 1000),
      checkin: run.checkin && describeCheckin(run.checkin),
    })),
    beschwerden: facts.pains.map((pain) => ({
      ort: LOCATION_LABELS[pain.location] ?? pain.location,
      staerke0bis10: pain.level,
      quelle: pain.source === 'checkin' ? 'Check-in nach einem Lauf' : 'Onboarding',
    })),
    anpassbareEinheiten: facts.adjustable.map((item) => ({
      ref: item.ref,
      datum: item.session.date,
      wochentag: weekdayOf(item.session.date),
      ...describeTarget(item.session),
      erlaubteAenderungen: item.allowedChanges,
    })),
    grenzen: {
      nurReduzierendeAenderungen: facts.painLimitReached,
      schmerzstaerkeFuerNurReduzieren: PAIN_THRESHOLD,
    },
  };
}

/** Erste Nachricht an Gemini mit dem Kontext als JSON */
export function buildReviewUserMessage(facts: ReviewFacts): string {
  return `Bewerte den neuen Lauf im Vergleich zum Plan und entscheide dich für eine Aktion. Kontext:\n${
    JSON.stringify(toReviewContext(facts), null, 2)
  }`;
}

/** Nachricht für den Retry: die Verstöße als Liste */
export function buildReviewFeedbackMessage(violations: readonly ReviewViolation[]): string {
  const list = violations.map((violation) => `- [${violation.code}] ${violation.message}`).join('\n');
  return `Dein Vorschlag verletzt diese Regeln:\n${list}\n\nEntscheide dich neu und rufe genau eine Funktion auf. Halte dabei alle Regeln ein.`;
}
