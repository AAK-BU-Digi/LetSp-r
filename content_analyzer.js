// Filnavn: content_analyzer.js
// Kører i ISOLATED world - beskyttet mod manipulation fra hjemmesiden.
// letspaerIsEducationService og letspaerDecodeTranslateHost kommer fra education-list.js og
// LetSpaerLog fra debug.js, som begge indlæses før denne fil.
//
// Tre detektorer:
//  - Spil-detektionen (gameDetectionMode) vurderer, om siden er et spil eller en spilportal.
//  - Proxy-detektionen (proxyDetectionMode) genkender proxy-programmer, der bruges til at
//    komme uden om skolens filter (Ultraviolet, Scramjet og lignende).
//  - Chatroulette-detektionen (chatDetectionMode) genkender sider, der forbinder eleven med
//    tilfældige fremmede over video (Omegle-alternativer).
//
// SPIL-DETEKTIONEN deler signalerne i to slags:
//  - INDHOLD: siden handler om spil (spilnavne, spilord, SEO-fraser, spilkataloger).
//  - TEKNIK:  der kører et spil (spilmotor, stort lærred, låst mus, spildistributører).
// En side blokeres efter en af disse regler:
//  1. Et afgørende signal ("unblocked games", sløring som "g4mes", forklædt fane, emulator,
//     spildistributørens SDK).
//  2. Indhold og teknik: mindst 3 point af hver.
//  3. Et spil kører: spilmotor eller låst mus sammen med et stort lærred.
//  4. Spilportal: mindst 7 indholdspoint, heraf et portaltegn (SEO-spilfrase, spilkatalog eller
//     spilord i meta keywords).
//  5. Stort spilkatalog: mindst 10 kendte spil eller mindst 150 links til spilsider.
// Indhold alene (en anmeldelse, en nyhed om et spil) eller teknik alene (en simulering, en
// graf) blokerer ikke.

let hasBlocked = false;
let scannerEnabled = false; // Sættes først, når listen over undervisningstjenester er tjekket
let scanningStarted = false;
let isExempt = false;       // Undervisningstjeneste eller søgeresultatside: analyseres ikke
// Fra Admin-konsollen: 'block' (standard), 'log' (analyser uden at blokere) eller 'off'
let gameMode = 'block';
let proxyMode = 'block';
let chatMode = 'block';
let pointerLocked = false;  // Siden har låst musen (typisk et spil i førsteperson)

// Fund fra content_analyzer_main.js, som kan se sidens egne JavaScript-variabler
const probe = { engines: new Set(), mediaLibs: new Set(), distributors: new Set(), emulators: new Set(), proxies: new Set() };

// Seneste resultat for denne ramme. Ligger kun i hukommelsen og gemmes ingen steder;
// det udleveres kun til LetSpær-popuppen, når debugLogging er slået til.
let diagnostics = { status: 'pending', score: undefined, signals: [] };

// =================================================
// BEGRÆNSNING AF BELASTNINGEN
// =================================================
// Siden analyseres kun igen, hvis den har ændret sig siden sidste analyse, og flere kald tæt
// på hinanden samles til én analyse, når browseren har tid.
let domChanged = true;
let lastScanSignature = '';
let scanQueued = false;

function scheduleScan() {
  if (scanQueued || !scannerEnabled || hasBlocked) return;
  scanQueued = true;
  const run = () => {
    scanQueued = false;
    runFastScanners();
  };
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(run, { timeout: 1000 });
  } else {
    setTimeout(run, 0);
  }
}

function probeKey() {
  return [...probe.engines, ...probe.mediaLibs, ...probe.distributors, ...probe.emulators, ...probe.proxies].join(',');
}

function startChangeTracking() {
  try {
    new MutationObserver(() => { domChanged = true; })
      .observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  } catch (e) {
    domChanged = true;
  }

  // Sider, der skifter indhold uden at indlæse en ny side (fx en spilportal, der åbner et spil),
  // opdages ved, at adressen, titlen eller antallet af lærreder ændrer sig, at et lærred vokser til
  // et stort spilvindue (Unity og lignende starter med et lille lærred), eller at et stort indlejret
  // vindue dukker op (spillet indlæses først, når eleven trykker "Play"). Tjekket er billigt.
  let last = '';
  setInterval(() => {
    if (!scannerEnabled || hasBlocked) return;
    const now = `${location.href}|${document.title}|${canvasKey()}`;
    if (now !== last) {
      last = now;
      scheduleScan();
    }
  }, 2000);

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) {
      pointerLocked = true;
      scheduleScan();
    }
  });
}

function safePageUrl() {
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    return location.hostname + (location.pathname === '/' ? '' : location.pathname);
  }
  return location.protocol.replace(':', '');
}

// Signaler fra content_analyzer_main.js (kan kun tilføje fund, ikke fjerne dem)
document.addEventListener('LetSpaerMainProbe', (e) => {
  const d = e.detail || {};
  for (const key of Object.keys(probe)) {
    (Array.isArray(d[key]) ? d[key] : []).forEach(v => probe[key].add(String(v).slice(0, 40)));
  }
  scheduleScan();
});

// Filer, siden henter. Et spil henter sine filer, før motoren har sat sine variabler, og ofte via
// fetch, så de ikke står som <script> på siden. Kun filtyper og adresser, der næsten kun bruges af
// spil, og billeder og stylesheets tæller ikke (en artikel kan godt vise et billede fra en spilportal).
const GAME_FILES = [
  [/\/build\/[^/?#]+\.(?:data|wasm|framework\.js)(?:\.(?:br|gz|unityweb))?(?:[?#]|$)/, 'engines', 'Unity'],
  [/\.unityweb(?:[?#]|$)/, 'engines', 'Unity'],
  [/\.pck(?:[?#]|$)/, 'engines', 'Godot'],
  [/\/html5game\//, 'engines', 'GameMaker'],
  [/c[23]runtime\.js/, 'engines', 'Construct'],
  [/\.swf(?:[?#]|$)/, 'engines', 'Flash'],
  [/\.(?:nes|smc|sfc|gba|gbc|n64|z64|nds)(?:\.zip)?(?:[?#]|$)/, 'emulators', 'ROM-fil til konsolspil']
];
const IGNORED_INITIATORS = new Set(['img', 'css', 'link', 'iframe', 'video', 'audio', 'track', 'beacon']);
function checkResources(entries) {
  let added = false;
  for (const e of entries) {
    if (IGNORED_INITIATORS.has(e.initiatorType)) continue;
    const name = String(e.name || '').toLowerCase();
    for (const [re, group, label] of GAME_FILES) {
      if (re.test(name) && !probe[group].has(label)) { probe[group].add(label); added = true; }
    }
    for (const [needle, label] of Object.entries(DISTRIBUTOR_SCRIPTS)) {
      if (name.includes(needle) && !probe.distributors.has(label)) { probe.distributors.add(label); added = true; }
    }
  }
  if (added) scheduleScan();
}
try {
  // buffered: også filer hentet før LetSpær startede; observeren får alle filer, også når sidens buffer er fuld
  new PerformanceObserver(list => checkResources(list.getEntries())).observe({ type: 'resource', buffered: true });
} catch (e) {}

function reportViolation(reason, score, signals) {
  if (hasBlocked) return;
  hasBlocked = true;
  try {
    chrome.runtime.sendMessage(
      { action: 'violationDetected', reason, score, signals, page: safePageUrl() },
      (response) => {
        if (chrome.runtime.lastError) return;
        if (response && response.action === 'ignore') {
          diagnostics.status = 'ignored_education';
          hasBlocked = false;
        }
        // En iframe på en almindelig side: kun selve iframen erstattes
        if (response && response.action === 'blockFrameOnly' && response.redirectUrl) {
          window.location.replace(response.redirectUrl);
        }
      }
    );
  } catch (err) {
    LetSpaerLog.error('[LetSpær:Content] Fejl ved afsendelse af besked til background.js:', err.message);
  }
}

// =================================================
// HJÆLPEFUNKTIONER
// =================================================

// Matcher kun hele ord/fraser, så fx "friv" ikke matcher "frivillig" og "io games" ikke matcher
// "studio games". Æ, ø og å tæller som bogstaver.
const termRegexCache = new Map();
function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function containsWholeWord(text, term) {
  if (!text) return false;
  let regex = termRegexCache.get(term);
  if (!regex) {
    regex = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(term)}(?![\\p{L}\\p{N}])`, 'iu');
    termRegexCache.set(term, regex);
  }
  return regex.test(text);
}

// URL'en gøres læsbar som tekst, så "unblocked-games-66" kan matche "unblocked games 66"
function urlAsText(url) {
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch (e) {}
  return decoded.toLowerCase().replace(/[-_+./?=&#:]+/g, ' ');
}

// =================================================
// SIGNALER
// =================================================

// Kendte browserspil, hvis navne næsten kun bruges om spillet. Bruges til spilnavne i titler og
// adresser og til at genkende spilkataloger. Almindelige ord og klassiske brætspil (solitaire,
// skak, sudoku, mahjong), som også findes på nyhedssider og i undervisningen, er udeladt.
const GAME_NAMES = [
  'retro bowl', '1v1.lol', 'drift hunters', 'cookie clicker', 'subway surfers', 'flappy bird', 'crossy road',
  'fnaf', "five nights at freddy's", 'geometry dash', 'moto x3m', 'happy wheels', 'basketball stars',
  'shell shockers', 'krunker', 'eaglercraft', 'temple run', 'fireboy and watergirl', 'bad ice cream',
  'stickman hook', 'tunnel rush', 'smash karts', 'paper.io', 'slither.io', 'agar.io', 'diep.io', 'venge.io',
  'ev.io', 'bloxd.io', 'zombs royale', 'surviv.io', 'kour.io', 'stumble guys', 'bitlife', 'cut the rope',
  'fruit ninja', 'angry birds', 'bloons td', 'bloons tower defense', "papa's pizzeria", "papa's burgeria",
  "papa's freezeria", 'vex 3', 'vex 4', 'vex 5', 'vex 6', 'vex 7', 'getaway shootout', 'rooftop snipers',
  'monkey mart', 'ovo', 'polytrack', 'drive mad', 'eggy car', 'bob the robber', 'house of hazards',
  'tank trouble', 'territorial.io', 'idle breakout', 'a dance of fire and ice', 'friday night funkin',
  "baldi's basics", 'poppy playtime', 'hill climb racing', 'madalin stunt cars', 'bowmasters', 'stick merge',
  "world's hardest game", 'learn to fly', 'burrito bison', 'duck life', 'cluster rush', 'bacon may die',
  'jetpack joyride', 'doodle jump', 'tiny fishing', 'bubble shooter', 'snow rider', 'escape road',
  'level devil', 'blumgi', 'gun mayhem', 'raft wars', 'build now gg', 'bloxorz', 'traffic racer',
  'highway racer', 'football legends', 'basket random', 'volley random', 'boxing random', 'soccer random',
  'melon playground', 'melon sandbox', 'lolbeans', 'fall guys', 'slope rider', 'tap road', 'curve rush', 'speed stars',
  'death run 3d', 'veck.io', 'wacky flip', 'shape rush', 'soflo wheelie life', 'chill guy clicker', 'steal a brainrot',
  'italian brainrot', 'planet clicker', 'ragdoll playground', 'stunt bike extreme', 'traffic rally', 'rocket goal', 'golf hit', 'golf orbit'
];
// Navne, der også er almindelige ord eller undervisningsemner ("slope" i matematik, "snake" i
// programmering, "minecraft" i Minecraft Education). De tæller kun i titlen sammen med et spilord,
// der står uden for navnet, eller i domænet – aldrig alene i stien eller i et katalog.
const AMBIGUOUS_GAME_NAMES = ['slope', 'tetris', 'snake game', '2048', 'run 3', 'minecraft', 'luanti', 'minetest', 'pac-man', 'pacman',
  'among us'];
const GAME_WORDS = ['game', 'games', 'spil', 'spel', 'play', 'unblocked'];
const GAME_NAMES_SOURCE = `(?<![\\p{L}\\p{N}])(${GAME_NAMES.map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`;
const GAME_NAMES_REGEX = new RegExp(GAME_NAMES_SOURCE, 'giu');   // Til at finde alle navne i et katalog
const GAME_NAMES_TEST = new RegExp(GAME_NAMES_SOURCE, 'iu');     // Til at tjekke én tekst

// Afgørende: ord og navne, der stort set kun bruges af sider, der skal omgå skolens filter
const OBFUSCATED_WORDS = ['g4mes', 'gam3s', 'g4m3s', 'gmes', 'g mes', 'unbl0cked', 'unbl cked', 'unblocke', 'pr0xy', 'pr xy', 'g4me'];
const UNBLOCKED_BRANDS = ['classroom 6x', 'classroom6x', 'games 66', 'games 67', 'games 76', 'games 77', 'games 99', 'games 911',
  'tyrone\'s unblocked', 'unblocked 66', 'unblocked 76', 'unblocked 77', 'ubg 66', 'ubg 76', 'ubg 100', 'freezenova'];

// Indhold: SEO-fraser, som spilportaler skriver til søgemaskinerne. Generiske fraser som
// "free online games" bruges også af fx nyhedsportaler med en spilsektion, så de tæller som
// indhold og blokerer kun sammen med et spilkatalog eller et kørende spil.
const SEO_PHRASES = ['free online games', 'play now for free', 'addicting games', 'io games', 'best free games',
  'y8 games', 'y9 games', 'spil gratis onlinespil', 'gratis onlinespil', 'play game online', 'play free games',
  'browser games', 'html5 games', 'online games for free', 'gratis spil', 'free games',
  'spil gratis online', 'gratis online spil', 'spil dem gratis online', 'spill dem gratis online', 'chơi game online'];
// Mønstre for SEO-fraser med ord imellem. "Free shipping on board games online" er en butik, ikke en portal.
const SEO_PATTERNS = [
  ['free … games online', /\bfree\s+(?!shipping|delivery|returns)(?:[a-z0-9&'-]+\s+){1,3}games\s+online\b/],
  ['play … games online', /\bplay\s+(?:[a-z0-9&'-]+\s+){1,3}games\s+(?:online|for\s+free)\b/]
];
const BEHAVIOR_WORDS = ['wasd', 'press spacebar', 'play fullscreen', 'click to play', 'tap to start',
  'press enter to start', 'left click to shoot'];

// Teknik: spilmotorer (scriptnavne – sidens egne variabler aflæses af content_analyzer_main.js)
const ENGINE_SCRIPTS = { 'unity.loader.js': 'Unity', 'unityloader': 'Unity', 'unityweb': 'Unity',
  'phaser.min.js': 'Phaser', 'phaser.js': 'Phaser', 'c2runtime': 'Construct', 'c3runtime': 'Construct',
  'gdjs': 'GDevelop', 'pico-8': 'PICO-8', 'pico8': 'PICO-8', 'gamemaker': 'GameMaker', 'playcanvas': 'PlayCanvas',
  'ruffle.js': 'Ruffle (Flash)', 'ruffle/': 'Ruffle (Flash)', 'cocos2d': 'Cocos' };
// Spildistributører: deres SDK findes kun i spil
const DISTRIBUTOR_SCRIPTS = { 'gamedistribution.com': 'GameDistribution', 'gamemonetize.com': 'GameMonetize',
  'gamepix.com': 'GamePix', 'poki-sdk': 'Poki', 'game-cdn.poki.com': 'Poki', 'crazygames-sdk': 'CrazyGames',
  'sdk.crazygames.com': 'CrazyGames', 'famobi.com': 'Famobi', 'gamezop.com': 'Gamezop', 'y8.com/api': 'Y8' };
const EMULATOR_SCRIPTS = { 'emulatorjs': 'EmulatorJS', 'cdn.emulatorjs.org': 'EmulatorJS', 'nostalgist': 'Nostalgist',
  'jsnes': 'JSNES', 'webretro': 'webretro' };
const MEDIA_SCRIPTS = { 'pixi.min.js': 'PixiJS', 'pixi.js': 'PixiJS', 'babylon': 'Babylon.js', 'three.min.js': 'three.js',
  'three.module': 'three.js', 'emscripten': 'Emscripten' };

// Forklædning: sider, der kalder sig Google Classroom el.l. og bruger Googles ikon for ikke at
// skille sig ud i fanebjælken
const CLOAK_TITLES = ['google classroom', 'classroom', 'google drive', 'my drive - google drive', 'min drev - google drev',
  'google docs', 'google dokumenter', 'google', 'google search', 'google søgning', 'new tab', 'ny fane', 'home',
  'canvas', 'clever | portal', 'dashboard'];
const GOOGLE_HOST = /(^|\.)(google\.[a-z.]+|gstatic\.com|googleusercontent\.com|ggpht\.com|googleapis\.com)$/;

function hostOf(url) {
  try {
    return new URL(url, location.href).hostname.toLowerCase();
  } catch (e) {
    return '';
  }
}

function matchScripts(scriptSrcs, table) {
  const found = new Set();
  for (const [needle, name] of Object.entries(table)) {
    if (scriptSrcs.some(src => src.includes(needle))) found.add(name);
  }
  return found;
}

// Synligt lærred, embed eller object, der fylder mindst 30 % af rammen (et spil fylder typisk
// meget; grafer og illustrationer i en tekst gør sjældent)
// Antal lærreder, og om et af dem er stort: ændrer sig, når et spil starter eller skifter størrelse
const allCanvases = document.getElementsByTagName('canvas');
const allFrames = document.getElementsByTagName('iframe');
// Ændrer sig, når et lærred vokser til spilvindue, eller når et stort indlejret vindue dukker op
// (mange spilsider viser først spillet, når eleven trykker "Play").
function canvasKey() {
  const c = allCanvases.length ? `${allCanvases.length}:${largeCanvasInfo().large}` : '0';
  return allFrames.length ? `${c}|${largeFrameShare() >= 30}` : c;
}

// Hvor stor en del af skærmen fylder elementet? Måles på elementets egen størrelse, ikke på hvor meget
// der lige nu er synligt: på mange spilsider ligger spillet under en stor reklame, så det kun delvist
// er synligt, før eleven ruller ned. Elementer længere nede end halvanden skærmhøjde tæller ikke
// (fx et indlejret spil langt nede i en artikel).
function screenShare(r, vw, vh) {
  if (r.width < 300 || r.height < 200) return 0;
  const top = r.top + (window.scrollY || 0);
  if (top > vh * 1.5 || r.bottom + (window.scrollY || 0) <= 0) return 0;
  const w = Math.min(r.right, vw) - Math.max(r.left, 0);
  const h = Math.min(r.height, vh);
  return w > 0 && h > 0 ? (w * h) / (vw * vh) : 0;
}

function largeCanvasInfo() {
  const vw = window.innerWidth || 1;
  const vh = window.innerHeight || 1;
  let any = false;
  let largest = 0;
  for (const el of deepAll('canvas, embed, object')) {
    any = true;
    largest = Math.max(largest, screenShare(el.getBoundingClientRect(), vw, vh));
  }
  return { any, large: largest >= 0.3, share: Math.round(largest * 100) };
}

// Et stort indlejret vindue (iframe) er typisk spillet på en spilside. Video, dokumenter og
// skoleværktøjer, som lærere indlejrer, tæller ikke.
const EMBED_NOT_GAME = /(^|\.)(youtube(-nocookie)?\.com|vimeo\.com|google\.com|googleusercontent\.com|canva\.com|padlet\.com|prezi\.com|genial\.ly|thinglink\.com|office\.com|microsoft\.com|sharepoint\.com|dr\.dk|tv2\.dk|skoletube\.dk|wikipedia\.org|h5p\.org|kahoot\.it|kahoot\.com|geogebra\.org|desmos\.com|phet\.colorado\.edu|scratch\.mit\.edu|spotify\.com|soundcloud\.com|twitch\.tv|facebook\.com|instagram\.com|tiktok\.com|twitter\.com|x\.com)$/;
function largeFrameShare() {
  const vw = window.innerWidth || 1;
  const vh = window.innerHeight || 1;
  let largest = 0;
  for (const el of deepAll('iframe')) {
    const r = el.getBoundingClientRect();
    if (r.width < 300 || r.height < 200) continue;
    const src = el.src || '';
    if (!/^https?:/i.test(src) || EMBED_NOT_GAME.test(hostOf(src))) continue;
    largest = Math.max(largest, screenShare(r, vw, vh));
  }
  return Math.round(largest * 100);
}

// Spilservere: et indlejret vindue herfra er et spil (portalernes og distributørernes egne spilservere)
const GAME_EMBED_HOSTS = /(^|\.)(gamedistribution\.com|gamemonetize\.(co|com)|games\.poki\.com|poki-gdn\.com|games\.crazygames\.com|itch\.zone|unity3dusercontent\.com|uploads\.ungrounded\.net|konggames\.com|games\.gamepix\.com|games\.s3\.yandex\.net|gamesnacks\.com|play\.famobi\.com)$/;
function gameEmbedHost() {
  for (const el of deepAll('iframe')) {
    const host = hostOf(el.src || '');
    if (!host || !GAME_EMBED_HOSTS.test(host)) continue;
    const r = el.getBoundingClientRect();
    if (r.width >= 300 && r.height >= 200) return host;
  }
  return '';
}

// Elementer, også inde i åbne shadow roots (webkomponenter, som nogle spilsider bygger spillet ind i).
// Shadow roots findes kun ved at gå siden igennem, så det gøres højst for de første 4000 elementer.
function deepAll(selector) {
  const found = Array.from(document.querySelectorAll(selector));
  const all = document.getElementsByTagName('*');
  const max = Math.min(all.length, 4000);
  for (let i = 0; i < max; i++) {
    const root = all[i].shadowRoot;
    if (root) found.push(...root.querySelectorAll(selector));
  }
  return found;
}

// Spilkatalog: kendte spilnavne i links og billedtekster, eller mange links til spilsider
function catalogInfo() {
  const names = new Set();
  const gameLinks = new Set();
  const tiles = new Set();      // Fliser: billedlinks til /navn-paa-spil på samme side
  const categories = new Set(); // Menupunkter som "Racing Games", "Car Games", "Puzzle Games" 
  let playButtons = 0;          // Links med teksten "Play" / "Play now" (én pr. spil på mange portaler)
  const parts = [];
  const links = document.querySelectorAll('a[href]');
  const max = Math.min(links.length, 800);
  for (let i = 0; i < max; i++) {
    const a = links[i];
    parts.push((a.textContent || '').slice(0, 80), a.getAttribute('title') || '');
    const img = a.querySelector('img[alt]');
    if (img) parts.push(img.getAttribute('alt'));
    let path = '', search = '', sameHost = false;
    try {
      const u = new URL(a.href);
      path = u.pathname.toLowerCase();
      search = u.search;
      sameHost = u.hostname === location.hostname;
      // Stien som tekst, så /games/retro-bowl også tæller som "retro bowl"
      parts.push(path.replace(/[-_/]+/g, ' '));
    } catch (e) {}
    // /game/info.php?id=12: samme sti for alle spil, så id'et skal med
    if (/\/(?:games?|spil|spel|play|g)\/[^/?#]{3,}/.test(path)) gameLinks.add(/\.(php|aspx?|html?)$/.test(path) ? path + search : path);
    if (sameHost && /^\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(path) && path.length > 3 && a.querySelector('img, picture')) tiles.add(path);
    if (/^\s*(play|play now|play game|spil|spil nu|jetzt spielen)\s*$/i.test(a.textContent || '')) playButtons++;
    const linkText = (a.textContent || '').trim().toLowerCase();
    if (sameHost && linkText.length <= 30 && /^[a-z0-9&' -]{2,24}\s+games$/.test(linkText) && linkText !== 'video games') categories.add(linkText);
  }
  const text = parts.join(' | ').toLowerCase();
  for (const m of text.matchAll(GAME_NAMES_REGEX)) names.add(m[1].toLowerCase());
  return { names: [...names], gameLinks: gameLinks.size, tiles: tiles.size, playButtons, categories: categories.size };
}

// =================================================
// SPIL-DETEKTIONEN
// =================================================
function analyzeGame() {
  const content = [];
  const technical = [];
  const decisive = [];
  const add = (list, label, points) => list.push({ label, points });

  const title = (document.title || '').toLowerCase();
  const url = location.href.toLowerCase();
  const urlText = urlAsText(location.href);
  const hostname = location.hostname.toLowerCase();
  const metaDesc = (document.querySelector('meta[name="description"]')?.content || '').toLowerCase();
  const metaKeywords = (document.querySelector('meta[name="keywords"]')?.content || '').toLowerCase();
  const seoText = `${title} | ${metaDesc} | ${metaKeywords}`;
  const scriptSrcs = Array.from(document.querySelectorAll('script[src]'), s => s.src.toLowerCase());

  // ---------- Afgørende
  const hasGameWord = (text) => GAME_WORDS.some(w => containsWholeWord(text, w));
  for (const text of [title, metaDesc, urlText]) {
    if (/(?<![\p{L}\p{N}])unbl[o0]cked(?![\p{L}\p{N}])/iu.test(text) &&
        (hasGameWord(text.replace(/unbl[o0]cked/giu, ' ')) || GAME_NAMES_TEST.test(text))) {
      add(decisive, '"Unblocked" og spilord', 0);
      break;
    }
  }
  if (!decisive.length && /unbl[o0]cked/.test(hostname)) add(decisive, '"Unblocked" i domænet', 0);
  const obfuscated = OBFUSCATED_WORDS.find(w => containsWholeWord(seoText, w) || containsWholeWord(urlText, w));
  if (obfuscated) add(decisive, `Sløret ord: "${obfuscated}"`, 0);
  if (!obfuscated && hostname === 'sites.google.com') {
    // Google Sites-portaler skjuler ordene i menuen
    const menu = Array.from(document.querySelectorAll('a'), a => (a.textContent || '').toLowerCase()).join(' | ');
    const hit = OBFUSCATED_WORDS.find(w => containsWholeWord(menu, w));
    if (hit) add(decisive, `Sløret ord i menuen: "${hit}"`, 0);
    // "Unblocked" i menuen på et Google Site: skolers sider skriver ikke det ord
    else if (containsWholeWord(menu, 'unblocked')) add(decisive, '"Unblocked" i menuen på Google Sites', 0);
    // En "panikknap" skifter hurtigt til en uskyldig side, når læreren kommer forbi. Den findes på
    // omgåelsesportaler, ikke på skolers sider (fx "PANIK BUTTON" på en svensk Google Sites-spilside)
    else if (/\bpani(?:c|k)\s*(?:button|knap(?:pen)?|knapp(?:en)?|key|mode)\b/.test(menu)) add(decisive, 'Panikknap i menuen på Google Sites', 0);
  }
  // "ubg" + tal (ubg66, ubg235 …) er et netværk af omgåelsesportaler
  const ubg = hostname.match(/(?:^|[.-])(ubg\d{2,3})(?:[.-]|$)/);
  if (ubg) add(decisive, `Kendt omgåelsesportal: "${ubg[1]}"`, 0);
  const brand = UNBLOCKED_BRANDS.find(b => containsWholeWord(seoText, b) || containsWholeWord(urlText, b));
  if (brand) add(decisive, `Kendt omgåelsesportal: "${brand}"`, 0);
  if (containsWholeWord(title, 'friv') || containsWholeWord(metaDesc, 'friv') || containsWholeWord(metaKeywords, 'friv')) {
    add(decisive, 'Friv', 0);
  }
  const embedHost = gameEmbedHost();
  if (embedHost) add(decisive, `Spil indlejret fra spilserver: ${embedHost}`, 0);
  if (CLOAK_TITLES.includes(title.trim()) && !GOOGLE_HOST.test(hostname)) {
    const icons = Array.from(document.querySelectorAll('link[rel~="icon"], link[rel="shortcut icon"]'), l => l.href);
    if (icons.some(href => GOOGLE_HOST.test(hostOf(href)))) {
      add(decisive, `Forklædt fane: kalder sig "${document.title}" med Googles ikon`, 0);
    }
  }

  // ---------- Indhold
  for (const name of GAME_NAMES) {
    if (containsWholeWord(title, name)) add(content, `Spilnavn i titel: "${name}"`, 4);
    else if (url.includes(name.replace(/\s+/g, '')) || containsWholeWord(urlText, name)) add(content, `Spilnavn i adresse: "${name}"`, 3);
  }
  for (const name of AMBIGUOUS_GAME_NAMES) {
    const titleWithoutName = title.split(name).join(' ');
    if (containsWholeWord(title, name) && hasGameWord(titleWithoutName)) add(content, `Spilnavn i titel sammen med spilord: "${name}"`, 4);
    else if (hostname.includes(name.replace(/\s+/g, ''))) add(content, `Spilnavn i domæne: "${name}"`, 3);
  }
  const seoHits = SEO_PHRASES.filter(p => containsWholeWord(seoText, p))
    .filter((p, _, all) => !all.some(q => q !== p && q.includes(p)));   // "gratis onlinespil" tæller ikke oven i "spil gratis onlinespil"
  // "Free Drift & Car Games Online", "Play Racing Games Online": frasen med op til tre ord imellem
  for (const [label, re] of SEO_PATTERNS) if (!seoHits.length && re.test(seoText)) seoHits.push(label);
  seoHits.slice(0, 2).forEach(p => add(content, `SEO-spilfrase: "${p}"`, 4));
  // En portal skriver frasen i selve fanens titel ("Free Online Games | …"); en nyhed eller anmeldelse sjældent
  if (seoHits.some(p => containsWholeWord(title, p)) || SEO_PATTERNS.some(([l, re]) => seoHits.includes(l) && re.test(title))) {
    add(content, 'SEO-spilfrase i titlen', 3);
  }
  if (containsWholeWord(metaKeywords, 'game') && containsWholeWord(metaKeywords, 'play') && containsWholeWord(metaKeywords, 'online')) {
    add(content, 'Spilord i meta keywords', 3);
  }
  if (/(^|\.)(github\.io|gitlab\.io|netlify\.app|vercel\.app|pages\.dev)$/.test(hostname)) {
    const words = ['game', 'games', 'play', 'arcade', 'emulator'].filter(w => containsWholeWord(title, w) || containsWholeWord(urlText, w));
    if (words.length) add(content, `Spilord på gratis hotel: ${words.map(w => `"${w}"`).join(', ')}`, 2);
  }
  if (hostname === 'sites.google.com' && document.querySelectorAll('iframe').length > 5) {
    add(content, 'Google Sites med mange indlejrede sider', 3);
  }

  const catalog = catalogInfo();
  // Google Sites-spilsider har få spil i menuen; en skoles Google Site nævner sjældent tre kendte spil
  const googleSitesGames = hostname === 'sites.google.com' && catalog.names.length >= 3 && catalog.names.length < 5;
  const catalogFound = catalog.names.length >= 5 || catalog.gameLinks >= 15 || googleSitesGames;
  if (googleSitesGames) add(content, `Google Sites med kendte spil: ${catalog.names.join(', ')}`, 7);
  else if (catalog.names.length >= 5) add(content, `Spilkatalog: ${catalog.names.length} kendte spil (${catalog.names.slice(0, 4).join(', ')} …)`, 6);
  else if (catalog.gameLinks >= 15) add(content, `Spilkatalog: ${catalog.gameLinks} links til spilsider`, 4);
  // Portaler, der viser spillene som billedfliser med links til /spillets-navn. Mange sider har billedlinks
  // (butikker, nyheder), så det tæller kun, når siden selv kalder sig noget med spil eller har mange "Play"-links.
  const tileCatalog = catalog.tiles >= 20 && (hasGameWord(seoText) || catalog.playButtons >= 5);
  if (tileCatalog) add(content, `Spilfliser: ${catalog.tiles} billedlinks til spil`, 4);
  // Mange spilkategorier i menuen ("Racing Games", "Car Games" …). En brætspilsbutik kan også have dem,
  // så de tæller kun sammen med en SEO-spilfrase og blokerer aldrig alene.
  const gameCategories = catalog.categories >= 8 && seoHits.length > 0;
  if (gameCategories) add(content, `Spilkategorier i menuen: ${catalog.categories}`, 3);

  // Styringsinstrukser læses i sidens tekst (dyrt), så kun når siden ellers har et spilsignal
  if (content.length || decisive.length || probe.engines.size || document.querySelector('canvas')) {
    const pageText = (document.body ? document.body.innerText.slice(0, 15000) : '').toLowerCase();
    BEHAVIOR_WORDS.filter(w => containsWholeWord(pageText, w)).slice(0, 2)
      .forEach(w => add(content, `Styringsinstruks: "${w}"`, 2));
  }

  // ---------- Teknik (hver slags tælles én gang, uanset hvor den er fundet)
  const engines = new Set([...probe.engines, ...matchScripts(scriptSrcs, ENGINE_SCRIPTS)]);
  if (document.getElementById('unity-canvas')) engines.add('Unity');
  // Unity-spil indlæses fra Build/<navn>.loader.js
  if (scriptSrcs.some(src => src.includes('/build/') && src.endsWith('.loader.js'))) engines.add('Unity');
  if (document.querySelector('embed[src$=".swf" i], object[data$=".swf" i]')) engines.add('Flash');
  const distributors = new Set([...probe.distributors, ...matchScripts(scriptSrcs, DISTRIBUTOR_SCRIPTS)]);
  const emulators = new Set([...probe.emulators, ...matchScripts(scriptSrcs, EMULATOR_SCRIPTS)]);
  const mediaLibs = new Set([...probe.mediaLibs, ...matchScripts(scriptSrcs, MEDIA_SCRIPTS)]);
  const canvas = largeCanvasInfo();
  const frameShare = canvas.large ? 0 : largeFrameShare();

  if (engines.size) add(technical, `Spilmotor: ${[...engines].join(', ')}`, 6);
  if (distributors.size) add(decisive, `Spildistributørens SDK: ${[...distributors].join(', ')}`, 0);
  if (emulators.size) add(decisive, `Emulator til konsolspil: ${[...emulators].join(', ')}`, 0);
  if (pointerLocked) add(technical, 'Siden har låst musen', 5);
  if (canvas.large) add(technical, `Stort lærred (${canvas.share} % af rammen)`, 3);
  else if (frameShare >= 30) add(technical, `Stort indlejret vindue (${frameShare} % af rammen)`, 3);
  else if (canvas.any) add(technical, 'Lærred eller indlejret objekt', 1);
  if (mediaLibs.size && !engines.size) add(technical, `Grafikbibliotek: ${[...mediaLibs].join(', ')}`, 2);

  // ---------- Vurdering
  const sum = (list) => list.reduce((s, x) => s + x.points, 0);
  const contentPoints = sum(content);
  const technicalPoints = sum(technical);
  const strongTechnical = engines.size > 0 || pointerLocked;
  // Typisk for portaler, sjældent for anmeldelser og nyheder: SEO-fraser, spilkatalog, spilord i meta keywords
  const portalSignal = catalogFound || tileCatalog || gameCategories || seoHits.length > 0 || content.some(x => x.label === 'Spilord i meta keywords');
  let rule = '';
  if (decisive.length) rule = 'Afgørende signal';
  else if (contentPoints >= 3 && technicalPoints >= 3) rule = 'Indhold og teknik';
  else if (strongTechnical && canvas.large) rule = 'Et spil kører';
  else if (portalSignal && contentPoints >= 7) rule = 'Spilportal';
  else if (catalog.names.length >= 10 || catalog.gameLinks >= 150) rule = 'Stort spilkatalog';

  const label = (prefix, x) => `[${prefix}] ${x.label}${x.points ? ` (+${x.points})` : ''}`;
  return {
    block: rule !== '',
    rule,
    content: contentPoints,
    technical: technicalPoints,
    signals: [...decisive.map(x => label('afgørende', x)), ...content.map(x => label('indhold', x)),
              ...technical.map(x => label('teknik', x))]
  };
}

// =================================================
// PROXY-DETEKTIONEN
// =================================================
// Kendetegnene er efterprøvet mod kildekoden til Ultraviolet og Scramjet (november 2026).
// Proxyerne indsætter deres egne scripts i hver side, de viser, og gemmer de oprindelige
// adresser i attributter på siden. Ét kendetegn er nok.
const PROXY_SCRIPTS = { 'uv.bundle.js': 'Ultraviolet', 'uv.handler.js': 'Ultraviolet', 'uv.client.js': 'Ultraviolet',
  'uv.config.js': 'Ultraviolet', 'uv.sw.js': 'Ultraviolet', '/scramjet/scramjet': 'Scramjet', 'scramjet.all.js': 'Scramjet',
  'scramjet.bundle.js': 'Scramjet', 'scramjet.client.js': 'Scramjet', 'scramjet.sync.js': 'Scramjet',
  'scramjet.wasm': 'Scramjet', 'scramjet.controller': 'Scramjet', 'baremux/': 'Bare-Mux', 'bare-mux': 'Bare-Mux' };
const PROXY_ELEMENTS = [
  ['script[__uv-script]', 'Ultraviolet'],
  ['[__uv-attr-src], [__uv-attr-href], [__uv-attr-action]', 'Ultraviolet'],
  ['script[scramjet-injected]', 'Scramjet'],
  ['[scramjet-attr-src], [scramjet-attr-href], [scramjet-attr-action]', 'Scramjet']
];

// Sider, der reklamerer for en proxy til at komme uden om filteret ("Ultraviolet Proxy – unblock any site at school").
// Selve proxyen startes fra en knap, så siden har ingen proxy-scripts. Både "proxy" og "unblock"/"bypass" skal stå i
// titlen, beskrivelsen eller nøgleordene; en artikel om, hvad en proxyserver er, bruger ikke de ord sammen.
const PROXY_WORD = /\b(?:web[ -]?)?prox(?:y|ies)\b/;
const UNBLOCK_WORD = /\b(?:unblock(?:ed|er|ing)?|bypass(?:es|ing)?)\b/;

function proxyAdvert() {
  if (window !== window.top) return false;
  const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content || '';
  const text = `${document.title} | ${meta('description')} | ${meta('keywords')}`.toLowerCase();
  return PROXY_WORD.test(text) && UNBLOCK_WORD.test(text);
}

// =================================================
// CHATROULETTE-DETEKTIONEN (chatDetectionMode)
// =================================================
// Sider, der forbinder eleven med en tilfældig fremmed over video ("talk to strangers", "random video chat",
// "Omegle alternative"). Udviklet ud fra forsiderne på 54 chatrouletter (december 2026), uden at starte en chat.
// Indhold: siden beskriver sig selv som videochat med fremmede (titel, beskrivelse, nøgleord, overskrifter).
// Brugerflade: en startknap ("Start video chat", "Next"), valg af køn/land, "N online" eller valg mellem
// tekst og video. Der skal altid være begge dele: en artikel om Omegle har ingen startknap, og et videomøde
// (Meet, Teams, Zoom, Jitsi) taler ikke om fremmede.
const CHAT_STRONG = /\b(?:talk|chat|chatting|video\s?chat(?:ting)?|meet|connect|match(?:ed)?)\s+(?:with|to)\s+(?:random\s+|new\s+)?strangers?\b|\bstranger\s?(?:chat|cam)\b|\brandom\s+(?:video|cam|webcam|live)\s*(?:chat|call)s?\b|\bomegle\s+alternati\w*|\balternati\w*\s+(?:to\s+|a\s+|zu\s+|til\s+)?omegle\b|\bchat\s?roulette\b|\bvideo\s?chat\s+roulette\b|\bchat\s+med\s+fremmede\b|\btilfældig\s+videochat\b/;
const VIDEO_CHAT = String.raw`video\s*(?:(?:&|and|\+)\s*text\s+)?chat`;
const CHAT_SOFT = new RegExp(String.raw`\b(?:1v1|one[- ]on[- ]one|1-on-1|live)\s+${VIDEO_CHAT}\b|\b${VIDEO_CHAT}\b.{0,80}\b(?:meet|make)\s+(?:new\s+)?(?:people|friends)\b|\b(?:meet|make)\s+(?:new\s+)?(?:people|friends)\b.{0,80}\b${VIDEO_CHAT}\b`);
const CHAT_BUTTON = /^(?:start|start\s+(?:a\s+)?(?:free\s+)?(?:random\s+)?(?:video\s+|text\s+|cam\s+)?(?:chat|call)(?:ting)?(?:\s+(?:now|for\s+free))?|start\s+chatting(?:\s+now)?|find\s+a\s+new\s+match|next|skip|new\s+chat|chat\s+now)\s*[!→›]?$/i;
const CHAT_GENERIC = /^(?:start|next|skip)\s*[!→›]?$/i;
const CHAT_FILTER = /^(?:gender|country|girls?\s+only|only\s+girls|select\s+your\s+gender)$/i;
const CHAT_ONLINE = /\b\d[\d,.+]*\s*[km]?\s*\+?\s*(?:(?:users|people|strangers)?\s*(?:are\s+)?online|(?:users|people|strangers)\s+(?:are\s+)?chatting\s+(?:(?:right\s+)?now|online))\b/;
const CHAT_AGE = /\b(?:18\+|18\s+or\s+older|over\s+18|18\s+years)/;

function analyzeChat() {
  const none = { block: false, signals: [] };
  if (window !== window.top) return none;
  const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content || '';
  const seo = `${document.title} | ${meta('description')} | ${meta('keywords')}`.toLowerCase();
  const heads = Array.from(document.querySelectorAll('h1, h2, h3'), h => h.textContent || '').slice(0, 6).join(' | ').toLowerCase();
  const signals = [];
  let content = 0;
  if (CHAT_STRONG.test(seo) || CHAT_STRONG.test(heads)) { content += 5; signals.push('[chat] Beskriver sig som videochat med fremmede (+5)'); }
  if (CHAT_SOFT.test(seo) || CHAT_SOFT.test(heads)) { content += 3; signals.push('[chat] Videochat for at møde nye mennesker (+3)'); }
  if (content < 3) return none;   // Uden indhold kan brugerfladen ikke føre til blokering; spar resten

  const labels = [];
  for (const el of document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"], a')) {
    const t = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim();
    if (t && t.length <= 30) labels.push(t);
    if (labels.length >= 200) break;
  }
  const text = (document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 1500).toLowerCase();
  const lower = labels.map(l => l.toLowerCase());
  // Menupunkter som "Omegle Alternatives" eller "Chatroulette" på en side, der allerede beskriver sig som videochat
  if (lower.some(l => CHAT_STRONG.test(l))) { content += 2; signals.push('[chat] Menuen nævner Omegle-alternativer eller chatroulette (+2)'); }
  // "Rigtig" chatbrugerflade (2 point hver). En almindelig Start/Næste-knap eller en aldersgrænse (1 point)
  // findes også i artikler om chatrouletter, så de kan ikke alene udløse en blokering.
  let ui = 0, app = 0;
  if (labels.some(l => CHAT_BUTTON.test(l) && !CHAT_GENERIC.test(l))) { ui += 2; app++; signals.push('[chat] Knap til at starte en chat (+2)'); }
  else if (labels.some(l => CHAT_GENERIC.test(l))) { ui += 1; signals.push('[chat] Start-, Næste- eller Spring over-knap (+1)'); }
  if (labels.some(l => CHAT_FILTER.test(l)) || /\bgender\b/.test(text.slice(0, 600))) { ui += 2; app++; signals.push('[chat] Valg af køn eller land (+2)'); }
  if (lower.some(l => l === 'video' || l === 'video chat') && lower.some(l => l === 'text' || l === 'text chat')) { ui += 2; app++; signals.push('[chat] Valg mellem tekst og video (+2)'); }
  if (CHAT_ONLINE.test(text.slice(0, 800))) { ui += 2; app++; signals.push('[chat] Viser hvor mange der er online (+2)'); }
  if (CHAT_AGE.test(text)) { ui += 1; signals.push('[chat] Aldersgrænse 18+ (+1)'); }
  // Nogle chatrouletter lægger hele chatten i et indlejret vindue fra en anden adresse, som LetSpær ikke kan se ind i.
  // Når siden selv siger videochat med fremmede, tæller et vindue, der fylder det meste af siden, som chatbrugerfladen.
  const frameShare = largeFrameShare();
  if (frameShare >= 60) { ui += 2; app++; signals.push(`[chat] Chatten ligger i et stort indlejret vindue (${frameShare} %) (+2)`); }
  const block = (content >= 5 && ui >= 2 && app >= 1) || (content >= 3 && ui >= 4 && app >= 1) || (content >= 8 && ui >= 1);
  return { block, signals, content, ui };
}

function analyzeProxy() {
  const found = new Set(probe.proxies);
  if (proxyAdvert()) found.add('Side, der tilbyder en proxy til at omgå filteret');
  const scriptSrcs = Array.from(document.querySelectorAll('script[src]'), s => s.src.toLowerCase());
  matchScripts(scriptSrcs, PROXY_SCRIPTS).forEach(n => found.add(n));
  for (const [selector, name] of PROXY_ELEMENTS) {
    try {
      if (document.querySelector(selector)) found.add(name);
    } catch (e) {}
  }
  return [...found];
}

// =================================================
// ANALYSE
// =================================================
function runFastScanners() {
  if (!scannerEnabled || hasBlocked) return;

  // Proxy-detektionen gælder også små rammer; spil-detektionen springer dem over
  // (fx bannerreklamer på nyhedssider)
  const smallFrame = window !== window.top && window.innerWidth > 0 && window.innerHeight > 0 &&
    (window.innerWidth < 320 || window.innerHeight < 240);

  const signature = `${location.href}|${document.title}|${probeKey()}|${pointerLocked}|${window.innerWidth}x${window.innerHeight}|${canvasKey()}`;
  if (!domChanged && signature === lastScanSignature && diagnostics.status !== 'pending') return;
  domChanged = false;
  lastScanSignature = signature;

  // ---------- Proxy
  if (proxyMode !== 'off') {
    const proxies = analyzeProxy();
    if (proxies.length) {
      const signals = proxies.map(p => `[proxy] ${p}`);
      diagnostics = { status: proxyMode === 'block' ? 'blocked_proxy' : 'would_block_proxy', score: undefined, signals,
                      rule: 'Proxy til at omgå filteret' };
      LetSpaerLog.warn(`[LetSpær:Content] Proxy genkendt: ${proxies.join(', ')}`);
      if (proxyMode === 'block') reportViolation('proxy', undefined, signals);
      return;
    }
  }

  // ---------- Chatroulette
  if (chatMode !== 'off') {
    const chat = analyzeChat();
    if (chat.block) {
      diagnostics = { status: chatMode === 'block' ? 'blocked_chat' : 'would_block_chat', score: chat.content + chat.ui,
                      content: chat.content, technical: chat.ui, signals: chat.signals, rule: 'Chatroulette: videochat med fremmede' };
      LetSpaerLog.warn('[LetSpær:Content] Chatroulette genkendt', chat.signals);
      if (chatMode === 'block') reportViolation('chat', diagnostics.score, chat.signals);
      return;
    }
  }

  // ---------- Spil
  if (gameMode === 'off') {
    diagnostics = { status: 'detection_off', score: undefined, signals: [] };
    return;
  }
  if (smallFrame) {
    diagnostics = { status: 'small_iframe', score: undefined, signals: [] };
    return;
  }
  const result = analyzeGame();
  diagnostics = {
    status: result.block ? (gameMode === 'block' ? 'blocked_game' : 'would_block') : 'scanned',
    score: result.content + result.technical,
    content: result.content,
    technical: result.technical,
    signals: result.signals,
    rule: result.rule
  };
  if (result.signals.length) {
    LetSpaerLog.log(`[LetSpær:Content] ${location.pathname}: indhold ${result.content}, teknik ${result.technical}` +
      `${result.rule ? ` – ${result.rule}` : ''}`, result.signals);
  }
  if (result.block && gameMode === 'block') {
    reportViolation('game', diagnostics.score, result.signals);
  }
}

function startIframeMonitor() {
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeName === 'IFRAME' || node.nodeName === 'CANVAS' || node.nodeName === 'EMBED') {
          setTimeout(scheduleScan, 1000);
          return;
        }
      }
    }
  });
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }
}

function startScanning() {
  scannerEnabled = gameMode !== 'off' || proxyMode !== 'off' || chatMode !== 'off';
  if (!scannerEnabled) {
    diagnostics = { status: 'detection_off', score: undefined, signals: [] };
    return;
  }
  if (scanningStarted) {
    domChanged = true;
    scheduleScan();
    return;
  }
  scanningStarted = true;
  startChangeTracking();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      scheduleScan();
      startIframeMonitor();
    });
  } else {
    scheduleScan();
    startIframeMonitor();
  }

  // Faste tidspunkter fanger sider, der bygger indholdet op efter indlæsning
  window.addEventListener('load', scheduleScan);
  setTimeout(scheduleScan, 3000);
  setTimeout(scheduleScan, 7000);
}

function normalizeMode(value) {
  return value === 'log' || value === 'off' ? value : 'block';
}

function applyModes(game, proxy, chat) {
  if (game !== undefined) gameMode = normalizeMode(game);
  if (proxy !== undefined) proxyMode = normalizeMode(proxy);
  if (chat !== undefined) chatMode = normalizeMode(chat);
  if (isExempt) return;
  startScanning();
}

// =================================================
// UNDTAGELSER: søgeresultatsider og undervisningstjenester
// =================================================
// Søgeresultatsider analyseres ikke: titlen indeholder det, der er søgt på, så en søgning efter
// et spilnavn ville ellers ligne en spilside. Iframes på siden analyseres stadig hver for sig.
// Domænet skal passe præcist, så fx google.evil.com/search ikke kan udgive sig for at være Google.
const SEARCH_RESULT_PAGES = [
  { host: /^(?:www\.)?google\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/, path: /^\/search$/ },
  { host: /^(?:www\.|cn\.)?bing\.com$/, path: /^\/(?:(?:images|videos|news|shop)\/)?search$/ },
  { host: /^(?:www\.)?ecosia\.org$/, path: /^\/(?:search|images|news|videos)$/ },
  { host: /^(?:html\.)?duckduckgo\.com$/, path: /^\/(?:html\/?)?$/, needsQuery: true },
  { host: /^search\.brave\.com$/, path: /^\/(?:search|images|news|videos)$/ },
  { host: /^(?:www\.)?startpage\.com$/, path: /^\/(?:sp|do)\/search$/ },
  { host: /^(?:[a-z]{2}\.)?search\.yahoo\.com$/, path: /^\/search$/ }
];

function isSearchResultsPage(loc) {
  if (loc.protocol !== 'https:' && loc.protocol !== 'http:') return false;
  const host = loc.hostname.toLowerCase();
  return SEARCH_RESULT_PAGES.some(s =>
    s.host.test(host) && s.path.test(loc.pathname) && (!s.needsQuery || new URLSearchParams(loc.search).has('q')));
}

// =================================================
// BLOKERINGSLISTEN GENNEM GOOGLE OVERSÆT
// =================================================
// En oversat side (fx en-poki-com.translate.goog) afkodes til den oprindelige adresse og tjekkes
// mod blokeringslisten. De mest brugte former blokeres allerede i netværket af background.js;
// dette fanger resten (andre underdomæner, wildcards og stier). Kører kun på translate.goog.
(function checkTranslatedPage() {
  const original = letspaerDecodeTranslateHost(location.hostname);
  if (!original) return;
  chrome.storage.local.get('blockList', (data) => {
    const blockList = (!chrome.runtime.lastError && data && Array.isArray(data.blockList)) ? data.blockList : [];
    const path = location.pathname.toLowerCase().replace(/\/+$/, '');
    if (!blockList.some(entry => letspaerMatchesEntry(original, path, entry))) return;
    hasBlocked = true;
    try { window.stop(); } catch (e) {}
    chrome.runtime.sendMessage(
      { action: 'translatedBlocked', page: original.replace(/^www\./, '') + path },
      (response) => {
        if (chrome.runtime.lastError) return;
        if (response && response.action === 'blockFrameOnly' && response.redirectUrl) {
          window.location.replace(response.redirectUrl);
        }
      }
    );
  });
})();

// =================================================
// OPSTART
// =================================================
Promise.all([
  new Promise((resolve) => chrome.storage.local.get('educationList', (data) => {
    resolve((!chrome.runtime.lastError && data && Array.isArray(data.educationList)) ? data.educationList : []);
  })),
  new Promise((resolve) => chrome.storage.managed.get(['gameDetectionMode', 'proxyDetectionMode', 'chatDetectionMode'], (data) => {
    resolve(!chrome.runtime.lastError && data ? data : {});
  }))
]).then(([educationList, modes]) => {
  if (isSearchResultsPage(window.location)) {
    isExempt = true;
    LetSpaerLog.log('[LetSpær:Content] Søgeresultatside – automatisk analyse springes over.');
    diagnostics = { status: 'search_page', score: undefined, signals: [] };
    return;
  }
  if (letspaerIsEducationService(window.location.href, educationList)) {
    isExempt = true;
    LetSpaerLog.log('[LetSpær:Content] Siden er en undervisningstjeneste – automatisk analyse springes over.');
    diagnostics = { status: 'education', score: undefined, signals: [] };
    return;
  }
  applyModes(modes.gameDetectionMode, modes.proxyDetectionMode, modes.chatDetectionMode);
});

// Ændres indstillingerne i Admin-konsollen, slår det igennem på åbne sider
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'managed') return;
  if (changes.gameDetectionMode || changes.proxyDetectionMode || changes.chatDetectionMode) {
    applyModes(changes.gameDetectionMode?.newValue ?? gameMode, changes.proxyDetectionMode?.newValue ?? proxyMode,
      changes.chatDetectionMode?.newValue ?? chatMode);
  }
});

// =================================================
// FEJLSØGNING: Svar LetSpær-popuppen (kun når debugLogging er slået til)
// =================================================

// Iframes på denne side, der er blevet blokeret (kun i hukommelsen, kun i øverste ramme)
let blockedFrames = [];
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.action !== 'letspaerFrameBlocked') return;
  if (window !== window.top || !LetSpaerLog.isEnabled()) return;
  blockedFrames.push({ page: msg.page, status: 'blocked_iframe', score: msg.score, signals: msg.signals || [] });
  if (blockedFrames.length > 10) blockedFrames.shift();
});

// Popuppen åbner en forbindelse til alle rammer i fanen. Hver ramme svarer med sit eget
// resultat. 'letspaer-diagnostics' analyserer igen lige inden, så pointene er aktuelle.
// 'letspaer-diagnostics-passiv' (bruges af testkorpusset) giver resultatet af den seneste
// automatiske analyse uden at analysere igen – altså det, eleven oplever.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'letspaer-diagnostics' && port.name !== 'letspaer-diagnostics-passiv') return;
  if (!LetSpaerLog.isEnabled()) return;

  if (port.name === 'letspaer-diagnostics' && scannerEnabled && !hasBlocked) {
    domChanged = true;
    runFastScanners();
  }

  port.postMessage({
    page: safePageUrl(),
    isTop: window === window.top,
    status: diagnostics.status,
    score: diagnostics.score,
    content: diagnostics.content,
    technical: diagnostics.technical,
    signals: diagnostics.signals,
    rule: diagnostics.rule,
    blockedFrames: window === window.top ? blockedFrames : []
  });
});
