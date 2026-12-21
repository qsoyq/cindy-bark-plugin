'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { push } = require('../cindy-bark/node/push.cjs');
const manifest = require('../cindy-bark/ghost.json');
const script = readFileSync(require.resolve('../cindy-bark/main.js'), 'utf8');

// Load the real entry point and inspect the outgoing JSON at the network boundary.
function plugin(region, { kv = {}, kvError = false } = {}) {
  let dispatch, settings;
  const payloads = [];
  const state = { kv: { ...kv }, kvError };
  const cindy = {
    onHostMessage(handler) { dispatch = handler; },
    async request() {
      if (!region) throw new Error('App context unavailable');
      return { ok: true, context: { region, uiLocale: 'en' } };
    },
    node: {
      async request({ params }) {
        assert.equal(Object.hasOwn(params, 'session_context'), false);
        const result = await push(params, 'fake-key', async ({ body }) => {
          payloads.push(JSON.parse(body));
          return { ok: true, status: 200, body: '{"code":200}' };
        });
        return { ok: true, result };
      }
    },
    send() {}
  };
  const broadcasts = [];
  class BroadcastChannel {
    constructor(name) {
      assert.equal(name, manifest.id + '.settings');
      settings = this;
    }
    postMessage(msg) { broadcasts.push(msg); }
  }
  const fetch = async (url) => {
    if (url === '/kv') {
      if (state.kvError) return { ok: false, status: 500 };
      return { ok: true, json: async () => ({ ...state.kv }) };
    }
    throw new Error('Unexpected fetch: ' + url);
  };
  vm.runInNewContext(script, { cindy, BroadcastChannel, fetch, setTimeout() {} });
  return {
    payloads,
    broadcasts,
    state,
    send: (args) => dispatch({ type: 'tool-call', tool: 'bark_send', callId: 'chat', args }),
    broadcast: (data) => settings.onmessage({ data }),
    test: (settingsLinks, id = 'settings-test') =>
      settings.onmessage({ data: { type: 'test', id, settingsLinks } })
  };
}

test('a test prefers the current plugin settings link for the configured scheme, once per click', async () => {
  const links = ['cindy://plugins/bark-push', 'cindycn://plugins/bark-push'];
  const cases = [
    ['global', {}, 'cindycn://'],
    ['cn', { appScheme: 'cindycn' }, 'cindycn://'],
    ['cn', { appScheme: 'cindy' }, 'cindy://'],
    [null, { appScheme: 'cindy' }, 'cindy://']
  ];
  for (const [region, kv, app] of cases) {
    const client = plugin(region, { kv });
    await Promise.all([client.test(links), client.test(links)]);
    assert.equal(client.payloads.length, 1);
    assert.equal(client.payloads[0].icon, 'https://raw.githubusercontent.com/makecindy/cindy/main/apps/desktop/resources/companion-preset-avatars/cindy.png');
    assert.equal(client.payloads[0].url, app + 'plugins/' + manifest.id);
    assert.equal(Object.hasOwn(client.payloads[0], 'settingsLinks'), false);
    assert.equal(client.broadcasts.at(-1).appScheme, app.slice(0, -3));
    await client.test([], 'another-click');
    assert.equal(client.payloads[1].url, app);
    await client.send({ session_context: { session_id: 'another-task' } });
    assert.equal(client.payloads[2].url, app + 'session/another-task');
  }
});

test('invalid, unrelated, or wrong-edition settings links fall back without a second POST', async () => {
  const candidates = [
    undefined, null, [], 'cindy://plugins/bark-push', [null, 42], ['cindycn://plugins/bark-push'],
    ['cindy://plugins/cindy-bark'], ['cindy://plugins/another-plugin'], ['cindy://session/old-task'], ['cindy://plugins'],
    ['cindy://plugins/bark-push?device=somewhere'], ['cindy://plugins/bark-push#settings'],
    ['cindy-ghost://bark-push/settings.html'], ['https://example.org/settings'], ['javascript:alert(1)']
  ];
  for (const links of candidates) {
    const client = plugin('global', { kv: { appScheme: 'cindy' } });
    await client.test(links);
    assert.deepEqual(client.payloads.map(item => item.url), ['cindy://']);
  }
  const defaultCn = plugin('global');
  await defaultCn.test(['cindy://plugins/bark-push']);
  assert.deepEqual(defaultCn.payloads.map(item => item.url), ['cindycn://']);

  const kvUnavailable = plugin('global', { kvError: true });
  await kvUnavailable.test(['cindycn://plugins/bark-push', 'cindy://plugins/bark-push']);
  assert.deepEqual(kvUnavailable.payloads.map(item => item.url), ['cindycn://']);
});

test('without a settings link, default falls back to cindycn:// and honors configured scheme', async () => {
  assert.equal(manifest.sessionContext, true);
  const cases = [
    ['cn', {}, 'cindycn://'],
    ['global', {}, 'cindycn://'],
    [null, {}, 'cindycn://'],
    ['global', { appScheme: 'unknown' }, 'cindycn://'],
    ['cn', { appScheme: 'cindy' }, 'cindy://'],
    [null, { appScheme: 'cindy' }, 'cindy://']
  ];
  for (const [region, kv, app] of cases) {
    const client = plugin(region, { kv });
    await client.send({ session_context: { session_id: 'a:1.2', workdir: '/private/path' } });
    await client.test();
    assert.deepEqual(client.payloads.map(p => p.url), [app + 'session/a%3A1%2E2', app]);
    assert.equal(JSON.stringify(client.payloads).includes('/private/path'), false);
  }
});

test('broadcast app-scheme-changed updates the active scheme immediately even if /kv fails', async () => {
  const client = plugin('cn', { kvError: true });
  await client.send({ session_context: { session_id: 'first' } });
  await client.broadcast({ type: 'app-scheme-changed', appScheme: 'cindy' });
  await client.send({ session_context: { session_id: 'second' } });
  await client.test(['cindy://plugins/bark-push'], 'after-switch');
  assert.deepEqual(client.payloads.map(p => p.url), [
    'cindycn://session/first',
    'cindy://session/second',
    'cindy://plugins/bark-push'
  ]);
});

test('each chat uses its own ID, without forwarding the session snapshot', async () => {
  const client = plugin('global');
  const ids = ['a7fd85e7-e655-4423-bdf4-2bcc4d9666a1', 'task_2'];
  await Promise.all(ids.map(session_id => client.send({
    markdown: '**Done**', session_context: { session_id, workdir: '/private/path', pinned: true }
  })));
  assert.equal(client.payloads.length, ids.length);
  for (const id of ids) {
    const item = client.payloads.find(p => p.url === 'cindycn://session/' + id);
    assert.deepEqual(item, { markdown: '**Done**', url: 'cindycn://session/' + id,
      icon: 'https://raw.githubusercontent.com/makecindy/cindy/main/apps/desktop/resources/companion-preset-avatars/cindy.png',
      device_key: 'fake-key', title: 'Cindy', group: 'Cindy', level: 'active' });
  }
});

test('explicit URLs and Bark actions override automatic navigation', async () => {
  const client = plugin('cn');
  const session_context = { session_id: 'task-1', workdir: '/private/path' };
  const custom = 'https://example.org/report?build=42#summary';
  await client.send({ url: custom, session_context });
  await client.send({ action: 'none', session_context });
  await client.send({ action: 'alert', session_context });
  await client.send({ url: 'shortcuts://run-shortcut?name=Report', action: 'none', session_context });
  await client.send({ url: 'javascript:bad()', session_context });
  assert.equal(client.payloads.length, 4);
  assert.equal(client.payloads[0].url, custom);
  for (const i of [1, 2]) assert.equal(Object.hasOwn(client.payloads[i], 'url'), false);
  assert.equal(client.payloads[3].url, 'shortcuts://run-shortcut?name=Report');
});

test('missing or malformed session IDs open Cindy without creating an invalid route', async () => {
  const defaultClient = plugin('global');
  const ids = [null, undefined, 42, '', '.hidden', 'one/two', 'task?device=other', 'a'.repeat(129)];
  for (const session_id of ids) await defaultClient.send({ session_context: { session_id } });
  assert.deepEqual(defaultClient.payloads.map(p => p.url), ids.map(() => 'cindycn://'));

  const globalClient = plugin('cn', { kv: { appScheme: 'cindy' } });
  for (const session_id of ids) await globalClient.send({ session_context: { session_id } });
  assert.deepEqual(globalClient.payloads.map(p => p.url), ids.map(() => 'cindy://'));
});
