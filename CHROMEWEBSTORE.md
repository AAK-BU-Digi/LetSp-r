# Chrome Web Store – LetSpær

> Sidst opdateret: 2026-12-26 (version 1.18)
>
> Ét sted til alt, der skal udfyldes i Chrome Web Stores udviklerkonsol. Opdatér filen, når
> rettigheder, dataforbrug eller funktioner ændres. Filen kommer ikke med i pakken (se `package.sh`).
>
> Felter markeret **[engelsk]** indsættes på engelsk, da Chrome Web Stores gennemgang foregår på engelsk.
> Felter markeret **[bekræft]** skal udfyldes eller godkendes af jer.

## Butiksoplysninger

**Navn:** LetSpær
<!-- Skal matche "name" i manifest.json. -->

**Kort beskrivelse** (højst 132 tegn, samme som i manifest.json):
Blokerer forstyrrende sider, browserspil og AI-funktioner i søgemaskiner for elever. Styres af skolens it-administration.

**Detaljeret beskrivelse** (Chrome Web Store viser ikke markdown – brug linjeskift):

```
LetSpær hjælper elever med at holde fokus i undervisningen ved at blokere forstyrrende hjemmesider, browserspil og AI-funktioner i søgemaskiner.

Udvidelsen installeres og styres centralt af skolens it-administration via Google Admin-konsollen. Eleverne skal ikke gøre noget.

Funktioner:
Blokerer hjemmesider fra skolens blokeringsliste, som opdateres automatisk i løbet af dagen. Én adresse kan dække alle landeversioner af en side, fx alle Zalandos butikker.
Genkender automatisk sider med browserspil, også nye spilsider, som ikke står på nogen liste.
Fjerner AI-oversigter og AI-tilstand fra Google, Bing og Ecosia, så eleverne bruger den almindelige søgning.
Undtager tjenester, som skolen bruger i undervisningen, fra den automatiske spilgenkendelse.
Har en særlig prøvetilstand med sin egen blokeringsliste.

Når en side blokeres, ser eleven en side, der forklarer hvorfor.

Privatliv:
Sidernes indhold analyseres kun på elevens egen computer og sendes ingen steder hen. LetSpær gemmer ingen browserhistorik og indeholder ingen statistik eller sporing.

Spørgsmål om LetSpær stilles til skolens it-administration.
```

**Kategori:** Uddannelse (Education) **[bekræft]**

**Formål (Single purpose)** **[engelsk]:**
Helps students focus in class by blocking distracting websites, browser games and AI features in search engines, as configured by the school's IT administrator.

**Primært sprog:** Dansk

## Grafik

| Element | Størrelse | Status | Fil |
|---|---|---|---|
| Butiksikon | 128×128 PNG | ✅ Klar | `icons/icon-128.png` (96×96 motiv med 16 px margen) |
| Skærmbillede 1 | 1280×800 | ✅ Klar | `butik/skaermbillede-1-blokeringsliste.png` – blokeret af skolens liste |
| Skærmbillede 2 | 1280×800 | ✅ Klar | `butik/skaermbillede-2-spil-detektion.png` – blokeret af spil-detektionen |
| Skærmbillede 3 | 1280×800 | ✅ Klar | `butik/skaermbillede-3-spil-i-iframe.png` – spil i en iframe på en klasseside, resten af siden står |
| Lille promoveringsflise (anbefalet) | 440×280 | ✅ Klar | `butik/promo-440x280.png` |

Skærmbillederne er lavet med LetSpærs rigtige blokeringsside og en efterlignet klasseside uden rigtige personer eller elevdata.

## Begrundelse for rettigheder **[engelsk]**

| Rettighed | Type | Begrundelse |
|---|---|---|
| `storage` | permissions | Reads the configuration that the school's IT administrator sets in the Google Admin console (list addresses, blocking mode, update interval). Keeps the administrator's list of approved educational services on the device, so pages can be checked without a network request. No browsing data is stored. |
| `declarativeNetRequest` | permissions | Blocks websites on the school's block list by redirecting them to a page that explains why the site is blocked, and redirects Google's AI Mode to regular search results. The rules are rebuilt from the administrator's list at a configurable interval. |
| `alarms` | permissions | Refreshes the school's block list and list of approved educational services at the interval set by the administrator (default every 30 minutes), with a random delay so that thousands of school devices do not fetch the lists at the same moment. |
| `<all_urls>` | host_permissions | Students can open any website, so the extension needs access to all sites to: (1) redirect any site that appears on the administrator's block list, (2) analyse page content locally to recognise browser game sites, which are too numerous to maintain as a list, (3) hide AI features on search engine result pages, and (4) fetch the block list from the address the administrator configures in the Admin console. Page content is analysed only on the device and is never transmitted. |

**Fjernkode (remote code)** **[engelsk]:** No, I am not using remote code. All JavaScript is included in the package.

## Privatliv og dataforbrug

Svarene her skal stemme med privatlivspolitikken (`Privacy`) og med det, koden faktisk gør.

### Hvad koden gør med data (grundlag for svarene)

| Situation | Data | Forlader enheden? | Modtager |
|---|---|---|---|
| Hver side, eleven åbner | Adresse og sideindhold analyseres for spilsignaler | Nej | – |
| Lister hentes | Ingen brugerdata. Almindelig forespørgsel efter CSV-filer | Kun forespørgslen | Den adresse, administratoren angiver (i dag Google Sheets) |
| Side blokeres, ekstern blokeringsside (`blockedPageMode: external`) | Den blokerede sides værtsnavn | Ja | Skolens egen blokeringsside |
| Gemt på enheden | Blokeringsregler, listen over undervisningstjenester, tidspunkt for sidste opdatering | Nej | – |

### Udfyldelse af formularen om dataforbrug

**Indsamler udvidelsen brugerdata?** Ja (se note)

| Datatype | Indsamles | Sendes fra enheden | Formål | Deles med tredjepart |
|---|---|---|---|---|
| Personligt identificerbare oplysninger | Nej | – | – | – |
| Helbredsoplysninger | Nej | – | – | – |
| Økonomiske oplysninger | Nej | – | – | – |
| Login-oplysninger | Nej | – | – | – |
| Personlig kommunikation | Nej | – | – | – |
| Placering | Nej | – | – | – |
| Webhistorik | Ja | Kun værtsnavn ved ekstern blokeringsside | Vise årsag til blokering | Nej |
| Brugeraktivitet | Nej | – | – | – |
| Webstedsindhold | Se note | Nej – analyseres kun på enheden | Genkende spilsider | Nej |

**Note:** Sideindhold analyseres kun på enheden og forlader den aldrig. Det er ikke entydigt, om analyse, der *kun* foregår på enheden, tæller som "indsamling" i Chrome Web Stores forstand. Den forsigtige løsning er at angive Webstedsindhold som indsamlet uden at blive sendt fra enheden. Webhistorik sendes kun, når skolen bruger sin egen eksterne blokeringsside, og da kun værtsnavnet. Opdatér svarene i udviklerkonsollen, så de matcher. **[bekræft]**

### Certificering
- [x] Data sælges ikke til tredjepart
- [x] Data bruges ikke til formål uden for udvidelsens kernefunktion
- [x] Data bruges ikke til kreditvurdering eller lån

## Privatlivspolitik

**URL:** **[bekræft]** Filen `Privacy` skal ligge på en offentlig adresse, fx GitHub Pages eller skolens hjemmeside. Chrome Web Store tjekker, at linket virker.

## Distribution

**Synlighed:** Ikke opført (Unlisted) i Danmark, Norge, Sverige og Finland.
- *Privat* – kun jeres eget Google Workspace-domæne kan installere den.
- *Ikke opført (Unlisted)* – kan installeres af alle med linket, fx andre kommuner, men vises ikke i søgninger.
- *Offentlig* – kan findes af alle.

Skal andre kommuner kunne installere selve udvidelsen og ikke kun bruge jeres lister, kræver det Ikke opført eller Offentlig.

## Udgiveroplysninger

**Udgiver:** Aarhus Kommune, Børn og Unge **[bekræft]**
**Kontakt-e-mail** (vises offentligt og skal overvåges): digitalisering@mbu.aarhus.dk
**Support:** https://github.com/AAK-BU-Digi/LetSp-r

## Versionshistorik

| Version | Dato | Ændringer | Status |
|---|---|---|---|
| 1.18 | 2026-12-26 | Stavefejl i starten af en adresse i listerne (fx "hhttps://", "htps://" eller "https//") rettes automatisk, så adressen ikke springes over. Rettede adresser og linjer, der ligner adresser, men ikke kan læses, skrives altid i loggen. Politikværktøjets "Prøv linket" viser dem også | Udkast |
| 1.17 | 2026-12-17 | Indeholder 1.16, som ikke blev udgivet for sig. Ny chatroulette-detektion (chatDetectionMode): sider, der forbinder eleven med tilfældige fremmede over video, lukkes automatisk. Google Sites med en panikknap i menuen lukkes. Proxy-genkendelsen lukker også sider, der reklamerer for en proxy til at omgå filteret ("proxy" og "unblock"/"bypass" i titel, beskrivelse eller nøgleord). Spilportaler, der skriver "free … games online" eller "play … games online" med ord imellem, og som har mindst 8 spilkategorier i menuen, genkendes (fx drifted.com). Golf Hit og Golf Orbit er tilføjet til de kendte spil. Chatrouletter genkendes også, når chatten ligger i et stort indlejret vindue, når der står "Video & Text Chat", ved knapper som "Start Free Chat" og ved menupunkter som "Omegle Alternatives" | Publiceret |
| 1.15 | 2026-12-14 | Produktionsversion. Indeholder 1.14. Funktionen til fejlmeldinger er fjernet; intet sendes fra enheden ud over værtsnavnet til en ekstern blokeringsside. Spilportaler på gitlab.io, cloudfront.net og S3 lukkes helt. Analysen belaster elevernes maskiner mindre: siden analyseres kun igen, når den har ændret sig. Nyt forsøg ved fejlet hentning og nedre grænse for updateInterval. Blokeringslisten gælder også gennem Google Oversæt. Ny spil-detektion med indhold, teknik og fem regler (erstatter pointgrænsen). Ny genkendelse af web-proxyer (proxyDetectionMode) | Publiceret |
| 1.14 | **[bekræft]** | Søgeresultatsider analyseres ikke af spil-detektionen. Luanti og Minetest genkendes. Eksempel-JSON med sikre standardværdier | Udkast |
| 1.13 | **[bekræft]** | AI-filteret skjuler ikke længere almindelige søgeresultater; regler pr. søgemaskine; nordiske sprog; Googles AI-tilstand via /ai og /aimode omdirigeres. Ny værdi aiBlockMode "strict" viser alle Google-søgninger i Web-visningen. Blokeringslisten har altid forrang | Udkast |
| 1.12 | **[bekræft]** | Blokeringslisten gælder også indlejret indhold (iframes) | Udkast |
| 1.11 | **[bekræft]** | Adresser med ? eller # i listerne springes over i stedet for at blive gjort bredere. Ny politik refreshNow tvinger enhederne til at hente listerne. Politikændringer hentes spredt over 30–90 sekunder | Udkast |
| 1.10 | **[bekræft]** | Spil-detektionen genkender Minecraft (tvetydigt navn: titel med spilord eller domæne) og Eaglercraft. Tidligere projektnavn fjernet fra blokeringssiden og koden | Udkast |
| 1.9 | **[bekræft]** | Indeholder 1.8. Wildcards, samlet domæneregel (ingen grænse på 5.000), spredte opdateringer, undervisningstjenester fra CSV, fejlsøgning til pilot (`debugLogging`, `reportFormUrl`), `gameDetectionMode`, færre falske spilblokeringer, AI-tilstand omdirigeres, ikoner, kun værtsnavn til blokeringssiden | Publiceret til test **[bekræft]** |
| 1.7 | **[bekræft]** | | Publiceret |

## Noter til gennemgang

### Kendte forhold, en reviewer kan spørge til
- `<all_urls>` er nødvendig, fordi spilgenkendelsen skal kunne analysere ukendte sider. Begrundelsen ovenfor forklarer det.
- Udvidelsen er beregnet til tvungen installation via Google Admin-konsollen. Uden administratorkonfiguration (ingen CSV-adresser) blokerer den kun via spilgenkendelse og AI-filter.
- Popuppen på ikonet er kun aktiv, når administratoren slår `debugLogging` til.

### Afvisninger
| Dato | Årsag | Rettelse | Genindsendt |
|---|---|---|---|
