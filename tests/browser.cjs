'use strict';

// Run the shipped settings and main scripts in two same-origin Chromium pages.
// Only the host bridges are simulated. The real worker runs over JSON-RPC.
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { chromium } = require('playwright-core');
const live = process.argv[2] === '--live';
const liveKey = live ? process.env.BARK_TOKEN : undefined;
delete process.env.BARK_TOKEN;
const root = path.resolve(__dirname, '../cindy-bark');
const origin = 'https://plugin.test';
let dispatches = 0;

function runWorker({ method, params }, token) {
  const id = String(++dispatches);
  if (live && id !== '1') throw new Error('Refusing a second live dispatch');
  const request = { jsonrpc: '2.0', method, id, params, cindy: { secrets: { bark_token: token } } };
  const args = ['-r', path.join(__dirname, 'host-fetch.cjs'), path.join(root, 'node/worker.cjs')];
  if (live) args.push('--live');
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, args, { env: {}, timeout: 20000 }, (err, stdout) => {
      if (err || (token && stdout.includes(token))) return reject(new Error('Unsafe or failed worker response'));
      try {
        const response = JSON.parse(stdout);
        assert.equal(response.id, id);
        assert.equal(response.jsonrpc, '2.0');
        if (live) {
          const { ok, status, code, errorCode, reason } = response.result;
          console.log('Bark v2', JSON.stringify({ ok, status, code, errorCode, reason }));
        }
        resolve({ ok: true, result: response.result });
      } catch {
        reject(new Error('Invalid JSON-RPC response'));
      }
    });
    child.stdin.end(JSON.stringify(request) + '\n');
  });
}

async function exerciseAlerts({ main, settings, prefs, calls, zh, appUrl, session_context }) {
  const switches = settings.getByRole('switch');
  const includeSummary = settings.locator('[name=includeSummary]');
  const delay = settings.locator('[name=delaySeconds]');
  const permission = settings.locator('[name=permission]');
  const important = settings.locator('[name=important]');
  const status = settings.locator('#alerts-status');
  const ready = () => settings.waitForSelector('#alerts:enabled');
  await ready();
  const selectedScheme = appUrl.startsWith('cindycn:') ? 'cindycn' : 'cindy';
  assert.equal(await settings.locator('input[name="appScheme"]:checked').inputValue(), selectedScheme);
  assert.equal(await settings.locator('#scheme-preview-task-prefix').innerText(), appUrl);
  assert.deepEqual(await switches.evaluateAll(items => items.map(item => [item.name, item.checked])), [
    ['includeSummary', true],
    ['permission', true], ['plan_review', true], ['ask_user_question', true], ['plugin_setup', true],
    ['input_handoff', true], ['error', true], ['completed', false], ['important', true],
    ['risk', true], ['riskTimeSensitive', true]
  ]);
  assert.equal(await important.getAttribute('aria-label'), zh ? 'AI 重要提醒' : 'Important AI alerts');
  assert.equal(await settings.locator('[name=risk]').getAttribute('aria-label'), zh ? 'AI 风险提示' : 'AI risk alerts');
  assert.equal(await includeSummary.getAttribute('aria-label'), zh ? '通知包含消息摘要' : 'Include message summaries in notifications');
  assert.equal(await delay.inputValue(), '15');
  assert.deepEqual(await delay.locator('option').evaluateAll(items => items.map(item => item.value)),
    ['0', '15', '30', '60', '180']);
  await main.clock.install();
  const before = calls.length;
  const wait = (id, kind) => main.evaluate(([sessionId, interactionKind]) => window.dispatch({
    type: 'event', topic: 'task-state', name: 'did-task-state-changed',
    data: { sessionId, state: { changedAtMs: Date.now(), activity: { phase: 'needs-interaction', interactionKind } } }
  }), [id, kind]);
  await wait('pending', 'permission');
  await permission.uncheck();
  await ready();
  assert.equal(prefs.data.alerts.permission, false);
  assert.equal(await status.innerText(), zh ? '已保存' : 'Saved');
  await permission.check();
  await ready();
  await main.clock.fastForward(16000);
  await delay.selectOption('0');
  await ready();
  prefs.reject = true;
  await important.uncheck();
  await ready();
  assert.equal(await status.getAttribute('class'), 'error');
  assert.equal(await important.isChecked(), true);
  await delay.selectOption('60');
  await ready();
  assert.equal(await delay.inputValue(), '0');
  prefs.reject = false;
  await important.uncheck();
  await ready();
  assert.deepEqual(prefs.data, {
    unrelated: 42,
    ...(prefs.data.appScheme ? { appScheme: prefs.data.appScheme } : {}),
    alerts: { future: false, permission: true, delaySeconds: 0, important: false }
  });
  await settings.reload();
  await ready();
  assert.equal(await important.isChecked(), false);
  assert.equal(await delay.inputValue(), '0');
  assert.equal(await settings.locator('#token').inputValue(), '');
  assert.equal(calls.length, before);
  await wait('background', 'plan_review');
  assert.equal(calls.length, before + 1);
  assert.equal('callId' in calls[before], false);
  assert.equal(calls[before].params.title, zh ? 'Cindy · 计划确认' : 'Cindy · Review a plan');
  assert.equal(calls[before].params.url, appUrl + 'session/background');
  const alert = () => main.evaluate(async (session_context) => {
    await window.dispatch({ type: 'tool-call', tool: 'bark_alert', callId: 'ai-1',
      args: { summary: 'Deployment failed', session_context } });
    return window.receipt.result;
  }, session_context);
  assert.deepEqual(await alert(), { accepted: false, skipped: 'disabled' });
  await important.check();
  await ready();
  assert.equal((await alert()).accepted, true);
  assert.equal(calls.length, before + 2);
  assert.equal(calls[before + 1].callId, 'ai-1');
  assert.deepEqual(calls[before + 1].params, {
    title: zh ? 'Cindy · 重要提醒' : 'Cindy · Important', body: 'Deployment failed', url: appUrl + 'session/task-42'
  });
  const ask = (id) => main.evaluate(async sessionId => {
    await window.dispatch({ type: 'event', topic: 'task-state', name: 'did-task-state-changed',
      data: { sessionId, state: { changedAtMs: Date.now(), activity: { phase: 'running' } } } });
    await window.dispatch({ type: 'event', topic: 'message', name: 'did-message-created',
      data: { sessionId, messageId: 'example', createdAt: new Date().toISOString(), role: 'assistant',
        content: { text: 'Sync preferences to the other computer?', attachments: [{ name: 'ignored' }] } } });
  }, id);
  await ask('question');
  await wait('question', 'ask_user_question');
  assert.equal(calls[before + 2].params.body, 'Sync preferences to the other computer?');
  await settings.locator('[name=completed]').check();
  await ready();
  await main.evaluate(async () => {
    const sessionId = 'release';
    for (const phase of ['running', 'completed']) {
      await window.dispatch({ type: 'event', topic: 'task-state', name: 'did-task-state-changed',
        data: { sessionId, state: { changedAtMs: Date.now(), activity: { phase, turnGeneration: 2 } } } });
    }
    await window.dispatch({ type: 'event', topic: 'message', name: 'did-message-created', data: {
      sessionId, messageId: 'final', role: 'assistant', createdAt: new Date().toISOString(),
      content: '**Build complete.** All tests passed.'
    } });
  });
  await main.clock.fastForward(550);
  await main.waitForFunction(() => window.backgroundDispatched === 3);
  assert.deepEqual(calls[before + 3].params, {
    title: zh ? 'Cindy · 任务完成' : 'Cindy · Task complete',
    body: 'Build complete. All tests passed.', url: appUrl + 'session/release'
  });
  prefs.reject = true;
  await includeSummary.uncheck();
  await ready();
  assert.equal(await includeSummary.isChecked(), true);
  prefs.reject = false;
  await delay.selectOption('60');
  await ready();
  await ask('pending-summary');
  await wait('pending-summary', 'ask_user_question');
  await includeSummary.uncheck();
  await ready();
  assert.equal(prefs.data.alerts.includeSummary, false);
  await settings.reload();
  await ready();
  assert.equal(await includeSummary.isChecked(), false);
  assert.equal(await settings.locator('[name=completed]').isChecked(), true);
  assert.equal(await delay.inputValue(), '60');
  await main.clock.fastForward(61000);
  await main.waitForFunction(() => window.backgroundDispatched === 4);
  assert.equal(calls.length, before + 5);
  assert.equal(calls.at(-1).params.body, zh ? 'Cindy 有一个问题需要你回答。' : 'Cindy has a question for you.');
  assert.equal(calls.at(-1).params.url, appUrl + 'session/pending-summary');
  assert.doesNotMatch(JSON.stringify(prefs.data), /fake-device-key|bark_token|Sync preferences|ignored/);
}

async function exerciseHistory({ context, main, settings, prefs, key, session_context, issues, appUrl }) {
  // Send a risk alert, a blocked invalid risk alert, and a custom-group manual push.
  const riskOutcome = await main.evaluate(async (ctx) => {
    await window.dispatch({
      type: 'tool-call', tool: 'bark_alert', callId: 'risk-1',
      args: { summary: 'Production DB migration blocked', category: 'risk', session_context: ctx,
        url: 'cindy://session/migration?device=' + 'ab'.repeat(32) }
    });
    return window.receipt.result;
  }, session_context);
  assert.equal(riskOutcome.accepted, true);

  const blockedOutcome = await main.evaluate(async (ctx) => {
    await window.dispatch({
      type: 'tool-call', tool: 'bark_alert', callId: 'blocked-1',
      args: { summary: 'token: browser-secret-leak https://leak.example', category: 'risk', session_context: ctx }
    });
    return window.receipt;
  }, session_context);
  assert.equal(blockedOutcome.errorCode, 'INVALID_FIELD');

  const customGroupOutcome = await main.evaluate(async (ctx) => {
    await window.dispatch({
      type: 'tool-call', tool: 'bark_send', callId: 'grp-1',
      args: {
        title: 'Deploy ready', body: 'Artifact verified', group: 'Deploy',
        url: 'cindy://session/target-deploy?device=' + 'cd'.repeat(32),
        session_context: ctx
      }
    });
    return window.receipt.result;
  }, session_context);
  assert.equal(customGroupOutcome.navigation, 'session');
  assert.equal(customGroupOutcome.appScheme, appUrl.slice(0, -3));

  const actionNoneOutcome = await main.evaluate(async (ctx) => {
    await window.dispatch({
      type: 'tool-call', tool: 'bark_send', callId: 'act-1',
      args: { title: 'Bark only', body: 'Action override check', group: 'ActionTest', action: 'none', session_context: ctx }
    });
    return window.receipt.result;
  }, session_context);
  assert.equal(actionNoneOutcome.accepted, true);
  assert.equal(actionNoneOutcome.navigation, 'bark_action');
  assert.equal(Object.hasOwn(actionNoneOutcome, 'appScheme'), false);

  // Switch to History tab and verify live records + zero horizontal overflow even at 320px.
  await settings.locator('#tab-history').click();
  await settings.waitForSelector('#panel-history:not([hidden])');
  await settings.waitForSelector('.log-item');
  assert.equal(await settings.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  // Ensure device key and blocked sensitive inputs never entered IndexedDB records.
  const dbDump = await settings.evaluate(async () => JSON.stringify(await window.BarkHistory.loadAll()));
  assert.equal(dbDump.includes(key), false);
  assert.equal(dbDump.includes('browser-secret-leak'), false);
  assert.equal(dbDump.includes('leak.example'), false);
  assert.equal(dbDump.includes('edge-gateway'), true);
  assert.equal(dbDump.includes('Gateway rollout'), true);
  const allRows = JSON.parse(dbDump);
  const risk = allRows.find(r => r.source === 'risk' && r.status === 'delivered');
  assert.equal(risk.sessionId, session_context.session_id);
  assert.equal(risk.url, appUrl + 'session/migration?device=' + 'ab'.repeat(32));
  const deployManual = allRows.find(r => r.source === 'manual' && r.group === 'Deploy');
  assert.equal(deployManual.url, appUrl + 'session/target-deploy?device=' + 'cd'.repeat(32));

  // Filter by Risk source (delivered + blocked invalid), Bark group, and cascading Project -> Conversation.
  await settings.locator('#source-filter').selectOption('risk');
  assert.equal(await settings.locator('.log-item').count(), 2);
  await settings.locator('#reset-filters-btn').click();

  await settings.locator('#group-filter').selectOption('Deploy');
  assert.equal(await settings.locator('.log-item').count(), 1);
  await settings.locator('#reset-filters-btn').click();

  await settings.locator('#group-filter').selectOption('ActionTest');
  assert.equal(await settings.locator('.log-item').count(), 1);
  await settings.locator('.log-row').first().click();
  await settings.waitForSelector('.log-detail .diag-callout.info');
  const actionDetailText = await settings.locator('.log-detail').innerText();
  assert.equal(actionDetailText.includes('action=none'), true);
  assert.equal(await settings.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await settings.locator('#reset-filters-btn').click();

  await settings.locator('#project-filter').selectOption('cindy-bark-plugin');
  assert.ok(await settings.locator('#session-filter option').count() >= 2);
  await settings.locator('#reset-filters-btn').click();

  // Exercise 3d and custom time range + invalid range guard + zero overflow at 320px.
  await settings.locator('#time-filter').selectOption('3d');
  assert.ok(await settings.locator('.log-item').count() >= 1);
  await settings.locator('#time-filter').selectOption('custom');
  await settings.waitForSelector('#custom-time-bar:not([hidden])');
  assert.equal(await settings.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await settings.locator('#custom-from').fill('2099-01-02T10:00');
  await settings.locator('#custom-to').fill('2099-01-01T10:00');
  await settings.waitForSelector('#custom-time-err:not([hidden])');
  await settings.locator('#reset-filters-btn').click();

  // Exercise debug recordSkipped toggle (wait until async PUT /kv completes).
  await settings.locator('#toggle-record-skipped').check();
  await settings.waitForFunction(() => {
    const el = document.querySelector('#toggle-record-skipped');
    return el.checked && !el.disabled && document.querySelector('#debug-skip-label').classList.contains('active');
  });
  assert.equal(prefs.data.history.recordSkipped, true);
  const dup = await main.evaluate(async (ctx) => {
    await window.dispatch({
      type: 'tool-call', tool: 'bark_alert', callId: 'risk-dup',
      args: { summary: 'Production DB migration blocked', category: 'risk', session_context: ctx,
        url: 'cindy://session/migration?device=' + 'ab'.repeat(32) }
    });
    return window.receipt.result;
  }, session_context);
  assert.equal(dup.skipped, 'duplicate');
  await settings.waitForFunction(() => Number(document.querySelector('#m-skipped').textContent) >= 1);

  // Open a second settings page to verify multi-page live sync for delete, undo, and clear.
  const settings2 = await context.newPage();
  settings2.on('pageerror', () => issues.push('page error'));
  await settings2.goto(origin + '/settings.html');
  await settings2.locator('#tab-history').click();
  await settings2.waitForSelector('#panel-history:not([hidden])');
  const beforeCount = await settings.locator('.log-item').count();
  await settings2.waitForFunction((n) => document.querySelectorAll('.log-item').length === n, beforeCount);

  // Expand first row, verify diagnostic drawer and single delete + undo synced to settings2.
  await settings.locator('.log-row').first().click();
  await settings.waitForSelector('.log-detail');
  await settings.locator('[data-delete-one]').click();
  await settings.waitForFunction((n) => document.querySelectorAll('.log-item').length === n - 1, beforeCount);
  await settings2.waitForFunction((n) => document.querySelectorAll('.log-item').length === n - 1, beforeCount);
  await settings.locator('#toast-undo').click();
  await settings.waitForFunction((n) => document.querySelectorAll('.log-item').length === n, beforeCount);
  await settings2.waitForFunction((n) => document.querySelectorAll('.log-item').length === n, beforeCount);

  // Verify 1,000-record strict FIFO retention even when all records share the same millisecond.
  await settings.evaluate(async () => {
    const now = Date.now() - 60000;
    const batch = [];
    for (let i = 1; i <= 1005; i++) {
      batch.push({
        // Reverse-lexicographic IDs ensure by_order(createdAt, seq) wins over random/primary-key order.
        id: 'cap-' + String(2000 - i).padStart(4, '0'),
        createdAt: now,
        seq: i,
        source: 'auto',
        alertKind: 'permission',
        status: 'delivered',
        title: 'Cap #' + i,
        body: 'Body ' + i,
        group: i % 2 ? 'CI' : 'Cindy',
        level: 'active',
        url: 'cindy://session/cap',
        sessionId: 'cap',
        projectName: 'cap-proj',
        meta: { device_key: 'should-never-persist' }
      });
    }
    await window.BarkHistory.putRecords(batch);
  });
  const capCheck = await settings.evaluate(async () => {
    const all = await window.BarkHistory.loadAll();
    const caps = all.filter((r) => r.id.startsWith('cap-'));
    return {
      total: all.length,
      newestCap: caps[0]?.title,
      oldestCap: caps[caps.length - 1]?.title,
      hasLeak: JSON.stringify(all).includes('should-never-persist')
    };
  });
  assert.equal(capCheck.total, 1000);
  assert.equal(capCheck.newestCap, 'Cap #1005');
  assert.equal(capCheck.hasLeak, false);

  // Verify alerts controls sync across open settings pages before closing settings2.
  await settings.locator('#tab-config').click();
  await settings.waitForSelector('#panel-config:not([hidden])');
  await settings2.locator('#tab-config').click();
  await settings2.waitForSelector('#panel-config:not([hidden])');
  await settings.locator('#alerts input[name="risk"]').uncheck();
  await settings2.waitForFunction(() => document.querySelector('#alerts input[name="risk"]').checked === false);
  await settings.locator('#alerts input[name="risk"]').check();
  await settings2.waitForFunction(() => document.querySelector('#alerts input[name="risk"]').checked === true);
  await settings.locator('#tab-history').click();
  await settings.waitForSelector('#panel-history:not([hidden])');
  await settings2.locator('#tab-history').click();
  await settings2.waitForSelector('#panel-history:not([hidden])');

  // Cleanup all via popover with two-step confirm, verify settings2 clears live, then return to Settings tab.
  await settings.locator('#cleanup-trigger').click();
  await settings.waitForSelector('#cleanup-popover:not([hidden])');
  await settings.locator('[data-cleanup-pick="all"]').click();
  await settings.locator('[data-cleanup-confirm="all"]').click();
  await settings.waitForSelector('.empty-state');
  await settings2.waitForSelector('.empty-state');
  assert.equal(await settings.evaluate(async () => (await window.BarkHistory.loadAll()).length), 0);
  await settings2.close();

  await settings.locator('#tab-config').click();
  await settings.waitForSelector('#panel-config:not([hidden])');
}

async function scenario(browser, locale, dark, width, region, { links = [], opensSettings = false } = {}) {
  const zh = locale === 'zh-CN';
  // Existing global-region fixtures explicitly opt into cindy://. Missing
  // appScheme is reserved for the migration path and falls back to cindycn://.
  const useGlobalScheme = region !== 'cn';
  const appUrl = useGlobalScheme ? 'cindy://' : 'cindycn://';
  let key = liveKey;
  const prefs = { data: { unrelated: 42, alerts: { future: false } } };
  if (useGlobalScheme) prefs.data.appScheme = 'cindy';
  const calls = [];
  const issues = [];
  const context = await browser.newContext({
    viewport: { width, height: 460 }, colorScheme: dark ? 'dark' : 'light'
  });
  const appContext = { ok: true, context: { uiLocale: locale, locale: 'en', region } };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const file = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (file === '/app-context') return route.fulfill({ json: appContext });
    if (file === '/kv' && request.method() === 'GET') return route.fulfill({ json: prefs.data });
    if (file === '/kv' && request.method() === 'PUT' && !live) {
      if (prefs.reject) return route.fulfill({ status: 500 });
      prefs.data = request.postDataJSON();
      return route.fulfill({ status: 204 });
    }
    if (file === '/secrets') return route.fulfill({ json: [{ key: 'bark_token', saved: !!key }] });
    if (file === '/secrets/bark_token' && !live) {
      key = request.method() === 'DELETE' ? undefined : request.postDataJSON().value;
      return route.fulfill({ status: 204 });
    }
    if (file === '/wake') return route.fulfill({ json: { state: 'running' } });
    if (file === '/logic') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><meta charset="utf-8"><script src="/main.js"></script>'
      });
    }
    if (['/main.js', '/history.js', '/settings.html', '/settings.js', '/settings.css', '/icon.png'].includes(file)) {
      return route.fulfill({
        path: path.join(root, file),
        headers: { 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'" }
      });
    }
    return route.abort();
  });

  const main = await context.newPage();
  const settings = await context.newPage();
  for (const page of [main, settings]) page.on('pageerror', () => issues.push('page error'));
  await main.exposeFunction('requestNode', (options) => {
    if (calls.length === 0) {
      assert.equal(options.params.title, zh ? 'Cindy · Bark 测试' : 'Cindy · Bark test');
      assert.equal(options.params.body, zh ? '这是一条来自 bark-push 的测试通知。' : 'This is a test notification from bark-push.');
      assert.equal(options.params.url, opensSettings ? appUrl + 'plugins/bark-push' : appUrl);
      assert.equal('settingsLinks' in options.params, false);
    }
    calls.push(options);
    return runWorker(options, key);
  });
  await main.addInitScript((host) => {
    window.backgroundDispatched = 0;
    window.cindy = {
      onHostMessage: (handler) => { window.dispatch = handler; },
      request: () => host,
      host: {
        call: async (server, tool) => {
          if (server === 'cindy_helper' && tool === 'list_sessions') {
            return {
              isError: false,
              content: [{
                type: 'text',
                text: JSON.stringify({
                  sessions: [
                    { id: 'task-42', title: 'Gateway rollout', workingDir: '/Users/dev/edge-gateway' },
                    { id: 'background', title: 'Plan alignment', workingDir: '/Users/dev/cindy-bark-plugin' },
                    { id: 'release', title: 'Release build', workingDir: '/Users/dev/cindy-bark-plugin' }
                  ]
                })
              }]
            };
          }
          return { isError: true, content: [{ type: 'text', text: 'UNSUPPORTED_CAPABILITY' }] };
        }
      },
      node: { request: async options => {
        const response = await window.requestNode(options);
        if (!options.callId && options.params.url.includes('session/')) window.backgroundDispatched++;
        return response;
      } },
      send: (message) => { window.receipt = message; }
    };
  }, appContext);
  await main.goto(origin + '/logic');
  await settings.goto(origin + '/settings.html');
  // Exercise a page with declared iOS routes without enabling an unverified
  // iOS route in the shipped plugin. The live check always uses the real page.
  if (links.length) {
    assert.equal(live, false);
    await settings.evaluate((entries) => {
      for (const [property, content] of entries) {
        const tag = document.createElement('meta');
        tag.setAttribute('property', property);
        tag.content = content;
        document.head.appendChild(tag);
      }
    }, links);
  }
  await settings.addStyleTag({ content: ':root { color-scheme: ' + (dark ? 'dark' : 'light') + '; }' });
  const token = settings.locator('#token');
  const test = settings.locator('#test');
  const result = settings.locator('#result');
  await settings.waitForFunction(() => !document.querySelector('#token').disabled, null, { timeout: 5000 });
  assert.equal(await settings.locator('html').getAttribute('lang'), zh ? 'zh-CN' : 'en');
  assert.equal(await token.getAttribute('type'), 'password');
  if (!live) {
    assert.equal(await test.isDisabled(), true);
    await token.fill('https://api.day.app/invalid/example');
    await test.click();
    assert.equal(await result.getAttribute('class'), 'error');
    assert.equal(calls.length, 0);
    await token.fill('fake-device-key');
    if (dark) {
      await settings.locator('#save').click();
      await settings.waitForSelector('#state.saved');
      assert.equal(calls.length, 0);
      assert.equal(await token.inputValue(), '');
      assert.equal(key, 'fake-device-key');
    }
  }
  assert.equal(await test.isEnabled(), true);
  // A second click while busy must not enqueue another test.
  await test.evaluate((button) => { button.click(); button.click(); });
  await settings.waitForSelector('#result.success, #result.error', { timeout: 35000 });
  assert.equal(await result.getAttribute('class'), 'success', await result.textContent());
  assert.match(await result.textContent(), opensSettings
    ? (zh ? /返回 bark-push 设置页/ : /return to bark-push settings/)
    : (zh ? /打开 Cindy/ : /opens Cindy/));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'bark/push');
  assert.equal('callId' in calls[0], false);
  assert.equal(await token.inputValue(), '');
  assert.equal(await settings.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(issues, []);
  if (!live && process.env.SCREENSHOT_DIR) {
    await settings.screenshot({ fullPage: true, path: path.join(process.env.SCREENSHOT_DIR,
      locale + '-' + width + (dark ? '-dark' : '-light') + '.png') });
  }
  if (!live) {
    assert.equal(JSON.stringify(calls).includes(key), false);
    const push = (args) => main.evaluate(async (args) => {
      await window.dispatch({ type: 'tool-call', tool: 'bark_send', args, callId: 'chat-1' });
      return window.receipt;
    }, args);
    const session_context = { session_id: 'task-42', workdir: '/private/path', has_tags: true };
    const fields = { icon: 'https://example.org/icon.png', url: 'app://open', level: 'passive', body: 'Ready' };
    const receipt = await push({ ...fields, session_context });
    assert.equal(receipt.result.accepted, true);
    assert.equal(calls[1].callId, 'chat-1');
    assert.equal(calls[1].cancelWithCall, true);
    assert.deepEqual(calls[1].params, fields);
    assert.equal((await push({ session_context })).ok, true);
    assert.equal(calls[2].params.url, appUrl + 'session/task-42');
    assert.equal('session_context' in calls[2].params, false);
    assert.equal((await push({})).ok, true);
    assert.equal(calls[3].params.url, appUrl);
    assert.equal((await push({ level: 'loud' })).errorCode, 'INVALID_FIELD');
    await exerciseAlerts({ main, settings, prefs, calls, zh, appUrl, session_context });
    await exerciseHistory({ context, main, settings, prefs, key, session_context, issues, appUrl });
    await token.fill('replacement-key');
    await settings.locator('#save').click();
    await settings.waitForFunction(() => !document.querySelector('#clear').disabled);
    assert.equal(key, 'replacement-key');
    await settings.locator('#clear').click();
    await settings.locator('#clear').click();
    await settings.waitForSelector('#state.saved', { state: 'detached' });
    assert.equal(key, undefined);
    assert.equal(await test.isDisabled(), true);
    assert.deepEqual(issues, []);
    console.log('PASS', locale, dark ? 'dark' : 'light', width, calls[0].params.url);
  } else {
    console.log('LIVE', await result.textContent(), 'POST count:', dispatches);
  }
  await context.close();
}

async function exerciseMigrationAndPersistence(browser) {
  const context = await browser.newContext({ viewport: { width: 520, height: 460 } });
  const issues = [];
  const appContext = { ok: true, context: { uiLocale: 'zh-CN', locale: 'en', region: 'cn' } };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const file = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (file === '/app-context') return route.fulfill({ json: appContext });
    if (file === '/kv') return route.fulfill({ json: {} });
    if (file === '/secrets') return route.fulfill({ json: [{ key: 'bark_token', saved: true }] });
    if (file === '/wake') return route.fulfill({ json: { state: 'running' } });
    if (file === '/logic') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><meta charset="utf-8"><script src="/main.js"></script>'
      });
    }
    if (file === '/seed') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8">' });
    }
    if (['/main.js', '/history.js', '/settings.html', '/settings.js', '/settings.css', '/icon.png'].includes(file)) {
      return route.fulfill({
        path: path.join(root, file),
        headers: { 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'" }
      });
    }
    return route.abort();
  });

  // 1. Seed a legacy v2 IndexedDB with 1,015 records containing duplicate/abnormal seqs AND legacy secrets.
  const fixedTs = Date.now();
  const seed = await context.newPage();
  seed.on('pageerror', () => issues.push('seed page error'));
  await seed.goto(origin + '/seed');
  await seed.evaluate(async (ts) => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('bark-push-history', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        const store = db.createObjectStore('records', { keyPath: 'id' });
        store.createIndex('by_createdAt', 'createdAt');
        store.createIndex('by_order', ['createdAt', 'seq']);
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('records', 'readwrite');
        const store = tx.objectStore('records');
        for (let i = 1; i <= 1015; i++) {
          const createdAt = i <= 1000 ? ts - (1016 - i) : ts;
          // Deliberately inject duplicate seq=7 on same-ms records and legacy sensitive data on kept records.
          const isPoisoned = i === 1015;
          store.put({
            id: 'v1-' + String(i).padStart(4, '0'),
            createdAt,
            seq: i > 1000 ? 7 : (i % 2 ? 7 : undefined),
            bark_token: isPoisoned ? 'LEGACY_TOP_TOKEN' : undefined,
            source: 'manual',
            status: 'delivered',
            title: 'Legacy #' + i,
            body: isPoisoned ? 'Check https://example.org/#%74oken%3DLEGACY_BODY_HASH' : 'Body #' + i,
            url: isPoisoned ? 'https://api.day.app/push?token=LEGACY_Q#%74oken%3DLEGACY_URL_HASH' : undefined,
            group: 'Cindy',
            level: 'active',
            meta: isPoisoned ? { device_key: 'LEGACY_DK', copy: 'Bearer LEGACY_COPY' } : {}
          });
        }
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, fixedTs);
  await seed.close();

  // 2. Open settings.html (v3 upgrade) and verify immediate trim, unique renumbered seqs, and full sanitization.
  const settings = await context.newPage();
  settings.on('pageerror', () => issues.push('settings page error'));
  await settings.goto(origin + '/settings.html');
  const migrated = await settings.evaluate(async () => {
    const all = await window.BarkHistory.loadAll();
    const db = await window.BarkHistory.openDb();
    const metaSeq = await new Promise((resolve) => {
      const tx = db.transaction('meta', 'readonly');
      const r = tx.objectStore('meta').get('seq');
      r.onsuccess = () => resolve(r.result?.value);
    });
    const seqs = all.map((r) => r.seq);
    return {
      count: all.length,
      uniqueSeqCount: new Set(seqs).size,
      newestId: all[0]?.id,
      newestSeq: all[0]?.seq,
      oldestId: all[all.length - 1]?.id,
      oldestSeq: all[all.length - 1]?.seq,
      metaSeq,
      dump: JSON.stringify(all)
    };
  });
  assert.equal(migrated.count, 1000);
  assert.equal(migrated.uniqueSeqCount, 1000);
  assert.equal(migrated.newestId, 'v1-1015');
  assert.equal(migrated.newestSeq, 1015);
  assert.equal(migrated.oldestId, 'v1-0016');
  assert.equal(migrated.oldestSeq, 16);
  assert.equal(migrated.metaSeq, 1015);
  for (const leak of ['LEGACY_TOP_TOKEN', 'LEGACY_BODY_HASH', 'LEGACY_Q', 'LEGACY_URL_HASH', 'LEGACY_DK', 'LEGACY_COPY']) {
    assert.equal(migrated.dump.includes(leak), false, 'unexpected legacy secret after migration: ' + leak);
  }

  // 3. Boot main.js twice (simulated resident restart) with Date.now pinned to fixedTs; verify persistent seq
  //    continues at 1016 and 1017 and storage-time URL query/encoded-hash/copy redaction strips secrets.
  const bootAndSend = async (callId, args) => {
    const main = await context.newPage();
    main.on('pageerror', () => issues.push('main page error'));
    await main.exposeFunction('requestNode', (options) => runWorker(options, 'fake-device-key'));
    await main.addInitScript(({ host, ts }) => {
      Date.now = () => ts;
      window.cindy = {
        onHostMessage: (handler) => { window.dispatch = handler; },
        request: () => host,
        node: { request: (options) => window.requestNode(options) },
        send: (message) => { window.receipt = message; }
      };
    }, { host: appContext, ts: fixedTs });
    await main.goto(origin + '/logic');
    const receipt = await main.evaluate(async ({ id, payload }) => {
      await window.dispatch({ type: 'tool-call', tool: 'bark_send', callId: id, args: payload });
      return window.receipt;
    }, { id: callId, payload: args });
    assert.equal(receipt.result.accepted, true);
    await main.close();
  };

  await bootAndSend('r1', { body: 'Post-upgrade #1' });
  await bootAndSend('r2', {
    body: 'Post-upgrade #2 https://example.org/#%74oken%3DBROWSER_ENC_BODY',
    url: 'https://api.day.app/push?token=BROWSER_SECRET_Q&ok=1#%74oken%3DBROWSER_ENC_URL',
    soundUrl: 'https://example.org/s.caf?device_key=BROWSER_SECRET_S',
    copy: 'Bearer BROWSER_SECRET_COPY'
  });

  // 4. Verify putRecords/undo allocates strictly monotonic seq > meta.seq instead of reusing stale seq.
  const afterUndoSeq = await settings.evaluate(async () => {
    const before = await window.BarkHistory.loadAll();
    const staleRec = { ...before[1], id: 'undo-restored', seq: 5 };
    await window.BarkHistory.putRecords([staleRec]);
    const all = await window.BarkHistory.loadAll();
    return {
      count: all.length,
      uniqueSeqCount: new Set(all.map((r) => r.seq)).size,
      first: all[0],
      second: all[1],
      third: all[2],
      dump: JSON.stringify(all)
    };
  });
  assert.equal(afterUndoSeq.count, 1000);
  assert.equal(afterUndoSeq.uniqueSeqCount, 1000);
  assert.equal(afterUndoSeq.first.id, 'undo-restored');
  assert.equal(afterUndoSeq.first.seq, 1018);
  assert.equal(afterUndoSeq.second.body.startsWith('Post-upgrade #2'), true);
  assert.equal(afterUndoSeq.second.seq, 1017);
  assert.equal(afterUndoSeq.third.body, 'Post-upgrade #1');
  assert.equal(afterUndoSeq.third.seq, 1016);
  for (const leak of ['BROWSER_SECRET_Q', 'BROWSER_SECRET_S', 'BROWSER_SECRET_COPY', 'BROWSER_ENC_BODY', 'BROWSER_ENC_URL']) {
    assert.equal(afterUndoSeq.dump.includes(leak), false, 'unexpected browser secret: ' + leak);
  }
  assert.equal(afterUndoSeq.second.url.includes('ok=1'), true);
  assert.equal(afterUndoSeq.second.meta.copy, '[REDACTED]');

  // 5. Verify executeCleanup does not drop a history-updated record arriving while deleteByIds awaits.
  await settings.locator('#tab-history').click();
  await settings.waitForSelector('#panel-history:not([hidden])');
  const arrivalSurvives = await settings.evaluate(async () => {
    const origDelete = window.BarkHistory.deleteByIds;
    window.BarkHistory.deleteByIds = async (ids) => {
      await origDelete(ids);
      // Simulate main.js broadcasting a brand-new record while cleanup is awaiting.
      const ch = new BroadcastChannel('bark-push.settings');
      ch.postMessage({
        type: 'history-updated',
        record: {
          id: 'mid-cleanup-new',
          createdAt: Date.now() + 1000,
          seq: 9999,
          source: 'manual',
          status: 'delivered',
          title: 'Arrived during cleanup',
          body: 'Must stay visible',
          group: 'Cindy',
          level: 'active',
          meta: {}
        }
      });
      ch.close();
      await new Promise((r) => setTimeout(r, 30));
    };
    try {
      // Seed one skipped record, then trigger cleanup 'skipped'.
      const ch = new BroadcastChannel('bark-push.settings');
      ch.postMessage({
        type: 'history-updated',
        record: {
          id: 'skip-to-delete',
          createdAt: Date.now() + 500,
          seq: 9998,
          source: 'auto',
          status: 'skipped',
          skipReason: 'disabled',
          title: 'Old skipped',
          body: 'Will delete',
          group: 'Cindy',
          level: 'active',
          meta: {}
        }
      });
      ch.close();
      await new Promise((r) => setTimeout(r, 30));
      document.querySelector('#cleanup-trigger').click();
      document.querySelector('[data-cleanup-pick="skipped"]').click();
      document.querySelector('[data-cleanup-confirm="skipped"]').click();
      await new Promise((r) => setTimeout(r, 80));
      const titles = [...document.querySelectorAll('.row-title')].map((el) => el.textContent);
      return { hasNew: titles.includes('Arrived during cleanup'), hasOld: titles.includes('Old skipped') };
    } finally {
      window.BarkHistory.deleteByIds = origDelete;
    }
  });
  assert.equal(arrivalSurvives.hasNew, true);
  assert.equal(arrivalSurvives.hasOld, false);

  // 5b. Verify loadHistory loops past 2+ concurrent history-updated mutations until stable,
  //     and verify cross-page history-cleared during cleanup invalidates undo so cleared records cannot resurrect.
  const loopAndUndoCheck = await settings.evaluate(async () => {
    const broadcastAndWait = async (msg) => {
      const ack = new BroadcastChannel('bark-push.settings');
      const delivered = new Promise((resolve) => {
        ack.onmessage = () => resolve();
      });
      const sender = new BroadcastChannel('bark-push.settings');
      sender.postMessage(msg);
      await Promise.race([delivered, new Promise((r) => setTimeout(r, 500))]);
      ack.close();
      sender.close();
      await new Promise((r) => setTimeout(r, 0));
    };
    const waitUntil = async (fn, timeoutMs = 2000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (fn()) return true;
        await new Promise((r) => setTimeout(r, 20));
      }
      return Boolean(fn());
    };
    const origLoad = window.BarkHistory.loadAll;
    let loadCalls = 0;
    window.BarkHistory.loadAll = async () => {
      loadCalls++;
      const res = await origLoad();
      if (loadCalls <= 2) {
        await broadcastAndWait({
          type: 'history-updated',
          record: {
            id: 'multi-race-' + loadCalls,
            createdAt: Date.now() + 2000 + loadCalls,
            seq: 10000 + loadCalls,
            source: 'manual',
            status: 'delivered',
            title: 'Race #' + loadCalls,
            body: 'Stable check',
            group: 'Cindy',
            level: 'active',
            meta: {}
          }
        });
      }
      if (loadCalls === 3) {
        res.unshift({
          id: 'multi-race-final',
          createdAt: Date.now() + 3000,
          seq: 10010,
          source: 'manual',
          status: 'delivered',
          title: 'Final after 3rd load',
          body: 'Stabilized',
          group: 'Cindy',
          level: 'active',
          meta: {}
        });
      }
      return res;
    };
    let loadStabilized = false;
    try {
      await broadcastAndWait({ type: 'history-restored', originId: 'other-page' });
      loadStabilized = await waitUntil(() => {
        const titles = [...document.querySelectorAll('.row-title')].map((el) => el.textContent);
        return loadCalls >= 3 && titles.includes('Final after 3rd load');
      });
    } finally {
      window.BarkHistory.loadAll = origLoad;
    }

    // Now test cleanup undo conflict: remote history-cleared arrives during executeCleanup('skipped')
    const origDelete = window.BarkHistory.deleteByIds;
    let undoHiddenAfterConflict = false;
    let dbCountAfterUndoClick = -1;
    let deleteFinished = false;
    window.BarkHistory.deleteByIds = async (ids) => {
      await origDelete(ids);
      await window.BarkHistory.clearAll();
      await broadcastAndWait({ type: 'history-cleared', originId: 'other-page' });
      deleteFinished = true;
    };
    try {
      await broadcastAndWait({
        type: 'history-updated',
        record: {
          id: 'skip-conflict',
          createdAt: Date.now() + 4000,
          seq: 10020,
          source: 'auto',
          status: 'skipped',
          skipReason: 'disabled',
          title: 'Conflict skipped',
          body: 'Must not resurrect',
          group: 'Cindy',
          level: 'active',
          meta: {}
        }
      });
      document.querySelector('#cleanup-trigger').click();
      document.querySelector('[data-cleanup-pick="skipped"]').click();
      document.querySelector('[data-cleanup-confirm="skipped"]').click();
      await waitUntil(() => deleteFinished);
      await new Promise((r) => setTimeout(r, 80));
      const undoBtn = document.querySelector('#toast-undo');
      undoHiddenAfterConflict = undoBtn.hidden === true;
      undoBtn.click();
      await new Promise((r) => setTimeout(r, 80));
      dbCountAfterUndoClick = (await window.BarkHistory.loadAll()).length;
    } finally {
      window.BarkHistory.deleteByIds = origDelete;
    }
    return { loadStabilized, undoHiddenAfterConflict, dbCountAfterUndoClick };
  });
  assert.equal(loopAndUndoCheck.loadStabilized, true);
  assert.equal(loopAndUndoCheck.undoHiddenAfterConflict, true);
  assert.equal(loopAndUndoCheck.dbCountAfterUndoClick, 0);
  assert.deepEqual(issues, []);
  await context.close();

  // 6. Verify settings concurrency: (a) initAlerts stale GET does not overwrite live broadcast,
  //    and (b) concurrent cross-page toggles serialize via Web Locks without losing either key.
  const ctx2 = await browser.newContext({ viewport: { width: 520, height: 460 } });
  const issues2 = [];
  const kvState = { data: { alerts: { risk: true, important: true }, history: { recordSkipped: false } } };
  let delayNextGet = false;
  let releaseDelayedGet = null;
  let delayedGetReached = null;
  const delayedGetReady = new Promise((resolve) => { delayedGetReached = resolve; });
  let slowKvMs = 0;
  let kvPutCount = 0;
  await ctx2.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const file = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (file === '/app-context') return route.fulfill({ json: appContext });
    if (file === '/kv' && request.method() === 'GET') {
      const snap = JSON.parse(JSON.stringify(kvState.data));
      if (delayNextGet) {
        delayNextGet = false;
        delayedGetReached();
        await new Promise((resolve) => { releaseDelayedGet = resolve; });
        return route.fulfill({ json: snap }).catch(() => {});
      }
      if (slowKvMs > 0) await new Promise((r) => setTimeout(r, slowKvMs));
      return route.fulfill({ json: kvState.data }).catch(() => {});
    }
    if (file === '/kv' && request.method() === 'PUT') {
      if (slowKvMs > 0) await new Promise((r) => setTimeout(r, slowKvMs));
      kvPutCount++;
      kvState.data = request.postDataJSON();
      return route.fulfill({ status: 204 }).catch(() => {});
    }
    if (file === '/secrets') return route.fulfill({ json: [{ key: 'bark_token', saved: true }] });
    if (file === '/wake') return route.fulfill({ json: { state: 'running' } });
    if (['/history.js', '/settings.html', '/settings.js', '/settings.css', '/icon.png'].includes(file)) {
      return route.fulfill({
        path: path.join(root, file),
        headers: { 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'" }
      });
    }
    return route.abort();
  });

  const pageA = await ctx2.newPage();
  pageA.on('pageerror', () => issues2.push('pageA error'));
  await pageA.goto(origin + '/settings.html');
  await pageA.waitForFunction(() => !document.querySelector('#alerts').disabled);

  // (a) Open pageB with a delayed stale GET /kv; while pending, pageA disables risk and broadcasts.
  delayNextGet = true;
  const pageB = await ctx2.newPage();
  pageB.on('pageerror', () => issues2.push('pageB error'));
  const navB = pageB.goto(origin + '/settings.html');
  await delayedGetReady;
  await pageA.locator('#alerts input[name="risk"]').uncheck();
  await pageA.waitForFunction(() => !document.querySelector('#alerts').disabled);
  releaseDelayedGet();
  await navB;
  await pageB.waitForFunction(() => !document.querySelector('#alerts').disabled);
  assert.equal(await pageB.locator('#alerts input[name="risk"]').isChecked(), false);

  // (b) Concurrent cross-page saves on distinct keys (pageA enables risk, pageB disables important) with slow /kv.
  slowKvMs = 40;
  await Promise.all([
    pageA.locator('#alerts input[name="risk"]').check(),
    pageB.locator('#alerts input[name="important"]').uncheck()
  ]);
  await pageA.waitForFunction(() => !document.querySelector('#alerts').disabled);
  await pageB.waitForFunction(() => !document.querySelector('#alerts').disabled);
  assert.equal(kvState.data.alerts.risk, true);
  assert.equal(kvState.data.alerts.important, false);
  await pageA.waitForFunction(() => document.querySelector('#alerts input[name="important"]').checked === false);
  await pageB.waitForFunction(() => document.querySelector('#alerts input[name="risk"]').checked === true);

  // (c) Verify IndexedDB cross-page lease lock fallback when navigator.locks is unavailable:
  //     (c1) Heartbeat renewal keeps lease alive past LOCK_TTL_MS so long /kv requests still serialize.
  //     (c2) openDb() returning null (e.g. onblocked/unavailable) fails closed with zero PUT /kv.
  //     (c3) Lease loss detected by renewLock before PUT /kv fails closed with zero PUT /kv.
  //     (c4) Hanging renewLock triggers the expiry watchdog and aborts the in-flight request with zero PUT /kv.
  const pageC = await ctx2.newPage();
  const pageD = await ctx2.newPage();
  pageC.on('pageerror', () => issues2.push('pageC error'));
  pageD.on('pageerror', () => issues2.push('pageD error'));
  for (const p of [pageC, pageD]) {
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
    });
  }
  await Promise.all([pageC.goto(origin + '/settings.html'), pageD.goto(origin + '/settings.html')]);
  await pageC.waitForFunction(() => !document.querySelector('#alerts').disabled);
  await pageD.waitForFunction(() => !document.querySelector('#alerts').disabled);
  assert.equal(await pageC.evaluate(() => navigator.locks === undefined), true);

  // (c1) Short TTL (140ms) with slow /kv (95ms per GET/PUT -> ~190ms > 140ms TTL)
  slowKvMs = 95;
  for (const p of [pageC, pageD]) {
    await p.evaluate(() => {
      window.BarkHistory.LOCK_TTL_MS = 140;
      window.BarkHistory.LOCK_RENEW_MS = 40;
      window.BarkHistory.LOCK_WAIT_MS = 3000;
      window.__origOpenDb = window.BarkHistory.openDb;
      window.__origRenewLock = window.BarkHistory.renewLock;
      window.__renewCalls = 0;
      window.BarkHistory.renewLock = async (...args) => {
        window.__renewCalls++;
        return window.__origRenewLock(...args);
      };
    });
  }
  await Promise.all([
    pageC.locator('#alerts input[name="risk"]').uncheck(),
    pageD.locator('#alerts input[name="completed"]').check()
  ]);
  await pageC.waitForFunction(() => !document.querySelector('#alerts').disabled);
  await pageD.waitForFunction(() => !document.querySelector('#alerts').disabled);
  assert.equal(kvState.data.alerts.risk, false);
  assert.equal(kvState.data.alerts.completed, true);
  assert.equal(kvState.data.alerts.important, false);
  await pageC.waitForFunction(() => document.querySelector('#alerts input[name="completed"]').checked === true);
  await pageD.waitForFunction(() => document.querySelector('#alerts input[name="risk"]').checked === false);
  const totalRenews = (await pageC.evaluate(() => window.__renewCalls))
    + (await pageD.evaluate(() => window.__renewCalls));
  assert.ok(totalRenews >= 2, `expected heartbeat/pre-PUT renewals >= 2, got ${totalRenews}`);

  // (c2) openDb() -> null must fail closed (no PUT /kv, UI rolls back with error)
  slowKvMs = 0;
  await pageC.evaluate(() => {
    window.BarkHistory.LOCK_WAIT_MS = 120;
    window.BarkHistory.openDb = async () => null;
  });
  let putsBefore = kvPutCount;
  await pageC.locator('#alerts input[name="risk"]').click();
  await pageC.waitForFunction(() => !document.querySelector('#alerts').disabled);
  assert.equal(kvPutCount, putsBefore);
  assert.equal(await pageC.locator('#alerts input[name="risk"]').isChecked(), false);
  assert.equal(await pageC.locator('#alerts-status').getAttribute('class'), 'error');

  // (c3) renewLock() -> false before PUT /kv must fail closed (no PUT /kv, UI rolls back with error)
  await pageC.evaluate(() => {
    window.BarkHistory.openDb = window.__origOpenDb;
    window.BarkHistory.LOCK_TTL_MS = 500;
    window.BarkHistory.LOCK_WAIT_MS = 1000;
    window.BarkHistory.renewLock = async () => false;
  });
  putsBefore = kvPutCount;
  await pageC.locator('#alerts input[name="risk"]').click();
  await pageC.waitForFunction(() => !document.querySelector('#alerts').disabled);
  assert.equal(kvPutCount, putsBefore);
  assert.equal(await pageC.locator('#alerts input[name="risk"]').isChecked(), false);
  assert.equal(await pageC.locator('#alerts-status').getAttribute('class'), 'error');

  // (c4) Hanging renewLock triggers expiry watchdog and aborts slow GET /kv before PUT
  slowKvMs = 300;
  await pageC.evaluate(() => {
    window.BarkHistory.LOCK_TTL_MS = 120;
    window.BarkHistory.LOCK_RENEW_MS = 40;
    window.BarkHistory.renewLock = () => new Promise(() => {});
  });
  putsBefore = kvPutCount;
  await pageC.locator('#alerts input[name="risk"]').click();
  await pageC.waitForFunction(() => !document.querySelector('#alerts').disabled);
  assert.equal(kvPutCount, putsBefore);
  assert.equal(await pageC.locator('#alerts input[name="risk"]').isChecked(), false);
  assert.equal(await pageC.locator('#alerts-status').getAttribute('class'), 'error');

  assert.deepEqual(issues2, []);
  await ctx2.close();
  console.log('PASS migration+persistence+concurrency v2->v3');
}

(async () => {
  if (live && !liveKey) throw new Error('Set BARK_TOKEN in your shell to run the live test.');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    await scenario(browser, 'zh-CN', false, 320, 'cn');
    if (!live) {
      await scenario(browser, 'zh-CN', true, 520, 'global');
      await scenario(browser, 'en', false, 520, 'cn');
      await scenario(browser, 'en', true, 320, 'global');
      await scenario(browser, 'fr', false, 320);
      await scenario(browser, 'zh-CN', true, 320, 'cn', {
        links: [['al:ios:url', 'cindy://plugins/bark-push'], ['al:iphone:url', 'cindycn://plugins/bark-push']],
        opensSettings: true
      });
      await scenario(browser, 'en', false, 320, 'global', {
        links: [['al:ios:url', 'cindy://plugins/bark-push']], opensSettings: true
      });
      await scenario(browser, 'zh-CN', false, 320, 'global', {
        links: [['al:ios:url', 'cindy://plugins/cindy-bark'], ['al:ios:url', 'cindycn://plugins/bark-push'],
          ['al:ios:url', 'https://example.org/settings'], ['al:android:url', 'cindy://plugins/bark-push']]
      });
      await exerciseMigrationAndPersistence(browser);
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(live ? 'Live check did not confirm acceptance. Check the device before repeating.' : error);
  process.exitCode = 1;
});
