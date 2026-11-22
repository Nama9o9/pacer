# Testdatensätze für die Plangenerierung

Jede Datei enthält eine kurze `beschreibung` und unter `input` die Daten, aus denen
der Plan entsteht (Typ `PlanInput` in `../types.ts`). Das Format entspricht dem,
was die Edge Function `generate-plan` aus der Datenbank lädt. Persönliche Angaben
wie Name oder E-Mail sind nicht enthalten.

Alle Datensätze nutzen als „heute“ den 22.11.2026 (Sonntag); der Plan beginnt
damit am Montag, 23.11.2026.

| Datei | Fall |
|---|---|
| `beginner-10k-12-weeks.json` | Anfänger:in, 2 Tage pro Woche, 10 km in 12 Wochen |
| `half-marathon-45-weeks.json` | Halbmarathon in 45 Wochen, läuft seit unter 1 Jahr |
| `race-in-3-weeks.json` | Wettkampf in 3 Wochen (Wettkampftag im 4-Wochen-Fenster) |
| `knee-pain-6.json` | Schmerz 6/10 im Knie beim Onboarding |
| `unrealistic-target.json` | unrealistische Zielzeit |

Die Unit-Tests in `../test/fixtures.test.ts` berechnen für jeden Datensatz die
Fakten, prüfen die wichtigsten Werte und zeigen, dass ein regelkonformer Plan
alle Prüfregeln besteht.
