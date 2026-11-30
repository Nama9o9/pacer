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
