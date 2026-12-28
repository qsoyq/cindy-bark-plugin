'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const History = require('../cindy-bark/history.js');

const NOW = new Date('2026-12-19T14:30:00Z').getTime();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function makeRecord(overrides = {}) {
  return History.indexRecord({
    id: 'r-' + Math.random().toString(36).slice(2, 8),
    createdAt: NOW - HOUR,
    latencyMs: 120,
    source: 'auto',
    alertKind: 'permission',
    status: 'delivered',
    httpStatus: 200,
    barkCode: 200,
    errorCode: null,
    errorReason: null,
    errorMessage: null,
    skipReason: null,
    skipDetail: null,
    title: 'Cindy · 等待授权',
    subtitle: null,
    body: 'Approve running tests',
    markdown: null,
    group: 'Cindy',
    level: 'active',
    url: 'cindy://session/task-1',
    sessionId: 'task-1',
    sessionTitle: 'Release checks',
    projectName: 'cindy-bark-plugin',
    workdir: '/Users/dev/cindy-bark-plugin',
    summaryMode: 'summary',
    summaryFallbackReason: null,
    delayMs: 15000,
    meta: {},
    ...overrides
  }, NOW);
}

test('filterRecords supports status, source (including risk), Bark group, project, cascading chat, and time ranges', () => {
  const records = [
    makeRecord({ id: '1', createdAt: NOW - 30 * 60 * 1000, source: 'risk', alertKind: 'risk', group: 'Alerts', projectName: 'api-gateway', sessionId: 's-gw', sessionTitle: 'Gateway 502', body: 'Production rollback needed' }),
    makeRecord({ id: '2', createdAt: NOW - 2 * DAY, source: 'manual', alertKind: null, group: 'Deploy', projectName: 'cindy-bark-plugin', sessionId: 's-bark', sessionTitle: 'Bark UI', status: 'failed', errorCode: 'TOKEN_REJECTED' }),
    makeRecord({ id: '3', createdAt: NOW - 5 * DAY, source: 'auto', alertKind: 'completed', status: 'skipped', skipReason: 'disabled', group: 'Cindy', projectName: 'cindy-bark-plugin', sessionId: 's-bark', sessionTitle: 'Bark UI' }),
    makeRecord({ id: '4', createdAt: NOW - 12 * DAY, source: 'test', alertKind: null, group: 'Cindy', projectName: null, sessionId: null, sessionTitle: null })
  ];

  assert.deepEqual(History.filterRecords(records, { source: 'risk' }, NOW).items.map(r => r.id), ['1']);
  assert.deepEqual(History.filterRecords(records, { group: 'Deploy' }, NOW).items.map(r => r.id), ['2']);
  assert.deepEqual(History.filterRecords(records, { project: 'cindy-bark-plugin' }, NOW).items.map(r => r.id), ['2', '3']);
  assert.deepEqual(History.filterRecords(records, { project: '__none__' }, NOW).items.map(r => r.id), ['4']);
  assert.deepEqual(History.filterRecords(records, { session: 's-gw' }, NOW).items.map(r => r.id), ['1']);
  assert.deepEqual(History.filterRecords(records, { status: 'skipped' }, NOW).items.map(r => r.id), ['3']);

  // Time filters: today, 3d, 7d, 30d, custom, invalid custom
  assert.deepEqual(History.filterRecords(records, { time: 'today' }, NOW).items.map(r => r.id), ['1']);
  assert.deepEqual(History.filterRecords(records, { time: '3d' }, NOW).items.map(r => r.id), ['1', '2']);
  assert.deepEqual(History.filterRecords(records, { time: '7d' }, NOW).items.map(r => r.id), ['1', '2', '3']);
  assert.deepEqual(History.filterRecords(records, { time: '30d' }, NOW).items.map(r => r.id), ['1', '2', '3', '4']);
  assert.deepEqual(History.filterRecords(records, {
    time: 'custom', customFromMs: NOW - 6 * DAY, customToMs: NOW - 1 * DAY
  }, NOW).items.map(r => r.id), ['2', '3']);
  const badRange = History.filterRecords(records, {
    time: 'custom', customFromMs: NOW, customToMs: NOW - DAY
  }, NOW);
  assert.equal(badRange.rangeInvalid, true);
  assert.deepEqual(badRange.items, []);

  // Multi-token search across project, errorCode and group
  assert.deepEqual(History.filterRecords(records, { query: 'deploy token_rejected' }, NOW).items.map(r => r.id), ['2']);

  // Facets cascade conversations by selected project
  const facetsAll = History.computeFacets(records, 'all');
  assert.equal(facetsAll.counts.skipped, 1);
  assert.equal(facetsAll.groups.get('Alerts'), 1);
  assert.equal(facetsAll.sessions.size, 3);
  const facetsGw = History.computeFacets(records, 'api-gateway');
  assert.deepEqual([...facetsGw.sessions.keys()], ['s-gw']);
});

test('buildDiagnosticPayload strips internal fields and filters 1,000 indexed records in milliseconds', () => {
  const sample = makeRecord({ id: 'diag-1', group: 'CI', level: 'timeSensitive', meta: { sound: 'minuet' } });
  const diag = History.buildDiagnosticPayload(sample);
  assert.equal('_haystack' in diag, false);
  assert.equal('device_key' in diag.payload, false);
  assert.equal(diag.payload.group, 'CI');
  assert.equal(diag.context.projectName, 'cindy-bark-plugin');
  assert.equal(diag.navigation, 'session');

  assert.equal(History.buildDiagnosticPayload(makeRecord({ url: null, meta: { action: 'none' } })).navigation, 'bark_action');
  assert.equal(History.buildDiagnosticPayload(makeRecord({ url: null, meta: { action: 'alert' } })).navigation, 'bark_action');
  assert.equal(History.buildDiagnosticPayload(makeRecord({ url: 'cindycn://', meta: {} })).navigation, 'app');
  assert.equal(History.buildDiagnosticPayload(makeRecord({ url: 'cindycn://plugins/bark-push', meta: {} })).navigation, 'settings');
  assert.equal(History.buildDiagnosticPayload(makeRecord({ url: 'https://example.org/build/1', meta: { action: 'none' } })).navigation, 'custom');
  assert.equal(History.buildDiagnosticPayload(makeRecord({ url: null, meta: {} })).navigation, null);

  const bulk = [];
  const groups = ['Cindy', 'CI', 'Deploy', 'Alerts'];
  const projects = ['cindy-bark-plugin', 'api-gateway', 'ios-companion', null];
  for (let i = 0; i < History.MAX_RECORDS; i++) {
    bulk.push(makeRecord({
      id: 'b-' + i,
      createdAt: NOW - i * 15 * 60 * 1000,
      group: groups[i % groups.length],
      projectName: projects[i % projects.length],
      sessionId: 'sess-' + (i % 12),
      sessionTitle: 'Conversation ' + (i % 12),
      status: i % 10 === 0 ? 'failed' : (i % 15 === 0 ? 'skipped' : 'delivered'),
      source: i % 11 === 0 ? 'risk' : 'auto',
      body: 'Message payload #' + i + (i % 25 === 0 ? ' rollback critical' : '')
    }));
  }

  const start = performance.now();
  const result = History.filterRecords(bulk, {
    group: 'CI', project: 'api-gateway', time: '7d', query: 'rollback'
  }, NOW);
  const elapsed = performance.now() - start;
  assert.ok(result.items.length > 0);
  assert.ok(elapsed < 50, `Expected fast filtering across 1,000 records, took ${elapsed.toFixed(2)}ms`);
});

test('stripPrivate and buildDiagnosticPayload reject sensitive keys, redact credentials and bound fields', () => {
  const poisoned = makeRecord({
    id: 'poison-1',
    createdAt: NOW,
    seq: 42,
    device_key: 'leak-top-dk',
    bark_token: 'leak-top-bt',
    title: 'X'.repeat(400),
    body: 'Authorization: Bearer leak-body-bearer',
    url: 'https://user:pass@example.com/view?token=leak-qs&ok=1',
    meta: {
      device_key: 'leak-meta-dk',
      bark_token: 'leak-meta-bt',
      token: 'leak-meta-tok',
      secret: 'leak-meta-sec',
      nested: { token: 'leak-nested' },
      sound: 'minuet',
      copy: 'password=leak-copy-pwd',
      soundUrl: 'https://user:pass@api.day.app/my-secret-key/bell.caf?token=leak-sound-qs',
      badge: 3
    }
  });

  const stored = History.stripPrivate(poisoned);
  const storedJson = JSON.stringify(stored);
  assert.equal('device_key' in stored, false);
  assert.equal('bark_token' in stored, false);
  assert.equal('device_key' in stored.meta, false);
  assert.equal('bark_token' in stored.meta, false);
  assert.equal('token' in stored.meta, false);
  assert.equal('nested' in stored.meta, false);
  assert.equal(stored.meta.sound, 'minuet');
  assert.equal(stored.meta.badge, 3);
  assert.ok([...stored.title].length <= History.MAX_TITLE);
  for (const leak of [
    'leak-top-dk', 'leak-top-bt', 'leak-meta-dk', 'leak-meta-bt', 'leak-meta-tok',
    'leak-meta-sec', 'leak-nested', 'leak-body-bearer', 'leak-copy-pwd',
    'leak-qs', 'leak-sound-qs', 'my-secret-key', 'user:pass'
  ]) {
    assert.equal(storedJson.includes(leak), false, 'unexpected leak in stripPrivate: ' + leak);
  }
  assert.equal(stored.url.includes('ok=1'), true);
  assert.equal(stored.meta.copy, '[REDACTED]');

  const barkUrlStored = History.stripPrivate({
    id: 'u-1', createdAt: NOW, url: 'https://api.day.app/push?token=SECRET_BARK#access_token=SECRET_HASH',
    meta: { soundUrl: 'https://example.org/s.caf?device_key=SECRET_SOUND' }
  });
  assert.equal(JSON.stringify(barkUrlStored).includes('SECRET_BARK'), false);
  assert.equal(JSON.stringify(barkUrlStored).includes('SECRET_HASH'), false);
  assert.equal(JSON.stringify(barkUrlStored).includes('SECRET_SOUND'), false);

  // Percent-encoded and double-encoded hashes/queries in url, body, meta.copy, and malformed fallback URLs
  const encodedStored = History.stripPrivate({
    id: 'u-enc',
    createdAt: NOW,
    url: 'https://example.org/#%74oken%3DabcXYZ123',
    body: 'See https://example.org/#%74oken%3DinlineHashSecret and https://example.org/p?%2574oken=dblQuerySecret&ok=1',
    meta: {
      copy: 'https://example.org/#%2574oken%253DcopyHashSecret',
      soundUrl: 'not valid://bad host/#%74oken%3DfallbackHashSecret'
    }
  });
  assert.equal(encodedStored.url, 'https://example.org/');
  const encJson = JSON.stringify(encodedStored);
  for (const leak of ['abcXYZ123', 'inlineHashSecret', 'dblQuerySecret', 'copyHashSecret', 'fallbackHashSecret']) {
    assert.equal(encJson.includes(leak), false, 'unexpected encoded leak in stripPrivate: ' + leak);
  }
  assert.equal(encodedStored.body.includes('ok=1'), true);

  // Encoded delimiters and credentials inside Cindy App URLs and generic URL paths must be stripped;
  // valid encoded Cindy session/plugin links (e.g. a:1.2 -> a%3A1%2E2) remain intact.
  const cindyEncodedQ = History.stripPrivate({ id: 'c-q', createdAt: NOW, url: 'cindy://session/foo%3Ftoken%3DSECRET_APP' });
  const cindyEncodedH = History.stripPrivate({ id: 'c-h', createdAt: NOW, url: 'cindy://session/foo%23access_token%3DSECRET_HASH' });
  const httpEncodedP = History.stripPrivate({ id: 'h-p', createdAt: NOW, url: 'https://example.org/bar%3Ftoken%3DSECRET_PATH' });
  const cindyValid = History.stripPrivate({ id: 'c-ok', createdAt: NOW, url: 'cindy://session/a%3A1%2E2' });
  const cindyValidDevice = History.stripPrivate({ id: 'c-dev', createdAt: NOW, url: 'cindycn://session/a%3A1%2E2?device=' + 'ab'.repeat(32) });
  assert.equal(JSON.stringify(cindyEncodedQ).includes('SECRET_APP'), false);
  assert.equal(JSON.stringify(cindyEncodedH).includes('SECRET_HASH'), false);
  assert.equal(JSON.stringify(httpEncodedP).includes('SECRET_PATH'), false);
  assert.equal(cindyValid.url, 'cindy://session/a%3A1%2E2');
  assert.equal(cindyValidDevice.url, 'cindycn://session/a%3A1%2E2?device=' + 'ab'.repeat(32));

  const diag = History.buildDiagnosticPayload(poisoned);
  const json = JSON.stringify(diag);
  for (const leak of [
    'leak-top-dk', 'leak-top-bt', 'leak-meta-dk', 'leak-meta-bt', 'leak-meta-tok',
    'leak-meta-sec', 'leak-nested', 'leak-body-bearer', 'leak-copy-pwd',
    'leak-qs', 'leak-sound-qs', 'my-secret-key', 'user:pass'
  ]) {
    assert.equal(json.includes(leak), false, 'unexpected leak in diagnostic JSON: ' + leak);
  }
  assert.equal(diag.payload.sound, 'minuet');
  assert.equal(diag.payload.badge, 3);
  assert.equal(diag.payload.url.includes('ok=1'), true);
});

test('compareRecordsDesc breaks identical createdAt ties strictly by monotonic seq', () => {
  const items = [
    { id: 'z-1', createdAt: NOW, seq: 1 },
    { id: 'a-2', createdAt: NOW, seq: 2 },
    { id: 'm-3', createdAt: NOW, seq: 3 }
  ];
  items.sort(History.compareRecordsDesc);
  assert.deepEqual(items.map(r => r.id), ['m-3', 'a-2', 'z-1']);
});

test('IndexedDB KV lease lock fails closed when DB unavailable and enforces owner/expiry semantics', async () => {
  // Without indexedDB (openDb returns null), lock helpers MUST fail closed (never return true).
  assert.equal(await History.tryAcquireLock('kv_lock', 'owner-a', 1000), false);
  assert.equal(await History.renewLock('kv_lock', 'owner-a', 1000), false);
  assert.equal(await History.isLockHeld('kv_lock', 'owner-a'), false);

  // Exercise atomic acquire, renew, fencing, expiry preemption, and owner-checked release.
  const metaRows = new Map();
  const fakeDb = {
    objectStoreNames: { contains: (name) => name === History.META_STORE },
    transaction: () => {
      const tx = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          get: (key) => {
            const req = { result: undefined, onsuccess: null, onerror: null };
            queueMicrotask(() => {
              req.result = metaRows.get(key);
              req.onsuccess?.();
              queueMicrotask(() => tx.oncomplete?.());
            });
            return req;
          },
          put: (row) => { metaRows.set(row.key, { ...row }); },
          delete: (key) => { metaRows.delete(key); }
        })
      };
      return tx;
    }
  };
  const origOpenDb = History.openDb;
  History.openDb = async () => fakeDb;
  try {
    assert.equal(await History.tryAcquireLock('kv_lock', 'owner-a', 5000), true);
    assert.equal(await History.tryAcquireLock('kv_lock', 'owner-b', 5000), false);
    assert.equal(await History.isLockHeld('kv_lock', 'owner-a'), true);
    assert.equal(await History.isLockHeld('kv_lock', 'owner-b'), false);

    assert.equal(await History.renewLock('kv_lock', 'owner-b', 5000), false);
    assert.equal(await History.renewLock('kv_lock', 'owner-a', 5000), true);

    // Non-owner release must not clear owner-a's lease.
    await History.releaseLock('kv_lock', 'owner-b');
    assert.equal(await History.isLockHeld('kv_lock', 'owner-a'), true);

    // Once expired, owner-a cannot renew and owner-b can acquire.
    metaRows.set('kv_lock', { key: 'kv_lock', owner: 'owner-a', expiresAt: Date.now() - 10 });
    assert.equal(await History.isLockHeld('kv_lock', 'owner-a'), false);
    assert.equal(await History.renewLock('kv_lock', 'owner-a', 5000), false);
    assert.equal(await History.tryAcquireLock('kv_lock', 'owner-b', 5000), true);
    assert.equal(await History.isLockHeld('kv_lock', 'owner-b'), true);

    await History.releaseLock('kv_lock', 'owner-b');
    assert.equal(await History.isLockHeld('kv_lock', 'owner-b'), false);

    // Temporary openDb() -> null (e.g. onblocked) fails closed as well.
    History.openDb = async () => null;
    assert.equal(await History.tryAcquireLock('kv_lock', 'owner-c', 5000), false);
    assert.equal(await History.renewLock('kv_lock', 'owner-c', 5000), false);
    assert.equal(await History.isLockHeld('kv_lock', 'owner-c'), false);
  } finally {
    History.openDb = origOpenDb;
  }
});
