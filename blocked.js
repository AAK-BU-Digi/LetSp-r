// blocked.js – ligger i egen fil, da Manifest V3 ikke tillader inline scripts i extension-sider
(function() {
    const params = new URLSearchParams(window.location.search);
    const reason = params.get('reason');
    let domain = params.get('domain') || params.get('url') || '';
    // Blokeret gennem Google Oversæt: vis den oprindelige adresse, fx "poki.com (via Google Oversæt)"
    if (params.get('via') === 'translate' && domain) {
        const slash = domain.indexOf('/');
        const host = slash === -1 ? domain : domain.slice(0, slash);
        const original = letspaerDecodeTranslateHost(host);
        domain = (original ? original.replace(/^www\./, '') + (slash === -1 ? '' : domain.slice(slash)) : domain) + ' via Google Oversæt';
    } else if (params.get('via') === 'translate') {
        domain = 'via Google Oversæt';
    }

    const reasonContainer = document.getElementById('reasonContainer');
    const reasonText = document.getElementById('reasonText');

    let message = '';
    let consoleMsg = '';

    if (reason === 'csv' || reason === 'list') {
        const target = domain ? ` ("${domain}")` : '';
        message = `Blokeret pga. match på skolens centrale blokeringsliste (CSV)${target}.`;
        consoleMsg = `[LetSpær] Siden er blokeret pga. match på den centrale CSV-blokeringsliste${target}.`;
    } else if (reason === 'heuristic_game' || reason === 'game') {
        message = `Automatisk spil-detektion: Mistænkeligt spilindhold opdaget på siden.`;
        consoleMsg = `[LetSpær] Siden er blokeret af spil-detektionen.`;
    } else if (reason === 'proxy') {
        message = `Proxy-tjeneste, der bruges til at komme uden om skolens filter.`;
        consoleMsg = `[LetSpær] Siden er blokeret af proxy-detektionen.`;
    } else if (reason === 'chat') {
        message = `Chatroulette: videochat med tilfældige fremmede.`;
        consoleMsg = `[LetSpær] Siden er blokeret af chatroulette-detektionen.`;
    } else if (reason === 'iframe_game') {
        message = `Spil-detektion i indlejret ramme (iframe).`;
        consoleMsg = `[LetSpær] Indlejret iframe blokeret pga. spilindhold.`;
    } else if (reason === 'ai') {
        message = `AI-tjeneste / AI-chat er spærret i skoletiden.`;
        consoleMsg = `[LetSpær] Siden er blokeret pga. AI-begrænsning.`;
    } else if (reason) {
        message = `Blokeringsregel udløst (${reason}).`;
        consoleMsg = `[LetSpær] Siden er blokeret. Årsag: ${reason}`;
    }

    if (message) {
        reasonText.textContent = message;
        reasonContainer.style.display = 'block';
    }

    if (consoleMsg) {
        LetSpaerLog.warn(consoleMsg);
    }
})();

// =================================================
// FEJLSØGNING: Point og signaler (kun når debugLogging er slået til)
// =================================================
(async function debugPanel() {
    const debug = await LetSpaerLog.ready();
    if (!debug) return;

    const info = letspaerInfoFromBlockedUrl(window.location.href);
    const scoreEl = document.getElementById('debugScore');
    const signalsEl = document.getElementById('debugSignals');

    scoreEl.textContent = typeof info.score === 'number'
        ? `${info.score} point`
        : letspaerStatusText(info.status);
    (info.signals || []).forEach((signal) => {
        const li = document.createElement('li');
        li.textContent = signal;
        signalsEl.appendChild(li);
    });
    document.getElementById('debugPanel').hidden = false;
})();
