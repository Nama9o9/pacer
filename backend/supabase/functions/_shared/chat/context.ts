/**
 * Kontext für den Coach-Chat (deterministisch, ohne KI).
 *
 * Grundsatz „Code rechnet, KI interpretiert“: Der Code berechnet Soll und
 * Ist der aktuellen Planwoche, Abweichungen und Paces. Der Coach bekommt
 * nur fertige Werte, als Text in km, min:s und min/km (format.ts), und
 * bewertet sie selbst. Hier gibt es keine Bewertung („gut/zu viel“) und
 * keine Schwellwerte.
 */
import {
  LOCATION_LABELS,
  REVIEW_ACTION_LABELS,
  REVIEW_CHANGE_LABELS,
  REVIEW_STATUS_LABELS,
  SESSION_STATUS_LABELS,
  SESSION_TYPE_LABELS,
  WEEKDAY_NAMES,
} from '../labels.ts';
import { DEFAULT_TIME_ZONE, localDateOf } from '../metrics/dates.ts';
import type { IsoDate } from '../metrics/types.ts';
import { addDays, daysBetween, isoWeekdayOf } from '../plan/facts.ts';
import { toDayNumber } from '../metrics/dates.ts';
import { formatDistanceDiff, formatDuration, formatKm, formatPace, formatPaceOffset } from './format.ts';
import { CHAT_MAX_RECENT_RUNS, CHAT_MAX_REVIEWS, CHAT_RECENT_RUN_DAYS } from './limits.ts';
import type { ChatInput } from './types.ts';

type Run = ChatInput['runs'][number];
type Session = NonNullable<ChatInput['plan']>['sessions'][number];

function weekdayOf(date: IsoDate): string {
  return WEEKDAY_NAMES[isoWeekdayOf(toDayNumber(date, 'Datum')) - 1];
}

/** Pace in s/km, gerundet; null ohne Strecke */
export function paceOf(distanceM: number, durationS: number): number | null {
  return distanceM > 0 ? Math.round((durationS / distanceM) * 1000) : null;
}

/**
 * Abstand einer Pace zum geplanten Bereich in s/km:
 * 0 = im Bereich, positiv = langsamer als paceMax, negativ = schneller als paceMin.
 * null, wenn Pace oder Bereich fehlen. Reine Rechnung, keine Bewertung.
 */
export function paceOffsetFromRange(pace: number | null, min: number | null, max: number | null): number | null {
  if (pace === null || min === null || max === null) return null;
  if (pace > max) return pace - max;
  if (pace < min) return pace - min;
  return 0;
}

/** Summe der Läufe an einem Kalendertag (Europe/Berlin), null ohne Lauf */
export function actualOnDate(runs: readonly Run[], date: IsoDate) {
  const sameDay = runs.filter((run) => localDateOf(run.startedAt, DEFAULT_TIME_ZONE) === date);
  if (sameDay.length === 0) return null;
  const distanceM = sameDay.reduce((sum, run) => sum + run.distanceM, 0);
  const durationS = sameDay.reduce((sum, run) => sum + run.durationS, 0);
  return { distanceM, durationS, paceSPerKm: paceOf(distanceM, durationS) };
}

/** Pace-Bereich als Text, z. B. „7:00–7:30 /km“; null ohne Bereich */
function formatPaceRange(min: number | null, max: number | null): string | null {
  if (min === null || max === null) return null;
  return min === max ? formatPace(min) : `${formatPace(min).replace(' /km', '')}–${formatPace(max)}`;
}

/** Planwoche (7-Tage-Block ab Planstart), in der heute liegt; vor dem Start Woche 1 */
export function currentPlanWeek(planStart: IsoDate, today: IsoDate): { nr: number; from: IsoDate; to: IsoDate } {
  const index = Math.max(0, Math.floor(daysBetween(planStart, today) / 7));
  const from = addDays(planStart, index * 7);
  return { nr: index + 1, from, to: addDays(from, 6) };
}

/** Eine Session mit Soll und (für vergangene Tage und heute) Ist */
function sessionWithActual(session: Session, runs: readonly Run[], today: IsoDate) {
  const isPastOrToday = daysBetween(session.date, today) >= 0;
  const actual = isPastOrToday ? actualOnDate(runs, session.date) : null;
  const paceOffset = actual && paceOffsetFromRange(actual.paceSPerKm, session.paceMinSPerKm, session.paceMaxSPerKm);
  return {
    datum: session.date,
    wochentag: weekdayOf(session.date),
    typ: SESSION_TYPE_LABELS[session.type] ?? session.type,
    soll: {
      distanz: session.distanceM !== null ? formatKm(session.distanceM) : null,
      pace: formatPaceRange(session.paceMinSPerKm, session.paceMaxSPerKm),
      beschreibung: session.description,
    },
    status: SESSION_STATUS_LABELS[session.status] ?? session.status,
    zeitlich: daysBetween(session.date, today) > 0 ? 'vergangen' : session.date === today ? 'heute' : 'kommend',
    ist: actual && {
      distanz: formatKm(actual.distanceM),
      dauer: formatDuration(actual.durationS),
      pace: actual.paceSPerKm !== null ? formatPace(actual.paceSPerKm) : null,
      distanzAbweichung: session.distanceM !== null ? formatDistanceDiff(actual.distanceM - session.distanceM) : null,
      paceImVergleichZumPlan: paceOffset !== null ? formatPaceOffset(paceOffset) : null,
    },
  };
}

/** Aktiver Plan: aktuelle Phase, aktuelle Woche mit Soll/Ist, nächste Einheit */
function planContext(plan: NonNullable<ChatInput['plan']>, runs: readonly Run[], today: IsoDate) {
  const sessions = [...plan.sessions].sort((a, b) => a.date.localeCompare(b.date));
  const phases = [...plan.phases].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const planStart = phases[0]?.startDate ?? sessions[0]?.date;
  if (!planStart) return null;

  const week = currentPlanWeek(planStart, today);
  const phase = phases.find((item) => item.startDate <= today && today <= item.endDate) ?? null;
  const todaySession = sessions.find((session) => session.date === today) ?? null;
  const next = sessions.find((session) => session.date > today) ?? null;

  /** Soll und Ist einer Planwoche; das Ist zählt alle Läufe der Woche bis heute, auch ungeplante */
  const weekContext = (nr: number, from: IsoDate, to: IsoDate) => {
    const weekSessions = sessions.filter((session) => session.date >= from && session.date <= to);
    const weekRuns = runs.filter((run) => {
      const date = localDateOf(run.startedAt, DEFAULT_TIME_ZONE);
      return date >= from && date <= to && date <= today;
    });
    return {
      nr,
      von: from,
      bis: to,
      sollUmfang: formatKm(weekSessions.filter((s) => s.type !== 'race').reduce((sum, s) => sum + (s.distanceM ?? 0), 0)),
      istUmfangBisHeute: formatKm(weekRuns.reduce((sum, run) => sum + run.distanceM, 0)),
      einheiten: weekSessions.map((session) => sessionWithActual(session, runs, today)),
    };
  };

  return {
    // Eigenes Feld, damit „Was steht heute an?“ nicht mit der nächsten Einheit verwechselt wird
    heuteLautPlan: todaySession ? sessionWithActual(todaySession, runs, today) : 'Ruhetag (heute ist keine Einheit geplant)',
    aktuellePhase: phase && { name: phase.name, fokus: phase.focus, von: phase.startDate, bis: phase.endDate },
    phasen: phases.map((item) => ({ name: item.name, von: item.startDate, bis: item.endDate })),
    aktuelleWoche: weekContext(week.nr, week.from, week.to),
    // Für Fragen wie „Wie lief meine letzte Woche?“; in Woche 1 gibt es keine Vorwoche im Plan
    vorwoche: week.nr > 1 ? weekContext(week.nr - 1, addDays(week.from, -7), addDays(week.from, -1)) : null,
    naechsteEinheitNachHeute: next && {
      datum: next.date,
      wochentag: weekdayOf(next.date),
      typ: SESSION_TYPE_LABELS[next.type] ?? next.type,
      distanz: next.distanceM !== null ? formatKm(next.distanceM) : null,
      pace: formatPaceRange(next.paceMinSPerKm, next.paceMaxSPerKm),
      beschreibung: next.description,
    },
    letzteGeplanteEinheitAm: sessions.at(-1)?.date ?? null,
  };
}

/**
 * Eigene Rückmeldungen des Coachs nach Check-ins, neueste zuerst, damit er im Chat
 * erklären kann, was er vorgeschlagen hat und was der Läufer daraus gemacht hat.
 */
function reviewsContext(reviews: ChatInput['reviews']) {
  return [...reviews]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, CHAT_MAX_REVIEWS)
    .map((review) => {
      const date = localDateOf(review.createdAt, DEFAULT_TIME_ZONE);
      return {
        datum: date,
        wochentag: weekdayOf(date),
        art: REVIEW_ACTION_LABELS[review.action] ?? review.action,
        status: review.status && (REVIEW_STATUS_LABELS[review.status] ?? review.status),
        nachricht: review.message,
        aenderungen: review.changes.map((change) => ({
          datum: change.date,
          wochentag: weekdayOf(change.date),
          aenderung: REVIEW_CHANGE_LABELS[change.change] ?? change.change,
        })),
      };
    });
}

/**
 * Kontext für die System-Instruktion des Coachs.
 * Fehlende Teile (kein Ziel, kein Plan, keine Läufe) werden zu null bzw. leeren Listen.
 */
export function buildChatContext(input: ChatInput) {
  const { today, goal, baseline } = input;

  const recentRuns = input.runs
    .map((run) => ({ run, date: localDateOf(run.startedAt, DEFAULT_TIME_ZONE) }))
    .filter(({ date }) => daysBetween(date, today) >= 0 && daysBetween(date, today) < CHAT_RECENT_RUN_DAYS)
    .sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt))
    .slice(0, CHAT_MAX_RECENT_RUNS);

  return {
    heute: today,
    wochentag: weekdayOf(today),
    ziel: goal && {
      distanz: formatKm(goal.distanceM),
      zielzeit: formatDuration(goal.targetTimeS),
      zielPace: formatPace(goal.targetTimeS / (goal.distanceM / 1000)),
      wettkampf: goal.raceDate,
      tageBisWettkampf: daysBetween(today, goal.raceDate),
    },
    basis: baseline && {
      wochenumfangLautOnboarding: formatKm(Math.round(baseline.kmPerWeek * 1000)),
      zeit5k: formatDuration(baseline.recent5kTimeS),
      pace5k: formatPace(baseline.recent5kTimeS / 5),
      verfuegbareTage: [...baseline.availableDays].sort((a, b) => a - b).map((day) => WEEKDAY_NAMES[day - 1]),
    },
    plan: input.plan ? planContext(input.plan, input.runs, today) : null,
    letzteLaeufe: recentRuns.map(({ run, date }) => ({
      datum: date,
      wochentag: weekdayOf(date),
      distanz: formatKm(run.distanceM),
      dauer: formatDuration(run.durationS),
      pace: formatPace((run.durationS / run.distanceM) * 1000),
      checkin: run.checkin && {
        anstrengungRpe0bis10: run.checkin.rpe,
        stimmung1bis5: run.checkin.mood,
        motivation1bis5: run.checkin.motivation,
        notiz: run.checkin.note,
      },
    })),
    beschwerden: input.pains.map((pain) => ({
      ort: LOCATION_LABELS[pain.location] ?? pain.location,
      staerke0bis10: pain.level,
      quelle: pain.source === 'checkin' ? 'Check-in nach einem Lauf' : 'Onboarding',
    })),
    deineRueckmeldungenNachCheckins: reviewsContext(input.reviews),
  };
}

export type ChatContext = ReturnType<typeof buildChatContext>;
