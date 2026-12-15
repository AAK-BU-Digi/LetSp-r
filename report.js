// report.js – fælles visning af LetSpærs vurdering (bruges af popup.js og blocked.js,
// kun når debugLogging er slået til). Intet sendes nogen steder hen.

const LETSPAER_STATUS_TEXT = {
  blocked_list: 'Blokeret af blokeringslisten',
  blocked_game: 'Blokeret af spil-detektionen',
  blocked_iframe: 'Indlejret indhold blokeret af spil-detektionen',
  blocked_proxy: 'Blokeret af proxy-detektionen',
  blocked_chat: 'Blokeret af chatroulette-detektionen',
  scanned: 'Analyseret – ikke blokeret',
  would_block: 'Ville være blokeret – spil-detektionen er i logtilstand',
  would_block_proxy: 'Proxy – ville være blokeret, proxy-detektionen er i logtilstand',
  would_block_chat: 'Chatroulette – ville være blokeret, chatroulette-detektionen er i logtilstand',
  detection_off: 'Detektionen er slået fra',
  ignored_education: 'Ville være blokeret, men undtaget som undervisningstjeneste',
  education: 'Undervisningstjeneste – analyseres ikke',
  search_page: 'Søgeresultatside – analyseres ikke',
  small_iframe: 'Lille ramme – analyseres ikke',
  pending: 'Ikke analyseret endnu',
  unavailable: 'LetSpær analyserer ikke denne side'
};

// Kun værtsnavn og sti – aldrig forespørgsel (?…) eller fragment (#…)
function letspaerSafePageUrl(urlStr) {
  try {
    const url = new URL(urlStr);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return url.protocol.replace(':', '');
    return url.hostname + (url.pathname === '/' ? '' : url.pathname);
  } catch (e) {
    return '';
  }
}

function letspaerStatusText(status) {
  return LETSPAER_STATUS_TEXT[status] || status || 'Ukendt';
}

// Fortolker en blokeringsside-URL (intern eller ekstern) til rapport-info
function letspaerInfoFromBlockedUrl(urlStr) {
  const params = new URL(urlStr).searchParams;
  const reason = params.get('reason') || '';
  const statusByReason = {
    csv: 'blocked_list',
    list: 'blocked_list',
    heuristic_game: 'blocked_game',
    game: 'blocked_game',
    iframe_game: 'blocked_iframe',
    proxy: 'blocked_proxy'
  };
  let signals = [];
  try {
    signals = JSON.parse(params.get('signals') || '[]');
  } catch (e) {}
  const score = params.has('score') ? Number(params.get('score')) : undefined;
  return {
    page: params.get('page') || params.get('domain') || '',
    status: statusByReason[reason] || reason,
    score: Number.isFinite(score) ? score : undefined,
    signals: Array.isArray(signals) ? signals : []
  };
}
