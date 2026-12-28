// background.js - Manifest V3

// Fælles logger (debugLogging) og matchlogik for undervisningstjenester
// – bruges også af content scripts
importScripts('debug.js', 'education-list.js');

const DEFAULT_UPDATE_INTERVAL_MS = 1800000; // 30 minutter default
// Nedre grænse: med mange tusinde enheder ville et meget kort interval sende så mange
// forespørgsler til Google Sheets, at de risikerer at blive afvist
const MIN_UPDATE_INTERVAL_MS = 5 * 60000;
// Fejler hentningen, prøves igen efter 2, 5, 10 og 20 minutter (med tilfældig spredning),
// i stedet for at vente et helt interval. Derefter, eller hvis det almindelige interval kommer først, overtager intervallet.
const RETRY_ALARM_NAME = 'letspaer_retry';
const RETRY_DELAYS_MIN = [2, 5, 10, 20];
const ALARM_NAME = 'letspaer_update_rules';
const JITTER_ALARM_NAME = 'letspaer_jittered_update';
const JITTER_MAX_MINUTES = 5;      // Spred opdateringer ud over op til 5 minutter efter opstart
const POLICY_ALARM_NAME = 'letspaer_policy_update';
const POLICY_JITTER_MAX_MINUTES = 1; // Efter en politikændring: hent listerne inden for 30–90 sekunder
const LATE_ALARM_THRESHOLD_MS = 2 * 60000;

// Faste ID-intervaller, så reglerne aldrig kolliderer
const RULE_ID_CSV_DOMAINS = 1;          // Én samlet regel for alle almindelige domæner
const RULE_ID_CSV_PATTERN_BASE = 1000;  // Wildcard- og sti-regler (én regel pr. linje)
const RULE_ID_TRANSLATE = 800000;      // Blokeringslisten gennem Google Oversæt (translate.goog)
const RULE_ID_AI_BASE = 900000;         // AI-regler

// Blokeringslistens regler gælder både hele sider og indlejrede rammer (iframes).
// Spilportaler er ofte tomme facader, der henter spillene fra få fælles kilder i iframes.
// Står kilden på listen, forsvinder spillet fra alle facader på én gang.
const CSV_RESOURCE_TYPES = ['main_frame', 'sub_frame'];

// Prioriteter: højeste tal vinder, når flere regler matcher samme adresse.
// Blokeringslisten vinder altid, så fx en prøveliste, der blokerer Google, ikke kan omgås
// via AI-reglerne (herunder tilladelsesreglen i aiBlockMode "strict").
const PRIORITY_CSV = 10;
const PRIORITY_AI_MODE = 4;        // AI-tilstand -> almindelig søgning
const PRIORITY_STRICT_ALLOW = 3;   // strict: søgninger med eget filter (billeder, nyheder …) får lov
const PRIORITY_STRICT_WEB = 2;     // strict: alle andre søgninger -> "Web"-visning (udm=14)
const PRIORITY_AI_BLOCK = 2;       // Bing/Ecosia: bloker AI-endepunkter

// Chrome tillader højst 5.000 dynamiske "usikre" regler (redirect m.fl.).
// Vi holder lidt luft til AI-reglerne.
const MAX_PATTERN_RULES = 4900;

let isUpdating = false;
let updatePending = false;

// =================================================
// KONFIGURATION
// =================================================

// Hent konfiguration fra Google Admin Console
async function getConfig() {
  return new Promise((resolve) => {
    chrome.storage.managed.get(
      [
        'sheetMode',
        'dailyCsvUrl',
        'examCsvUrl',
        'blockedPageMode',
        'blockedPageUrl',
        'updateInterval',
        'aiBlockMode',
        'educationCsvUrl',
        'debugLogging',
        'gameDetectionMode',
        'proxyDetectionMode',
        'chatDetectionMode'
      ],
      (data) => {
        if (chrome.runtime.lastError) {
          resolve({});
        } else {
          resolve(data || {});
        }
      }
    );
  });
}

let intervalWarningShown = false;

function getIntervalMs(config) {
  const value = Number(config.updateInterval);
  if (!(value > 0)) return DEFAULT_UPDATE_INTERVAL_MS;
  if (value < MIN_UPDATE_INTERVAL_MS) {
    if (!intervalWarningShown) {
      intervalWarningShown = true;
      LetSpaerLog.error(`[LetSpær:BG] updateInterval er ${value} ms. Mindste tilladte værdi er ${MIN_UPDATE_INTERVAL_MS} ms (5 minutter), som bruges i stedet.`);
    }
    return MIN_UPDATE_INTERVAL_MS;
  }
  return value;
}

// Planlægger et nyt forsøg, hvis hentningen af en af listerne fejlede, og nulstiller ved succes
async function planRetry(failed, config) {
  const { retryCount = 0 } = await chrome.storage.local.get('retryCount');
  if (!failed) {
    if (retryCount) {
      await chrome.storage.local.set({ retryCount: 0 });
      await chrome.alarms.clear(RETRY_ALARM_NAME);
    }
    return;
  }
  const baseMin = RETRY_DELAYS_MIN[retryCount];
  await chrome.storage.local.set({ retryCount: retryCount + 1 });
  // Efter fire forsøg, eller hvis det almindelige interval kommer først, overtager intervallet
  if (baseMin === undefined || baseMin >= getIntervalMs(config) / 60000) return;
  const delayInMinutes = baseMin * (0.75 + Math.random() * 0.5);
  await chrome.alarms.create(RETRY_ALARM_NAME, { delayInMinutes });
  LetSpaerLog.warn(`[LetSpær:BG] Hentning fejlede – prøver igen om ca. ${delayInMinutes.toFixed(1)} minutter (forsøg ${retryCount + 1}).`);
}

function getRedirectBase(config) {
  if (config.blockedPageMode === 'external' && config.blockedPageUrl) {
    return config.blockedPageUrl;
  }
  return chrome.runtime.getURL('blocked.html');
}

function appendParams(baseUrl, params) {
  const query = new URLSearchParams(params).toString();
  if (!query) return baseUrl;
  return baseUrl + (baseUrl.includes('?') ? '&' : '?') + query;
}

// Kun værtsnavnet sendes videre til blokeringssiden – aldrig hele URL'en
// (den kan indeholde søgeord, tokens o.l.)
function hostnameOf(urlStr) {
  try {
    return new URL(urlStr).hostname;
  } catch (e) {
    return '';
  }
}

// =================================================
// CSV-PARSNING
// =================================================

// Returnerer første kolonne i en CSV-linje og respekterer anførselstegn,
// så "poki.com, crazygames.com" i én celle ikke bliver klippet over.
function firstCsvField(line) {
  if (!line.startsWith('"')) return line.split(',')[0];
  let out = '';
  for (let i = 1; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (line[i + 1] === '"') {
        out += '"';
        i++;
      } else {
        break;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

// Oversætter én adresse til en blokeringsindgang.
// Understøttede formater:
//   spil.dk             -> spil.dk og alle subdomæner
//   *.spil.dk           -> det samme (|| dækker allerede subdomæner)
//   zalando.*           -> zalando.dk, zalando.de, zalando.co.uk osv. (+ subdomæner)
//   youtube.com/shorts  -> kun den sti
//   zalando.*/sale      -> stien på alle zalando-domæner
// Adresser med parametre (?…) eller fragment (#…) springes over, se nedenfor.
// Returnerer null for ugyldige linjer (fx overskrifter).
function parseEntry(raw) {
  let s = raw.replace(/["']/g, '').trim().toLowerCase();
  if (!s) return null;

  // Stavefejl i starten (hhttps://, htps://, https:/, https//) rettes, så adressen ikke springes over
  const before = s;
  s = s.replace(/^[a-z]{0,10}[:;]\/+/, '').replace(/^h+t+p+s*\/+/, '').replace(/^\/+/, '');
  const fixed = before !== s && !/^https?:\/\/[^/]/.test(before);
  s = s.replace(/^\*\./, '');
  s = s.replace(/^www\./, '');
  // En regel kan ikke matche parametre præcist, og at fjerne dem ville gøre reglen BREDERE end
  // tiltænkt: google.com/search?udm=50 ville blive til google.com/search, altså alle søgninger.
  // Derfor springes sådanne adresser over. Et tomt "?" eller "#" til sidst er ufarligt og fjernes.
  s = s.replace(/[?#]+$/, '');
  if (/[?#]/.test(s)) return { unsupported: true };
  s = s.replace(/\/+$/, '');

  let wildcardTld = false;
  let hostPart;
  let pathPart;

  const wildcardMatch = s.match(/^([^/]+?)\.\*(\/.*)?$/);
  if (wildcardMatch) {
    wildcardTld = true;
    hostPart = wildcardMatch[1];
    pathPart = wildcardMatch[2] || '';
  } else {
    const slash = s.indexOf('/');
    hostPart = slash === -1 ? s : s.slice(0, slash);
    pathPart = slash === -1 ? '' : s.slice(slash);
  }

  // Andre placeringer af * understøttes ikke
  if (!hostPart || hostPart.includes('*') || pathPart.includes('*')) return null;
  // Almindelige domæner skal indeholde et punktum (filtrerer fx overskriften "Adresse" fra)
  if (!wildcardTld && !hostPart.includes('.')) return null;

  let host;
  let path;
  try {
    // URL-objektet oversætter æ, ø og å til Punycode (xn--...), som Chrome kræver
    const urlObj = new URL('http://' + hostPart + pathPart);
    host = urlObj.hostname;
    path = urlObj.pathname !== '/' ? urlObj.pathname : '';
  } catch (e) {
    return null;
  }

  if (!/^[a-z0-9.-]+$/.test(host) || host.startsWith('.') || host.endsWith('.')) return null;

  return {
    host,
    path,
    wildcardTld,
    fixed,
    display: wildcardTld ? `${host}.*${path}` : host + path
  };
}

// Almindelige domæner (uden sti og wildcard) kan samles i én requestDomains-regel
function isPlainDomain(entry) {
  return !entry.wildcardTld && !entry.path;
}

// urlFilter til wildcard- og sti-adresser
function toUrlFilter(entry) {
  if (entry.wildcardTld) {
    return entry.path ? `||${entry.host}.*${entry.path}` : `||${entry.host}.`;
  }
  return `||${entry.host}${entry.path}`;
}

function parseCsv(text, label) {
  const entries = [];
  const seen = new Set();
  const skipped = [];
  const withParams = [];
  const fixedTypos = [];

  for (const line of text.split(/\r?\n/)) {
    const cell = firstCsvField(line.trim());
    // En celle kan indeholde flere adresser adskilt af komma, semikolon eller mellemrum
    for (const raw of cell.split(/[\s,;]+/)) {
      if (!raw) continue;
      const entry = parseEntry(raw);
      if (entry && entry.unsupported) {
        withParams.push(raw);
        continue;
      }
      if (!entry) {
        skipped.push(raw);
        continue;
      }
      if (entry.fixed) fixedTypos.push(raw);
      const key = (entry.wildcardTld ? 'w:' : 'd:') + entry.host + entry.path;
      if (!seen.has(key)) {
        seen.add(key);
        entries.push(entry);
      }
    }
  }

  // Logges altid (også uden debugLogging), da det er en fejl i listen, som administratoren skal rette
  if (withParams.length > 0) {
    LetSpaerLog.error(`[LetSpær:BG] ${label}: ${withParams.length} adresse(r) indeholder ? eller # og er sprunget over. Skriv domænet eller stien uden parametre:`, withParams.slice(0, 20));
  }
  if (fixedTypos.length > 0) {
    LetSpaerLog.error(`[LetSpær:BG] ${label}: ${fixedTypos.length} adresse(r) havde en stavefejl i starten og er rettet. Ret dem gerne i listen:`, fixedTypos.slice(0, 20));
  }
  // Linjer med punktum ligner adresser med en fejl. De logges altid; resten (fx overskrifter) kun ved fejlsøgning.
  const suspicious = skipped.filter(x => x.includes('.'));
  if (suspicious.length > 0) {
    LetSpaerLog.error(`[LetSpær:BG] ${label}: ${suspicious.length} linje(r) ligner adresser, men kunne ikke læses og er sprunget over:`, suspicious.slice(0, 20));
  }
  if (skipped.length > 0) {
    LetSpaerLog.log(`[LetSpær:BG] ${label}: Sprang ${skipped.length} linje(r) over, som ikke er gyldige adresser:`, skipped.slice(0, 20));
  }
  return entries;
}

// Henter CSV'en. Returnerer null ved fejl (så eksisterende regler bevares)
// og et tomt array, hvis listen faktisk er tom.
async function fetchCsvEntries(csvUrl, label) {
  if (!csvUrl) return [];
  try {
    // 'no-cache' tillader betingede forespørgsler (ETag/304), 'no-store' gør ikke
    const response = await fetch(csvUrl, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const text = await response.text();

    // Hvis arket er afpubliceret eller kræver login, svarer Google med en HTML-side
    if (contentType.includes('text/html') || text.trimStart().startsWith('<')) {
      throw new Error(`Svaret er HTML og ikke CSV (content-type: ${contentType || 'ukendt'})`);
    }

    return parseCsv(text, label);
  } catch (error) {
    LetSpaerLog.error(`[LetSpær:BG] ${label}: Kunne ikke hente CSV – beholder den eksisterende liste:`, error);
    return null;
  }
}

// =================================================
// REGELBYGNING
// =================================================

function buildCsvRules(entries, redirectBase, useRegexSubstitution = true) {
  const rules = [];

  // 1. Alle almindelige domæner samles i ÉN regel via requestDomains.
  //    requestDomains matcher domænet og alle subdomæner.
  const domains = [...new Set(entries.filter(isPlainDomain).map(e => e.host))];
  if (domains.length > 0) {
    const redirect = useRegexSubstitution
      // Hele URL'en erstattes, og værtsnavnet (\1) sendes med til blokeringssiden
      ? { regexSubstitution: appendParams(redirectBase, { reason: 'csv' }) + '&domain=\\1' }
      : { url: appendParams(redirectBase, { reason: 'csv' }) };

    const condition = {
      requestDomains: domains,
      resourceTypes: CSV_RESOURCE_TYPES
    };
    if (useRegexSubstitution) {
      condition.regexFilter = '^https?://([^/?#:]+).*$';
    }

    rules.push({
      id: RULE_ID_CSV_DOMAINS,
      priority: PRIORITY_CSV,
      action: { type: 'redirect', redirect },
      condition
    });
  }

  // 2. Wildcard- og sti-adresser kræver hver deres urlFilter-regel
  let patterns = entries.filter(e => !isPlainDomain(e));
  if (patterns.length > MAX_PATTERN_RULES) {
    LetSpaerLog.error(`[LetSpær:BG] For mange wildcard-/sti-adresser (${patterns.length}). Kun de første ${MAX_PATTERN_RULES} bruges.`);
    patterns = patterns.slice(0, MAX_PATTERN_RULES);
  }
  patterns.forEach((entry, index) => {
    rules.push({
      id: RULE_ID_CSV_PATTERN_BASE + index,
      priority: PRIORITY_CSV,
      action: {
        type: 'redirect',
        redirect: { url: appendParams(redirectBase, { reason: 'csv', domain: entry.display }) }
      },
      condition: {
        urlFilter: toUrlFilter(entry),
        resourceTypes: CSV_RESOURCE_TYPES
      }
    });
  });

  return rules;
}

// =================================================
// BLOKERINGSLISTEN GENNEM GOOGLE OVERSÆT
// =================================================
// Google Oversæt viser en oversat webside på fx www-poki-com.translate.goog. Uden dette
// kunne alt på blokeringslisten tilgås gennem Google Oversæt. Oversættelse af alle andre
// sider virker som normalt. Det sker i to lag:
//  1. Denne netværksregel blokerer de almindelige domæner i deres mest brugte former
//     (poki-com og www-poki-com), før siden indlæses.
//  2. content_analyzer.js afkoder alle andre oversatte adresser (andre underdomæner,
//     wildcards og stier) og tjekker dem mod blokeringslisten, som gemmes lokalt.
// (Regulære udtryk kan ikke bruges til det hele: Chrome tillader kun små udtryk og højst
// 1.000 af dem, hvilket ikke rækker til en blokeringsliste med tusindvis af adresser.)

function translateLabel(host) {
  return host.replace(/-/g, '--').replace(/\./g, '-');
}

function buildTranslateRules(entries, redirectBase, useRegexSubstitution) {
  const labels = [...new Set(entries.filter(isPlainDomain).map(e => translateLabel(e.host)))]
    .filter(label => label.length <= 63);   // Længere navne kan ikke være ét led i en adresse
  if (labels.length === 0) return [];
  const condition = {
    requestDomains: labels.flatMap(label => [`${label}.translate.goog`, `www-${label}.translate.goog`]),
    resourceTypes: CSV_RESOURCE_TYPES
  };
  if (useRegexSubstitution) condition.regexFilter = '^https?://([^/?#:]+).*$';
  return [{
    id: RULE_ID_TRANSLATE,
    priority: PRIORITY_CSV,
    action: {
      type: 'redirect',
      redirect: useRegexSubstitution
        ? { regexSubstitution: appendParams(redirectBase, { reason: 'csv', via: 'translate' }) + '&domain=\\1' }
        : { url: appendParams(redirectBase, { reason: 'csv', via: 'translate' }) }
    },
    condition
  }];
}

// strict = true: alle Google-søgninger vises i "Web"-visningen (udm=14), hvor Google slet
// ikke viser AI-oversigter. Det virker i netværket og afhænger ikke af Googles sidestruktur.
function buildAiRules(strict = false) {
  const rules = [];

  // Bing/Ecosia: bloker AI-endepunkter, der indlæses inde i søgesiden
  const aiUrlPatterns = ['cpltsrchif=1', '/copilotsearch', 'FORM=DEEPSH'];
  aiUrlPatterns.forEach((pattern, idx) => {
    rules.push({
      id: RULE_ID_AI_BASE + idx,
      priority: PRIORITY_AI_BLOCK,
      action: { type: 'block' },
      condition: {
        urlFilter: pattern,
        initiatorDomains: ['bing.com', 'ecosia.org'],
        resourceTypes: ['xmlhttprequest', 'sub_frame', 'other']
      }
    });
  });

  // Google: AI-tilstand (udm=50) omskrives til den almindelige "Web"-visning (udm=14)
  rules.push({
    id: RULE_ID_AI_BASE + 100,
    priority: PRIORITY_AI_MODE,
    action: {
      type: 'redirect',
      redirect: {
        transform: {
          queryTransform: { addOrReplaceParams: [{ key: 'udm', value: '14' }] }
        }
      }
    },
    condition: {
      regexFilter: '^https?://www\\.google\\.[a-z.]+/search\\?(.*&)?udm=50(&.*)?$',
      resourceTypes: ['main_frame']
    }
  });

  // Google: AI-tilstand via stierne /ai og /aimode sendes til en almindelig søgning (udm=14).
  // Forespørgslen (fx ?q=...) bevares; kun stien skiftes, og udm=14 tilføjes.
  rules.push({
    id: RULE_ID_AI_BASE + 101,
    priority: PRIORITY_AI_MODE,
    action: {
      type: 'redirect',
      redirect: {
        transform: {
          path: '/search',
          queryTransform: { addOrReplaceParams: [{ key: 'udm', value: '14' }] }
        }
      }
    },
    condition: {
      regexFilter: '^https?://www\\.google\\.[a-z.]+/(ai|aimode)(/[^?#]*)?([?#].*)?$',
      resourceTypes: ['main_frame']
    }
  });

  if (strict) {
    // Søgninger, der allerede har valgt en visning (udm=2 billeder, tbm=nws nyheder osv.), får lov.
    // AI-tilstand (udm=50) har højere prioritet og omdirigeres stadig.
    rules.push({
      id: RULE_ID_AI_BASE + 200,
      priority: PRIORITY_STRICT_ALLOW,
      action: { type: 'allow' },
      condition: {
        regexFilter: '^https?://www\\.google\\.[a-z.]+/search\\?(.*&)?(udm|tbm)=',
        resourceTypes: ['main_frame']
      }
    });
    // Alle andre søgninger sendes til "Web"-visningen
    rules.push({
      id: RULE_ID_AI_BASE + 201,
      priority: PRIORITY_STRICT_WEB,
      action: {
        type: 'redirect',
        redirect: { transform: { queryTransform: { addOrReplaceParams: [{ key: 'udm', value: '14' }] } } }
      },
      condition: {
        regexFilter: '^https?://www\\.google\\.[a-z.]+/search\\?',
        resourceTypes: ['main_frame']
      }
    });
  }

  return rules;
}

// =================================================
// OPDATERING AF REGLER
// =================================================

async function applyRules(removeRuleIds, addRules) {
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
}

async function doUpdate() {
  const config = await getConfig();
  const sheetMode = config.sheetMode === 'exam' ? 'exam' : 'daily';
  const csvUrl = sheetMode === 'exam' ? config.examCsvUrl : config.dailyCsvUrl;
  const aiBlockEnabled = config.aiBlockMode !== 'disabled'; // Aktiv som standard
  const redirectBase = getRedirectBase(config);

  LetSpaerLog.log(`[LetSpær:BG] Opdaterer regler. Tilstand: ${sheetMode}, URL: ${csvUrl || 'Ingen CSV URL angivet'}`);

  // Blokeringslisten og listen over undervisningstjenester hentes samtidig
  const [entries, educationEntries] = await Promise.all([
    fetchCsvEntries(csvUrl, 'Blokeringsliste'),
    fetchCsvEntries(config.educationCsvUrl, 'Undervisningstjenester')
  ]);

  // Undervisningstjenesterne gemmes lokalt, så content_analyzer.js kan læse dem.
  // Fejler hentningen (null), beholdes den gemte liste.
  if (educationEntries !== null) {
    const educationList = educationEntries.map(({ host, path, wildcardTld }) => ({ host, path, wildcardTld }));
    await chrome.storage.local.set({ educationList });
    LetSpaerLog.log(`[LetSpær:BG] Undervisningstjenester opdateret: ${educationList.length} adresser.`);
  }

  await planRetry(entries === null || educationEntries === null, config);

  const aiRules = aiBlockEnabled ? buildAiRules(config.aiBlockMode === 'strict') : [];
  const currentRules = await chrome.declarativeNetRequest.getDynamicRules();

  // Hentning fejlede: behold CSV-reglerne, men opdater stadig AI-reglerne
  if (entries === null) {
    const currentAiIds = currentRules.filter(r => r.id >= RULE_ID_AI_BASE).map(r => r.id);
    await applyRules(currentAiIds, aiRules);
    return;
  }

  const allIds = currentRules.map(r => r.id);
  // Blokeringslisten gemmes lokalt, så content_analyzer.js kan tjekke oversatte adresser
  await chrome.storage.local.set({ blockList: entries.map(({ host, path, wildcardTld }) => ({ host, path, wildcardTld })) });

  let csvRules = [...buildCsvRules(entries, redirectBase, true),
                  ...buildTranslateRules(entries, redirectBase, true)];

  try {
    await applyRules(allIds, [...csvRules, ...aiRules]);
  } catch (err) {
    // Sikkerhedsnet: hvis Chrome afviser regexSubstitution, bruger vi en fast
    // omdirigering uden domænenavn i stedet for at stå uden blokering
    LetSpaerLog.warn('[LetSpær:BG] Regelopdatering fejlede – prøver igen uden domæne i omdirigeringen:', err);
    csvRules = [...buildCsvRules(entries, redirectBase, false),
                ...buildTranslateRules(entries, redirectBase, false)];
    await applyRules(allIds, [...csvRules, ...aiRules]);
  }

  const domainCount = entries.filter(isPlainDomain).length;
  const patternCount = entries.length - domainCount;
  await chrome.storage.local.set({ lastUpdate: Date.now() });

  LetSpaerLog.log(`[LetSpær:BG] Dynamiske regler opdateret: ${domainCount} domæner og ${patternCount} wildcard-/sti-adresser blokeret (AI-filter: ${config.aiBlockMode === 'strict' ? 'Strict' : aiBlockEnabled ? 'Aktiv' : 'Deaktiveret'}).`);
}

// Kører én opdatering ad gangen. Kommer der en ny anmodning undervejs
// (fx en ændring i Admin-konsollen), køres der én gang mere bagefter.
async function updateRules() {
  if (isUpdating) {
    updatePending = true;
    return;
  }
  isUpdating = true;
  try {
    do {
      updatePending = false;
      try {
        await doUpdate();
      } catch (err) {
        LetSpaerLog.error('[LetSpær:BG] Fejl under opdatering af regler:', err);
      }
    } while (updatePending);
  } finally {
    isUpdating = false;
  }
}

// =================================================
// ALARMER (overlever at Service Workeren går i dvale)
// =================================================

// Opretter kun alarmen, hvis den mangler eller intervallet er ændret.
// Startpunktet er tilfældigt, så 30.000 enheder ikke henter samtidig.
async function ensureAlarm(config) {
  const cfg = config || await getConfig();
  const periodInMinutes = Math.max(1, Math.round(getIntervalMs(cfg) / 60000));
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (existing && existing.periodInMinutes === periodInMinutes) return;

  await chrome.alarms.create(ALARM_NAME, {
    periodInMinutes,
    delayInMinutes: 1 + Math.random() * periodInMinutes
  });
  LetSpaerLog.log(`[LetSpær:BG] Opsat opdaterings-alarm med interval på ${periodInMinutes} minutter.`);
}

// Planlægger én opdatering et tilfældigt tidspunkt inden for de næste minutter
function scheduleJitteredUpdate() {
  chrome.alarms.create(JITTER_ALARM_NAME, {
    delayInMinutes: 0.5 + Math.random() * JITTER_MAX_MINUTES
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    // En alarm, der er meget forsinket, betyder at enheden har sovet.
    // Når mange enheder vågner samtidig (fx kl. 8), spreder vi hentningen ud.
    if (Date.now() - alarm.scheduledTime > LATE_ALARM_THRESHOLD_MS) {
      LetSpaerLog.log('[LetSpær:BG] Forsinket alarm (enheden har sovet) – planlægger spredt opdatering.');
      scheduleJitteredUpdate();
      return;
    }
    updateRules();
  } else if (alarm.name === JITTER_ALARM_NAME || alarm.name === POLICY_ALARM_NAME || alarm.name === RETRY_ALARM_NAME) {
    updateRules();
  }
});

// Lyt efter live-ændringer i Google Admin Console (også refreshNow, som kun findes for at
// kunne udløse en opdatering). Listerne hentes inden for 30–90 sekunder, så tusindvis af
// enheder, der får den nye politik samtidig, ikke rammer Google Sheets i samme sekund.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'managed') {
    LetSpaerLog.log('[LetSpær:BG] Ændringer registreret i managed storage – henter listerne inden for 30–90 sekunder.');
    chrome.alarms.create(POLICY_ALARM_NAME, {
      delayInMinutes: 0.5 + Math.random() * POLICY_JITTER_MAX_MINUTES
    });
    ensureAlarm();
    updateActionPopup();
  }
});

// Ny installation eller ny version: opdater med det samme
// (regelformatet kan have ændret sig mellem versioner)
chrome.runtime.onInstalled.addListener(() => {
  LetSpaerLog.log('[LetSpær:BG] Extension installeret/opdateret.');
  updateRules();
  ensureAlarm();
  updateActionPopup();
});

// Browserstart: de dynamiske regler fra sidst er stadig aktive,
// så vi henter kun, hvis listen er forældet – og spreder hentningen ud.
chrome.runtime.onStartup.addListener(async () => {
  const config = await getConfig();
  await ensureAlarm(config);
  await updateActionPopup(config);
  const { lastUpdate = 0 } = await chrome.storage.local.get('lastUpdate');
  if (Date.now() - lastUpdate > getIntervalMs(config)) {
    LetSpaerLog.log('[LetSpær:BG] Browser startet – listen er forældet, planlægger spredt opdatering.');
    scheduleJitteredUpdate();
  }
});

// =================================================
// FEJLSØGNING: LetSpær-ikonet åbner kun en popup, når debugLogging er slået til
// =================================================
async function updateActionPopup(config) {
  const cfg = config || await getConfig();
  const debug = cfg.debugLogging === 'enabled';
  try {
    await chrome.action.setPopup({ popup: debug ? 'popup.html' : '' });
    await chrome.action.setTitle({ title: debug ? 'LetSpær – vis og send pointscore for denne side' : 'LetSpær' });
  } catch (e) {
    LetSpaerLog.error('[LetSpær:BG] Kunne ikke opdatere popup:', e);
  }
}

// Når Service Workeren vågner, sikrer vi kun at alarmen findes.
// Vi henter IKKE CSV'en her, da workeren vågner mange gange i løbet af dagen.
ensureAlarm();
updateActionPopup();

// =================================================
// UNDERVISNINGSTJENESTER (undtaget fra automatisk analyse)
// =================================================
// Matchlogikken ligger i education-list.js.
// Adresserne fra educationCsvUrl gemmes i chrome.storage.local ved hver opdatering.
async function getEducationList() {
  const { educationList = [] } = await chrome.storage.local.get('educationList');
  return educationList;
}

// Tjek om hovedfanen er en typisk gratishost/portal til indlejrede spil
function isGameHostingPlatform(urlStr) {
  if (!urlStr) return false;
  // Gratis hoteller, hvor spilportaler typisk ligger. Listen afgør ikke, om noget blokeres –
  // det gør spil-detektionen. Den afgør kun, om et spil i en iframe lukker hele fanen
  // (her er siden omkring spillet næsten altid en portal) eller kun selve iframen.
  const hostingDomains = [
    'sites.google.com',
    'github.io',
    'gitlab.io',
    'netlify.app',
    'vercel.app',
    'pages.dev',
    'cloudfront.net',
    's3.amazonaws.com'
  ];
  try {
    const hostname = new URL(urlStr).hostname.toLowerCase();
    if (hostingDomains.some(domain => hostname === domain || hostname.endsWith('.' + domain))) return true;
    // Regionale S3-adresser, fx bucket.s3.eu-west-1.amazonaws.com og bucket.s3-website-eu-west-1.amazonaws.com
    return /\.s3[.-][a-z0-9.-]*amazonaws\.com$/.test(hostname);
  } catch (e) {
    return false;
  }
}

// Hent korrekt blokeringsside (intern eller ekstern via Google Admin policy)
async function getBlockRedirectUrl(reason = '', domain = '', debugInfo = null) {
  let base = chrome.runtime.getURL('blocked.html');
  let debug = false;
  try {
    const config = await getConfig();
    base = getRedirectBase(config);
    // Fejlsøgningsoplysninger gives kun til LetSpærs egen blokeringsside, så de aldrig
    // forlader enheden. En ekstern blokeringsside får kun årsag og værtsnavn.
    debug = config.debugLogging === 'enabled' && base === chrome.runtime.getURL('blocked.html');
  } catch (e) {}

  const params = {};
  if (reason) params.reason = reason;
  if (domain) params.domain = domain;

  // Ved fejlsøgning viser den interne blokeringsside point, signaler og sti.
  // Ellers får blokeringssiden kun årsag og domæne.
  if (debug && debugInfo) {
    if (typeof debugInfo.score === 'number') params.score = String(debugInfo.score);
    if (Array.isArray(debugInfo.signals)) params.signals = JSON.stringify(debugInfo.signals.slice(0, 30));
    if (debugInfo.page) params.page = debugInfo.page;
  }
  return appendParams(base, params);
}

async function handleViolation(message, sender) {
  const tabUrl = sender.tab?.url || sender.url || '';
  const frameUrl = sender.url || tabUrl;
  const tabHost = hostnameOf(tabUrl);
  const frameHost = hostnameOf(frameUrl) || tabHost;

  // Ignorer hvis fanen eller selve rammen (iframen) er en undervisningstjeneste.
  // Det dækker både en godkendt tjeneste indlejret på en anden side og
  // indhold indlejret på en godkendt side (fx en lærers Google Site).
  const educationList = await getEducationList();
  if (letspaerIsEducationService(tabUrl, educationList) || letspaerIsEducationService(frameUrl, educationList)) {
    LetSpaerLog.log(`[LetSpær:BG] Ignorerer overtrædelse på undervisningstjeneste: ${frameHost} (årsag: ${message.reason})`);
    return { action: 'ignore' };
  }

  // Sikkerhedsnet: blokér kun, når den pågældende detektor står til 'block'.
  // (En side kan være åbnet, før tilstanden blev ændret i Admin-konsollen.)
  const config = await getConfig();
  const isProxy = message.reason === 'proxy';
  const isChat = message.reason === 'chat';
  const modeKey = isProxy ? 'proxyDetectionMode' : isChat ? 'chatDetectionMode' : 'gameDetectionMode';
  const mode = config[modeKey];
  if (mode === 'log' || mode === 'off') {
    LetSpaerLog.log(`[LetSpær:BG] Blokerer ikke ${frameHost} – ${modeKey} er '${mode}'.`);
    return { action: 'ignore' };
  }

  const isSubFrame = typeof sender.frameId === 'number' && sender.frameId > 0;

  // En proxy og en chatroulette lukker altid hele fanen (chatrouletten analyseres kun i øverste ramme)
  if (isProxy || isChat) {
    if (sender.tab && sender.tab.id) {
      LetSpaerLog.warn(`[LetSpær:BG] Blokerer hele fanen ${tabHost} (${message.reason}).`);
      const redirectUrl = await getBlockRedirectUrl(message.reason, tabHost, message);
      chrome.tabs.update(sender.tab.id, { url: redirectUrl });
    }
    return { action: 'tabBlocked' };
  }

  // Hvis spillet ligger i en iframe på en almindelig hjemmeside (ikke Google Sites/GitHub osv.),
  // beder vi content_analyzer.js om kun at blokere selve iframen i stedet for at lukke hele fanen
  if (isSubFrame && !isGameHostingPlatform(tabUrl)) {
    LetSpaerLog.log(`[LetSpær:BG] Isoleret iframe overtrædelse opdaget på ${tabHost} (Frame ID: ${sender.frameId}). Sender blockFrameOnly.`);
    const redirectUrl = await getBlockRedirectUrl('iframe_game', frameHost, message);

    // Ved fejlsøgning får fanens øverste ramme besked, så LetSpær-popuppen kan vise,
    // hvad der blev blokeret i iframen (den blokerede iframe kan ikke selv svare).
    // Indstillingen læses fra config og ikke fra en global variabel, da service workeren
    // kan være genstartet lige før, og den globale værdi så ikke er indlæst endnu.
    if (config.debugLogging === 'enabled' && sender.tab && sender.tab.id) {
      chrome.tabs.sendMessage(sender.tab.id, {
        action: 'letspaerFrameBlocked',
        page: message.page || frameHost,
        score: message.score,
        signals: message.signals
      }, { frameId: 0 }).catch(() => {});
    }
    return { action: 'blockFrameOnly', redirectUrl };
  }

  // Ellers blokerer vi hele fanen
  if (sender.tab && sender.tab.id) {
    LetSpaerLog.warn(`[LetSpær:BG] Blokerer hele fanen ${tabHost} (årsag: ${message.reason})`);
    const reasonCode = message.reason === 'game' ? 'heuristic_game' : message.reason;
    const redirectUrl = await getBlockRedirectUrl(reasonCode, tabHost, message);
    chrome.tabs.update(sender.tab.id, { url: redirectUrl });
  }
  return { action: 'tabBlocked' };
}

// =================================================
// LYTTER: Modtag spil-alarmer fra content_analyzer.js
// =================================================
// En side gennem Google Oversæt, hvis oprindelige adresse står på blokeringslisten
async function handleTranslatedBlocked(message, sender) {
  const isSubFrame = typeof sender.frameId === 'number' && sender.frameId > 0;
  const redirectUrl = appendParams(await getBlockRedirectUrl('csv', message.page || ''), { via: 'translate' });
  LetSpaerLog.warn(`[LetSpær:BG] Blokerer ${message.page} via Google Oversæt.`);
  if (isSubFrame) return { action: 'blockFrameOnly', redirectUrl };
  if (sender.tab && sender.tab.id) chrome.tabs.update(sender.tab.id, { url: redirectUrl });
  return { action: 'tabBlocked' };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'translatedBlocked') {
    handleTranslatedBlocked(message, sender)
      .then(sendResponse)
      .catch((err) => {
        LetSpaerLog.error('[LetSpær:BG] Fejl ved blokering via Google Oversæt:', err);
        sendResponse({ action: 'ignore' });
      });
    return true;
  }
  if (message.action !== 'violationDetected') return false;
  handleViolation(message, sender)
    .then(sendResponse)
    .catch((err) => {
      LetSpaerLog.error('[LetSpær:BG] Fejl ved håndtering af overtrædelse:', err);
      sendResponse({ action: 'ignore' });
    });
  return true; // Hold beskedkanalen åben til asynkront svar
});
