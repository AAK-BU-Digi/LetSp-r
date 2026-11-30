/**
 * LetSpær – AI-filter for Google-søgning, Bing & Ecosia
 * Licensed under MIT License
 *
 * Princip: skjul kun det, der med sikkerhed er AI-indhold. Er filteret i tvivl, skjules intet –
 * et AI-element, der slipper igennem, er bedre end et almindeligt søgeresultat, der forsvinder.
 *
 * Googles AI-tilstand omdirigeres desuden i netværket af background.js (udm=50, /ai og /aimode),
 * før siden overhovedet indlæses. Dette script skjuler det, der vises på selve siden.
 *
 * Kendetegnene for Googles AI-elementer (#m-x-content, data-attrid="AIOverview" m.fl.) er
 * identificeret med hjælp fra udvidelsen "Hide Google AI Mode" af itmads.dk.
 */

// Hele teksten på en knap eller fane til AI-tilstand (dansk, engelsk, svensk, norsk, tysk)
const AI_MODE_LABEL = /^(?:ai|ki)[\s-]*(?:tilstand|mode|modus|läge)$/iu;
// Hele overskriften på en AI-oversigt (dansk, engelsk, svensk, norsk, tysk)
const AI_OVERVIEW_LABEL = /^[\s✦✧✨]*(?:ai|ki)[\s-]*(?:oversigt|overviews?|översikt|oversikt|übersicht)[\s:]*$/iu;

// Elementer, der aldrig må skjules, og som en skjult boks aldrig må indeholde
const PROTECTED = 'html,body,main,form,[role="search"],#search,#rso,#rcnt,#center_col,#main';
const EDITABLE = 'input,textarea,[role="searchbox"],[contenteditable="true"],[contenteditable=""]';
const RESULT_TITLE = 'a h3,h3 a';

const CSS = {
  google: `
    #m-x-content,
    [data-attrid="AIOverview"],
    [data-attrid="ai_overview"],
    div[data-async-context*="ai_overview"],
    div[data-async-type="aimode"],
    [aria-controls="m-x-content"],
    [aria-label="AI Overview" i],
    [aria-label="AI-oversigt" i],
    [aria-label="AI-översikt" i],
    [aria-label="KI-oversikt" i],
    a[href*="udm=50"],
    a[href^="/aimode"],
    a[href="/ai"],
    a[href^="/ai?"]`,
  bing: `
    a[href^="/copilotsearch"],
    a[href*="bing.com/copilotsearch"],
    #b-scopeListItem-conv,
    #b_copilot_search_container,
    .gs_main,
    iframe[src*="cpltsrchif=1"]`,
  ecosia: `
    a[href^="/chat"],
    a[href^="/ai-search"],
    a[href*="ecosia.org/chat"],
    a[href*="ecosia.org/ai-search"]`
};

function norm(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function hideEl(el) {
  if (!(el instanceof Element) || el.dataset.letspaerAi === 'skjult') return false;
  el.style.setProperty('display', 'none', 'important');
  el.dataset.letspaerAi = 'skjult';
  return true;
}

// Kun reglerne for den søgemaskine, siden tilhører. (Før gjaldt Ecosias regel for "/chat"
// også på Google og skjulte almindelige resultater med "/chat" i adressen.)
function injectAiStyleBlock(engine) {
  if (document.getElementById('letspaer-ai-style')) return;
  const style = document.createElement('style');
  style.id = 'letspaer-ai-style';
  style.textContent = `${CSS[engine]} { display: none !important; }`;
  (document.head || document.documentElement).appendChild(style);
  LetSpaerLog.log(`[LetSpær:AI] CSS-skjold aktiveret (${engine}).`);
}

// Kører fn højst én gang pr. 'delay' ms, uanset hvor mange DOM-ændringer der sker.
function observeDebounced(fn, delay = 150) {
  let timer = null;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      fn();
    }, delay);
  }).observe(document.documentElement, { childList: true, subtree: true });
}

// ------------------------------------------------------------------ Google

function isAiModeHref(href) {
  if (!href) return false;
  try {
    const url = new URL(href, location.href);
    if (url.hostname !== location.hostname) return false;
    return /^\/(?:ai|aimode)(?:\/|$)/i.test(url.pathname) ||
      (url.pathname === '/search' && url.searchParams.get('udm') === '50');
  } catch (e) {
    return false;
  }
}

// Må boksen skjules? Den må ikke være eller indeholde søgefelt, søgeresultater eller sidens
// hovedområder – bortset fra hvad der ligger inde i selve AI-elementet (aiRoot).
function safeToHide(box, aiRoot) {
  if (box.matches(PROTECTED) || box.matches(EDITABLE)) return false;
  const outsideAi = (selector) => [...box.querySelectorAll(selector)].some(x => !aiRoot.contains(x));
  if (outsideAi(PROTECTED) || outsideAi(EDITABLE) || outsideAi(RESULT_TITLE)) return false;
  // Andre overskrifter end AI-overskriften betyder, at boksen deles med et andet modul
  const otherHeading = [...box.querySelectorAll('h2,h3,[role="heading"]')]
    .some(h => !aiRoot.contains(h) && h !== aiRoot && !AI_OVERVIEW_LABEL.test(norm(h.textContent)));
  if (otherHeading) return false;
  return box.getBoundingClientRect().height <= Math.max(1500, window.innerHeight * 1.8);
}

// Den største boks omkring AI-elementet, som kun indeholder AI-indhold (så der ikke står et tomt hul)
function aiContainer(aiRoot) {
  let best = null;
  for (let box = aiRoot.parentElement, depth = 0; box && depth < 10; box = box.parentElement, depth++) {
    if (!safeToHide(box, aiRoot)) break;
    best = box;
  }
  return best;
}

function hideGoogleOverviews() {
  // 1. Googles egne kendetegn for AI-oversigten
  document.querySelectorAll('#m-x-content,[data-attrid="AIOverview"],[data-attrid="ai_overview"]').forEach(marker => {
    hideEl(marker);
    const box = aiContainer(marker);
    if (box && hideEl(box)) LetSpaerLog.log('[LetSpær:AI] Skjulte AI-oversigt (kendetegn).');
  });

  // 2. Sikkerhedsnet, hvis Google ændrer kendetegnene: en overskrift, der præcist hedder "AI-oversigt"
  document.querySelectorAll('h1,h2,h3,[role="heading"]').forEach(heading => {
    if (heading.closest('a') || heading.dataset.letspaerAi) return;   // Titler på søgeresultater
    if (!AI_OVERVIEW_LABEL.test(norm(heading.textContent))) return;
    const box = aiContainer(heading);
    if (hideEl(box || heading)) LetSpaerLog.log('[LetSpær:AI] Skjulte AI-oversigt (overskrift).');
  });
}

function hideGoogleAiModeControls() {
  const controls = new Set();
  document.querySelectorAll('a,button,[role="button"],[role="tab"],[role="link"]').forEach(el => {
    if (el.closest('#rso') || el.dataset.letspaerAi) return;          // Aldrig i søgeresultaterne
    if (el.querySelector(EDITABLE) || norm(el.textContent).length > 40) return;
    const label = norm(el.getAttribute('aria-label')) || norm(el.textContent);
    if (AI_MODE_LABEL.test(label) || (el.matches('a') && isAiModeHref(el.getAttribute('href')))) {
      controls.add(el);
    }
  });
  // Tekst i en span, hvor knappen er et element med jsaction i stedet for en rigtig knap
  document.querySelectorAll('span').forEach(span => {
    if (span.childElementCount > 1 || !AI_MODE_LABEL.test(norm(span.textContent))) return;
    const control = span.closest('[jsaction],[role="button"],button,a');
    if (control && !control.closest('#rso') && !control.matches(PROTECTED) &&
        !control.querySelector(EDITABLE) && norm(control.textContent).length <= 40) {
      controls.add(control);
    }
  });
  controls.forEach(control => {
    // Er knappen et punkt i fanebjælken, skjules hele punktet
    const item = control.closest('[role="listitem"]');
    const target = item && norm(item.textContent).length <= 40 ? item : control;
    if (hideEl(target)) LetSpaerLog.log('[LetSpær:AI] Skjulte knap til AI-tilstand.');
  });
}

// ------------------------------------------------------------------ Bing og Ecosia

function isOwnAiLink(a, hostEnding, pathRegex) {
  try {
    const url = new URL(a.getAttribute('href'), location.href);
    return url.hostname.endsWith(hostEnding) && pathRegex.test(url.pathname);
  } catch (e) {
    return false;
  }
}

function hideBingAI() {
  document.querySelectorAll('a[href]').forEach(a => {
    if (isOwnAiLink(a, 'bing.com', /^\/copilotsearch(?:\/|$)/i)) {
      if (hideEl(a.closest('li') || a)) LetSpaerLog.log('[LetSpær:AI] Skjulte Bing Copilot-link.');
    }
  });
  document.querySelectorAll('#b-scopeListItem-conv, .gs_main, #b_copilot_search_container').forEach(hideEl);
  document.querySelectorAll('iframe[src*="cpltsrchif=1"]').forEach(iframe => {
    LetSpaerLog.log('[LetSpær:AI] Fjernede Bing Copilot-iframe.');
    iframe.remove();
  });
}

function hideEcosiaAI() {
  document.querySelectorAll('a[href]').forEach(a => {
    if (isOwnAiLink(a, 'ecosia.org', /^\/(?:chat|ai-search)(?:\/|$)/i)) {
      if (hideEl(a.closest('li') || a)) LetSpaerLog.log('[LetSpær:AI] Skjulte Ecosia AI-link.');
    }
  });
  document.querySelectorAll('[data-test-id="tab-navigation-item"]').forEach(tab => {
    if (/^(?:ai|chat|ai[\s-]*(?:chat|search|søgning))$/iu.test(norm(tab.textContent))) {
      if (hideEl(tab)) LetSpaerLog.log('[LetSpær:AI] Skjulte Ecosia AI-fane.');
    }
  });
}

// ------------------------------------------------------------------ Opstart

function initAiBlocker() {
  const hostname = location.hostname;
  const pathname = location.pathname;
  const engine = hostname.startsWith('www.google.') ? 'google'
    : /(^|\.)bing\./.test(hostname) ? 'bing'
    : /(^|\.)ecosia\./.test(hostname) ? 'ecosia'
    : null;
  if (!engine) return;

  if (engine === 'google') {
    const params = new URLSearchParams(location.search);
    if (params.get('tbm') === 'isch' || params.get('udm') === '2') return;   // Billedsøgning
    injectAiStyleBlock('google');
    const run = () => {
      hideGoogleAiModeControls();
      if (pathname.startsWith('/search')) hideGoogleOverviews();
    };
    run();
    observeDebounced(run);
  }

  if (engine === 'bing') {
    if (pathname.startsWith('/copilotsearch')) {
      const q = new URLSearchParams(location.search).get('q') || '';
      LetSpaerLog.warn('[LetSpær:AI] Bing Copilot-søgning – omdirigerer til almindelig søgning.');
      location.replace('https://www.bing.com/search?q=' + encodeURIComponent(q));
      return;
    }
    injectAiStyleBlock('bing');
    hideBingAI();
    observeDebounced(hideBingAI);
  }

  if (engine === 'ecosia') {
    if (/^\/(?:ai-search|chat)(?:\/|$)/.test(pathname)) {
      const q = new URLSearchParams(location.search).get('q') || '';
      LetSpaerLog.warn('[LetSpær:AI] Ecosia AI – omdirigerer til almindelig søgning.');
      location.replace('https://www.ecosia.org/search?q=' + encodeURIComponent(q));
      return;
    }
    injectAiStyleBlock('ecosia');
    hideEcosiaAI();
    observeDebounced(hideEcosiaAI);
  }
}

if (chrome.storage && chrome.storage.managed) {
  chrome.storage.managed.get(['aiBlockMode'], (data) => {
    if (chrome.runtime.lastError || !data || data.aiBlockMode !== 'disabled') {
      initAiBlocker();
    }
  });
} else {
  initAiBlocker();
}
