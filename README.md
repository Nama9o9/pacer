# Pacer

KI-Lauf-Coach als mobile App (Semesterprojekt „Anwendungen mit LLMs“, BHT Berlin, WiSe 2026/27).

## Tech-Stack

| Bereich  | Technologie                                              |
| -------- | -------------------------------------------------------- |
| App      | React Native, Expo (SDK 58), Expo Router, TypeScript     |
| Backend  | Supabase (PostgreSQL + pgvector, Auth, Edge Functions)   |
| KI       | Google Gemini API, Function Calling, Validierung mit zod |
| Daten    | Strava API (geplant)                                     |
| Tests    | Jest (App), Deno Test (Backend), ESLint                  |

## Struktur

```
pacer/
├── frontend/                  # Expo-App
│   └── src/
│       ├── app/               # Screens und Layouts (Expo Router)
│       │   ├── (tabs)/        # Tabs: Heute, Coach, Profil
│       │   ├── onboarding/    # Fragebogen: Ziel, Basis, Tage, Beschwerden
│       │   ├── plan/          # Trainingsplan ansehen und mit KI erstellen
│       │   ├── run/           # Lauf eintragen, Check-in
│       │   └── chats.tsx      # Liste der Coach-Chats
│       ├── components/        # allgemeine UI-Komponenten
│       ├── features/          # bereichsbezogene Komponenten, Hooks und API-Aufrufe
│       ├── providers/         # AuthProvider (Session, Zielstatus)
│       ├── types/             # generierte Supabase-Typen
│       └── utils/             # Fachlogik als reine Funktionen, Tests in __tests__/
└── backend/
    └── supabase/
        ├── migrations/        # Datenbankschema mit RLS und RPCs
        └── functions/         # Edge Functions (Deno), Tests jeweils daneben
            ├── generate-plan/ # Trainingsplan mit Gemini erstellen
            ├── review-plan/   # Ist-Soll-Bewertung nach dem Check-in
            ├── coach-chat/    # Chat mit dem KI-Coach
            └── _shared/
                ├── ai/        # Gemini-Aufruf: Timeout, Wiederholung, Fehlercodes
                ├── metrics/   # Soll- und Ist-Kennzahlen (Pace, Riegel, Wochen)
                ├── plan/      # Plan: Fakten, Prompt, Schema, Sicherheitsregeln
                ├── review/    # Bewertung: Fakten, Prompt, Schema, Sicherheitsregeln
                ├── chat/      # Chat: Kontext, Verlauf, Prompt
                ├── http/      # Fehlercodes und verständliche Meldungen für die App
                └── supabase/  # Login, Lese- und Schreibzugriffe
```

## KI-Architektur

Grundprinzip: **Code rechnet → KI interpretiert → Code prüft → Nutzer bestätigt.**

1. **Code rechnet:** Kennzahlen wie Pace, Wochenumfang, Abweichung Soll/Ist und Prognose
   entstehen deterministisch in reinen, getesteten Funktionen. Das LLM rechnet nie selbst.
2. **KI interpretiert:** Gemini bewertet die Zahlen und entscheidet per Function Calling.
   Mengen wählt die KI aus festen Listen (z. B. „etwas kürzer“), die Meter berechnet der Code.
3. **Code prüft:** Jede Ausgabe wird gegen ein zod-Schema geprüft, Referenzen (Einheiten, Daten)
   werden kontrolliert, harte Sicherheitsgrenzen gelten unabhängig von der KI. Bei Verstößen
   bekommt Gemini einen zweiten Versuch mit den Fehlern als Feedback, sonst wird verworfen.
4. **Nutzer bestätigt:** Pläne und Planänderungen werden nur als Entwurf bzw. Vorschlag gespeichert
   und nie automatisch übernommen.

Alle KI-Aufrufe laufen über Edge Functions; der Gemini-Key liegt nur als Supabase Secret vor.
Timeout, Rate-Limit, „Gemini nicht erreichbar“ und blockierte Antworten werden abgefangen und
als verständliche Meldung in der App angezeigt. Jeder Aufruf wird ohne Inhalte in `ai_requests`
protokolliert (Modell, Dauer, Tokens, Prompt-Version, Fehlercode).

Details und verbindliche Regeln stehen in [`AGENTS.md`](AGENTS.md).

## Starten

### Voraussetzungen
- Node.js LTS, npm, Git
- Android Studio mit Emulator **oder** Expo Go auf dem Smartphone
- [Deno 2](https://deno.com) für die Backend-Tests

### Frontend
```bash
cd frontend
npm install
# .env.example nach .env.local kopieren und Supabase-URL und -Key eintragen
npm run emulator     # Android-Emulator starten (mit festen DNS-Servern)
npm run android      # Expo starten und App im Emulator öffnen (Port 8082)
```

Weitere Startbefehle:

| Befehl | Zweck |
| ------ | ----- |
| `npm start` | Expo über localhost auf Port 8082 |
| `npm run start:lan` | Expo im WLAN, z. B. für Expo Go auf dem Smartphone |

Port 8082 statt 8081, weil 8081 lokal oft belegt ist (z. B. durch Docker).

### Backend
```bash
cd backend
npm install
npx supabase login
npx supabase link --project-ref frljjsipfbvoukrfqwml
npx supabase db push

# Gemini-Key als Secret hinterlegen (einmalig)
npx supabase secrets set GEMINI_API_KEY=<key>

# Edge Functions deployen (immer nach db push, die Functions lesen neue Tabellen)
npx supabase functions deploy generate-plan
npx supabase functions deploy review-plan
npx supabase functions deploy coach-chat
```

Optionale Secrets: `GEMINI_MODEL` ändert das Modell für alle Functions (Standard
`gemini-3.5-flash-lite`), `GEMINI_PLAN_MODEL` und `GEMINI_REVIEW_MODEL` nur für Plan bzw. Bewertung.

### TypeScript-Typen aktualisieren
Nach jeder Änderung am Datenbankschema in `backend/`:
```bash
npm run gen:types
```
Die Datei wird nach `frontend/src/types/database.types.ts` geschrieben.

## Tests

| Bereich | Befehl | Umfang |
| ------- | ------ | ------ |
| App | `cd frontend && npm test` | 232 Tests: Fachlogik (Validierung, Wochenansicht, Plan mit Soll/Ist, Bewertung), Datenschicht mit gemocktem Supabase |
| App | `cd frontend && npm run lint` | ESLint mit Expo-Konfiguration |
| Backend | `cd backend/supabase/functions && deno task test` | 241 Tests: Kennzahlen, Prompts, Schemas, Sicherheitsregeln, Edge Functions mit gemocktem Gemini und Supabase |

Gemini, Supabase und Netzwerk sind in allen Tests gemockt; es entstehen keine Kosten und keine
echten Aufrufe. Die App-Tests laufen fest in der Zeitzone Europe/Berlin (`jest.globalSetup.js`).

## Stand Meilenstein 2

Meilenstein 2 integriert die KI in die App.

**Umgesetzt**
- **Trainingsplan mit KI** (`generate-plan`): Gemini plant Phasen und Wochen, wählt pro Woche
  „halten/steigern/entlasten“ und pro Einheit „kurz/mittel/lang“; der Code berechnet Distanzen
  und Paces und prüft Sicherheitsgrenzen. Der Plan erscheint als Entwurf mit Vorschau und wird erst
  mit „Plan übernehmen“ aktiv.
- **Plan-Screen**: vergangene Einheiten mit Soll und Ist, kommende mit Soll, ungeplante Läufe
  farblich markiert; die Wochenleiste auf „Heute“ zeigt die Trainingstage des Plans.
- **Ist-Soll-Bewertung nach jedem Check-in** (`review-plan`): Gemini vergleicht gelaufene Einheiten,
  Check-ins und Beschwerden mit dem Plan und entscheidet per Function Calling zwischen
  `adjust_plan` (Einheiten kürzen, lockerer machen, streichen oder verlängern), `give_tip` und
  `no_action`. Sicherheitsregeln: keine Steigerung bei Schmerzen, Grenzen für Wochenumfang und
  langen Lauf.
- **Coach-Karte auf „Heute“**: Vorschläge mit vorher/nachher und „Übernehmen“/„Ablehnen“; beim
  Übernehmen prüft die Datenbank, dass sich die Einheiten seit dem Vorschlag nicht geändert haben,
  und speichert die alten Werte. Tipps bleiben den Tag über sichtbar.
- **Coach-Chat** (`coach-chat`): mehrere Chats (umbenennen, löschen), der Coach kennt Ziel, Plan,
  Soll/Ist der Woche, letzte Läufe, Beschwerden und seine eigenen letzten Rückmeldungen. Über
  „Mit dem Coach darüber reden“ startet von der Coach-Karte aus ein Chat, der mit dem Tipp beginnt.
- **Fehlerbehandlung und Limits**: verständliche Meldungen bei Timeout, Rate-Limit, Netzwerkfehler
  und blockierten Antworten; Tageslimits pro Nutzer für Pläne, Bewertungen und Chat-Nachrichten.

**Bewusst offen**
- Die Grenzwerte (Sicherheitsgrenzen, Tageslimits, Kontextumfang) in `_shared/*/limits.ts` sind
  exemplarisch und noch nicht fachlich validiert.
- Das Machbarkeits-Tag des Ziels wird noch per Schwellwerten im Code berechnet (siehe `AGENTS.md`).

**Ab Meilenstein 3**
- Freitext in strukturierte Daten übersetzen (z. B. Check-in-Notiz „Knie zwickt“ → Beschwerde)
- Langzeitgedächtnis des Coachs mit pgvector (Extension ist aktiviert)
- Strava-Anbindung; die Einstellungen dazu im Profil sind noch Beispielwerte
- Übersprungenen Check-in nachtragen

## Stand Meilenstein 1

Meilenstein 1 umfasst Infrastruktur und Basis-Funktionalität ohne KI.

**Umgesetzt**
- Registrierung und Anmeldung (FA#0100)
- Onboarding-Fragebogen: Ziel, Trainingsbasis, verfügbare Tage, Beschwerden (FA#0104, FA#0105)
- Machbarkeitsanzeige des Ziels (FA#0107)
- „Heute“: Ziel mit Countdown, heutiger Tag, Wochenübersicht, Begrüßung mit Namen
- Manuelle Laufeingabe (FA#0103) mit anschließendem Check-in: Anstrengung (RPE), Stimmung, Motivation, Schmerzen, Notiz (FA#0108)
- Profil mit Konto, Ziel und Abmelden; Hinweis, dass Pacer keine ärztliche Beratung ersetzt (FA#0114)
- Datenbankschema mit Row Level Security: Nutzer sehen nur ihre eigenen Daten
- Soll- und Ist-Kennzahlen im Backend als reine, getestete Funktionen

**Platzhalter und Beispieldaten zum Stand M1** (Coach-Tab, Plan-Screen und Ziel im Profil sind
inzwischen umgesetzt, der Rest steht unter „Ab Meilenstein 3“)
- Coach-Tab und Plan-Screen sind Platzhalter
- Im Profil kommen Ziel und Einstellungen (Strava, Coach-Gedächtnis) noch aus Beispieldaten
- Ein übersprungener Check-in kann noch nicht nachgetragen werden

## Konventionen
Code-, Benennungs- und Git-Konventionen sowie die KI-Architektur stehen in [`AGENTS.md`](AGENTS.md).
