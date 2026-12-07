// Filnavn: content_analyzer_main.js
// Kører i MAIN world og aflæser kun, om sidens egne JavaScript-variabler afslører en spilmotor,
// en spildistributør, en emulator eller en proxy. Resultatet sendes til content_analyzer.js.
// Ingen logning her: MAIN world kan ikke læse debugLogging-indstillingen.

(function () {
  const has = (fn) => {
    try {
      return Boolean(fn());
    } catch (e) {
      return false;
    }
  };

  const CHECKS = {
    engines: {
      Unity: () => window.unityInstance || window.gameInstance || typeof window.createUnityInstance === 'function' || window.UnityLoader,
      Phaser: () => window.Phaser && window.Phaser.Game,
      PlayCanvas: () => window.pc && window.pc.Application,
      Construct: () => window.C3_RuntimeInterface || window.cr_getC2Runtime || window.c3_runtimeInterface,
      GDevelop: () => window.gdjs && window.gdjs.RuntimeGame,
      Godot: () => typeof window.Engine === 'function' && window.Engine.prototype && 'startGame' in window.Engine.prototype,
      Cocos: () => window.cc && window.cc.game && window.cc.director,
      'PICO-8': () => window.pico8_buttons,
      'Ruffle (Flash)': () => window.RufflePlayer
    },
    mediaLibs: {
      PixiJS: () => window.PIXI,
      CreateJS: () => window.createjs,
      'Howler.js': () => window.Howl,
      // three.js sætter __THREE__, også når det er bundtet ind i sidens egen kode
      'three.js': () => window.THREE || window.__THREE__,
      'Babylon.js': () => window.BABYLON
    },
    distributors: {
      GameDistribution: () => window.gdsdk || window.GD_OPTIONS,
      Poki: () => window.PokiSDK,
      CrazyGames: () => window.CrazyGames && window.CrazyGames.SDK,
      GameMonetize: () => window.SDK_OPTIONS && window.sdk,
      GamePix: () => window.GamePix,
      Famobi: () => window.famobi
    },
    emulators: {
      EmulatorJS: () => window.EJS_player || window.EJS_core || window.EJS_emulator,
      Nostalgist: () => window.Nostalgist
    },
    // Efterprøvet mod kildekoden til Ultraviolet og Scramjet (november 2026)
    proxies: {
      Ultraviolet: () => window.__uv || window.__uv$config || window.Ultraviolet || window.UVClient || window.__uvHook,
      Scramjet: () => window[Symbol.for('scramjet client global')] || window.$scramjet ||
        window.ScramjetController || window.$scramjetLoadController,
      'Bare-Mux': () => window.BareMux
    }
  };

  let last = '';

  function check() {
    const detail = {};
    let any = false;
    for (const [group, tests] of Object.entries(CHECKS)) {
      detail[group] = Object.keys(tests).filter(name => has(tests[name]));
      if (detail[group].length) any = true;
    }
    const key = JSON.stringify(detail);
    if (!any || key === last) return;
    last = key;
    document.dispatchEvent(new CustomEvent('LetSpaerMainProbe', { detail }));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', check);
  } else {
    check();
  }
  window.addEventListener('load', check);
  setTimeout(check, 3000);
  setTimeout(check, 7000);
  // Sider, der først starter et spil senere (fx en portal, der skifter indhold), tjekkes løbende
  setInterval(check, 5000);
})();
