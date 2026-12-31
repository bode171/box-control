# Box Control v1.1.5 – Anleitung

## Auf GitHub Pages hochladen
1. ZIP am PC entpacken (Rechtsklick › „Alle extrahieren“).
2. Auf github.com anmelden, oben rechts **+** › **New repository**. Name z. B. `box-control`, **Public** wählen, **Create repository**.
3. Auf der neuen Seite **uploading an existing file** anklicken.
4. Den entpackten Ordner öffnen, **den Inhalt** markieren (Strg+A) und ins Browserfenster ziehen. `index.html` muss ganz oben liegen, nicht in einem Unterordner. Der Ordner `ki` ist mit 55 MB groß: warten, bis alle Dateien fertig hochgeladen sind.
5. Unten **Commit changes** drücken.
6. **Settings** › **Pages** › bei „Branch“ **main** und **/ (root)** wählen › **Save**.
7. Nach ein paar Minuten läuft die App unter `https://DEIN-NAME.github.io/box-control/`.

Die Seite ist öffentlich, deine Fotos und Videos nicht: Sie bleiben auf dem Gerät.
Ein Doppelklick auf `index.html` am PC reicht nicht, die App braucht eine Webadresse.

## Goalie-Erkennung (KI)
1. Video laden, zu einem Bild gehen, auf dem der Goalie gut zu sehen ist, **Bild markieren**.
2. Die 4 Torecken antippen, bei Bedarf den Puck.
3. Schritt **Goalie**: **KI** drücken und grob über Maske, Trikot und beide Schoner malen. Fehlt etwas, dort tippen. Ist zu viel dabei, in die grüne Fläche tippen.
4. **Zum Video** drücken und die Länge der Szene wählen, z. B. 3 Sekunden. Die KI rechnet sofort los. Danach läuft die Szene in jedem Tempo mit Umriss, Zonen und Prozenten.
   - Tempo mit **−** und **+** oder über die Liste einstellen (0,1× bis 4×), am PC auch mit den Tasten `[` und `]`.
   - Eine weitere Szene: dort ein Bild markieren oder **Szene berechnen** drücken.
   - Lieber sofort sehen? **Live abspielen** rechnet nebenher. Das ist ungenauer, vor allem bei höherem Tempo.
   - Eigener Bereich oder jedes einzelne Bild: im Menü **Video analysieren**.
5. Blau in der Zeitleiste ist berechnet, **rot ist unsicher**. **Stellen prüfen** zeigt die höchstens 3 wichtigsten Stellen:
   - Umriss stimmt: **Passt so**.
   - Umriss stimmt nicht: **Verbessern**, korrigieren, **Übernehmen**. Mit **Verwerfen** bleibt alles wie vorher.
   - Oben steht immer, wo du bist (z. B. „Stelle 2 von 3“). Mit den Pfeilen daneben geht es jederzeit vor und zurück, Erledigtes hat einen Haken.
   - Am Ende einmal **Neu berechnen**: Die App rechnet nur die verbesserten Stücke neu, alle auf einmal.

## Statistik
**Statistik** zeigt für die berechnete Szene den Durchschnitt, den besten und schwächsten Moment, den Verlauf und die offenen Zonen. Antippen springt zur Stelle im Video. **Als Bild speichern** macht daraus ein Bild zum Verschicken. Unsichere Bilder zählen beim Durchschnitt mit, aber nicht als bester oder schwächster Moment.

## Szene als MP4 speichern
1. **Video speichern** drücken, Ausschnitt (nah am Tor oder ganzes Bild) und Tempo wählen, **Video erstellen**.
2. **iPhone/iPad:** „In Fotos sichern oder teilen“ antippen, im Teilen-Menü **Video sichern** wählen. **PC:** Speicherort wählen, z. B. einen USB-Stick.

Umriss, Zonen und Prozente sind fest im Video. Ton ist nicht dabei.

## Gut zu wissen zur KI

- Beim ersten Mal lädt die KI einmalig 55 MB, danach geht sie auch offline. Sie kostet nichts und rechnet nur auf deinem Gerät.
- Der Knopf **⤢** wechselt zwischen ganzem Bild und Tor.
- Zerschneidet ein Schläger vor dem Goalie den Umriss, schließt die App den schmalen Streifen. Steht ein Spieler breit davor, zählt der verdeckte Teil als offen. Solche Bilder von Hand verbessern oder nicht auswerten.
- Je größer der Goalie im Bild ist, desto besser. Am besten das Originalvideo nehmen, nicht eine per Messenger verschickte, verkleinerte Fassung.

## Als App installieren
- **iPhone/iPad (Safari):** Teilen › „Zum Home-Bildschirm“. Danach einmal mit Internet öffnen, dann geht sie auch offline.
- **Windows (Chrome/Edge):** Installieren-Symbol in der Adresszeile.

## iPhone-Videos am PC
- Am besten **Edge** benutzen. Dafür muss Windows HEVC können: Falls die App das meldet, im Microsoft Store „HEVC-Videoerweiterungen“ installieren und Edge neu starten.
- Video zuerst auf den PC kopieren, dann ins App-Fenster ziehen. Den Weg vom iPhone zeigt der Knopf „Video vom iPhone auf den PC holen“.
- Dateien, die mit `._` anfangen, sind keine Videos, sondern kleine Begleitdateien vom Mac.

## Checkliste für iPhone und iPad
- [ ] Foto laden, Tor, Puck und Goalie markieren
- [ ] Eigenes iPhone-Video laden, abspielen, Einzelbild vor und zurück
- [ ] Goalie mit **KI** übermalen: Kommt ein Umriss?
- [ ] **Szene berechnen** (3 Sekunden), danach abspielen: Laufen Video und Umriss zusammen? Beim Rechnen steht unten, ob „Grafikkarte“ oder „Prozessor“ rechnet und wie viele Sekunden ein Bild braucht. Diese Zeile bitte notieren.
- [ ] Zwei Finger zoomen, Lupe am Finger, Apple Pencil
- [ ] App schließen, wieder öffnen: Projekt noch da?
- [ ] Projekt und PNG exportieren
- [ ] **Video speichern**: Liegt das MP4 danach in „Fotos“ und spielt es ab?
- [ ] **Statistik** öffnen und als Bild speichern
- [ ] Flugmodus an: Startet die App?

## Gut zu wissen
- Das Video wird nicht im Projekt gespeichert. Beim Wiederöffnen „Video wählen“ drücken.
- Safari kann Daten löschen, wenn die Seite länger nicht benutzt wird. Wichtige Projekte exportieren.
- Die Werte sind Schätzungen aus Kamerasicht. Kamera direkt hinter den Puck, knapp über das Eis.

## Neue Version hochladen
Alle Dateien im Repository durch die neuen ersetzen (**Add file** › **Upload files**). Danach die App einmal mit Internet öffnen, schließen und erneut öffnen.
Wer selbst etwas ändert, muss in `sw.js` die `VERSION` erhöhen, sonst zeigt die App weiter die alte Fassung.

## Fremde Bausteine
Im Ordner `ki` liegen MediaPipe Tasks Vision 1.5.0 (Google) und das Modell EdgeTAM (Meta), beide unter der Lizenz Apache 2.0, siehe `ki/LICENSE.txt`, `ki/NOTICE1.txt` (MediaPipe) und `ki/NOTICE2.txt` (EdgeTAM). Geändert: Die Nutzungsmeldung an Google ist abgeschaltet, das Modell ist in zwei Teile geteilt.

## Tests
Mit Node.js im entpackten Ordner: `npm test`
