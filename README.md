# Digitales Büro

Ein animiertes Büro für deine Claude-Code-Agenten. Jedes Projekt ist ein Raum, jede laufende Sitzung eine Anime-Figur, und jeder Subagent eine kleinere Helferin mit Strickjacke in derselben Farbe.

## Starten

Voraussetzung ist Node.js ab Version 18. Es gibt nichts zu installieren.

```
npm start
```

Danach http://localhost:4242 im Browser öffnen. Die Vorführung mit erfundenen Projekten liegt unter http://localhost:4242/#demo. Einen anderen Port wählst du mit `npm start -- --port 5000`.

## Was die Agenten tun

| Ort im Raum | Tätigkeit |
| --- | --- |
| Schreibtisch | Code schreiben, nachdenken, antworten |
| Bücherregal | Dateien lesen und durchsuchen |
| Serverschrank | Befehle ausführen |
| Globus | Websuche und verbundene Dienste |
| Tafel | planen und Helfer beauftragen |
| vorne, mit erhobener Hand | wartet auf deine Antwort oder Freigabe |
| Sofa | macht Pause |
| Tür | Helfer kommen und gehen |

Ein Klick auf eine Figur oder ihre Zeile zeigt den Auftrag und die letzten Schritte.

## Ton

Wartet ein Agent auf dich, erklingt ein kurzer, aufsteigender Zweiklang. Ist eine Sitzung fertig, folgt ein leiserer, absteigender. Fertige Helfer bleiben still. Oben rechts schaltest du beide ein und aus, die Einstellung bleibt gespeichert. Browser spielen Töne erst nach einem Klick auf die Seite ab. Steht dort „Ton freigeben“, einmal klicken und den Tab offen lassen.

## Datenschutz

Das Büro läuft nur auf diesem Rechner und überträgt nichts ins Internet:

- Der Server lauscht ausschließlich auf `127.0.0.1` und ist im Netzwerk nicht erreichbar.
- Er baut selbst keine Verbindungen auf und hat keine Abhängigkeiten.
- Die Seite lädt nichts von außen. Eine Content-Security-Policy verbietet es ihr zusätzlich.
- Er liest die Protokolle nur und speichert nichts. Der Browser merkt sich lokal, ob der Ton an ist.

Claude Code selbst spricht davon unabhängig weiter mit Anthropic.

## Woher die Daten kommen

Gelesen wird aus `~/.claude` (oder `CLAUDE_CONFIG_DIR`): `sessions/` nennt die laufenden Sitzungen, `projects/` enthält ihre Protokolle samt Subagenten. Dieses Format ist nicht offiziell dokumentiert und kann sich mit einer neuen Claude-Code-Version ändern. Angepasst wird es dann in `src/transcript.mjs` und `src/collector.mjs`.

Sitzungen in der Cloud oder auf anderen Rechnern erscheinen nicht.

## Entwickeln

`npm test` prüft Sammler und Server.
