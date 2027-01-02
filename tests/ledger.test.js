'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');

test('1. Account currency automatically binds to expense/income entries and updates balances', async () => {
  const app = await loadApp();
  try {
    const { T, APP } = app;
    const audAcc = T.state.accounts.find(a => a.currency === 'AUD');
    const cnyAcc = T.state.accounts.find(a => a.currency === 'CNY');
    assert.ok(audAcc && cnyAcc);

    // Record an AUD expense
    APP.setEntryType('expense');
    APP.setEntryField('accountId', audAcc.id);
    APP.onEntryAmountInput('45.50');
    APP.setEntryField('date', '2026-12-20T12:30', true);
    APP.setEntryField('note', 'Coles 买菜', true);
    APP.submitEntry();

    // Record a CNY expense
    APP.setEntryType('expense');
    APP.setEntryField('accountId', cnyAcc.id);
    APP.onEntryAmountInput('234.50');
    APP.setEntryField('date', '2026-12-20T14:00', true);
    APP.setEntryField('note', '淘宝购物', true);
    APP.submitEntry();

    // Record an AUD income
    APP.setEntryType('income');
    APP.setEntryField('accountId', audAcc.id);
    APP.onEntryAmountInput('1000.00');
    APP.setEntryField('date', '2026-12-15T09:00', true);
    APP.submitEntry();

    assert.equal(T.state.transactions.length, 3);
    assert.equal(T.state.transactions.find(t => t.note === 'Coles 买菜').currency, 'AUD');
    assert.equal(T.state.transactions.find(t => t.note === '淘宝购物').currency, 'CNY');

    const bal = T.computeAccountBalances();
    assert.equal(bal[audAcc.id], 954.5);
    assert.equal(bal[cnyAcc.id], -234.5);

    // Net worth in AUD: 954.5 - 234.5 / 4.69 = 954.5 - 50 = 904.5
    const nw = T.computeNetWorth('AUD');
    assert.equal(nw.netWorth, 904.5);
    assert.equal(nw.totalAssets, 954.5);
    assert.equal(nw.totalLiabilities, 50);
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('2. Cross-currency transfer debits source currency and credits converted destination currency', async () => {
  const app = await loadApp();
  try {
    const { T, APP } = app;
    const audAcc = T.state.accounts.find(a => a.currency === 'AUD');
    const cnyAcc = T.state.accounts.find(a => a.currency === 'CNY');

    // Seed balances via adjust
    T.state.transactions.push(
      { id: 'init1', type: 'adjust', date: '2026-12-01 00:00:00', accountId: cnyAcc.id, currency: 'CNY', amount: 10000, note: 'init' },
      { id: 'init2', type: 'adjust', date: '2026-12-01 00:00:00', accountId: audAcc.id, currency: 'AUD', amount: 500, note: 'init' }
    );

    APP.setEntryType('transfer');
    APP.setEntryField('fromAccountId', cnyAcc.id);
    APP.setEntryField('toAccountId', audAcc.id);
    APP.onEntryAmountInput('4690');
    APP.setEntryField('date', '2026-12-10T10:00', true);
    APP.submitEntry();

    const trf = T.state.transactions.find(t => t.type === 'transfer');
    assert.equal(trf.currency, 'CNY');
    assert.equal(trf.amount, 4690);
    assert.equal(trf.toCurrency, 'AUD');
    assert.equal(trf.toAmount, 1000);

    const bal = T.computeAccountBalances();
    assert.equal(bal[cnyAcc.id], 5310);
    assert.equal(bal[audAcc.id], 1500);
  } finally {
    app.close();
  }
});

test('3. Category management supports add, rename propagation, reorder, and subcategory edit', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $ } = app;
    const audAcc = T.state.accounts[0];
    T.state.transactions.push({
      id: 't1', type: 'expense', date: '2026-12-05 10:00:00',
      cat1: '食品酒水', cat2: '买菜做饭', accountId: audAcc.id, currency: 'AUD', amount: 88, note: '',
    });

    // Add new category
    APP.openCatEditModal('expense', null);
    $('cat-name').value = '宠物开销';
    $('cat-subs').value = '猫粮, 猫砂, 体检';
    APP.saveCat('expense', '');
    const added = T.state.categories.expense.find(c => c.name === '宠物开销');
    assert.ok(added);
    assert.deepEqual(Array.from(added.children), ['猫粮', '猫砂', '体检']);

    // Rename existing category and check transaction propagation
    const food = T.state.categories.expense.find(c => c.name === '食品酒水');
    APP.openCatEditModal('expense', food.id);
    $('cat-name').value = '餐饮食品';
    $('cat-subs').value = '买菜做饭, 外卖';
    APP.saveCat('expense', food.id);
    assert.equal(T.state.transactions[0].cat1, '餐饮食品');
  } finally {
    app.close();
  }
});

test('4. Reports compute monthly, quarterly, and yearly aggregations accurately across currencies', async () => {
  const app = await loadApp();
  try {
    const { T, APP } = app;
    const audAcc = T.state.accounts.find(a => a.currency === 'AUD');
    const cnyAcc = T.state.accounts.find(a => a.currency === 'CNY');
    T.state.fx.audToCny = 5.0; // clean math: 5 CNY = 1 AUD
    T.state.transactions = [
      { id: '1', type: 'income',  date: '2026-10-15 10:00:00', cat1: '职业收入', cat2: '工资收入', accountId: audAcc.id, currency: 'AUD', amount: 2000, note: '' },
      { id: '2', type: 'expense', date: '2026-10-20 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: audAcc.id, currency: 'AUD', amount: 300, note: '' },
      { id: '3', type: 'expense', date: '2026-11-10 10:00:00', cat1: '购物消费', cat2: '日常用品', accountId: cnyAcc.id, currency: 'CNY', amount: 500, note: '' }, // 100 AUD
      { id: '4', type: 'expense', date: '2026-12-01 10:00:00', cat1: '居家生活', cat2: '房租',     accountId: audAcc.id, currency: 'AUD', amount: 1000, note: '' },
      { id: '5', type: 'adjust',  date: '2026-12-01 00:00:00', cat1: '',         cat2: '',         accountId: audAcc.id, currency: 'AUD', amount: 5000, note: 'init' },
    ];

    const q4Txs = T.filterTransactionsForPeriod('quarter', '2026-Q4', 'ALL');
    const q4Sum = T.summarizeTransactions(q4Txs, 'AUD', 5.0);
    assert.equal(q4Sum.income, 2000);
    assert.equal(q4Sum.expense, 1400); // 300 + 100 + 1000 (adjust excluded!)
    assert.equal(q4Sum.net, 600);
    assert.equal(q4Sum.savingsRate, 30);

    // Render all report modes & granularities without error
    APP.setTab('reports');
    for (const g of ['month', 'quarter', 'year']) {
      APP.setReportGran(g);
      for (const m of ['expense', 'income', 'summary']) {
        APP.setReportMode(m);
      }
    }
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('5. Security: Token isolation, sanitization, regex circuit breaker, and Private Gist sync', async () => {
  let lastReq = null;
  const fakeGistStore = {};
  const mockFetch = async (url, init = {}) => {
    lastReq = { url, init };
    if (init.method === 'POST' && url.endsWith('/gists')) {
      const body = JSON.parse(init.body);
      assert.equal(body.public, false, 'Gist MUST be private (public: false)');
      fakeGistStore.id = 'gist_private_123';
      fakeGistStore.files = body.files;
      return { ok: true, status: 201, async json() { return { id: fakeGistStore.id }; } };
    }
    if (!init.method || init.method === 'GET') {
      return { ok: true, status: 200, async json() { return { id: fakeGistStore.id, files: fakeGistStore.files }; } };
    }
    return { ok: true, status: 200, async json() { return { id: fakeGistStore.id }; } };
  };

  const app = await loadApp({ fetch: mockFetch });
  try {
    const { T, APP } = app;
    // Regex circuit breaker blocks accidental token inside transaction note
    assert.throws(() => {
      T.serializeSafe({ note: 'leaked ghp_1234567890abcdefghij1234567890' });
    }, /安全熔断/);

    // Strip banned fields
    const cleaned = T.sanitizeForCloud({ version: 1, token: 'secret', auth: { pat: 'x' } });
    assert.equal(cleaned.token, undefined);
    assert.equal(cleaned.auth, undefined);

    // Push & Pull private Gist
    T.setGhAuth({ token: 'ghp_testtoken12345678901234567890' });
    T.state.transactions.push({
      id: 'cloud1', type: 'expense', date: '2026-12-22 08:00:00',
      cat1: '食品酒水', cat2: '早午晚餐', accountId: T.state.accounts[0].id, currency: 'AUD', amount: 18.5, note: 'coffee',
    });
    await T.pushGist(false);
    assert.equal(T.getGhAuth().id, 'gist_private_123');
    assert.ok(lastReq && lastReq.init.headers.Authorization.includes('ghp_testtoken'));

    // Wipe local state and pull back from private gist
    T.state.transactions = [];
    await T.pullGist();
    assert.equal(T.state.transactions.length, 1);
    assert.equal(T.state.transactions[0].note, 'coffee');
  } finally {
    app.close();
  }
});

test('6. Balance Adjust (平账) creates an adjust transaction matching target balance', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $ } = app;
    const acc = T.state.accounts[0];
    APP.openAdjustModal(acc.id);
    $('adj-target').value = '1234.56';
    $('adj-note').value = '核对网银余额';
    APP.saveAdjust(acc.id);
    assert.equal(T.computeAccountBalances()[acc.id], 1234.56);
    assert.equal(T.state.transactions[0].type, 'adjust');
  } finally {
    app.close();
  }
});

test('7. Home uses popup entry modal without parenthetical currency hint', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    // Home renders trigger button, not inline form
    assert.ok(document.getElementById('open-entry-btn'));
    assert.equal(document.getElementById('entry-amt'), null);

    // Open popup modal
    APP.openEntryModal();
    assert.equal(T.ui.modal.type, 'entry');
    assert.ok(document.getElementById('entry-amt'));
    const modalText = document.getElementById('modal-root').textContent;
    assert.ok(modalText.includes('支出账户'));
    assert.ok(!modalText.includes('自动决定币种'));

    // Submit with keepOpen=true keeps modal open; keepOpen=false closes modal
    APP.onEntryAmountInput('12.50');
    APP.submitEntry(true);
    assert.equal(T.ui.modal.type, 'entry');
    assert.equal(T.state.transactions.length, 1);

    APP.onEntryAmountInput('25.00');
    APP.submitEntry(false);
    assert.equal(T.ui.modal, null);
    assert.equal(T.state.transactions.length, 2);
  } finally {
    app.close();
  }
});

test('8. Account detail view (jumpToAccountTx) shows ALL historical months, not just current month', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    const accA = T.state.accounts[0];
    const accB = T.state.accounts[1];
    T.state.transactions = [
      { id: 'h1', type: 'expense', date: '2025-08-10 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: accA.id, currency: accA.currency, amount: 50, note: 'old_2025_record' },
      { id: 'h2', type: 'expense', date: '2026-04-15 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: accA.id, currency: accA.currency, amount: 60, note: 'mid_2026_record' },
      { id: 'h3', type: 'expense', date: '2026-12-20 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: accA.id, currency: accA.currency, amount: 70, note: 'dec_2026_record' },
      { id: 'h4', type: 'expense', date: '2026-12-20 12:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: accB.id, currency: accB.currency, amount: 80, note: 'other_acc_record' },
    ];
    T.ui.homeMonth = '2026-12';
    APP.jumpToAccountTx(accA.id);

    const html = document.getElementById('app').textContent;
    assert.ok(html.includes('old_2025_record'), 'Should include 2025-08 transaction');
    assert.ok(html.includes('mid_2026_record'), 'Should include 2026-04 transaction');
    assert.ok(html.includes('dec_2026_record'), 'Should include 2026-12 transaction');
    assert.ok(!html.includes('other_acc_record'), 'Should exclude other account transactions');
    assert.equal(document.getElementById('open-entry-btn'), null, 'Focused detail view hides Quick Entry button');
    assert.equal(document.querySelector('.card.hero'), null, 'Focused detail view hides monthly summary hero');
    // Tapping Home tab returns to normal Home view with hero & quick entry button
    APP.setTab('home');
    assert.ok(document.getElementById('open-entry-btn'), 'Returning to Home restores Quick Entry button');
    assert.ok(document.querySelector('.card.hero'), 'Returning to Home restores monthly summary hero');
  } finally {
    app.close();
  }
});

test('9. Full JSON export/import preserves transactions, accounts, custom categories, and FX settings', async () => {
  const app = await loadApp();
  try {
    const { T } = app;
    T.state.baseCurrency = 'CNY';
    T.state.fx.audToCny = 4.75;
    T.state.accounts.push({ id: 'acc_custom', name: 'CommBank', currency: 'AUD', group: 'bank', archived: false, order: 9 });
    T.state.categories.expense.push({ id: 'ce_pet', name: '宠物', icon: '🐾', color: '#0d9488', children: ['猫粮', '玩具'] });
    T.state.transactions.push({
      id: 'tx_exp1', type: 'expense', date: '2026-12-22 09:00:00',
      cat1: '宠物', cat2: '猫粮', accountId: 'acc_custom', currency: 'AUD', amount: 65, note: 'Petbarn',
    });

    const exported = T.serializeSafe(T.state);
    const parsed = JSON.parse(exported);
    const restored = T.normalizeState(T.sanitizeForCloud(parsed));

    assert.equal(restored.baseCurrency, 'CNY');
    assert.equal(restored.fx.audToCny, 4.75);
    assert.ok(restored.accounts.some(a => a.name === 'CommBank' && a.currency === 'AUD'));
    assert.ok(restored.categories.expense.some(c => c.name === '宠物' && c.children.includes('猫粮')));
    assert.equal(restored.transactions.length, 1);
    assert.equal(restored.transactions[0].note, 'Petbarn');
  } finally {
    app.close();
  }
});

test('10. USD currency support across accounts, FX conversion, net worth, and cross-currency transfers', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $ } = app;
    T.state.fx.audToCny = 5.0;
    T.state.fx.audToUsd = 0.5; // clean math: 1 AUD = 0.5 USD -> 1 USD = 2 AUD = 10 CNY

    // Create a USD investment account with initial balance
    APP.openAccountModal(null);
    $('acc-name').value = 'IBKR 美股';
    $('acc-cur').value = 'USD';
    $('acc-grp').value = 'invest';
    $('acc-bal').value = '1000';
    APP.saveAccount('');

    const usdAcc = T.state.accounts.find(a => a.name === 'IBKR 美股');
    assert.ok(usdAcc);
    assert.equal(usdAcc.currency, 'USD');

    const nw = T.computeNetWorth('AUD');
    assert.equal(nw.usdTotal, 1000);
    assert.equal(nw.netWorth, 2000); // 1000 USD * 2 = 2000 AUD

    assert.equal(T.round2(T.convertAmount(100, 'USD', 'CNY', T.state.fx)), 1000);
    assert.equal(T.round2(T.convertAmount(1000, 'CNY', 'USD', T.state.fx)), 100);
  } finally {
    app.close();
  }
});

test('11. Editing an existing account balance automatically generates a balance adjustment (平账)', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $, document } = app;
    const acc = T.state.accounts[0];
    // Render accounts tab: rows should be clickable, have NO per-account icon badge, and have NO 平账 / 明细 buttons
    APP.setTab('accounts');
    const accTabText = document.getElementById('app').textContent;
    assert.ok(!accTabText.includes('⚖️ 平账'));
    assert.ok(!accTabText.includes('📋 明细'));
    assert.equal(document.querySelector('.acc-ico'), null);

    // Edit account balance -> automatically generates adjust transaction
    APP.openAccountModal(acc.id);
    $('acc-bal').value = '888.88';
    APP.saveAccount(acc.id);

    assert.equal(T.computeAccountBalances()[acc.id], 888.88);
    assert.equal(T.state.transactions[0].type, 'adjust');
  } finally {
    app.close();
  }
});

test('12. Subcategory icons can be customized and are displayed in entry modal and transaction rows', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $, document } = app;
    const food = T.state.categories.expense.find(c => c.name === '食品酒水');
    assert.equal(T.getSubCatIcon('expense', '食品酒水', '买菜做饭'), '🥬');

    // Edit subcategory icon & add a new subcategory with custom icon
    APP.openSubCatEditModal('expense', food.id, '买菜做饭');
    APP.pickSubCatIcon('🥗');
    APP.saveSubCat('expense', food.id, '买菜做饭');
    assert.equal(T.getSubCatIcon('expense', '食品酒水', '买菜做饭'), '🥗');

    // Record a transaction and verify transaction row displays subcategory icon (🥗) instead of parent icon (🍽️)
    APP.openEntryModal('expense');
    APP.selectEntryCat1('食品酒水');
    APP.selectEntryCat2('买菜做饭');
    APP.onEntryAmountInput('35');
    APP.submitEntry(false);

    const rowIcon = document.querySelector('.tx-item .tx-ico').textContent.trim();
    assert.equal(rowIcon, '🥗');
  } finally {
    app.close();
  }
});

test('13. Manual investment valuation updates Net Worth and P/L without polluting income/expense reports', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $ } = app;
    const bankAcc = T.state.accounts.find(a => a.currency === 'CNY');
    T.state.fx.audToCny = 5.0;

    // Create domestic fund account (manual invest mode)
    APP.openAccountModal(null);
    $('acc-name').value = '纳指基金';
    $('acc-cur').value = 'CNY';
    $('acc-grp').value = 'invest';
    $('acc-bal').value = '0';
    APP.saveAccount('');
    const fundAcc = T.state.accounts.find(a => a.name === '纳指基金');

    // Transfer 10,000 CNY from bank into fund
    T.state.transactions.push(
      { id: 't_seed', type: 'adjust', date: '2026-12-01 00:00:00', accountId: bankAcc.id, currency: 'CNY', amount: 10000, note: '' },
      { id: 't_buy', type: 'transfer', date: '2026-12-05 10:00:00', fromAccountId: bankAcc.id, toAccountId: fundAcc.id, currency: 'CNY', amount: 10000, toCurrency: 'CNY', toAmount: 10000, note: '' }
    );

    // Update current market value to 11,500 CNY (+1,500 valuation update)
    APP.openValuationModal(fundAcc.id);
    $('val-market').value = '11500';
    APP.saveValuation(fundAcc.id);

    // Account balance itself is updated to 11,500 via a dedicated 'valuation' transaction!
    assert.equal(T.computeAccountBalances()[fundAcc.id], 11500);
    const valTx = T.state.transactions.find(t => t.type === 'valuation' && t.accountId === fundAcc.id);
    assert.ok(valTx, 'Should create a valuation transaction');
    assert.equal(valTx.amount, 1500);

    const pf = T.computeInvestmentPortfolio('CNY');
    assert.equal(pf.totalValue, 11500);
    assert.equal(pf.totalCost, 10000);
    assert.equal(pf.totalPL, 1500);
    assert.equal(pf.totalPLPct, 15);

    // Net Worth reflects 11,500 CNY = 2,300 AUD
    assert.equal(T.computeNetWorth('AUD').netWorth, 2300);

    // Valuation transaction is HIDDEN from Home feed and monthly/quarterly/yearly reports!
    APP.setTab('home');
    assert.ok(!app.document.getElementById('app').textContent.includes('净值更新'), 'Valuation tx must NOT appear on Home tab');
    const periodTxs = T.filterTransactionsForPeriod('year', valTx.date.slice(0, 4), 'ALL');
    assert.ok(!periodTxs.some(t => t.type === 'valuation'), 'Valuation tx must NOT appear in period reports');
    const mSum = T.summarizeTransactions(T.state.transactions, 'AUD', T.state.fx);
    assert.equal(mSum.income, 0);
    assert.equal(mSum.expense, 0);

    // Clicking into the investment account DOES show the valuation transaction & post-update balance!
    APP.jumpToAccountTx(fundAcc.id);
    const detailText = app.document.getElementById('app').textContent;
    assert.ok(detailText.includes('净值更新'), 'Account detail view shows valuation update row');
    assert.ok(detailText.includes('余额 ¥11,500.00'), 'Account detail view shows updated running balance');
  } finally {
    app.close();
  }
});

test('14. US Stock holdings account calculates live quotes via Finnhub, isolates API key, and updates Net Worth', async () => {
  const mockFetch = async (url) => {
    if (url.includes('symbol=NVDA')) return { ok: true, status: 200, async json() { return { c: 150.0, dp: 2.5 }; } };
    if (url.includes('symbol=VOO'))  return { ok: true, status: 200, async json() { return { c: 550.0, dp: -0.4 }; } };
    return { ok: false, status: 404 };
  };
  const app = await loadApp({ fetch: mockFetch });
  try {
    const { T, APP, $ } = app;
    T.state.fx.audToUsd = 0.5; // 1 USD = 2 AUD

    // Create USD brokerage account in holdings mode with $200 cash
    APP.openInvestAccountModal();
    $('acc-name').value = 'IBKR 美股';
    $('acc-cur').value = 'USD';
    $('acc-grp').value = 'invest';
    $('acc-invest-mode').value = 'holdings';
    $('acc-bal').value = '200';
    APP.saveAccount('');
    const ibkr = T.state.accounts.find(a => a.name === 'IBKR 美股');
    assert.equal(ibkr.investMode, 'holdings');

    // Add 2 holdings: 10 NVDA @ $100, 2 VOO @ $500
    APP.openHoldingModal(ibkr.id, null);
    $('hold-sym').value = 'nvda';
    $('hold-name').value = '英伟达';
    $('hold-shares').value = '10';
    $('hold-cost').value = '100';
    $('hold-price').value = '';
    APP.saveHolding(ibkr.id, '');

    APP.openHoldingModal(ibkr.id, null);
    $('hold-sym').value = 'VOO';
    $('hold-name').value = '标普500';
    $('hold-shares').value = '2';
    $('hold-cost').value = '500';
    $('hold-price').value = '';
    APP.saveHolding(ibkr.id, '');

    // Set Finnhub key (isolated from cloud JSON) and refresh live prices
    T.setFinnhubKey('demo_finnhub_secret');
    await APP.refreshStockPrices();

    // Holdings value: 10*150 + 2*550 = 1500 + 1100 = 2600 USD; + $200 cash = $2800 USD = 5600 AUD
    const pf = T.computeInvestmentPortfolio('USD');
    assert.equal(pf.totalValue, 2800);
    assert.equal(pf.totalCost, 2200); // $200 cash + $1000 + $1000
    assert.equal(pf.totalPL, 600);
    assert.equal(T.computeNetWorth('AUD').netWorth, 5600);

    // Ensure Finnhub key is NEVER inside serialized cloud state, while holdings ARE preserved
    const exported = T.serializeSafe(T.state);
    assert.ok(!exported.includes('demo_finnhub_secret'));
    const restored = T.normalizeState(JSON.parse(exported));
    const rIbkr = restored.accounts.find(a => a.name === 'IBKR 美股');
    assert.equal(rIbkr.holdings.length, 2);
    assert.equal(rIbkr.holdings[0].price, 150);

    // 1. Update brokerage cash as principal adjustment ($200 -> $500)
    APP.openBrokerCashModal(ibkr.id);
    APP.setBrokerCashMode('adjust');
    $('broker-cash-inp').value = '500';
    APP.saveBrokerCash(ibkr.id);
    assert.equal(T.computeInvestmentPortfolio('USD').totalValue, 3100); // $500 cash + $2600 holdings
    assert.equal(T.computeInvestmentPortfolio('USD').totalCost, 2500);
    assert.equal(T.computeInvestmentPortfolio('USD').totalPL, 600);

    // 2. Update brokerage cash with interest earned ($500 -> $525 -> +$25 利息收入)
    APP.openBrokerCashModal(ibkr.id);
    APP.setBrokerCashMode('interest');
    $('broker-cash-inp').value = '525';
    APP.saveBrokerCash(ibkr.id);
    const pfAfterInt = T.computeInvestmentPortfolio('USD');
    assert.equal(pfAfterInt.totalValue, 3125); // $525 cash + $2600 holdings
    assert.equal(pfAfterInt.totalCost, 2500);  // Principal stays $2500 (interest is profit, not cost!)
    assert.equal(pfAfterInt.totalPL, 625);     // $600 stock profit + $25 cash interest
    assert.equal(T.state.transactions[0].type, 'income');
    assert.equal(T.state.transactions[0].cat2, '利息收入');
    assert.equal(T.state.transactions[0].amount, 25);

    // Render Investments tab without errors
    APP.setTab('investments');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('15. Full brokerage flow: transfer into cash -> buy/add shares (加仓) -> sell shares (减仓) conserves cost & P/L', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $ } = app;
    const audBank = T.state.accounts.find(a => a.currency === 'AUD');
    T.state.fx.audToUsd = 0.5; // 1 AUD = 0.5 USD

    // Seed AUD bank with 4000 AUD
    T.state.transactions.push({ id: 'b0', type: 'adjust', date: '2026-12-01 00:00:00', accountId: audBank.id, currency: 'AUD', amount: 4000, note: 'init' });

    // Create USD brokerage account (holdings mode, 0 initial cash)
    APP.openInvestAccountModal();
    $('acc-name').value = 'IBKR';
    $('acc-cur').value = 'USD';
    $('acc-grp').value = 'invest';
    $('acc-invest-mode').value = 'holdings';
    $('acc-bal').value = '0';
    APP.saveAccount('');
    const ibkr = T.state.accounts.find(a => a.name === 'IBKR');

    // Step 1: Transfer 4000 AUD -> IBKR (USD) => lands as $2000 USD cash!
    APP.openEntryModal('transfer');
    APP.setEntryField('fromAccountId', audBank.id);
    APP.setEntryField('toAccountId', ibkr.id);
    APP.onEntryAmountInput('4000');
    APP.submitEntry(false);
    assert.equal(T.computeAccountBalances()[ibkr.id], 2000);
    assert.equal(T.computeInvestmentPortfolio('USD').totalValue, 2000);

    // Step 2: Open new holding (10 NVDA @ $100) deducting from cash
    APP.openHoldingModal(ibkr.id, null);
    $('hold-sym').value = 'NVDA';
    $('hold-shares').value = '10';
    $('hold-cost').value = '100';
    $('hold-price').value = '130';
    $('hold-deduct-cash').checked = true;
    APP.saveHolding(ibkr.id, '');
    assert.equal(T.computeAccountBalances()[ibkr.id], 1000); // $2000 - $1000
    assert.equal(T.computeInvestmentPortfolio('USD').totalCost, 2000);
    assert.equal(T.computeInvestmentPortfolio('USD').totalValue, 2300); // $1000 cash + 10*$130
    assert.equal(T.computeInvestmentPortfolio('USD').totalPL, 300);

    // Step 3: Buy more shares (加仓 5 NVDA @ $130 = $650 from cash)
    const nvda = ibkr.holdings[0];
    APP.openTradeModal(ibkr.id, nvda.id, 'buy');
    $('trade-shares').value = '5';
    $('trade-price').value = '130';
    $('trade-fee').value = '0';
    APP.executeTrade(ibkr.id, nvda.id);
    assert.equal(nvda.shares, 15);
    assert.equal(nvda.avgCost, 110); // (1000 + 650) / 15 = 110
    assert.equal(T.computeAccountBalances()[ibkr.id], 350); // $1000 - $650
    // Conservation check: totalCost still $2000, totalValue still $2300, totalPL still +$300!
    assert.equal(T.computeInvestmentPortfolio('USD').totalCost, 2000);
    assert.equal(T.computeInvestmentPortfolio('USD').totalValue, 2300);
    assert.equal(T.computeInvestmentPortfolio('USD').totalPL, 300);

    // Step 4: Sell 5 shares @ $130 -> returns $550 cost + $100 realized profit via valuation (NOT daily income report!)
    APP.openTradeModal(ibkr.id, nvda.id, 'sell');
    $('trade-shares').value = '5';
    $('trade-price').value = '130';
    $('trade-fee').value = '0';
    APP.executeTrade(ibkr.id, nvda.id);
    assert.equal(nvda.shares, 10);
    assert.equal(T.computeAccountBalances()[ibkr.id], 1000); // $350 + $650
    assert.equal(T.computeInvestmentPortfolio('USD').totalCost, 2000);
    assert.equal(T.computeInvestmentPortfolio('USD').totalValue, 2300);
    assert.equal(T.computeInvestmentPortfolio('USD').totalPL, 300); // $200 unrealized + $100 realized
    assert.equal(T.summarizeTransactions(T.state.transactions, 'USD', T.state.fx).income, 0, 'Stock sell gain must NOT pollute daily income report');

    // Step 5: Sell remaining 10 shares at a LOSS @ $80 (cost $1100, proceeds $800, loss -$300)
    APP.openTradeModal(ibkr.id, nvda.id, 'sell');
    $('trade-shares').value = '10';
    $('trade-price').value = '80';
    $('trade-fee').value = '0';
    APP.executeTrade(ibkr.id, nvda.id);
    assert.equal(ibkr.holdings.length, 0);
    assert.equal(T.computeAccountBalances()[ibkr.id], 1800); // $1000 + $800
    assert.equal(T.computeInvestmentPortfolio('USD').totalCost, 2000, 'Principal cost conserved on loss sell');
    assert.equal(T.computeInvestmentPortfolio('USD').totalValue, 1800);
    assert.equal(T.computeInvestmentPortfolio('USD').totalPL, -200, 'Net realized P/L (+$100 - $300 = -$200) strictly preserved');
    assert.equal(T.summarizeTransactions(T.state.transactions, 'USD', T.state.fx).expense, 0, 'Stock sell loss must NOT pollute daily expense report');
  } finally {
    app.close();
  }
});

test('16. Property investment: 4-field cost vs equity P/L, mortgage repayment, valuation log, and toggle', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $, document } = app;
    const cnyBank = T.state.accounts.find(a => a.currency === 'CNY');
    T.state.baseCurrency = 'CNY';

    // Historical bank seed + rental income
    T.state.transactions = [
      { id: 'c0', type: 'adjust', date: '2025-10-01 00:00:00', accountId: cnyBank.id, currency: 'CNY', amount: 20000, note: '' },
      { id: 'r1', type: 'income', date: '2026-09-27 10:00:00', cat1: '职业收入', cat2: '经营所得', accountId: cnyBank.id, currency: 'CNY', amount: 20000, note: '房租' },
    ];
    assert.equal(T.computeAccountBalances()[cnyBank.id], 40000);

    // Create property account with ONLY the 4 required fields (no purchasePrice/cost input!)
    // Value 3,300,000, Mortgage 1,200,000 -> Equity = 2,100,000
    // Paid Principal (incl. down payment) 1,500,000 + Paid Interest 300,000 -> Total Invested = 1,800,000
    // P/L = 2,100,000 - 1,800,000 = +300,000 (+16.67%)
    APP.openInvestAccountModal();
    $('acc-name').value = '国内房产';
    $('acc-cur').value = 'CNY';
    $('acc-grp').value = 'invest';
    $('acc-invest-mode').value = 'property';
    APP.onAccountGroupChange('invest');
    assert.equal($('acc-prop-cost'), null, 'Purchase cost field should be removed');
    $('acc-prop-val').value = '3300000';
    $('acc-prop-mort').value = '1200000';
    $('acc-prop-prin').value = '1500000';
    $('acc-prop-intr').value = '300000';
    APP.saveAccount('');
    const prop = T.state.accounts.find(a => a.name === '国内房产');
    assert.equal(prop.investMode, 'property');

    // Initial property setup must NOT change bank balance, AND underlying property balance === equity (估值 - 房贷)!
    assert.equal(T.computeAccountBalances()[cnyBank.id], 40000);
    assert.equal(T.computeAccountBalances()[prop.id], 2100000, 'Underlying stored property balance must equal equity (3.3M - 1.2M)');
    const ps0 = T.getPropertyStats(prop);
    assert.equal(ps0.equity, 2100000);
    assert.equal(ps0.totalInvested, 1800000);
    assert.equal(ps0.pl, 300000);
    assert.equal(ps0.plPct, 16.67);

    // Portfolio & Net Worth with/without property
    assert.equal(T.computeNetWorth('CNY').netWorth, 2140000); // 40000 + 2100000
    APP.toggleIncludeProperty();
    assert.equal(T.computeNetWorth('CNY').netWorth, 40000);
    APP.toggleIncludeProperty();
    assert.equal(T.computeNetWorth('CNY').netWorth, 2140000);

    // Pay mortgage: 4000 principal (transfer -> NOT expense) + 2000 interest (expense) from cnyBank
    // Equity increases by +4000 (2,104,000), Total Invested increases by +6000 (1,806,000) -> P/L = +298,000!
    APP.openMortgagePayModal(prop.id);
    $('mpay-from').value = cnyBank.id;
    $('mpay-prin').value = '4000';
    $('mpay-int').value = '2000';
    APP.executeMortgagePay(prop.id);

    assert.equal(T.computeAccountBalances()[cnyBank.id], 34000); // 40000 - 6000
    assert.equal(T.computeAccountBalances()[prop.id], 2104000, 'Underlying property balance stays synced with equity after principal repayment');
    const ps1 = T.getPropertyStats(prop);
    assert.equal(ps1.mortgage, 1196000);
    assert.equal(ps1.equity, 2104000);
    assert.equal(ps1.paidPrincipalTotal, 1504000);
    assert.equal(ps1.paidInterestTotal, 302000);
    assert.equal(ps1.totalInvested, 1806000);
    assert.equal(ps1.pl, 298000);
    assert.equal(T.computeNetWorth('CNY').netWorth, 2138000); // Only decreased by 2000 interest!

    // Update property valuation (+100,000 -> 3,400,000) -> updates underlying balance to 2,204,000 without breaking mortgage!
    APP.openPropertyValModal(prop.id);
    assert.equal($('pval-cost'), null, 'Update modal should only have the 4 fields');
    $('pval-market').value = '3400000';
    APP.savePropertyVal(prop.id);

    const ps2 = T.getPropertyStats(prop);
    assert.equal(ps2.mortgage, 1196000, 'Valuation update must NOT alter remaining mortgage');
    assert.equal(ps2.paidPrincipalTotal, 1504000, 'Valuation update must NOT alter paid principal');
    assert.equal(ps2.equity, 2204000);
    assert.equal(ps2.pl, 398000);
    assert.equal(T.computeAccountBalances()[prop.id], 2204000, 'Underlying property balance updates to 2,204,000 (估值 - 房贷)');
    assert.ok(T.state.transactions.some(t => t.type === 'valuation' && t.accountId === prop.id && t.amount === 100000));

    // Entry modal visual account picker shows updated property balance (¥2,204,000.00)!
    APP.openEntryModal();
    APP.openAccountPicker('accountId', 'expense');
    assert.ok(document.getElementById('modal-root').textContent.includes('¥2,204,000.00'));
    APP.closeModal();

    // Hidden from Home tab, visible in Property detail view with running balance!
    APP.setTab('home');
    assert.ok(!document.getElementById('app').textContent.includes('净值更新'));
    APP.jumpToAccountTx(prop.id);
    const propDetailTxt = document.getElementById('app').textContent;
    assert.ok(propDetailTxt.includes('净值更新'));
    assert.ok(propDetailTxt.includes('余额 ¥2,204,000.00'));

    // Render Investments & Accounts tabs cleanly and verify P/L + % shows on property card
    APP.setTab('investments');
    assert.ok(document.getElementById('app').textContent.includes('+¥398,000.00'));
    APP.setTab('accounts');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('17. Report subcategory drilldown jumps to matching period transactions (month, quarter, year)', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    const acc = T.state.accounts[0];
    T.state.transactions = [
      { id: 'sal_jan1', type: 'income', date: '2026-01-05 09:00:00', cat1: '职业收入', cat2: '工资收入', accountId: acc.id, currency: 'AUD', amount: 3000, note: 'jan_pay_1' },
      { id: 'sal_jan2', type: 'income', date: '2026-01-12 09:00:00', cat1: '职业收入', cat2: '工资收入', accountId: acc.id, currency: 'AUD', amount: 3000, note: 'jan_pay_2' },
      { id: 'sal_jan3', type: 'income', date: '2026-01-19 09:00:00', cat1: '职业收入', cat2: '工资收入', accountId: acc.id, currency: 'AUD', amount: 3000, note: 'jan_pay_3' },
      { id: 'sal_jan4', type: 'income', date: '2026-01-26 09:00:00', cat1: '职业收入', cat2: '工资收入', accountId: acc.id, currency: 'AUD', amount: 3000, note: 'jan_pay_4' },
      { id: 'bon_jan1', type: 'income', date: '2026-01-28 09:00:00', cat1: '职业收入', cat2: '奖金收入', accountId: acc.id, currency: 'AUD', amount: 1500, note: 'jan_bonus' },
      { id: 'sal_feb1', type: 'income', date: '2026-02-05 09:00:00', cat1: '职业收入', cat2: '工资收入', accountId: acc.id, currency: 'AUD', amount: 3100, note: 'feb_pay_1' },
      { id: 'sal_2025', type: 'income', date: '2025-12-20 09:00:00', cat1: '职业收入', cat2: '工资收入', accountId: acc.id, currency: 'AUD', amount: 2900, note: 'y2025_pay' },
    ];

    // Monthly report for 2026-01 -> click 工资收入 -> shows only the 4 Jan salary entries
    APP.setTab('reports');
    T.ui.report.granularity = 'month';
    T.ui.report.monthKey = '2026-01';
    T.ui.report.mode = 'income';
    T.ui.report.selectedCat = '职业收入';
    T.render();
    assert.ok(document.getElementById('app').innerHTML.includes('jumpToReportSubcat'));

    APP.jumpToReportSubcat('income', '职业收入', '工资收入');
    assert.equal(T.ui.tab, 'home');
    assert.equal(document.getElementById('open-entry-btn'), null, 'Report drilldown hides Quick Entry button');
    assert.equal(document.querySelector('.card.hero'), null, 'Report drilldown hides monthly summary hero');
    let html = document.getElementById('app').textContent;
    assert.ok(html.includes('2026年1月'));
    assert.ok(html.includes('共 4 笔'));
    assert.ok(html.includes('jan_pay_1') && html.includes('jan_pay_4'));
    assert.ok(!html.includes('jan_bonus'), 'Should exclude different subcategory');
    assert.ok(!html.includes('feb_pay_1'), 'Should exclude other months');
    assert.ok(!html.includes('y2025_pay'), 'Should exclude previous year');

    // Return to report -> switch to yearly 2026 -> drill into 工资收入 -> shows all 5 entries in 2026
    APP.returnToReport();
    assert.equal(T.ui.tab, 'reports');
    T.ui.report.granularity = 'year';
    T.ui.report.yearKey = '2026';
    APP.jumpToReportSubcat('income', '职业收入', '工资收入');
    html = document.getElementById('app').textContent;
    assert.ok(html.includes('2026年'));
    assert.ok(html.includes('共 5 笔'));
    assert.ok(html.includes('jan_pay_1') && html.includes('feb_pay_1'));
    assert.ok(!html.includes('y2025_pay'), 'Should exclude 2025 entry in 2026 yearly drilldown');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('18. Account detail view displays accurate post-transaction running balance on every row', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    const audAcc = T.state.accounts.find(a => a.currency === 'AUD');
    const cnyAcc = T.state.accounts.find(a => a.currency === 'CNY');
    T.state.transactions = [
      // Stored newest-first (as unshift does), including two entries with identical timestamp
      { id: 't5', type: 'expense',  date: '2026-03-03 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: audAcc.id, currency: 'AUD', amount: 30, note: 'same_sec_second' },
      { id: 't4', type: 'income',   date: '2026-03-03 10:00:00', cat1: '职业收入', cat2: '工资收入', accountId: audAcc.id, currency: 'AUD', amount: 200, note: 'same_sec_first' },
      { id: 't3', type: 'transfer', date: '2026-03-02 10:00:00', fromAccountId: cnyAcc.id, toAccountId: audAcc.id, currency: 'CNY', amount: 469, toCurrency: 'AUD', toAmount: 100, note: 'fx_in' },
      { id: 't2', type: 'expense',  date: '2026-03-01 12:00:00', cat1: '食品酒水', cat2: '早午晚餐', accountId: audAcc.id, currency: 'AUD', amount: 50, note: 'lunch' },
      { id: 't1', type: 'adjust',   date: '2026-03-01 00:00:00', accountId: audAcc.id, currency: 'AUD', amount: 1000, note: 'opening' },
    ];

    const running = T.computeAccountRunningBalances(audAcc.id);
    assert.equal(running.t1, 1000);
    assert.equal(running.t2, 950);
    assert.equal(running.t3, 1050);
    assert.equal(running.t4, 1250);
    assert.equal(running.t5, 1220);
    assert.equal(running.t5, T.computeAccountBalances()[audAcc.id]);

    APP.jumpToAccountTx(audAcc.id);
    const html = document.getElementById('app').textContent;
    assert.ok(html.includes('余额 A$1,220.00'));
    assert.ok(html.includes('余额 A$1,250.00'));
    assert.ok(html.includes('余额 A$1,050.00'));
    assert.ok(html.includes('余额 A$950.00'));
    assert.ok(html.includes('余额 A$1,000.00'));
    assert.ok(html.includes('+A$100.00'), 'Incoming cross-currency transfer shows credited AUD amount');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('19. Automatic two-person cloud sync merges concurrent edits & tombstones without overwriting', async () => {
  let gistRev = 1;
  const fakeCloud = {
    id: 'gist_shared_99',
    updated_at: '2026-12-23T01:00:00Z',
    content: '',
  };
  const mockFetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'PATCH' && url.includes(fakeCloud.id)) {
      const body = JSON.parse(init.body);
      fakeCloud.content = body.files['simple_ledger_sync_data.json'].content;
      gistRev++;
      fakeCloud.updated_at = `2026-12-23T01:0${gistRev}:00Z`;
      return { ok: true, status: 200, async json() { return { id: fakeCloud.id, updated_at: fakeCloud.updated_at }; } };
    }
    if (method === 'GET' && url.includes('/gists?')) {
      return { ok: true, status: 200, async json() { return [{ id: fakeCloud.id, url: 'https://api.github.com/gists/' + fakeCloud.id, files: { 'simple_ledger_sync_data.json': {} } }]; } };
    }
    if (method === 'GET' && url.includes(fakeCloud.id)) {
      return {
        ok: true, status: 200,
        async json() {
          return {
            id: fakeCloud.id,
            updated_at: fakeCloud.updated_at,
            files: { 'simple_ledger_sync_data.json': { content: fakeCloud.content } },
          };
        },
      };
    }
    throw new Error('Unexpected fetch: ' + method + ' ' + url);
  };

  // Seed shared cloud Gist with initial base state (tx_base + tx_old)
  const appA = await loadApp({ fetch: mockFetch });
  const appB = await loadApp({ fetch: mockFetch });
  const appC = await loadApp({ fetch: mockFetch });
  try {
    const accId = appA.T.state.accounts[0].id;
    const baseState = appA.T.normalizeState({
      ...appA.T.state,
      meta: { updatedAt: 1000 },
      transactions: [
        { id: 'tx_base', type: 'expense', date: '2026-12-20 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: accId, currency: 'AUD', amount: 40, note: 'orig_note', updatedAt: 1000 },
        { id: 'tx_old',  type: 'expense', date: '2026-12-19 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: accId, currency: 'AUD', amount: 15, note: 'to_be_deleted', updatedAt: 1000 },
      ],
    });
    fakeCloud.content = appA.T.serializeSafe(baseState);

    // Both A and B sync the same starting snapshot
    appA.T.setGhAuth({ token: 'ghp_sharedtoken12345678901234567890', id: fakeCloud.id });
    appB.T.setGhAuth({ token: 'ghp_sharedtoken12345678901234567890', id: fakeCloud.id });
    await appA.T.pullGist(false);
    await appB.T.pullGist(false);

    // Person A adds tx_a and updates tx_base -> pushes to cloud
    const tsA = Date.now() + 100;
    appA.T.state.transactions.unshift({
      id: 'tx_a', type: 'expense', date: '2026-12-23 11:00:00', cat1: '食品酒水', cat2: '早午晚餐', accountId: accId, currency: 'AUD', amount: 22, note: 'from_person_A', updatedAt: tsA,
    });
    const baseOnA = appA.T.state.transactions.find(t => t.id === 'tx_base');
    baseOnA.amount = 45;
    baseOnA.note = 'edited_by_A';
    baseOnA.updatedAt = tsA;
    appA.T.state.meta.updatedAt = tsA;
    await appA.T.pushGist(true);

    // Person B (WITHOUT pulling A's edits first!) adds tx_b and deletes tx_old -> pushes
    const tsB = Date.now() + 200;
    appB.T.state.transactions.unshift({
      id: 'tx_b', type: 'income', date: '2026-12-23 12:00:00', cat1: '职业收入', cat2: '工资收入', accountId: accId, currency: 'AUD', amount: 500, note: 'from_person_B', updatedAt: tsB,
    });
    appB.APP.deleteTx('tx_old'); // records tombstone!
    await appB.T.pushGist(true);

    // Person B's local state AND cloud must now have tx_a, tx_b, edited tx_base, and NOT tx_old!
    const idsOnB = Array.from(appB.T.state.transactions.map(t => t.id)).sort();
    assert.deepEqual(idsOnB, ['tx_a', 'tx_b', 'tx_base']);
    assert.equal(appB.T.state.transactions.find(t => t.id === 'tx_base').amount, 45);
    assert.equal(appB.T.state.transactions.find(t => t.id === 'tx_base').note, 'edited_by_A');

    // Person A re-opens / auto-pulls -> immediately receives tx_b and sees tx_old deleted!
    await appA.T.pullGist(true);
    const idsOnA = Array.from(appA.T.state.transactions.map(t => t.id)).sort();
    assert.deepEqual(idsOnA, ['tx_a', 'tx_b', 'tx_base']);

    // Fresh Device C with only Token (empty default ledger) auto-pulls -> adopts cloud without duplicating default accounts
    appC.T.setGhAuth({ token: 'ghp_sharedtoken12345678901234567890' });
    await appC.T.pullGist(true);
    assert.equal(appC.T.getGhAuth().id, fakeCloud.id);
    assert.deepEqual(Array.from(appC.T.state.transactions.map(t => t.id)).sort(), ['tx_a', 'tx_b', 'tx_base']);
    assert.equal(appC.T.state.accounts.length, appA.T.state.accounts.length);
  } finally {
    appA.close();
    appB.close();
    appC.close();
  }
});

test('20. Accounts tab asset allocation groups non-invest by 1st-level category and lists invest accounts individually', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    T.state.baseCurrency = 'AUD';
    T.state.accounts = [
      { id: 'b1', name: 'Bank One', currency: 'AUD', group: 'bank', archived: false, order: 0 },
      { id: 'b2', name: 'Bank Two', currency: 'AUD', group: 'bank', archived: false, order: 1 },
      { id: 'w1', name: '微信余额', currency: 'AUD', group: 'wallet', archived: false, order: 2 },
      { id: 'i1', name: '招行理财', currency: 'AUD', group: 'invest', investMode: 'manual', archived: false, order: 3 },
      { id: 'p1', name: '我的房产', currency: 'AUD', group: 'invest', investMode: 'property', propertyValue: 5000, mortgageBase: 1000, paidPrincipalInit: 3000, paidInterestInit: 500, archived: false, order: 4 },
    ];
    T.state.transactions = [
      { id: 't1', type: 'adjust', date: '2026-01-01 00:00:00', accountId: 'b1', currency: 'AUD', amount: 1500, note: '' },
      { id: 't2', type: 'adjust', date: '2026-01-01 00:00:00', accountId: 'b2', currency: 'AUD', amount: 1500, note: '' },
      { id: 't3', type: 'adjust', date: '2026-01-01 00:00:00', accountId: 'w1', currency: 'AUD', amount: 1000, note: '' },
      { id: 't4', type: 'adjust', date: '2026-01-01 00:00:00', accountId: 'i1', currency: 'AUD', amount: 2000, note: '' },
    ];
    // Total assets in allocation = Bank 3000 (30%) + Wallet 1000 (10%) + 招行理财 2000 (20%) + 我的房产 4000 (40%) = 10,000
    APP.setTab('accounts');
    const htmlWithProp = document.getElementById('app').textContent;
    assert.ok(htmlWithProp.includes('资产分布'));
    assert.ok(htmlWithProp.includes('我的房产 40%'));
    assert.ok(htmlWithProp.includes('银行储蓄 30%'));
    assert.ok(htmlWithProp.includes('招行理财 20%'));
    assert.ok(htmlWithProp.includes('电子钱包 / 现金 10%'));
    assert.ok(!htmlWithProp.includes('Bank One 15%'), 'Individual bank accounts should be grouped under 银行储蓄');

    // Toggle off property -> Total = 6,000 -> Bank 50%, 招行理财 33.33%, Wallet 16.67%
    APP.toggleIncludeProperty();
    const htmlNoProp = document.getElementById('app').textContent;
    assert.ok(!htmlNoProp.includes('我的房产'));
    assert.ok(htmlNoProp.includes('银行储蓄 50%'));
    assert.ok(htmlNoProp.includes('招行理财 33.33%'));
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('21. Tax offset toggle excludes 补税 from expenses and deducts from income while conserving net cashflow', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    const acc = T.state.accounts[0];
    T.state.baseCurrency = 'AUD';
    T.state.transactions = [
      { id: 'i1', type: 'income',  date: '2026-10-05 10:00:00', cat1: '职业收入', cat2: '工资收入', accountId: acc.id, currency: 'AUD', amount: 10000, note: 'salary' },
      { id: 'e1', type: 'expense', date: '2026-10-10 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: acc.id, currency: 'AUD', amount: 2000,  note: 'groceries' },
      { id: 't1', type: 'expense', date: '2026-10-16 10:00:00', cat1: '居家生活', cat2: '补税',     accountId: acc.id, currency: 'AUD', amount: 3000,  note: 'ATO_tax' },
    ];

    // Default (taxOffsetIncome = true): Expense = 2000, Net Income = 7000 (10000 - 3000), Net = 5000, Savings Rate = 5000/7000 = 71.43%
    assert.equal(T.state.taxOffsetIncome, true);
    const sumOffset = T.summarizeTransactions(T.state.transactions, 'AUD', T.state.fx);
    assert.equal(sumOffset.expense, 2000);
    assert.equal(sumOffset.grossIncome, 10000);
    assert.equal(sumOffset.taxOffset, 3000);
    assert.equal(sumOffset.income, 7000);
    assert.equal(sumOffset.net, 5000);
    assert.equal(sumOffset.savingsRate, 71.43);

    // Expense breakdown excludes 补税
    const expBdOffset = T.buildCategoryBreakdown(T.state.transactions, 'expense', 'AUD', T.state.fx);
    assert.equal(expBdOffset.total, 2000);
    assert.ok(!expBdOffset.items.some(i => i.name === '居家生活'));

    // Toggle to raw expense mode (taxOffsetIncome = false): Expense = 5000, Income = 10000, Net STILL 5000!
    APP.toggleTaxOffset();
    assert.equal(T.state.taxOffsetIncome, false);
    const sumRaw = T.summarizeTransactions(T.state.transactions, 'AUD', T.state.fx);
    assert.equal(sumRaw.expense, 5000);
    assert.equal(sumRaw.income, 10000);
    assert.equal(sumRaw.net, 5000, 'Net cashflow MUST be conserved identically across both modes');
    assert.equal(sumRaw.savingsRate, 50);

    // Toggle back ON, verify Report UI + jumpToReportTax drilldown + negative monthly income safety
    APP.toggleTaxOffset();
    APP.setTab('reports');
    T.ui.report.granularity = 'month';
    T.ui.report.monthKey = '2026-10';
    for (const m of ['expense', 'income', 'summary']) {
      APP.setReportMode(m);
    }
    assert.ok(document.getElementById('app').textContent.includes('补税抵收入'));
    assert.ok(document.getElementById('app').textContent.includes('A$3,000.00'));

    APP.jumpToReportTax();
    const drillTxt = document.getElementById('app').textContent;
    assert.ok(drillTxt.includes('ATO_tax'));
    assert.ok(!drillTxt.includes('groceries'));

    // Extreme month where tax > monthly income still renders SVG charts with 0 errors
    T.state.transactions.push({ id: 't2', type: 'expense', date: '2026-10-20 10:00:00', cat1: '居家生活', cat2: '补税', accountId: acc.id, currency: 'AUD', amount: 15000, note: 'big_tax' });
    APP.returnToReport();
    APP.setReportMode('income');
    APP.setReportMode('summary');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('22. Investment XIRR solver handles exact 1-year return, DCA weighting, <30d guard, and per-account badges', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    // Pure XIRR math checks
    // 1. Exact 1-year (365 days): -10000 on 2025-01-01 -> +11000 on 2026-01-01 = +10.00%
    assert.equal(T.computeXIRR([{ date: '2025-01-01', cf: -10000 }, { date: '2026-01-01', cf: 11000 }]), 10);
    // 2. Negative return: -10000 -> +8000 over 1 year = -20.00%
    assert.equal(T.computeXIRR([{ date: '2025-01-01', cf: -10000 }, { date: '2026-01-01', cf: 8000 }]), -20);
    // 3. DCA (halfway deposit): -10000 on Jan 1, -10000 on Jul 2, +21500 on next Jan 1 -> XIRR > simple 7.5% (~10.1%)
    const dcaXirr = T.computeXIRR([
      { date: '2025-01-01', cf: -10000 },
      { date: '2025-07-02', cf: -10000 },
      { date: '2026-01-01', cf: 21500 },
    ]);
    assert.ok(dcaXirr > 9.8 && dcaXirr < 10.5, `Expected DCA XIRR ~10.1%, got ${dcaXirr}`);
    // 4. <30 day guard returns null (never shows misleading +5000% annualized spike)
    assert.equal(T.computeXIRR([{ date: '2026-12-01', cf: -10000 }, { date: '2026-12-15', cf: 10500 }]), null);

    // Real manual fund account held 1 year -> shows 年化 badge on Investments tab
    const bank = T.state.accounts[0];
    T.state.accounts.push({ id: 'inv_m', name: '兴业定投', currency: 'CNY', group: 'invest', investMode: 'manual', order: 10 });
    T.state.accounts.push({ id: 'inv_p', name: '自住房产', currency: 'CNY', group: 'invest', investMode: 'property', propertyValue: 3000000, mortgageBase: 1000000, paidPrincipalInit: 1500000, paidInterestInit: 200000, order: 11 });
    T.state.transactions.push(
      { id: 't_in', type: 'transfer', date: '2025-12-23 10:00:00', fromAccountId: bank.id, toAccountId: 'inv_m', currency: 'CNY', amount: 10000, toCurrency: 'CNY', toAmount: 10000, note: '' },
      { id: 't_val', type: 'valuation', date: '2026-12-23 10:00:00', accountId: 'inv_m', currency: 'CNY', amount: 1000, note: '更新净值' },
      { id: 't_pv', type: 'valuation', date: '2026-12-23 10:00:00', accountId: 'inv_p', currency: 'CNY', amount: 2000000, note: 'init' },
    );
    const pf = T.computeInvestmentPortfolio('CNY');
    const manD = pf.details.find(d => d.acc.id === 'inv_m');
    const propD = pf.details.find(d => d.acc.id === 'inv_p');
    assert.ok(manD.xirr !== null && Math.abs(manD.xirr - 10) < 0.3, `Expected ~10% XIRR, got ${manD.xirr}`);
    assert.equal(propD.xirr, null, 'Property with pre-ledger init principal should not fabricate distorted XIRR');

    APP.setTab('investments');
    const txt = document.getElementById('app').textContent;
    assert.ok(txt.includes('收益趋势与年化'));
    assert.ok(txt.includes('估算年化'), 'Card displays annualized badge');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('23. Monthly investment P/L curve excludes principal deposits, follows property toggle, and switches views', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    const bank = T.state.accounts[0];
    T.state.baseCurrency = 'CNY';
    T.state.fx.audToCny = 5.0;
    T.state.accounts.push(
      { id: 'inv_f', name: '纳指定投', currency: 'CNY', group: 'invest', investMode: 'manual', order: 10 },
      { id: 'inv_h', name: '投资房', currency: 'CNY', group: 'invest', investMode: 'property', propertyValue: 2200000, mortgageBase: 1000000, paidPrincipalInit: 1000000, paidInterestInit: 0, order: 11 },
    );
    const curM = T.nowDateTimeStr ? '' : '';
    const nowY = new Date().getFullYear(), nowM = String(new Date().getMonth() + 1).padStart(2, '0');
    const curMonth = `${nowY}-${nowM}`;
    const m1 = T.shiftMonth(curMonth, -2), m2 = T.shiftMonth(curMonth, -1), m3 = curMonth;
    T.state.transactions.push(
      { id: 'f1', type: 'transfer', date: `${m1}-05 10:00:00`, fromAccountId: bank.id, toAccountId: 'inv_f', currency: 'CNY', amount: 10000, toCurrency: 'CNY', toAmount: 10000, note: '定投' },
      { id: 'f2', type: 'valuation', date: `${m1}-28 10:00:00`, accountId: 'inv_f', currency: 'CNY', amount: 500, note: 'm1涨' },
      { id: 'f3', type: 'transfer', date: `${m2}-05 10:00:00`, fromAccountId: bank.id, toAccountId: 'inv_f', currency: 'CNY', amount: 5000, toCurrency: 'CNY', toAmount: 5000, note: '加仓不应算盈亏' },
      { id: 'f4', type: 'valuation', date: `${m2}-28 10:00:00`, accountId: 'inv_f', currency: 'CNY', amount: -200, note: 'm2回撤' },
      { id: 'f5', type: 'income', date: `${m3}-10 10:00:00`, cat1: '其他收入', cat2: '理财收入', accountId: 'inv_f', currency: 'CNY', amount: 300, note: '分红' },
      { id: 'p1', type: 'valuation', date: `${m1}-15 10:00:00`, accountId: 'inv_h', currency: 'CNY', amount: 1200000, note: '房产初始净值' },
    );

    // Single-account series for 纳指定投: m1=+500, m2=-200 (despite +5000 deposit!), m3=+300 -> total +600
    const pf = T.computeInvestmentPortfolio('CNY');
    const perfSingle = T.computeInvestmentPerformance(pf, { accountId: 'inv_f', range: '12m', baseCur: 'CNY' });
    assert.equal(perfSingle.cur, 'CNY');
    assert.equal(perfSingle.series.length, 3);
    assert.equal(perfSingle.series[0].monthPL, 500);
    assert.equal(perfSingle.series[1].netFlow, 5000);
    assert.equal(perfSingle.series[1].monthPL, -200, 'Deposit must not inflate monthly P/L');
    assert.equal(perfSingle.series[2].monthPL, 300);
    assert.equal(perfSingle.series[2].cumPL, 600);
    assert.equal(perfSingle.series[2].endValue, 15600);

    // Portfolio curve follows includePropertyInTotals toggle!
    T.state.includePropertyInTotals = true;
    const perfWithProp = T.computeInvestmentPerformance(T.computeInvestmentPortfolio('CNY'), { accountId: 'ALL', range: '12m', baseCur: 'CNY' });
    assert.equal(perfWithProp.periodPL, 200600); // 200,000 property equity gain + 600 fund gain
    T.state.includePropertyInTotals = false;
    const perfNoProp = T.computeInvestmentPerformance(T.computeInvestmentPortfolio('CNY'), { accountId: 'ALL', range: '12m', baseCur: 'CNY' });
    assert.equal(perfNoProp.periodPL, 600);

    // UI switching: bar -> line -> table -> range -> single account
    APP.setTab('investments');
    APP.setInvestChartType('line');
    assert.ok(document.querySelectorAll('#app svg polyline').length >= 1, 'Cumulative line chart renders polyline');
    APP.setInvestChartType('bar');
    assert.ok(document.querySelectorAll('#app svg rect').length >= 1, 'Monthly bar chart renders rects');
    APP.toggleInvestTable();
    assert.ok(document.getElementById('app').textContent.includes(m2));
    APP.setInvestChartAccount('inv_f');
    APP.setInvestChartRange('6m');
    APP.setInvestChartRange('ytd');
    APP.setInvestChartRange('all');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('24. Historical snapshot backfill, brokerage auto-snapshot, P/L conservation, and two-person merge sync', async () => {
  const mockFetch = async (url) => {
    if (url.includes('symbol=NVDA')) return { ok: true, status: 200, async json() { return { c: 140, dp: 1.5 }; } };
    return { ok: false, status: 404 };
  };
  const app = await loadApp({ fetch: mockFetch });
  try {
    const { T, APP, $ } = app;
    const nowY = new Date().getFullYear(), nowM = String(new Date().getMonth() + 1).padStart(2, '0');
    const curMonth = `${nowY}-${nowM}`;
    const prev1 = T.shiftMonth(curMonth, -1), prev2 = T.shiftMonth(curMonth, -2);

    // Create US brokerage account with 100 NVDA @ avgCost 100 (cost=10000), current price 140 (value=14000, live cumPL=+4000)
    T.state.accounts.push({
      id: 'stk1', name: 'IBKR美股', currency: 'USD', group: 'invest', investMode: 'holdings', order: 10,
      holdings: [{ id: 'h1', symbol: 'NVDA', name: '英伟达', shares: 100, avgCost: 100, price: 120, dayChangePct: 0, priceUpdatedAt: '' }],
    });

    // 1. Refresh quotes via Finnhub -> auto-records current-month snapshot!
    T.setFinnhubKey('demo_key');
    await APP.refreshStockPrices();
    const autoSnap = T.state.investSnapshots.find(s => s.accountId === 'stk1' && s.month === curMonth);
    assert.ok(autoSnap, 'Refreshing stock quotes auto-creates current-month snapshot');
    assert.equal(autoSnap.auto, true);
    assert.equal(autoSnap.value, 14000);
    assert.equal(autoSnap.cumPL, 4000);

    // 2. Backfill prev2 via 'value' mode (endValue = 11000 -> cumPL = +1000) and prev1 via 'pl' mode (monthPL = +1500 -> cumPL = +2500)
    APP.openInvestSnapshotModal('stk1', prev2);
    $('snap-val').value = '11000';
    $('snap-note').value = '月结单';
    APP.saveInvestSnapshot();

    APP.openInvestSnapshotModal('stk1', prev1);
    APP.setSnapMode('pl');
    $('snap-val').value = '1500';
    APP.saveInvestSnapshot();

    const pf = T.computeInvestmentPortfolio('USD');
    const perf = T.computeInvestmentPerformance(pf, { accountId: 'stk1', range: '12m', baseCur: 'USD' });
    const p2 = perf.series.find(p => p.month === prev2);
    const p1 = perf.series.find(p => p.month === prev1);
    const p0 = perf.series.find(p => p.month === curMonth);
    assert.equal(p2.monthPL, 1000);
    assert.equal(p1.monthPL, 1500);
    assert.equal(p0.monthPL, 1500, 'Current month absorbs remainder so total cumPL strictly equals live +4000');
    assert.equal(p0.cumPL, 4000);
    assert.equal(T.computeAccountBalances()['stk1'], 0, 'Backfill snapshots NEVER mutate actual account balance');

    // 3. Delete snapshot creates tombstone and syncs via mergeStates
    const snapId = `snap_stk1_${prev1}`;
    const beforeDeleteState = JSON.parse(JSON.stringify(T.state));
    APP.deleteInvestSnapshot(snapId);
    assert.ok(!T.state.investSnapshots.some(s => s.id === snapId));
    assert.ok(T.state.deletedIds[snapId] > 0, 'Deleted snapshot records tombstone');
    const merged = T.mergeStates(T.state, beforeDeleteState, true);
    assert.ok(!merged.investSnapshots.some(s => s.id === snapId), 'Tombstone prevents deleted snapshot from resurrecting on merge');
    assert.ok(merged.investSnapshots.some(s => s.id === `snap_stk1_${prev2}`), 'Other snapshots preserved on merge');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('25. Non-investment income (e.g. RSU salary/bonus) into brokerage counts as principal cost, NOT investment profit', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $ } = app;
    const nowY = new Date().getFullYear(), nowM = String(new Date().getMonth() + 1).padStart(2, '0');
    const curMonth = `${nowY}-${nowM}`;
    const vestMonth = T.shiftMonth(curMonth, -12);

    // Create US brokerage account + manual fund account
    T.state.accounts.push(
      { id: 'rsu_stk', name: '公司股票账户', currency: 'USD', group: 'invest', investMode: 'holdings', holdings: [], order: 10 },
      { id: 'yeb_man', name: '余额宝', currency: 'CNY', group: 'invest', investMode: 'manual', order: 11 },
    );

    // 1. Company vests $20,000 RSU as 职业收入 -> 工资收入 into stock account cash
    T.state.transactions.push({
      id: 'tx_rsu', type: 'income', date: `${vestMonth}-15 10:00:00`,
      cat1: '职业收入', cat2: '工资收入', accountId: 'rsu_stk', currency: 'USD', amount: 20000, note: 'RSU归属',
    });

    // Before buying shares: cost = 20000, value = 20000, P/L MUST be 0 (not +20000!)
    let pf = T.computeInvestmentPortfolio('USD');
    let d = pf.details.find(x => x.acc.id === 'rsu_stk');
    assert.equal(d.cash, 20000);
    assert.equal(d.realized, 0, 'RSU income must NOT be counted as realized investment gain');
    assert.equal(d.cost, 20000);
    assert.equal(d.value, 20000);
    assert.equal(d.pl, 0);

    // 2. Use that $20,000 RSU cash to buy 100 shares @ $200, then price rises to $220 (+$2,000 appreciation)
    APP.openHoldingModal('rsu_stk', null);
    $('hold-sym').value = 'GOOG';
    $('hold-shares').value = '100';
    $('hold-cost').value = '200';
    $('hold-price').value = '220';
    $('hold-deduct-cash').checked = true;
    APP.saveHolding('rsu_stk', '');

    // Also record $200 dividend (其他收入 -> 理财收入) — this SHOULD count as investment profit!
    T.state.transactions.push({
      id: 'tx_div', type: 'income', date: `${curMonth}-10 10:00:00`,
      cat1: '其他收入', cat2: '理财收入', accountId: 'rsu_stk', currency: 'USD', amount: 200, note: '股息',
    });

    pf = T.computeInvestmentPortfolio('USD');
    d = pf.details.find(x => x.acc.id === 'rsu_stk');
    assert.equal(d.cash, 200);
    assert.equal(d.realized, 200, 'Dividend IS realized investment return');
    assert.equal(d.cost, 20000, 'RSU principal cost remains exactly $20,000');
    assert.equal(d.value, 22200);
    assert.equal(d.pl, 2200, 'P/L is strictly appreciation ($2000) + dividend ($200)');
    assert.equal(d.plPct, 11);
    assert.ok(d.xirr !== null && d.xirr > 9.5 && d.xirr < 12.5, `Expected ~11% XIRR from vest date, got ${d.xirr}`);

    // Monthly series: vestMonth has netFlow=+20000 and monthPL=0 (NOT +20000!)
    const perf = T.computeInvestmentPerformance(pf, { accountId: 'rsu_stk', range: 'all', baseCur: 'USD' });
    const vestPt = perf.series.find(p => p.month === vestMonth);
    assert.equal(vestPt.netFlow, 20000);
    assert.equal(vestPt.monthPL, 0, 'RSU vesting month must not show RSU salary as investment P/L');

    // 3. Same for manual account: bonus paid into 余额宝 = principal; 利息收入 = profit
    T.state.transactions.push(
      { id: 'y1', type: 'income', date: `${vestMonth}-15 10:00:00`, cat1: '职业收入', cat2: '奖金收入', accountId: 'yeb_man', currency: 'CNY', amount: 10000, note: '年终奖' },
      { id: 'y2', type: 'income', date: `${curMonth}-01 10:00:00`, cat1: '其他收入', cat2: '利息收入', accountId: 'yeb_man', currency: 'CNY', amount: 300, note: '利息' },
    );
    const pfCny = T.computeInvestmentPortfolio('CNY');
    const yD = pfCny.details.find(x => x.acc.id === 'yeb_man');
    assert.equal(yD.netPrincipal, 10000);
    assert.equal(yD.realized, 300);
    assert.equal(yD.pl, 300);
    assert.equal(yD.plPct, 3);
  } finally {
    app.close();
  }
});

test('26. 30-day decay frequency account ranking & visual account picker sheet', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    T.state.accounts = [
      { id: 'a_old', name: '老银行卡', currency: 'AUD', group: 'bank', icon: '🏦', archived: false, order: 0 },
      { id: 'a_new', name: '主力信用卡', currency: 'AUD', group: 'credit', icon: '💳', archived: false, order: 1 },
      { id: 'a_sal', name: '工资卡', currency: 'CNY', group: 'bank', icon: '🏦', archived: false, order: 2 },
      { id: 'a_inv', name: '美股账户', currency: 'USD', group: 'invest', investMode: 'holdings', icon: '📈', archived: false, order: 3 },
    ];
    // 10 old expenses a year ago on a_old (heavily decayed) vs 3 recent expenses on a_new
    const txs = [];
    for (let i = 1; i <= 10; i++) {
      txs.push({ id: `old_${i}`, type: 'expense', date: `2025-11-${String(i).padStart(2, '0')} 12:00:00`, cat1: '食品酒水', cat2: '早午晚餐', accountId: 'a_old', currency: 'AUD', amount: 20, note: '' });
    }
    for (let i = 24; i <= 26; i++) {
      txs.push({ id: `new_${i}`, type: 'expense', date: `2026-12-${i} 12:00:00`, cat1: '食品酒水', cat2: '早午晚餐', accountId: 'a_new', currency: 'AUD', amount: 50, note: '' });
    }
    // Recent income on a_sal, recent transfer a_sal -> a_inv
    txs.push(
      { id: 'inc_1', type: 'income', date: '2026-12-25 09:00:00', cat1: '职业收入', cat2: '工资收入', accountId: 'a_sal', currency: 'CNY', amount: 30000, note: '' },
      { id: 'trf_1', type: 'transfer', date: '2026-12-26 10:00:00', fromAccountId: 'a_sal', toAccountId: 'a_inv', currency: 'CNY', amount: 7000, toCurrency: 'USD', toAmount: 1000, note: '' },
    );
    T.state.transactions = txs;
    const refMs = Date.UTC(2026, 11, 27);

    // Scene-specific ranking
    assert.equal(T.getSortedAccountsByFreq('expense', txs, refMs)[0].id, 'a_new', 'Recent frequent card beats stale high-count old card');
    assert.equal(T.getSortedAccountsByFreq('income', txs, refMs)[0].id, 'a_sal', 'Income scene ranks salary card #1');
    assert.equal(T.getSortedAccountsByFreq('transfer_from', txs, refMs)[0].id, 'a_sal');
    assert.equal(T.getSortedAccountsByFreq('transfer_to', txs, refMs)[0].id, 'a_inv');

    // Opening entry modal & switching type auto-selects #1 account for each scene
    APP.openEntryModal('expense');
    assert.equal(T.ui.entry.accountId, 'a_new');
    APP.setEntryType('income');
    assert.equal(T.ui.entry.accountId, 'a_sal');
    APP.setEntryType('transfer');
    assert.equal(T.ui.entry.fromAccountId, 'a_sal');
    assert.equal(T.ui.entry.toAccountId, 'a_inv');

    // Visual picker preserves draft amount/note, supports currency filter & grouped toggle
    APP.setEntryType('expense');
    APP.onEntryAmountInput('88.5');
    APP.setEntryField('note', '保留草稿', true);
    APP.openAccountPicker('accountId', 'expense');
    assert.ok(document.getElementById('acc-picker-sheet').textContent.includes('选择支出账户'));
    APP.setAccPickerFilter('cur', 'USD');
    assert.ok(document.getElementById('acc-picker-sheet').textContent.includes('美股账户'));
    assert.ok(!document.getElementById('acc-picker-sheet').textContent.includes('主力信用卡'));
    APP.toggleAccPickerGrouped();
    assert.ok(document.getElementById('acc-picker-sheet').textContent.includes('投资理财'));
    APP.pickAccountFromSheet('a_inv');
    assert.equal(T.ui.entry.accountId, 'a_inv');
    assert.equal(T.ui.entry.amount, '88.5', 'Picking account preserves draft amount');
    assert.equal(T.ui.entry.note, '保留草稿', 'Picking account preserves draft note');
    APP.closeModal();

    // Edit transaction modal ALSO uses the exact same frequency-sorted visual account picker & preserves unsaved edits!
    APP.openEditTx('new_26');
    app.$('etx-amt').value = '99.9';
    app.$('etx-note').value = '编辑后保留备注';
    APP.openAccountPicker('accountId', 'expense', 'editTx');
    const pickerTxt = document.getElementById('acc-picker-sheet').textContent;
    assert.ok(pickerTxt.includes('选择支出账户'));
    assert.ok(pickerTxt.indexOf('主力信用卡') < pickerTxt.indexOf('老银行卡'), 'editTx picker preserves frequency ranking');
    APP.pickAccountFromSheet('a_sal');
    assert.equal(app.$('etx-amt').value, '99.9', 'editTx preserves edited amount across account switch');
    assert.equal(app.$('etx-note').value, '编辑后保留备注', 'editTx preserves edited note across account switch');
    assert.ok(document.getElementById('modal-root').textContent.includes('金额 (CNY)'), 'editTx updates currency label live');
    APP.saveEditTx('new_26');
    const edited = T.state.transactions.find(t => t.id === 'new_26');
    assert.equal(edited.accountId, 'a_sal');
    assert.equal(edited.currency, 'CNY');
    assert.equal(edited.amount, 99.9);
    assert.equal(edited.note, '编辑后保留备注');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('27. Batch incremental JSON import: forgiving AI parser, dup check, inline edit, and append-only commit', async () => {
  const app = await loadApp();
  try {
    const { T, APP, document } = app;
    const audAcc = T.state.accounts[0]; // 日常澳元卡 AUD
    const cnyAcc = T.state.accounts[1]; // 人民币储蓄卡 CNY
    T.state.fx.audToCny = 5.0;

    // Existing transaction to test incremental append & duplicate detection
    T.state.transactions = [
      { id: 'orig_1', type: 'expense', date: '2026-12-26 12:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: audAcc.id, currency: 'AUD', amount: 45.8, note: 'Coles' },
    ];

    // 1. AI prompt generator includes user's real accounts and categories
    const prompt = T.buildAiBatchPrompt();
    assert.ok(prompt.includes(audAcc.name) && prompt.includes(cnyAcc.name));
    assert.ok(prompt.includes('早午晚餐') && prompt.includes('工资收入'));

    // 2. Forgiving parser handles markdown fence + prose + currency symbols + cat2-only + unmatched account + cross-currency transfer + duplicate
    const aiReply = `好的，帮你识别出以下 4 笔账单：\n\`\`\`json\n[
      {"type":"expense","date":"2026-12-26 12:05","amount":"A$45.80","account":"日常澳元卡","cat2":"买菜做饭","note":"Coles 重复"},
      {"type":"expense","date":"2026/12/27 13:20","amount":"¥38.5","account":"人民币储蓄卡","cat2":"早午晚餐","note":"拉面"},
      {"type":"income","date":"2026-12-27","amount":200,"account":"不存在的卡","cat1":"职业收入","cat2":"奖金收入","note":"补贴"},
      {"type":"transfer","date":"2026-12-27 15:00","amount":100,"fromAccount":"日常澳元卡","toAccount":"人民币储蓄卡","note":"换汇"}
    ]\n\`\`\`\n希望有帮助！`;

    APP.openBatchImportModal();
    APP.onBatchRawInput(aiReply);
    APP.parseBatchJson();
    const rows = T.ui.batchImport.rows;
    assert.equal(rows.length, 4);
    assert.equal(rows[0].isDup, true, 'Duplicate tx detected');
    assert.equal(rows[0].selected, false, 'Duplicate tx unchecked by default');
    assert.equal(rows[1].cat1, '食品酒水', 'Auto-resolved cat1 from cat2');
    assert.equal(rows[1].amount, 38.5);
    assert.equal(rows[1].selected, true);
    assert.ok(rows[2].error.includes('不存在的卡'), 'Unmatched account flagged with error');
    assert.equal(rows[2].expanded, true, 'Errored row auto-expanded for quick inline fix');
    assert.equal(rows[2].selected, false);
    assert.equal(rows[3].type, 'transfer');
    assert.equal(rows[3].toAmount, 500, 'Cross-currency transfer auto-converted at 1 AUD = 5 CNY');
    assert.equal(rows[3].selected, true);

    // 3. Inline editing fixes row 2 (account, amount, date, note) -> automatically becomes valid & selected!
    APP.updateBatchRow(2, 'accountId', audAcc.id);
    APP.updateBatchRow(2, 'amount', '250');
    APP.updateBatchRow(2, 'date', '2026-12-27T18:45');
    APP.updateBatchRow(2, 'note', '年终补贴');
    assert.equal(rows[2].error, '');
    assert.equal(rows[2].selected, true, 'Fixing errored row auto-selects it');
    assert.equal(rows[2].amount, 250);
    assert.equal(rows[2].date, '2026-12-27 18:45:00');
    assert.equal(rows[2].note, '年终补贴');

    // 4. Commit incremental import -> appends 3 selected rows, preserves orig_1 untouched!
    APP.commitBatchImport();
    assert.equal(T.state.transactions.length, 4, '1 original + 3 newly imported = 4 (duplicate skipped)');
    assert.ok(T.state.transactions.some(t => t.id === 'orig_1'), 'Original transaction strictly preserved');
    assert.ok(T.state.transactions.some(t => t.note === '拉面' && t.amount === 38.5 && t.currency === 'CNY'));
    assert.ok(T.state.transactions.some(t => t.note === '年终补贴' && t.amount === 250 && t.currency === 'AUD'));
    assert.ok(T.state.transactions.some(t => t.type === 'transfer' && t.amount === 100 && t.toAmount === 500));
    assert.ok(document.getElementById('open-batch-btn'), 'Home tab displays batch import quick button');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});

test('28. E2EE (AES-256-GCM): backward-compatible upgrade, anti-downgrade lock, tamper detection, rotation & CSP', async () => {
  // Shared simulated Private Gist server
  let cloudContent = '';
  let cloudUpdatedAt = '2026-12-28T01:00:00Z';
  let rev = 1;
  const gistId = 'gist_e2ee_test';
  const makeFetch = () => async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'GET' && url.includes('/gists/' + gistId)) {
      return { ok: true, status: 200, async json() { return { id: gistId, updated_at: cloudUpdatedAt, files: { 'simple_ledger_sync_data.json': { content: cloudContent } } }; } };
    }
    if (method === 'PATCH' && url.includes('/gists/' + gistId)) {
      const body = JSON.parse(init.body);
      cloudContent = body.files['simple_ledger_sync_data.json'].content;
      cloudUpdatedAt = `2026-12-28T01:0${++rev}:00Z`;
      return { ok: true, status: 200, async json() { return { id: gistId, updated_at: cloudUpdatedAt }; } };
    }
    return { ok: false, status: 404, async json() { return {}; } };
  };

  // Start with a LEGACY PLAINTEXT Gist containing Device B's existing transaction
  const devA = await loadApp({ fetch: makeFetch() });
  const devB = await loadApp({ fetch: makeFetch() });
  try {
    // 0. Strict CSP meta tag & passphrase sanitization check
    const cspMeta = devA.document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    assert.ok(cspMeta, 'CSP meta tag must exist');
    const csp = cspMeta.getAttribute('content');
    assert.ok(csp.includes('https://api.github.com') && csp.includes('https://gist.githubusercontent.com') && csp.includes("object-src 'none'"));
    const san = devA.T.sanitizeForCloud({ amount: 100, passphrase: 'leak', e2eePass: 'leak2', password: 'leak3' });
    assert.equal(san.passphrase, undefined);
    assert.equal(san.e2eePass, undefined);
    assert.equal(san.password, undefined);

    // 1. Seed legacy plaintext cloud Gist with tx_legacy
    const acc0 = devA.T.state.accounts[0];
    const legacyState = devA.T.buildDefaultState();
    legacyState.transactions = [{ id: 'tx_legacy', type: 'expense', date: '2026-12-27 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: acc0.id, currency: 'AUD', amount: 88.88, note: 'LEGACY_SECRET_NOTE', updatedAt: 1000 }];
    legacyState.meta.updatedAt = 1000;
    cloudContent = JSON.stringify(legacyState);

    // 2. Device A adds tx_a, sets E2EE passphrase via Card 2, and uploads -> seamlessly merges legacy plaintext + encrypts!
    devA.T.setGhAuth({ token: 'ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', id: gistId });
    devA.T.state.transactions = [{ id: 'tx_a', type: 'expense', date: '2026-12-28 09:00:00', cat1: '食品酒水', cat2: '早午晚餐', accountId: acc0.id, currency: 'AUD', amount: 25.5, note: 'DEVICE_A_NOTE', updatedAt: 2000 }];
    devA.T.state.meta.updatedAt = 2000;
    devA.APP.openModal('sync');
    assert.equal(devA.$('g-tk'), null, 'Saved Token collapses cleanly in Card 1 until user clicks Replace Token');
    devA.APP.toggleEditE2eePass(true);
    devA.$('g-e2ee').value = 'MyFamilyPass2026';
    devA.$('g-e2ee-confirm').value = 'MyFamilyPass2026';
    await devA.APP.gistPush();

    // Verify cloud Gist is now opaque AES-256-GCM ciphertext containing ZERO plaintext!
    const parsedCloud = JSON.parse(cloudContent);
    assert.equal(devA.T.isEncryptedEnvelope(parsedCloud), true, 'Cloud Gist must be encrypted envelope');
    assert.ok(!cloudContent.includes('LEGACY_SECRET_NOTE'), 'Ciphertext must hide legacy notes');
    assert.ok(!cloudContent.includes('DEVICE_A_NOTE'), 'Ciphertext must hide new notes');
    assert.ok(!cloudContent.includes('MyFamilyPass2026'), 'Passphrase must never appear in cloud payload');
    assert.equal(devA.window.localStorage.getItem(devA.T.E2EE_PASS_KEY), null, 'Plaintext passphrase MUST NOT be stored in localStorage');
    assert.equal(devA.T.hasE2eeKey(), true);
    assert.ok(devA.T.state.transactions.some(t => t.id === 'tx_legacy'), 'Backward-compatible merge preserved legacy tx');
    assert.ok(devA.T.state.transactions.some(t => t.id === 'tx_a'));

    // Reopening sync modal MUST NEVER echo saved passphrase or token; replacing Token leaves E2EE key completely untouched!
    devA.APP.openModal('sync');
    const syncHtml = devA.document.getElementById('modal-root').innerHTML;
    assert.ok(!syncHtml.includes('MyFamilyPass2026'), 'Saved passphrase must NEVER be echoed in sync modal');
    assert.ok(!syncHtml.includes('ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaa'), 'Saved token must NEVER be echoed in sync modal');
    assert.equal(devA.$('g-tk'), null);
    assert.equal(devA.$('g-e2ee'), null, 'Password input is hidden until user explicitly clicks Modify');
    devA.APP.toggleEditGhToken(true);
    devA.$('g-tk').value = 'ghp_bbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    devA.APP.saveGhToken();
    assert.equal(devA.T.getGhAuth().token, 'ghp_bbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    assert.equal(devA.T.hasE2eeKey(), true, 'Replacing GitHub Token must NOT alter or clear E2EE key');
    devA.APP.toggleEditE2eePass(true);
    assert.equal(devA.$('g-e2ee').value, '', 'Modify password input starts strictly empty');
    devA.APP.closeModal();

    // Verify tamper detection rejects modified ciphertext
    const tampered = JSON.stringify({ ...parsedCloud, ct: 'AAAA' + parsedCloud.ct.slice(4) });
    await assert.rejects(() => devA.T.unpackCloudContent(tampered, 'MyFamilyPass2026'), /口令错误/);

    // 3. Anti-downgrade: Device B WITHOUT passphrase tries to push offline tx_b -> MUST abort & NEVER overwrite encrypted cloud!
    const savedEncryptedCloud = cloudContent;
    devB.T.setGhAuth({ token: 'ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', id: gistId, dirty: '1' });
    devB.T.state.transactions = [{ id: 'tx_b', type: 'income', date: '2026-12-28 10:00:00', cat1: '职业收入', cat2: '工资收入', accountId: acc0.id, currency: 'AUD', amount: 5000, note: 'DEVICE_B_OFFLINE', updatedAt: 3000 }];
    devB.T.state.meta.updatedAt = 3000;
    await devB.T.pushGist(true);
    assert.equal(cloudContent, savedEncryptedCloud, 'Device without passphrase MUST NOT overwrite encrypted cloud');
    assert.ok(devB.$('sync-btn').textContent.includes('需口令'), 'Topbar sync pill warns user passphrase is required');
    assert.ok(devB.T.state.transactions.some(t => t.id === 'tx_b'), 'Local offline tx on Device B stays untouched');

    // Wrong passphrase on Device B (single unlock input in syncLocked Card 2) fails cleanly without corrupting state
    devB.APP.openModal('sync');
    assert.equal(devB.$('g-e2ee-confirm'), null, 'Unlocking encrypted cloud on Device B requires only 1 passphrase field');
    devB.$('g-e2ee').value = 'WrongPass999';
    await devB.APP.gistPull();
    assert.ok(devB.toast().includes('口令错误'));
    assert.equal(devB.T.hasE2eeKey(), false, 'Failed unlock rolls back wrong passphrase');

    // Correct passphrase on Device B unlocks via 1-field pull AND automatically merges offline tx_b + tx_a + tx_legacy!
    devB.$('g-e2ee').value = 'MyFamilyPass2026';
    await devB.APP.gistPull();
    assert.equal(devB.T.state.transactions.length, 3, 'Unlock pull automatically preserves & merges offline tx_b + tx_a + tx_legacy');
    await devB.T.pushGist(false);
    assert.ok(devB.T.isEncryptedEnvelope(JSON.parse(cloudContent)));
    assert.ok(devB.$('sync-btn').textContent.includes('加密同步'));

    // 4. Passphrase rotation on Device A (via Modify button -> old CryptoKey decrypts old cloud & re-encrypts with new pass)
    devA.APP.openModal('sync');
    devA.APP.toggleEditE2eePass(true);
    devA.$('g-e2ee').value = 'RotatedSecret888';
    devA.$('g-e2ee-confirm').value = 'RotatedSecret888';
    await devA.APP.gistPush();
    const unpackedNew = await devA.T.unpackCloudContent(cloudContent, 'RotatedSecret888');
    assert.equal(unpackedNew.encrypted, true);
    assert.equal(unpackedNew.data.transactions.length, 3);
    await assert.rejects(() => devA.T.unpackCloudContent(cloudContent, 'MyFamilyPass2026'), /口令错误/);

    // 5. Legacy localStorage passphrase auto-migrates and gets wiped on boot!
    const devC = await loadApp({ storage: { simple_ledger_e2ee_pass: 'RotatedSecret888' } });
    try {
      await devC.T.ensureE2eeLoaded();
      assert.equal(devC.T.hasE2eeKey(), true, 'Legacy passphrase migrated into non-extractable CryptoKey');
      assert.equal(devC.window.localStorage.getItem('simple_ledger_e2ee_pass'), null, 'Legacy plaintext passphrase wiped from localStorage');
    } finally { devC.close(); }
    assert.equal(devA.errors.length, 0);
    assert.equal(devB.errors.length, 0);
  } finally {
    devA.close();
    devB.close();
  }
});

test('29. Account detail quick entry defaults to viewed account; 再记一笔 preserves previous date, account, categories, and type', async () => {
  const app = await loadApp();
  try {
    const { T, APP, $, document } = app;
    const accA = T.state.accounts[0]; // AUD
    const accB = T.state.accounts[1]; // CNY
    // Give accA high recent frequency so accB is NOT top-ranked by frequency
    T.state.transactions = [
      { id: 'f1', type: 'expense', date: '2027-01-02 10:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: accA.id, currency: accA.currency, amount: 30, note: '' },
      { id: 'f2', type: 'expense', date: '2027-01-02 11:00:00', cat1: '食品酒水', cat2: '买菜做饭', accountId: accA.id, currency: accA.currency, amount: 40, note: '' },
      { id: 'f3', type: 'income',  date: '2027-01-02 12:00:00', cat1: '职业收入', cat2: '工资收入', accountId: accA.id, currency: accA.currency, amount: 500, note: '' },
    ];

    // 1. Open single-account detail view for accB -> shows #acc-entry-btn, hides monthly hero
    APP.jumpToAccountTx(accB.id);
    const accEntryBtn = document.getElementById('acc-entry-btn');
    assert.ok(accEntryBtn, 'Account detail view shows ＋ 记一笔 button');
    assert.equal(document.querySelector('.card.hero'), null, 'Monthly hero stays hidden in account detail view');
    accEntryBtn.click();

    // Entry modal defaults to viewed account accB (NOT higher-frequency accA!)
    assert.equal(T.ui.modal.type, 'entry');
    assert.equal(T.ui.entry.type, 'expense');
    assert.equal(T.ui.entry.accountId, accB.id, 'Default expense account is the viewed account');

    // Switching to income or transfer inside this modal keeps accB as default account
    APP.setEntryType('income');
    assert.equal(T.ui.entry.accountId, accB.id, 'Switching to income preserves viewed account');
    APP.setEntryType('transfer');
    assert.equal(T.ui.entry.fromAccountId, accB.id, 'Switching to transfer defaults fromAccount to viewed account');
    assert.notEqual(T.ui.entry.toAccountId, accB.id, 'Transfer toAccount differs from fromAccount');

    // 2. 「再记一笔」 for expense preserves previous time, account, cat1, cat2, and type
    APP.setEntryType('expense');
    APP.selectEntryCat1('购物消费');
    APP.selectEntryCat2('日常用品');
    APP.setEntryField('date', '2026-11-15T18:45', true);
    APP.onEntryAmountInput('88.50');
    APP.setEntryField('note', '第一笔', true);
    APP.submitEntry(true); // 再记一笔

    assert.equal(T.ui.modal.type, 'entry', 'Modal stays open after 再记一笔');
    assert.equal(T.ui.entry.type, 'expense');
    assert.equal(T.ui.entry.accountId, accB.id);
    assert.equal(T.ui.entry.cat1, '购物消费');
    assert.equal(T.ui.entry.cat2, '日常用品');
    assert.equal(T.ui.entry.date, '2026-11-15T18:45', '再记一笔 preserves previous entry date/time');
    assert.equal($('entry-date').value, '2026-11-15T18:45');
    assert.equal(T.ui.entry.amount, '', 'Amount cleared for next entry');
    assert.equal(T.ui.entry.note, '', 'Note cleared for next entry');

    // Record 2nd entry immediately (only entering amount) -> inherits exact date, account, cat1, cat2, type!
    APP.onEntryAmountInput('12.50');
    APP.submitEntry(false); // 保存支出
    assert.equal(T.ui.modal, null);
    const tx2 = T.state.transactions[0];
    assert.equal(tx2.type, 'expense');
    assert.equal(tx2.accountId, accB.id);
    assert.equal(tx2.cat1, '购物消费');
    assert.equal(tx2.cat2, '日常用品');
    assert.equal(tx2.date, '2026-11-15 18:45:00');
    assert.equal(tx2.amount, 12.5);

    // 3. 「再记一笔」 also preserves transfer type, both accounts, and custom date
    APP.openEntryModal('transfer');
    APP.setEntryField('fromAccountId', accB.id);
    APP.setEntryField('toAccountId', accA.id);
    APP.setEntryField('date', '2026-10-08T09:15', true);
    APP.onEntryAmountInput('469');
    APP.submitEntry(true); // 再记一笔
    assert.equal(T.ui.entry.type, 'transfer');
    assert.equal(T.ui.entry.fromAccountId, accB.id);
    assert.equal(T.ui.entry.toAccountId, accA.id);
    assert.equal(T.ui.entry.date, '2026-10-08T09:15');
    assert.equal(T.ui.entry.amount, '');
    assert.equal(T.ui.entry.toAmount, '');

    // 4. 「再记一笔」 preserves income type, account, cat1, cat2, and custom date
    APP.setEntryType('income');
    APP.setEntryField('accountId', accA.id);
    APP.selectEntryCat1('职业收入');
    APP.selectEntryCat2('奖金收入');
    APP.setEntryField('date', '2026-09-30T20:00', true);
    APP.onEntryAmountInput('1000');
    APP.submitEntry(true);
    assert.equal(T.ui.entry.type, 'income');
    assert.equal(T.ui.entry.accountId, accA.id);
    assert.equal(T.ui.entry.cat1, '职业收入');
    assert.equal(T.ui.entry.cat2, '奖金收入');
    assert.equal(T.ui.entry.date, '2026-09-30T20:00');
    APP.closeModal();

    // Closing modal resets preferredAccId so Home entry returns to normal frequency ranking
    APP.setTab('home');
    APP.openEntryModal('expense');
    assert.equal(T.ui.entry.accountId, accA.id, 'Normal Home entry returns to frequency-ranked top account');
    assert.equal(app.errors.length, 0);
  } finally {
    app.close();
  }
});
