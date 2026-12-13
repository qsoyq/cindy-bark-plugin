'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { push } = require('../cindy-bark/node/push.cjs');
const manifest = require('../cindy-bark/ghost.json');

const success = { ok: true, status: 200, body: '{"code":200,"message":"success"}' };
const key = 'fake-device-key';
const message = { body: '测试 / ? & # + \n "OK" 🐾' };

test('one configured key, one host and no tool credential parameters', () => {
  assert.deepEqual(manifest.setup.requires, [{ anyOf: ['secret:bark_token'] }]);
  assert.deepEqual(manifest.network.hosts, ['api.day.app']);
  assert.deepEqual(manifest.node.secretBindings.map((s) => s.methods), [['bark/push']]);
  assert.equal(manifest.node.inheritEnv, undefined);
  const schema = manifest.tools[0].parameters;
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required ?? [], []);
  for (const field of ['device_key', 'device_keys', 'token', 'server', 'delete']) {
    assert.equal(Object.hasOwn(schema.properties, field), false);
  }
});

test('POST /push carries the key only in JSON, preserves Unicode and uses defaults', async () => {
  const sent = [];
  const result = await push(message, ' ' + key + ' ', async (req) => { sent.push(req); return success; });
  assert.deepEqual(result, { ok: true, status: 200, code: 200 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.day.app/push');
  assert.equal(sent[0].method, 'POST');
  assert.match(sent[0].headers['Content-Type'], /^application\/json/);
  assert.deepEqual(JSON.parse(sent[0].body), {
    ...message, title: 'Cindy', group: 'Cindy', level: 'active',
    icon: 'https://raw.githubusercontent.com/makecindy/cindy/main/apps/desktop/resources/companion-preset-avatars/cindy.png', device_key: key
  });
});

test('per-message fields, URL schemes, Markdown and zero values survive serialization', async () => {
  const args = {
    markdown: '**Done**', title: 'Build', subtitle: 'iOS', group: 'CI', level: 'critical',
    url: 'shortcuts://run-shortcut?name=Status', icon: 'https://example.org/icon.png',
    image: 'https://example.org/image.jpg', sound: 'minuet', soundUrl: 'https://example.org/test.caf',
    call: 0, isArchive: 1, badge: 0, volume: 0, ttl: 60, action: 'alert', copy: 'abc', id: 'build:1'
  };
  let data;
  assert.equal((await push(args, key, async (req) => { data = JSON.parse(req.body); return success; })).ok, true);
  assert.deepEqual(data, { ...args, call: '0', isArchive: '1', device_key: key });
  for (const level of ['timeSensitive', 'passive', 'active']) {
    assert.equal((await push({ ...message, level }, key, async () => success)).ok, true);
  }
});

test('invalid input and routing overrides fail before sending', async () => {
  let requests = 0;
  const send = async () => { requests++; return success; };
  for (const token of ['', undefined, 'a b', 'https://api.day.app/a/test']) {
    assert.equal((await push(message, token, send)).errorCode, 'TOKEN_REQUIRED');
  }
  const badFields = [
    { body: ' ' }, { markdown: 'also' }, { title: 1 }, { level: 'high' }, { volume: 11 },
    { url: 'javascript:alert(1)' }, { image: 'invalid' }, { icon: 'file:///tmp/file' },
    { url: 'https://user@example.com/' }, { badge: -1 }, { ttl: 0 }, { id: 2 },
    { device_key: 'other' }, { device_keys: ['other'] }, { endpoint: 'https://example.org' },
    { delete: '1' }, JSON.parse('{"__proto__":{"device_key":"other"}}')
  ];
  for (const params of [null, [], {}, ...badFields.map((entry) => ({ ...message, ...entry }))]) {
    assert.equal((await push(params, key, send)).errorCode, 'INVALID_FIELD');
  }
  assert.equal(requests, 0);
});

test('expose only bounded diagnostics, including when a key is no longer registered', async () => {
  const run = (reply) => push(message, key, async () => reply);
  const invalid = await run({ ok: true, status: 500, body: JSON.stringify({ code: 500, message: 'push failed: BadDeviceToken ' + key }) });
  assert.deepEqual(invalid, { ok: false, errorCode: 'TOKEN_REJECTED', status: 500 });
  const failure = await run({ ok: false, errorCode: key, message: key });
  assert.equal(failure.reason, 'NETWORK_ERROR');
  assert.equal((await run({ ok: false, errorCode: 'DNS_FAILED' })).reason, 'DNS_FAILED');
  assert.equal((await run({ ok: true, status: 503, body: 'busy' })).reason, 'SERVER_ERROR');
});

test('check both status and Bark code, suppress private errors and never retry', async () => {
  for (const [response, expected] of [
    [{ ...success, status: 401 }, 'BARK_REJECTED'],
    [{ ...success, body: JSON.stringify({ code: 400, message: key }) }, 'BARK_REJECTED'],
    [{ ...success, status: 500 }, 'OUTCOME_UNKNOWN'],
    [{ ...success, status: 408 }, 'OUTCOME_UNKNOWN'],
    [{ ...success, status: 302 }, 'OUTCOME_UNKNOWN'],
    [{ ...success, body: 'not JSON' }, 'OUTCOME_UNKNOWN'],
    [{ ...success, body: '{}' }, 'OUTCOME_UNKNOWN'],
    [{ ...success, truncated: true }, 'OUTCOME_UNKNOWN'],
    [{ ok: false, message: key }, 'OUTCOME_UNKNOWN'],
    [null, 'OUTCOME_UNKNOWN']
  ]) {
    let requests = 0;
    const result = await push(message, key, async () => {
      requests++;
      if (response === null) throw new Error(key);
      return response;
    });
    assert.equal(requests, 1);
    assert.equal(result.errorCode, expected);
    assert.equal(JSON.stringify(result).includes(key), false);
  }
});
