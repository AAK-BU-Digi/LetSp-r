// popup.js – LetSpær-popup til fejlsøgning (kun aktiv når debugLogging = "enabled").
// Viser, hvordan den aktuelle side er vurderet. Spørger fanens rammer direkte om deres
// seneste resultat. Intet gemmes, og intet sendes nogen steder hen.

const MODE_TEXT = { daily: 'daglig', exam: 'prøve' };

function getManaged(keys) {
  return new Promise((resolve) => {
    chrome.storage.managed.get(keys, (data) => {
      resolve(chrome.runtime.lastError ? {} : (data || {}));
    });
  });
}

// Åbner én forbindelse til alle rammer i fanen og samler svarene
function collectFrames(tabId, timeoutMs = 600) {
  return new Promise((resolve) => {
    const results = [];
    let done = false;
    let port;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { port && port.disconnect(); } catch (e) {}
      resolve(results);
    };
    const timer = setTimeout(finish, timeoutMs);
    try {
      port = chrome.tabs.connect(tabId, { name: 'letspaer-diagnostics' });
    } catch (e) {
      finish();
      return;
    }
    port.onMessage.addListener((msg) => results.push(msg));
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError; // Ingen modtagere: siden kører ikke LetSpær
      finish();
    });
  });
}

function isBlockedPageUrl(url, config) {
  if (!url) return false;
  if (url.startsWith(chrome.runtime.getURL('blocked.html'))) return true;
  if (config.blockedPageMode === 'external' && config.blockedPageUrl) {
    return url.startsWith(config.blockedPageUrl.split('?')[0]);
  }
  return false;
}

// Samler rammernes svar til ét overblik
function infoFromFrames(frames, tabUrl) {
  const top = frames.find(f => f.isTop);
  const interesting = frames.filter(f =>
    !f.isTop && ((typeof f.score === 'number' && f.score > 0) || /^(blocked|ignored|would_block)/.test(f.status))
  );
  // Blokerede iframes kan ikke selv svare; den øverste ramme kender dem
  const blocked = (top && Array.isArray(top.blockedFrames)) ? top.blockedFrames : [];
  interesting.push(...blocked);

  const info = {
    page: top ? top.page : letspaerSafePageUrl(tabUrl),
    status: top ? top.status : 'unavailable',
    score: top ? top.score : undefined,
    content: top ? top.content : undefined,
    technical: top ? top.technical : undefined,
    rule: top ? top.rule : '',
    signals: top ? top.signals : [],
    frames: interesting.map(f => ({ page: f.page, status: f.status, score: f.score, signals: f.signals })),
    hiddenFrames: frames.filter(f => !f.isTop).length - interesting.length
  };
  return info;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function render(info) {
  document.getElementById('page').textContent = info.page || 'Ukendt side';

  const statusEl = document.getElementById('status');
  statusEl.textContent = letspaerStatusText(info.status);
  if (/^blocked|^would_block/.test(info.status)) statusEl.className = 'over';
  else if (/education|search_page/.test(info.status)) statusEl.className = 'ok';

  // Indhold og teknik: en side blokeres først, når der er spilindhold og et kørende spil
  // (eller et afgørende signal), så de to tal vises hver for sig sammen med reglen
  if (typeof info.content === 'number') {
    document.getElementById('gauge').hidden = false;
    document.getElementById('content').textContent = info.content;
    document.getElementById('technical').textContent = info.technical;
    document.getElementById('rule').textContent = info.rule ? `Regel: ${info.rule}` : 'Ingen blokeringsregel opfyldt';
  }

  const signalsEl = document.getElementById('signals');
  if (info.signals && info.signals.length) {
    signalsEl.appendChild(el('h2', 'Signaler'));
    const ul = el('ul');
    info.signals.forEach(s => ul.appendChild(el('li', s)));
    signalsEl.appendChild(ul);
  } else if (typeof info.score === 'number') {
    signalsEl.appendChild(el('p', 'Ingen spilsignaler fundet.', 'muted'));
  }

  if (info.frames && info.frames.length) {
    const details = el('details');
    // Er en iframe blokeret, er det sandsynligvis den, brugeren undrer sig over
    details.open = info.frames.some(f => /^(blocked|would_block)/.test(f.status));
    details.appendChild(el('summary', `Indlejrede rammer med fund (${info.frames.length})`));
    info.frames.forEach(f => {
      const box = el('div', undefined, 'frame');
      const score = typeof f.score === 'number' ? `, ${f.score} point` : '';
      box.appendChild(el('p', f.page, 'addr'));
      box.appendChild(el('p', letspaerStatusText(f.status) + score, 'muted'));
      if (f.signals && f.signals.length) {
        const ul = el('ul');
        f.signals.forEach(s => ul.appendChild(el('li', s)));
        box.appendChild(ul);
      }
      details.appendChild(box);
    });
    document.getElementById('frames').appendChild(details);
  }

  if (info.status === 'unavailable') {
    document.getElementById('note').textContent = info.note || 'LetSpær analyserer kun almindelige hjemmesider.';
  } else {
    document.getElementById('note').textContent = `LetSpær ${info.version}, ${info.mode} tilstand.`;
  }
}

(async function init() {
  const debug = await LetSpaerLog.ready();
  if (!debug) {
    document.getElementById('page').textContent = 'Fejlsøgning er ikke slået til.';
    return;
  }

  const config = await getManaged(['sheetMode', 'blockedPageMode', 'blockedPageUrl']);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab && tab.url;

  let info;
  if (isBlockedPageUrl(tabUrl, config)) {
    info = letspaerInfoFromBlockedUrl(tabUrl);
  } else if (tab && tab.id !== undefined && /^https?:/.test(tabUrl || 'http:')) {
    const frames = await collectFrames(tab.id);
    info = infoFromFrames(frames, tabUrl);
    if (!frames.length) {
      info.status = 'unavailable';
      info.note = 'Genindlæs siden og prøv igen. Er det en blokeringsside, står point og signaler på selve siden.';
    }
  } else {
    info = { page: letspaerSafePageUrl(tabUrl || ''), status: 'unavailable', signals: [] };
  }

  info.version = chrome.runtime.getManifest().version;
  info.mode = MODE_TEXT[config.sheetMode] || MODE_TEXT.daily;

  render(info);
})();
