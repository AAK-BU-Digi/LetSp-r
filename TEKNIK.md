# LetSpær – teknisk reference

Detaljer om indstillinger, listernes format og spil-detektionen. Overblikket står i [README.md](README.md), og politikken laves nemmest med [politikværktøjet](https://aak-bu-digi.github.io/LetSp-r/).

Politikken (JSON) sættes ind under LetSpær i Google Admin. Se eksemplet i example-json-adminmodul.json og indstillingerne nedenfor.

**Politikværktøj:** https://aak-bu-digi.github.io/LetSp-r/ laver politikken ud fra et par felter, laver Google Sheets-links om til CSV-links og kan teste, om et ark kan læses. Kildefilen er `docs/index.html`; siden opdateres, når filen ændres på main.

  "sheetMode": "daily" eller "exam".  Der er fx. blokkeret for AI-værktøjer ifm. prøverne jf. BUVM.
  
  "dailyCsvUrl": Adressen til offentlig CSV-fil med adresser. 
  
  "examCsvUrl": Adressen til offentlig CSV-fil med adresser.
  
  "blockedPageMode": "internal" eller "external". Hvis du vil bruge den indbyggede kan du bruge den eller lave din egen - det er "internal". Du kan også pege på en offentlig hjemmeside, det er "external"

  "blockedPageUrl": Ved brug af External, angives adressen her.
  
  "updateInterval": Hvor ofte skal CSV-filerne hentes, i millisekunder: 300000 = 5 minutter, 600000 = 10 minutter, 1800000 = 30 minutter (standard). Med mange tusinde enheder bør intervallet ikke være for kort, da hver opdatering henter listerne fra Google Sheets. Mindste værdi er 300000 (5 minutter); lavere værdier hæves automatisk. Fejler hentningen af en liste, beholdes den sidst hentede, og LetSpær prøver igen efter 2, 5, 10 og 20 minutter i stedet for at vente et helt interval.

  "aiBlockMode": Styrer AI-filteret på Google, Bing og Ecosia.
    - "enabled" (standard): Skjuler AI-oversigter og knapper til AI-tilstand, og sender Googles AI-tilstand (udm=50, /ai og /aimode) videre til almindelig søgning, før siden indlæses. Filteret skjuler kun det, der med sikkerhed er AI-indhold, og aldrig søgefeltet eller almindelige søgeresultater. Knapper og overskrifter genkendes på dansk, engelsk, svensk, norsk og tysk.
    - "strict": Som "enabled", og desuden vises alle Google-søgninger i Googles "Web"-visning (udm=14), hvor Google slet ikke viser AI-oversigter. Det sker i netværket og virker, uanset hvordan Google ændrer sine sider. Prisen er, at resultaterne kun er almindelige links: faktabokse, lommeregner, oversættelse, billedrækker og lignende forsvinder også. Billed-, nyheds- og videosøgning virker som normalt.
    - "disabled": AI-filteret er slået fra.
  Blokeringslisten har altid forrang: blokerer en liste fx Google under en prøve, kan det ikke omgås via AI-filteret.

  "educationCsvUrl": Adressen til offentlig CSV-fil med tjenester, som er relevante i undervisningen. Tjenesterne undtages fra al automatisk analyse – i dag spil-detektionen, og fremover også andre automatiske blokeringer (fx webbutikker eller chatrouletter). Listen hentes med samme interval som blokeringslisten. Den påvirker ikke blokeringslisten: står en tjeneste på begge lister, bliver den blokeret.

  Der er ingen indbygget liste i koden. Filen undervisningstjenester-start.csv indeholder de skoletjenester, som tidligere var indbygget, og kan indsættes direkte i jeres ark.

  "gameDetectionMode": "block" (standard), "log" eller "off". Styrer den automatiske spil-detektion:
    - "block" blokerer sider, der opfylder en af spilreglerne (se "Sådan genkendes et spil" nedenfor).
    - "log" analyserer uden at blokere. Med debugLogging viser LetSpær-ikonet "Ville være blokeret", så en ny version af detektionen kan afprøves uden at forstyrre undervisningen.
    - "off" slår analysen helt fra. Bruges som nødbremse, hvis detektionen blokerer noget vigtigt; virker på få minutter uden ny version i Chrome Web Store.
  Blokeringslisten og AI-blokeringen påvirkes ikke af denne indstilling.

  "proxyDetectionMode": "block" (standard), "log" eller "off". Styrer genkendelsen af web-proxyer (Ultraviolet, Scramjet og Bare-Mux), som elever bruger til at komme uden om filteret. Proxyen genkendes også, når den kører i et skjult about:blank-vindue, og sider, der reklamerer for en proxy ("proxy" og "unblock" eller "bypass" i titel, beskrivelse eller nøgleord), lukkes også. "block" lukker hele fanen. "log" registrerer uden at blokere. "off" slår genkendelsen fra. Indstillingen er uafhængig af gameDetectionMode.
  "chatDetectionMode": "block" (standard), "log" eller "off". Styrer genkendelsen af chatrouletter: sider, der forbinder eleven med tilfældige fremmede over video (Omegle-alternativer som ome.tv og chatrandom). Siden skal både beskrive sig selv som videochat med fremmede (titel, beskrivelse eller overskrift) og have en chatbrugerflade (en knap til at starte en videochat, valg af køn eller land, valg mellem tekst og video, et tal for, hvor mange der er online, eller et indlejret vindue, der fylder det meste af siden). Menupunkter som "Omegle Alternatives" styrker beskrivelsen. En artikel om Omegle eller et videomøde bliver derfor ikke lukket. Kun den øverste ramme analyseres, og hele fanen lukkes. Uafhængig af de andre detektorer.

  "refreshNow": Nødknap. Når værdien ændres (fx til dags dato og klokkeslæt: "2026-11-26 09:15"), henter alle enheder listerne igen inden for 30–90 sekunder efter at have modtaget politikken, i stedet for at vente på updateInterval. Bruges fx når en fejl i blokeringslisten skal rettes hurtigt. Hvor hurtigt politikken når frem, afhænger af Chrome. Google opdaterer desuden selv publicerede ark med nogle minutters forsinkelse, så ret arket først og vent et par minutter, før refreshNow ændres.

  "debugLogging": "enabled" eller "disabled" (standard). Til fejlsøgning. Når den er slået til:
    - LetSpær logger i Chromes konsol (ellers logges kun fejl).
    - Blokeringssiden viser den regel og de signaler, der førte til blokeringen.
    - Et klik på LetSpær-ikonet viser den aktuelle sides indholds- og tekniske point, hvilken regel der er opfyldt, og signalerne – også når siden ikke er blokeret, og for blokerede iframes på siden.
  Intet sendes nogen steder hen. Slå den kun til for afgrænsede test-grupper. Når den er slået fra, gør et klik på ikonet ingenting, og eleverne kan ikke se point eller signaler nogen steder.

Anbefalet opsætning i produktion

  "gameDetectionMode": "block" – spil-detektionen blokerer.
  "proxyDetectionMode": "block" – proxyer lukkes.
  "chatDetectionMode": "block" – chatrouletter lukkes.
  "debugLogging": "disabled" – ingen logning og ingen popup på ikonet. Slå den kun til for afgrænsede test-grupper.
  "aiBlockMode": "enabled" – eller "strict" for grupper, hvor faktabokse og lommeregner i Google ikke er nødvendige.
  "updateInterval": 1800000 (30 minutter) eller mere ved mange tusinde enheder.
  "refreshNow" bruges som nødknap, hvis en fejl i en liste skal rettes hurtigt.

Blokeringslisten gennem Google Oversæt

  Google Oversæt kan vise en hel webside oversat på en adresse som www-poki-com.translate.goog. Uden særlig håndtering kunne alt på blokeringslisten tilgås den vej. LetSpær afkoder de oversatte adresser og blokerer dem, der står på blokeringslisten, også underdomæner, wildcards og stier. Blokeringssiden viser fx "poki.com via Google Oversæt". Oversættelse af alle andre sider virker som normalt, og sider på listen over undervisningstjenester er også godkendt, når de læses gennem Google Oversæt.

Sådan genkendes et spil

  Spil-detektionen deler signalerne i to slags: INDHOLD (siden handler om spil: spilnavne, spilord, SEO-fraser som "free online games", spilkataloger) og TEKNIK (der kører et spil: spilmotor, stort lærred, låst mus). En side blokeres efter en af fem regler:
    1. Afgørende signal: "unblocked" sammen med spilord, sløret stavning som "g4mes", kendte omgåelsesportaler (også domæner som ubg235), en fane forklædt som en Google-tjeneste, "unblocked" eller en panikknap i menuen på et Google Site, en emulator til konsolspil (også når siden henter en ROM-fil), en spildistributørs SDK eller et indlejret vindue fra en spilserver (fx GameDistribution, Poki, CrazyGames, itch.io, Unity Play, Newgrounds, Kongregate, Yandex Games).
    2. Indhold og teknik: mindst 3 point af hver.
    3. Et spil kører: spilmotor eller låst mus sammen med et lærred, der fylder mindst 30 % af rammen.
    4. Spilportal: mindst 7 indholdspoint, heraf et portaltegn (SEO-spilfrase, katalog af spil, spilfliser, mindst 8 spilkategorier i menuen sammen med en SEO-spilfrase, eller spilord i meta keywords). En SEO-spilfrase kan have op til tre ord imellem, fx "Free Drift & Car Games Online". Spilfliser er mindst 20 billedlinks til /spillets-navn på en side, der selv bruger spilord eller har mange "Play"-links; de blokerer aldrig alene. På Google Sites er tre kendte spil i menuen nok.
    5. Stort spilkatalog: mindst 10 kendte spil eller mindst 150 links til spilsider på siden.
  Spilmotoren genkendes på sidens egne variabler, på scriptnavne og på de filer, siden henter (fx Unitys .unityweb- og Build-filer, Godots .pck og GameMakers html5game), så et spil også fanges, mens det stadig indlæses. Billeder og stylesheets tæller ikke. Lærreder og indlejrede vinduer findes også inde i webkomponenter (shadow DOM), og spil i rammer med blob:- og data:-adresser analyseres også.
  Indhold uden portaltegn (en anmeldelse, en nyhed om et spil) eller teknik alene (en simulering, en grafregner) blokerer ikke. Siden analyseres igen, når den ændrer sig, så en portal, der skifter til et spil uden at indlæse en ny side, fanges også.

Spil-detektion og spil i iframes

  Finder spil-detektionen et spil i en iframe, lukkes normalt kun iframen, og resten af siden står. Ligger siden på et gratis hotel, hvor spilportaler typisk ligger (sites.google.com, github.io, gitlab.io, netlify.app, vercel.app, pages.dev, cloudfront.net og Amazon S3), lukkes hele fanen, fordi siden omkring spillet næsten altid er en portal. Almindeligt materiale på de hoteller berøres ikke, så længe der ikke er et spil på siden. En lærerside, der indlejrer et undervisningsspil, kan undtages ved at sætte siden eller spillets domæne på listen over undervisningstjenester.

  For at skåne elevernes maskiner analyseres en side kun igen, hvis den har ændret sig siden sidste analyse.

Spil-detektion og søgemaskiner

  Søgeresultatsider på Google, Bing, Ecosia, DuckDuckGo, Brave, Startpage og Yahoo analyseres ikke, da titlen indeholder det, der er søgt på. En søgning efter et spilnavn ville ellers ligne en spilside. Domænet skal passe præcist, og spil indlejret i en søgeside analyseres stadig hver for sig.

Format for adresser i CSV-filen

  Kun første kolonne læses. Øvrige kolonner (fx kommentarer) ignoreres, og linjer uden en gyldig adresse (fx en overskrift) springes over. En celle kan indeholde flere adresser adskilt af komma, semikolon eller mellemrum.

  spil.dk               Blokerer spil.dk og alle subdomæner (www.spil.dk, m.spil.dk osv.)
  *.spil.dk             Det samme som spil.dk
  zalando.*             Blokerer alle topdomæner: zalando.dk, zalando.de, zalando.co.uk osv.
  youtube.com/shorts    Blokerer kun den angivne sti
  temu.*/da             Blokerer stien på alle topdomæner

  Blokeringen gælder både hele sider og indhold, der er indlejret på andre sider (iframes). Spilportaler er ofte tomme facader, der henter spillene fra få fælles kilder, fx en adresse på gitlab.io eller pages.dev. Sættes kilden på listen, forsvinder spillet fra alle facader, der bruger den. Bloker aldrig hele github.io, gitlab.io, pages.dev eller lignende gratis hoteller, da de også bruges til elevprojekter og skolesider – skriv den fulde adresse.

  http://, https:// og www. fjernes automatisk, og æ, ø og å i domæner oversættes automatisk. Blokeringen gælder både http og https. Stjerner andre steder (fx *spil*) understøttes ikke og springes over.

  Adresser med parametre (?…) eller fragment (#…) springes over og logges som fejl i service workerens konsol. En regel kan ikke matche parametre præcist, og at fjerne dem ville gøre reglen bredere end tiltænkt: google.com/search?udm=50 ville blive til google.com/search og blokere alle søgninger. Skriv domænet eller stien uden parametre. (Googles AI-tilstand, udm=50, håndteres i forvejen af aiBlockMode.)

  Fejler hentningen af CSV-filen, eller returnerer Google en HTML-side (fx fordi arket er afpubliceret), beholdes de eksisterende blokeringer. En tom liste fjerner alle CSV-blokeringer.

Særligt for undervisningstjenester (educationCsvUrl)

  Samme format som ovenfor. Sti-adresser er særligt nyttige til Google Sites, så man kan godkende én bestemt side uden at godkende alle Google Sites:

  sites.google.com/view/klasse7a-matematik

  En wildcard-adresse som scratch.* godkender kun rigtige topdomæner (scratch.dk, scratch.de, scratch.co.uk), ikke fx scratch.netlify.app, som enhver kan oprette.

  Undgå at tilføje hele hostingplatforme (sites.google.com, github.io, netlify.app, vercel.app, pages.dev), da det slår den automatiske analyse fra for alle sider på platformen.

  Undtagelsen gælder både når tjenesten åbnes direkte, når den er indlejret (iframe) på en anden side, og for alt der er indlejret på tjenesten.

  På en ny enhed gælder undtagelserne først, når listen er hentet første gang (normalt inden for få sekunder efter installation). Fejler hentningen senere, bruges den sidst hentede liste.

Udgivelse i Chrome Web Store

  Byg pakken med ./package.sh fra repoets rod (virker i Git Bash, macOS, Linux og Google Cloud Shell). Kun de filer, Chrome bruger, kommer med. Scriptet stopper, hvis manifest.json henviser til en fil, der mangler, og advarer, hvis der ligger kodefiler i repoet, som ikke er med i pakken. Nye filer skal tilføjes listen i scriptet.

  CHROMEWEBSTORE.md samler alt, der skal udfyldes i Chrome Web Stores udviklerkonsol: beskrivelser, formål, begrundelse for hver rettighed og svar om dataforbrug. Opdatér den sammen med privatlivspolitikken (Privacy), når rettigheder eller dataforbrug ændres.

