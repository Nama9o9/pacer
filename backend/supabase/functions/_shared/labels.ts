/** Deutsche Bezeichnungen für Prompts (gemeinsam genutzt von Plan und Chat) */

/** ISO-Wochentag 1–7 → Kurzname; Index = Wochentag − 1 */
export const WEEKDAY_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Körperstellen wie im Enum public.body_location, Texte wie im Frontend */
export const LOCATION_LABELS: Record<string, string> = {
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

/** Session-Typen wie im Enum public.session_type, Texte wie im Frontend */
export const SESSION_TYPE_LABELS: Record<string, string> = {
  easy: 'Lockerer Lauf',
  long: 'Langer Lauf',
  tempo: 'Tempolauf',
  interval: 'Intervalle',
  rest: 'Ruhetag',
  race: 'Wettkampf',
};

/** Session-Status wie im Enum public.session_status */
export const SESSION_STATUS_LABELS: Record<string, string> = {
  planned: 'geplant',
  completed: 'erledigt',
  skipped: 'ausgelassen',
};

/** Aktionen der Ist-Soll-Bewertung wie im Enum public.plan_review_action */
export const REVIEW_ACTION_LABELS: Record<string, string> = {
  adjust_plan: 'Vorschlag, den Plan zu ändern',
  give_tip: 'Tipp',
  no_action: 'Alles im Rahmen',
};

/** Status eines Vorschlags wie im Enum public.plan_review_status */
export const REVIEW_STATUS_LABELS: Record<string, string> = {
  pending: 'offen, der Läufer hat noch nicht entschieden',
  accepted: 'vom Läufer übernommen',
  rejected: 'vom Läufer abgelehnt',
  superseded: 'durch einen neueren Vorschlag abgelöst',
};

/** Änderungsarten eines Vorschlags (siehe review/limits.ts) */
export const REVIEW_CHANGE_LABELS: Record<string, string> = {
  kuerzen_leicht: 'etwas kürzer',
  kuerzen_stark: 'deutlich kürzer',
  verlaengern: 'etwas länger',
  lockerer: 'lockerer',
  streichen: 'gestrichen',
};
