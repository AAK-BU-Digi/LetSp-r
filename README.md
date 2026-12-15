# LetSpær

LetSpær er en Chrome-udvidelse, der mindsker forstyrrelser på elevernes Chromebooks og Chrome-browsere. Den spærrer sider, som skolen har valgt fra, og den finder selv browserspil og proxyer, der ikke står på nogen liste. Udvidelsen styres centralt af skolens it-administration via Google Admin, og eleverne kan ikke slå den fra.

**Lav jeres opsætning med [politikværktøjet](https://aak-bu-digi.github.io/LetSp-r/).** LetSpær findes i [Chrome Web Store](https://chromewebstore.google.com/detail/aonofipbhhgnbokehpfpfjpnmefnfdla).

## Hvad er LetSpær?

Et lille værktøj, der understøtter arbejdsroen i timerne. LetSpær er ikke et overvågningsværktøj og ikke en erstatning for et netværksfilter. Den registrerer ikke, hvad eleverne laver, og den sender intet om dem nogen steder hen.

Den vigtigste del af arbejdet foregår stadig i klasserummet: lærerens tilstedeværelse, klare aftaler og en undervisning, der fanger eleverne. LetSpær kan fjerne de mest oplagte fristelser, men den kan ikke skabe fokus alene. Elever, der vil uden om, vil i perioder finde nye veje.

## Hvad kan LetSpær spærre for?

- **Sider på jeres egen liste.** I skriver adresserne i et Google Sheet, fx `tiktok.com`, `youtube.com/shorts` eller `zalando.*` for alle landevarianter. Ændringer slår igennem på enhederne inden for den tid, I har valgt (standard 30 minutter), eller med det samme via nødknappen.
- **En eksamensliste.** En særskilt liste, fx med AI-værktøjer, der bruges under prøver i stedet for den daglige.
- **Browserspil, der ikke står på listen.** LetSpær genkender spil på sidens indhold og teknik: spilmotorer, store spillærreder, spilportaler og kendte omgåelsessider ("unblocked games"). Hver blokering har en forklaring, som kan ses, når fejlsøgning er slået til.
- **Proxyer**, som elever bruger til at komme uden om filteret (fx Ultraviolet, Scramjet og Interstellar), og sider, der reklamerer for dem.
- **Chatrouletter**, hvor eleven sættes i videochat med tilfældige fremmede (fx Omegle-alternativer som ome.tv og chatrandom).
- **AI i søgemaskiner.** AI-oversigter og AI-tilstand på Google, Bing og Ecosia skjules, mens almindelig søgning virker som normalt.
- **Omveje via Google Oversæt.** En side på listen kan ikke åbnes gennem Google Oversæt.

En liste over undervisningstjenester undtager skolens faglige sider og spil fra den automatiske genkendelse, fx Blooket, GeoGebra eller et undervisningsspil, I har valgt.

## Hvad kan LetSpær ikke?

- Den virker kun i Chrome og på Chromebooks, hvor udvidelsen er installeret via Google Admin. Den virker ikke i apps, på telefoner eller i andre browsere.
- Den genkender ikke alle spil. Nye spilsider dukker op hver dag. Den automatiske genkendelse fanger mange, men ikke alle, og listen er stadig det vigtigste redskab.
- Den kan ikke vurdere, om en side er god eller dårlig undervisning. Det afgør I selv med listerne, fx om skak eller et bestemt læringsspil skal være åbent.
- Den logger ikke elevernes færden og kan ikke bruges til at se, hvad en elev har lavet.

## Hvordan oplever eleverne den?

Det meste af tiden mærker eleverne den ikke. Åbner en elev en spærret side, vises en side med teksten "Hov! Siden er blokeret" og en kort forklaring om arbejdsro i timerne. I kan også vise jeres egen blokeringsside. Et spil, der er indlejret på en anden side, lukkes for sig selv, mens resten af siden står. AI-oversigterne i søgemaskinerne er der bare ikke.

Eleverne kan ikke slå udvidelsen fra, og de kan ikke se point eller signaler. Det kan kun en testgruppe med fejlsøgning slået til.

## Hvordan bruges den i dagligdagen?

- **Fagkonsulenten eller en it-ansvarlig vedligeholder listerne** i Google Sheets. Der er ingen ny version eller udrulning, når en adresse tilføjes.
- **Ved prøver** skifter I til eksamenslisten i politikken og tilbage bagefter.
- **Blokerer den noget, den ikke skal,** så tilføjer I siden til undervisningslisten. I en nødsituation kan den automatiske genkendelse slås fra eller sættes til "kun log" på få minutter.

## Hvordan laver jeg opsætningen?

1. **Lav arkene** i Google Sheets: en daglig blokeringsliste, eventuelt en eksamensliste og en liste over undervisningstjenester. Én adresse pr. række i kolonne A.

   **I kan starte med fællesarket fra Aarhus** ([se det her](https://docs.google.com/spreadsheets/d/187coJ8W3uzdVmb99warW-PrlsPe5m2RLIm6WIh6IuEo/edit?usp=sharing), [lav en kopi](https://docs.google.com/spreadsheets/d/187coJ8W3uzdVmb99warW-PrlsPe5m2RLIm6WIh6IuEo/copy)). Det har tre faner, der kan bruges direkte:

   | Fane | Bruges til | Link til politikken |
   |---|---|---|
   | Samlet | Daglig blokeringsliste (`dailyCsvUrl`) | [CSV](https://docs.google.com/spreadsheets/d/e/2PACX-1vTfdf7lscSxzSdmUyO8kh3B6hiG8-8mEPhDssqJySUM-ywbjzbYISYZV2eAic627ml_Kk88xxyTFRYn/pub?gid=634859322&single=true&output=csv) |
   | Samlet inkl. AI | Prøver (`examCsvUrl`), blokerer også AI-tjenester | [CSV](https://docs.google.com/spreadsheets/d/e/2PACX-1vTfdf7lscSxzSdmUyO8kh3B6hiG8-8mEPhDssqJySUM-ywbjzbYISYZV2eAic627ml_Kk88xxyTFRYn/pub?gid=934237405&single=true&output=csv) |
   | UV-ressourcer | Undervisningstjenester (`educationCsvUrl`) | [CSV](https://docs.google.com/spreadsheets/d/e/2PACX-1vTfdf7lscSxzSdmUyO8kh3B6hiG8-8mEPhDssqJySUM-ywbjzbYISYZV2eAic627ml_Kk88xxyTFRYn/pub?gid=306705272&single=true&output=csv) |

   Politikværktøjet har en knap, **Brug fællesarket**, der sætter de tre links ind, og [example-json-adminmodul.json](example-json-adminmodul.json) er en færdig politik med dem. Aarhus opdaterer fællesarket i ny og næ med indholdet fra vores egne lister, og ændringerne slår straks igennem hos alle, der bruger linkene. Vil I selv bestemme indholdet, så lav en kopi af arket, publicér jeres egne faner (trin 2), og brug jeres egne links i politikken. I kan stadig hente nyt fra fællesarket ved at kopiere rækker over.

2. **Publicér arkene som CSV** (Fil → Del → Publicér på nettet). Politikværktøjet har en vejledning, der kan foldes ud.
3. **Lav politikken** i [politikværktøjet](https://aak-bu-digi.github.io/LetSp-r/), og test arkene med "Prøv linket".
4. **Installér LetSpær** for jeres organisationsenhed i Google Admin (Enheder → Chrome → Apps og udvidelser → Brugere og browsere). Tilføj den fra [Chrome Web Store](https://chromewebstore.google.com/detail/aonofipbhhgnbokehpfpfjpnmefnfdla) eller med ID'et `aonofipbhhgnbokehpfpfjpnmefnfdla`, vælg "Tving installation", og sæt politikken ind under "Politik for udvidelse".
5. **Start gerne med "Kun log"** for spil- og proxygenkendelsen på en testgruppe med fejlsøgning slået til, og slå blokering til, når I har set resultatet.

Alle indstillinger og listernes præcise format står i [TEKNIK.md](TEKNIK.md).

## Hvad kan jeg forvente?

LetSpær er udviklet af og bruges i Aarhus Kommunes skoler, og den vedligeholdes ud fra Aarhus' behov. Andre er velkomne til at bruge den, men der er ingen aftale om support, svartider eller bestemte funktioner. Den automatiske genkendelse testes løbende mod hundredvis af spil- og undervisningssider, før nye versioner udgives.

## Hvordan kan jeg komme med forslag?

Opret et [issue her på GitHub](https://github.com/AAK-BU-Digi/LetSp-r/issues), fx med:
- en side, der bliver blokeret, selvom den ikke skal (eller omvendt), med adressen og gerne et skærmbillede
- en idé til en forbedring
- en fejl i dokumentationen eller politikværktøjet

Skriv ikke elevers navne eller andre personoplysninger i et issue.

## Licens

LetSpær er udgivet under [MIT-licensen](LICENSE). Alle må frit kopiere, ændre og bruge koden, også i egne løsninger og kommercielt. Det eneste krav er, at licensteksten følger med koden.

## Privatliv

LetSpær analyserer siderne på elevens egen enhed og gemmer eller sender ingen oplysninger om eleven. Se [privatlivspolitikken](Privacy).

## For udviklere

- [TEKNIK.md](TEKNIK.md): indstillinger, listeformat og reglerne for spilgenkendelse
- [CHROMEWEBSTORE.md](CHROMEWEBSTORE.md): tekster og svar til Chrome Web Store
- `./package.sh` bygger pakken til Chrome Web Store
