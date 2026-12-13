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
  assert.deepEqual(await switches.evaluateAll(items => items.map(item => [item.name, item.checked])), [
    ['includeSummary', true],
    ['permission', true], ['plan_review', true], ['ask_user_question', true], ['plugin_setup', true],
    ['input_handoff', true], ['error', true], ['completed', false], ['important', true]
  ]);
  assert.equal(await important.getAttribute('aria-label'), zh ? 'AI 重要提醒' : 'Important AI alerts');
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
  assert.deepEqual(prefs.data, { unrelated: 42, alerts: { future: false, permission: true, delaySeconds: 0, important: false } });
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

async function scenario(browser, locale, dark, width, region, { links = [], opensSettings = false } = {}) {
  const zh = locale === 'zh-CN';
  const appUrl = region === 'cn' ? 'cindycn://' : 'cindy://';
  let key = liveKey;
  const prefs = { data: { unrelated: 42, alerts: { future: false } } };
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
    if (['/main.js', '/settings.html', '/settings.js', '/settings.css'].includes(file)) {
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
      assert.equal(options.params.body, zh ? '这是一条来自 cindy-bark 的测试通知。' : 'This is a test notification from cindy-bark.');
      assert.equal(options.params.url, opensSettings ? appUrl + 'plugins/cindy-bark' : appUrl);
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
    ? (zh ? /返回 cindy-bark 设置页/ : /return to cindy-bark settings/)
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
        links: [['al:ios:url', 'cindy://plugins/cindy-bark'], ['al:iphone:url', 'cindycn://plugins/cindy-bark']],
        opensSettings: true
      });
      await scenario(browser, 'en', false, 320, 'global', {
        links: [['al:ios:url', 'cindy://plugins/cindy-bark']], opensSettings: true
      });
      await scenario(browser, 'zh-CN', false, 320, 'global', {
        links: [['al:ios:url', 'cindy://plugins/other'], ['al:ios:url', 'cindycn://plugins/cindy-bark'],
          ['al:ios:url', 'https://example.org/settings'], ['al:android:url', 'cindy://plugins/cindy-bark']]
      });
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(live ? 'Live check did not confirm acceptance. Check the device before repeating.' : error);
  process.exitCode = 1;
});
