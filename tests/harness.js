'use strict';
/**
 * Test harness: loads the real, unmodified index.html into jsdom.
 */
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const HTML_PATH = path.join(__dirname, '..', 'index.html');

const EXPOSE = [
  'STORAGE_KEY', 'TOKEN_KEY', 'GIST_KEY', 'LAST_SYNC_KEY', 'FINNHUB_KEY', 'E2EE_PASS_KEY', 'GIST_FILENAME',
  'DEFAULT_CATEGORIES', 'DEFAULT_ACCOUNTS',
  'esc', 'round2', 'fmtMoney', 'convertAmount', 'shiftMonth', 'shiftPeriod', 'getSubCatIcon',
  'sanitizeForCloud', 'serializeSafe', 'getGhAuth', 'setGhAuth', 'getFinnhubKey', 'setFinnhubKey', 'hasE2eeKey', 'getE2eeStorageMode', 'saveE2eePassphrase', 'ensureE2eeLoaded', 'isEncryptedEnvelope', 'encryptCloudPayload', 'unpackCloudContent',
  'buildDefaultState', 'normalizeState', 'mergeStates', 'loadState', 'saveState',
  'computeAccountBalances', 'computeAccountRunningBalances', 'computeNetWorth', 'computeInvestmentPortfolio', 'computeXIRR', 'computeAccountMonthlySeries', 'computeInvestmentPerformance', 'recordHoldingsAutoSnapshot', 'getAccountDisplayValue', 'getPropertyStats', 'getSortedAccountsByFreq', 'parseBatchJsonTransactions', 'buildAiBatchPrompt', 'filterTransactionsForPeriod',
  'summarizeTransactions', 'buildCategoryBreakdown', 'buildTrendSeries',
  'parseSuishoujiXlsx', 'pushGist', 'pullGist', 'autoSyncTick', 'render', 'renderModal',
];

function buildInjection() {
  const pairs = EXPOSE.map(n => `${JSON.stringify(n)}: (typeof ${n} !== 'undefined' ? ${n} : undefined)`);
  return `\n;window.__T = { ${pairs.join(', ')},\n` +
    `  get state() { return state; }, set state(v) { state = v; },\n` +
    `  get ui() { return ui; } };\n`;
}

let cachedSource = null;
function instrumentedHtml() {
  if (cachedSource) return cachedSource;
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const scriptEnd = html.lastIndexOf('</script>');
  const iifeEnd = html.lastIndexOf('})();', scriptEnd);
  if (scriptEnd < 0 || iifeEnd < 0) throw new Error('harness: could not locate the app IIFE in index.html');
  cachedSource = html.slice(0, iifeEnd) + buildInjection() + html.slice(iifeEnd);
  return cachedSource;
}

async function loadApp(opts = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', e => errors.push(e));

  const dom = new JSDOM(instrumentedHtml(), {
    url: 'https://ledger.test/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.scrollTo = () => {};
      window.confirm = () => true;
      window.prompt = opts.prompt || (() => '');
      window.fetch = opts.fetch || (() => Promise.reject(new Error('network disabled in tests')));
      window.DecompressionStream = globalThis.DecompressionStream;
      window.Response = globalThis.Response;
      window.TextDecoder = globalThis.TextDecoder;
      window.TextEncoder = globalThis.TextEncoder;
      Object.defineProperty(window, 'crypto', { value: globalThis.crypto, configurable: true });
      for (const [k, v] of Object.entries(opts.storage || {})) {
        window.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      }
    },
  });

  const { window } = dom;
  const T = window.__T;
  if (!T) throw new Error('harness: app internals were not exposed: ' + errors.map(String).join('\n'));

  return {
    dom, window, document: window.document, T, APP: window.APP, errors,
    stored() { return JSON.parse(window.localStorage.getItem(T.STORAGE_KEY)); },
    $(id) { return window.document.getElementById(id); },
    toast() { return window.document.getElementById('toast').textContent; },
    close() { window.close(); },
  };
}

module.exports = { loadApp };
