## Konventionen

### Sprache
- Code und Kommentare: Englisch
- Dokumentation: Deutsch

## Benennung
- Komponenten und Provider: PascalCase, wie der Komponentenname (`ChoiceChip.tsx`, `AuthProvider.tsx`)
- Hooks, Utils, Konstanten, Styles: camelCase (`useTheme.ts`, `feasibility.ts`, `styles.ts`)
- Routen in `frontend/src/app/`: Kleinbuchstaben, wie von Expo Router vorgegeben (`goal.tsx`)
- Allgemeine UI-Komponenten in `components/`, bereichsbezogene in `features/<bereich>/`
- Fachlogik als reine Funktionen in `utils/`, mit Tests in `utils/__tests__/`

### Prinzipien
- KISS, DRY, Single Responsibility
- Funktionen haben genau eine Aufgabe und verändern ihre Eingaben nicht
- Regeln der Regel-Engine sind reine Funktionen und werden per Unit-Test abgedeckt
- Bei einem Bugfix zuerst einen Test schreiben, der den Fehler zeigt

### Git
- Commit-Messages nach Conventional Commits: `feat:`, `fix:`, `chore:`, `test:`, `docs:`
- Größere Features auf eigenem Branch `feature/<name>`, danach in `main` mergen

# Pacer – KI-Architektur & aktueller Projektstand

## Projekt
Pacer ist ein KI-Lauf-Coach (Semesterprojekt „Angewandte LLMs“, BHT).
Stack: Expo / React Native / TypeScript (frontend/), Supabase mit
PostgreSQL, pgvector, Auth und Edge Functions (backend/), Google Gemini als LLM,
Strava-API für Aktivitätsdaten.

Meilensteine: M1 (Infrastruktur + Basis-Funktionalität ohne KI) am 16.11.2026,
M2 (KI-Integration) am 07.12.2026, M3 (fertige App + Arbeitsbericht) am 18.01.2027.

## Kernidee: Die KI vergleicht Ist und Soll
Die KI vergleicht den Ist-Zustand (gelaufene Einheiten, Check-ins, Chat)
mit dem Soll-Zustand (Trainingsplan, Ziel). Daraus leitet sie eine
Planänderung oder einen Tipp für den Läufer ab.
Wichtig: Die KI soll an der Stelle sitzen, an der *interpretiert* wird,
nicht nur fertige Regelergebnisse umformulieren.

## Aufteilung der Verantwortung (verbindlich)

Hintergrund: Feedback des Profs zu Übung 1. Im ursprünglichen Konzept haben
Regeln (Ampel-Schwellwerte) Soll und Ist verglichen und bewertet, das LLM hat
nur das Ergebnis ausformuliert. Gewünscht ist stattdessen: Die KI vergleicht
Ist- und Soll-Zustand und leitet daraus Planänderungen oder Tipps ab.

Grundprinzip: **Code rechnet → KI interpretiert → Code prüft → Nutzer bestätigt.**

1. Code berechnet die Fakten (deterministisch, ohne KI)
   - Kennzahlen wie Pace, Wochenumfang, Abweichung geplant vs. gelaufen,
     Prognose zum Ziel (Riegel)
   - Als reine TypeScript-Funktionen ohne UI, Supabase oder KI-Aufrufe,
     durch Unit-Tests abgedeckt
   - KEINE Bewertungen, Ampeln oder Schwellwerte in diesen Funktionen.
     Das Bewerten übernimmt das LLM.
   - Das LLM rechnet nie selbst, sondern bekommt die fertigen Zahlen.
     Wo das LLM Mengen festlegt, trifft es Entscheidungen aus festen Listen
     und der Code rechnet daraus Zahlen (Beispiel Plangenerierung ab
     `plan-v2`: Die KI wählt pro Woche „halten/steigern/entlasten“ und pro
     Session „kurz/mittel/lang“, der Code berechnet die Meter).

2. Das LLM vergleicht und entscheidet (Interpretation, ab M2)
   - Input: Soll-Kennzahlen (aus `plan_sessions`), Ist-Kennzahlen (aus den
     Läufen), Check-in-Daten und relevanter Chat-Kontext
   - Das LLM bewertet, was die Abweichungen bedeuten, und entscheidet per
     **Function Calling** zwischen genau drei Aktionen:
     - `adjust_plan`: konkrete Änderung an Plan-Sessions
     - `give_tip`: Hinweis/Tipp an den Läufer, Plan bleibt
     - `no_action`: alles im Rahmen
   - Kein Freitext, den der Code parsen müsste
   - Weitere LLM-Aufgaben: Freitext in strukturierte Daten übersetzen
     („bin nächste Woche auf Dienstreise“ → Verfügbarkeit, „Knie zwickt“ →
     Beschwerde mit Körperstelle) und den Coach-Dialog führen (mit Bezug auf
     frühere Gespräche über pgvector)

3. Code prüft den Vorschlag, dann bestätigt der Nutzer
   - Die LLM-Ausgabe wird gegen ein Schema validiert (zod). Ungültige
     Ausgaben werden verworfen, nicht repariert. Erlaubt ist ein neuer
     Versuch, bei dem das LLM die Verstöße als Feedback bekommt.
   - Referenzen prüfen: Existieren die Session-IDs und Datumswerte wirklich?
   - Harte Sicherheitsgrenzen gelten unabhängig von der KI, z. B. maximal
     +10 % Wochenumfang gegenüber der Vorwoche, kein Tempotraining ab einem
     bestimmten Schmerzwert.
   - **Die konkreten Grenzwerte sind noch nicht final festgelegt. Nicht
     selbst entscheiden, sondern nachfragen.** Vorschläge stehen als
     „exemplarisch, noch nicht fachlich validiert“ markiert in
     `backend/supabase/functions/_shared/plan/limits.ts`.
   - Vorschläge werden mit `status = 'pending'` gespeichert (ein generierter
     Plan als `draft`) und NIE automatisch übernommen. Der Nutzer nimmt an
     oder lehnt ab.
   - Beim Annehmen: alte Werte als Snapshot speichern, der alte Eintrag
     bekommt `status = 'superseded'`. Nichts wird gelöscht.

## Was NICHT gebaut wird
- Keine Ampel-Logik, keine bewertenden Regeln, keine Schwellwerte im Code,
  die Läufe als „gut/schlecht/zu viel“ einstufen. Das Bewerten übernimmt das
  LLM. Code-Grenzen existieren nur als Sicherheitsnetz in Schritt 3.
- Bewusste Ausnahme (Stand 30.11.2026): Das Machbarkeits-Tag des Ziels
  (realistisch/ambitioniert/unrealistisch) in der Onboarding-Zusammenfassung
  und in der Ziel-Karte auf „Heute“ bleibt bestehen. Es wird noch per
  Schwellwerten in `frontend/src/utils/feasibility.ts` berechnet. Möglicher
  späterer Schritt: Das Tag bleibt, den Wert liefert das LLM.

## Architektur-Regeln
- Keine KI-Logik und keine API-Keys im Client. Alle LLM-Aufrufe laufen
  ausschließlich über den Server (Supabase Edge Functions, Google Gemini).
  Der API-Key liegt als Supabase Secret vor.
- Fehlerbehandlung für alle KI-Aufrufe: Timeout, Rate-Limit und „Gemini nicht
  erreichbar“ werden abgefangen; die App zeigt eine verständliche Meldung
  statt abzustürzen.
- Validierung aller KI-Ausgaben gegen ein Schema (siehe Schritt 3).

## Konventionen
- Einheiten: Distanzen in Metern, Zeiten in Sekunden, Pace in Sekunden pro km
- Funktionen rufen nie selbst `new Date()` oder `Date.now()` auf: Das aktuelle
  Datum wird als Parameter übergeben, damit Tests deterministisch sind.
- Primärschlüssel heißen `<tabellenname>_id` (z. B. `goal_id`).
- Git: Arbeit auf Feature-Branches (`feature/<name>`), dann Merge nach main.
  Sinnvolle, regelmäßige Commit-Messages.
- Code modular aufbauen und kommentieren.

## UI-Stand
- Navigation mit 3 Tabs: Heute · Coach · Profil
- Der Plan ist kein Tab, sondern ein eigener Screen, der aus „Heute“
  geöffnet wird (Link gut sichtbar unter der Wochenübersicht).
- Plan-Screen: vergangene Einheiten mit Soll und Ist, kommende nur mit Soll.
- M1: Läufe werden manuell eingegeben. Eigene GPS-Aufzeichnung und
  Strava-Import kommen später.

## Was in M1 NICHT gebaut wird
- Keine KI-Aufrufe
- Keine bewertenden Regeln oder Ampel-Schwellwerte
  (diese Interpretation übernimmt in M2 das LLM; Ausnahme siehe oben)