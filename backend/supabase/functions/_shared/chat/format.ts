/**
 * Formatierung für den Chat-Kontext. Der Coach soll in km und min/km sprechen,
 * ohne selbst umzurechnen (Grundsatz: das LLM rechnet nie). Deshalb bekommt er
 * alle Werte fertig als Text.
 */

/** 5300 → „5,3 km“, 10000 → „10 km“ */
export function formatKm(distanceM: number): string {
  return `${(Math.round(distanceM / 100) / 10).toString().replace('.', ',')} km`;
}

/** 420 → „7:00 /km“ */
export function formatPace(secondsPerKm: number): string {
  const rounded = Math.round(secondsPerKm);
  return `${Math.floor(rounded / 60)}:${(rounded % 60).toString().padStart(2, '0')} /km`;
}

/** 2120 → „35:20“, 4500 → „1:15:00“ */
export function formatDuration(totalSeconds: number): string {
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** Abweichung in Metern mit Vorzeichen: 300 → „+0,3 km“, −1200 → „−1,2 km“, 0 → „±0 km“ */
export function formatDistanceDiff(diffM: number): string {
  if (diffM === 0) return '±0 km';
  return `${diffM > 0 ? '+' : '−'}${formatKm(Math.abs(diffM))}`;
}

/**
 * Abstand zum geplanten Pace-Bereich als Text:
 * 0 → „im geplanten Bereich“, 12 → „12 s/km langsamer als geplant“, −8 → „8 s/km schneller als geplant“.
 * Eine Beschreibung der Zahl, keine Bewertung.
 */
export function formatPaceOffset(offsetSPerKm: number): string {
  if (offsetSPerKm === 0) return 'im geplanten Bereich';
  return offsetSPerKm > 0
    ? `${offsetSPerKm} s/km langsamer als geplant`
    : `${Math.abs(offsetSPerKm)} s/km schneller als geplant`;
}
