'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { push } = require('../cindy-bark/node/push.cjs');
const manifest = require('../cindy-bark/ghost.json');
const script = readFileSync(require.resolve('../cindy-bark/main.js'), 'utf8');
const start = 1800000000000;
const kinds = ['permission', 'plan_review', 'ask_user_question', 'plugin_setup', 'input_handoff'];

function createFakeIndexedDB(host) {
  const store = new Map();
  const meta = new Map([['seq', { key: 'seq', value: 0 }]]);
  function fire(req, result) {
    queueMicrotask(() => {
      req.result = result;
      if (typeof req.onsuccess === 'function') req.onsuccess();
    });
  }
  const db = {
    objectStoreNames: { contains: (name) => name === 'records' || name === 'meta' },
    createObjectStore: () => ({ indexNames: { contains: () => true }, createIndex() {} }),
    transaction() {
      const tx = { oncomplete: null, onerror: null, onabort: null };
      let pending = 0;
      let completeScheduled = false;
      function checkComplete() {
        if (pending > 0 || completeScheduled) return;
        completeScheduled = true;
        queueMicrotask(() => queueMicrotask(async () => {
          if (pending > 0) { completeScheduled = false; return; }
          if (typeof host?.delayDbCommit === 'function') await host.delayDbCommit();
          if (typeof tx.oncomplete === 'function') tx.oncomplete();
        }));
      }
      function fireTracked(req, result) {
        pending++;
        queueMicrotask(() => {
          req.result = result;
          if (typeof req.onsuccess === 'function') req.onsuccess();
          pending--;
          checkComplete();
        });
      }
      const metaStore = {
        get(key) {
          const req = {};
          fireTracked(req, meta.has(key) ? JSON.parse(JSON.stringify(meta.get(key))) : undefined);
          return req;
        },
        put(entry) {
          meta.set(entry.key, JSON.parse(JSON.stringify(entry)));
          checkComplete();
        }
      };
      const objectStore = {
        indexNames: { contains: (name) => name === 'by_createdAt' || name === 'by_order' },
        put(rec) {
          store.set(rec.id, JSON.parse(JSON.stringify(rec)));
          checkComplete();
        },
        get(id) {
          const req = {};
          fireTracked(req, store.has(id) ? JSON.parse(JSON.stringify(store.get(id))) : undefined);
          return req;
        },
        getAll() {
          const req = {};
          fireTracked(req, [...store.values()].map(v => JSON.parse(JSON.stringify(v))));
          return req;
        },
        count() {
          const req = {};
          fireTracked(req, store.size);
          return req;
        },
        index(name) {
          return {
            openCursor() {
              const req = {};
              const sorted = [...store.values()].sort((a, b) => {
                const dt = (a.createdAt || 0) - (b.createdAt || 0);
                if (dt !== 0) return dt;
                if (name === 'by_order') return (a.seq || 0) - (b.seq || 0);
                return String(a.id).localeCompare(String(b.id));
              });
              let idx = 0;
              function next() {
                if (idx >= sorted.length) return fireTracked(req, null);
                const item = sorted[idx++];
                fireTracked(req, {
                  value: item,
                  delete() { store.delete(item.id); },
                  continue() { next(); }
                });
              }
              next();
              return req;
            }
          };
        }
      };
      tx.objectStore = (name) => (name === 'meta' ? metaStore : objectStore);
      return tx;
    }
  };
  return {
    records: () => [...store.values()].sort((a, b) => ((b.createdAt || 0) - (a.createdAt || 0)) || ((b.seq || 0) - (a.seq || 0))),
    indexedDB: {
      open() {
        const req = {};
        fire(req, db);
        return req;
      }
    }
  };
}

// Feed the real logic page a host clock, preferences and credential status. Only
// the transport is stubbed after the worker builds the actual Bark POST body.
function plugin(alerts, extraConfig = {}, sharedDb = null) {
  let dispatch, channel, now = start, nextId = 0;
  const calls = [], posts = [], receipts = new Map(), timers = new Map(), broadcasts = [];
  const host = {
    config: alerts || Object.keys(extraConfig).length ? { ...(alerts ? { alerts } : {}), ...extraConfig } : {},
    saved: true, region: 'cn', locale: 'zh-CN', sessions: null,
    hostCallError: false, hostCallResponse: null, hostCallThrow: null, hostCalls: 0,
    barkResponse: null, delayDbCommit: null
  };
  const fakeDb = sharedDb || createFakeIndexedDB(host);
  class BroadcastChannel {
    constructor() { channel = this; }
    postMessage(msg) { broadcasts.push(msg); }
  }
  const cindy = {
    onHostMessage(handler) { dispatch = handler; },
    request: () => ({ ok: true, context: { region: host.region, uiLocale: host.locale } }),
    host: {
      async call(server, tool) {
        host.hostCalls++;
        if (host.hostCallThrow) throw host.hostCallThrow;
        if (host.hostCallResponse) return host.hostCallResponse;
        if (host.hostCallError) return { isError: true, content: [{ type: 'text', text: 'UNSUPPORTED_CAPABILITY' }] };
        if (server === 'cindy_helper' && tool === 'list_sessions' && host.sessions) {
          return { isError: false, content: [{ type: 'text', text: JSON.stringify({ sessions: host.sessions }) }] };
        }
        return { isError: false, content: [{ type: 'text', text: '{"sessions":[]}' }] };
      }
    },
    node: {
      async request(options) {
        calls.push(options);
        const token = host.saved ? 'fake-device-key' : '';
        const result = await push(options.params, token, async ({ body }) => {
          posts.push(JSON.parse(body));
          if (host.timeout) throw new Error('network unavailable');
          if (host.barkResponse) return host.barkResponse;
          return { ok: true, status: 200, body: '{"code":200}' };
        });
        return { ok: true, result };
      }
    },
    send(message) { receipts.set(message.callId, message); }
  };
  vm.runInNewContext(script, {
    cindy, BroadcastChannel, URL, indexedDB: fakeDb.indexedDB,
    Date: class FakeDate extends Date {
      constructor(...a) { super(...(a.length ? a : [now])); }
      static now() { return now; }
      static parse(s) { return Date.parse(s); }
    },
    setTimeout(fn, ms) { timers.set(++nextId, { fn, due: now + ms }); return nextId; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(path) {
      if (host.block) await host.block(path);
      if (path === host.fail) return { ok: false };
      if (path === '/kv') return { ok: true, json: () => host.config };
      if (path === '/secrets') return { ok: true, json: () => [{ key: 'bark_token', saved: host.saved }] };
      throw new Error('unexpected request');
    }
  });
  function event(id, state, extra) {
    return dispatch({ type: 'event', topic: 'task-state', name: 'did-task-state-changed',
      ts: now, data: { sessionId: id, state: { changedAtMs: now, ...state } }, ...extra });
  }
  function activity(id, phase, changes) {
    return event(id, { activity: { sessionId: id, phase, turnGeneration: 1, lastActivityAtMs: now,
      recordStatus: 'active', gracefulStopState: 'none', ...changes } });
  }
  return {
    host, calls, posts, broadcasts, history: () => fakeDb.records(),
    flush: () => new Promise(r => setImmediate(() => setImmediate(r))),
    event, activity,
    message: (id, content, fields = {}, extra = {}) => dispatch({
      type: 'event', topic: 'message', name: 'did-message-created', ts: now,
      data: { sessionId: id, messageId: 'message-' + ++nextId, role: 'assistant', content,
        createdAt: new Date(now).toISOString(), ...fields }, ...extra
    }),
    wait: (id, kind = 'permission', changes) => activity(id, 'needs-interaction', { interactionKind: kind, ...changes }),
    cancel: kind => channel.onmessage({ data: { type: 'cancel-reminders', kind } }),
    broadcastAlerts: (alertsObj, changedKey) => channel.onmessage({
      data: { type: 'alerts-config-changed', alerts: alertsObj, changedKey }
    }),
    setRecordSkipped: value => channel.onmessage({ data: { type: 'history-config-changed', recordSkipped: value } }),
    async tick(ms) {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.due > now) continue;
        timers.delete(id);
        await timer.fn();
      }
    },
    async tool(summary, id = 'task', other, tool = 'bark_alert') {
      const callId = 'call-' + ++nextId;
      const session_context = { session_id: id, workdir: '/private/workdir' };
      const args = tool === 'bark_alert'
        ? { summary, session_context, ...other }
        : { ...(summary !== undefined ? { body: summary } : {}), session_context, ...other };
      await dispatch({ type: 'tool-call', callId, tool, args });
      return receipts.get(callId);
    }
  };
}

test('manifest declares history hostTool for session metadata and bark_alert category schema', () => {
  assert.equal(manifest.launch, 'resident');
  assert.deepEqual(manifest.subscribe, { topics: ['task-state', 'message'] });
  assert.deepEqual(manifest.agent, { hostTools: ['history'] });
  assert.deepEqual(manifest.tools.map(t => t.name), ['bark_send', 'bark_alert']);
  const schema = manifest.tools[1].parameters;
  assert.deepEqual(Object.keys(schema.properties), ['summary', 'category', 'url']);
  assert.equal(schema.properties.url.type, 'string');
  assert.deepEqual(schema.properties.category.enum, ['issue', 'risk']);
  assert.deepEqual(schema.required, ['summary']);
  assert.equal(schema.properties.summary.maxLength, 120);
  assert.equal(schema.additionalProperties, false);
});

test('five input reminders use fixed text, a validated task link and a 15-second delay', async () => {
  const p = plugin();
  const titles = ['等待授权', '计划确认', '等待回答', '插件配置', '人工接管'];
  for (const kind of kinds) {
    await p.wait('a:1.' + kind, kind, { currentActionSummary: 'SECRET COMMAND', question: 'PRIVATE TEXT' });
  }
  await p.tick(14999);
  assert.equal(p.calls.length, 0);
  await p.wait('a:1.permission');
  await p.tick(1);
  assert.deepEqual(p.posts.map(item => item.title), titles.map(title => 'Cindy · ' + title));
  for (const [i, item] of p.posts.entries()) {
    assert.equal(item.url, 'cindycn://session/a%3A1%2E' + kinds[i]);
    assert.equal(item.level, 'active');
    assert.deepEqual(Object.keys(p.calls[i].params).sort(), ['body', 'title', 'url']);
    assert.equal('callId' in p.calls[i], false);
    assert.equal(p.calls[i].method, 'bark/push');
  }
  assert.doesNotMatch(JSON.stringify(p.posts), /SECRET|PRIVATE/);
  await p.wait('a:1.permission');
  await p.tick(15000);
  assert.equal(p.posts.length, 5);
  await p.activity('a:1.permission', 'running');
  await p.wait('a:1.permission');
  await p.tick(15000);
  assert.equal(p.posts.length, 6);
});

test('custom delays are measured from the event time and switches act independently', async () => {
  for (const [i, delaySeconds] of [0, 15, 30, 60, 180].entries()) {
    const p = plugin({ delaySeconds, [kinds[i]]: false });
    await p.wait('off', kinds[i]);
    await p.wait('on', kinds[(i + 1) % kinds.length]);
    if (delaySeconds) {
      await p.tick(delaySeconds * 1000 - 1);
      assert.equal(p.calls.length, 0);
      await p.tick(1);
    }
    assert.deepEqual(p.posts.map(item => item.url), ['cindycn://session/on']);
  }
  const p = plugin({ delaySeconds: -1 });
  await p.event('task', { changedAtMs: start - 14000, activity: { phase: 'needs-interaction', interactionKind: 'permission' } });
  await p.tick(1000);
  assert.equal(p.posts.length, 1);
});

test('a response, stop, removal, different turn, or changed prompt cancels just the old wait', async () => {
  const p = plugin();
  const actions = [
    id => p.activity(id, 'running'), id => p.activity(id, 'idle'), id => p.event(id, { activity: null }),
    id => p.event(id, { status: 'archived' }), id => p.event(id, { status: 'deleted' }),
    id => p.wait(id, 'permission', { gracefulStopState: 'requested' }),
    id => p.wait(id, 'permission', { recordStatus: 'deleted' }), id => p.activity(id, 'completed'),
    id => p.wait(id, 'unknown'), id => p.wait(id, 'permission', { turnGeneration: 2 }),
    id => p.wait(id, 'plan_review')
  ];
  for (const i of actions.keys()) await p.wait('task' + i);
  await p.tick(14000);
  for (const [i, action] of actions.entries()) await action('task' + i);
  await p.tick(1000);
  assert.equal(p.calls.length, 0);
  await p.tick(14000);
  assert.deepEqual(p.posts.map(item => item.title), ['Cindy · 等待授权', 'Cindy · 计划确认']);
});

test('no stale reminders after lost events, sleep, invalid task IDs or old snapshots', async () => {
  const p = plugin();
  await p.wait('before-gap');
  await p.event('next', { activity: null }, { dropped: 1 });
  await p.wait('old', 'permission', { lastActivityAtMs: start - 61000 });
  await p.event('buffered', { changedAtMs: start - 61000, activity: { phase: 'needs-interaction', interactionKind: 'permission' } });
  await p.wait('../other');
  await p.wait('wrong', 'permission', { sessionId: 'other' });
  await p.wait('unknown', 'constructor');
  await p.tick(15000);
  assert.equal(p.calls.length, 0);
  await p.wait('suspended');
  await p.tick(76000);
  assert.equal(p.calls.length, 0);
});

test('pending alerts respect preferences, key replacement and cancellation during an async read', async () => {
  const p = plugin({});
  await p.wait('a');
  await p.wait('b', 'plan_review');
  await p.wait('c', 'input_handoff');
  p.host.config.alerts.permission = false;
  await p.cancel('plan_review');
  await p.wait('b', 'plan_review');
  await p.tick(15000);
  assert.deepEqual(p.posts.map(item => item.url), ['cindycn://session/c']);
  await p.wait('new', 'ask_user_question');
  await p.cancel();
  await p.tick(15000);
  await p.wait('race', 'ask_user_question');
  let resume;
  p.host.block = () => new Promise(resolve => { resume = resolve; });
  const pending = p.tick(15000);
  await p.activity('race', 'running');
  delete p.host.block;
  resume();
  await pending;
  assert.equal(p.calls.length, 1);
});

test('missing credentials, a failed preference read or malformed preferences fail closed', async () => {
  for (const overrides of [{ saved: false }, { fail: '/kv' }, { fail: '/secrets' }, { config: { alerts: [] } }, { config: null }]) {
    const p = plugin();
    Object.assign(p.host, overrides);
    await p.wait('a');
    await p.activity('b', 'error', { attention: true });
    await p.tick(15000);
    const receipt = await p.tool('An outage needs attention.');
    assert.equal(receipt.result.skipped, overrides.saved === false ? 'not_configured' : 'settings_unavailable');
    assert.equal(p.calls.length, 0);
  }
});

test('only errors needing attention send by default, completion requires an observed active turn', async () => {
  const p = plugin();
  await p.activity('a', 'running');
  await p.activity('a', 'completed', { attention: true });
  await p.activity('b', 'error', { attention: false });
  assert.equal(p.calls.length, 0);
  await p.activity('b', 'error', { attention: true });
  await p.activity('b', 'error', { attention: true });
  await p.tick(500);
  assert.deepEqual(p.posts.map(item => item.title), ['Cindy · 任务异常']);
  p.host.config.alerts = { completed: true, error: false };
  await p.activity('c', 'error', { attention: true });
  await p.activity('unread', 'completed', { attention: true });
  await p.activity('d', 'running');
  await p.activity('d', 'completed', { attention: false });
  await p.activity('d', 'completed', { attention: true });
  await p.tick(500);
  assert.deepEqual(p.posts.map(item => item.title), ['Cindy · 任务异常', 'Cindy · 任务完成']);
});

test('summaries default on for existing preferences and never enable a disabled category', async () => {
  const p = plugin({ completed: true, delaySeconds: 60 });
  await p.activity('release', 'running');
  await p.message('release', '正在检查版本号。');
  await p.message('release', { text: '**cindy-bark v1.2.0 已发布**，24 项测试全部通过。\n[查看发布记录](https://example.org/private)',
    attachments: [{ name: 'private.txt' }] });
  await p.activity('release', 'completed');
  await p.tick(500);
  assert.equal(p.posts[0].body, 'cindy-bark v1.2.0 已发布，24 项测试全部通过。 查看发布记录');
  assert.equal(p.posts[0].url, 'cindycn://session/release');
  assert.doesNotMatch(JSON.stringify(p.calls), /private|检查版本号|attachments|messageId/);
  delete p.host.config.alerts.completed;
  await p.activity('silent', 'running');
  await p.message('silent', 'Done.');
  await p.activity('silent', 'completed');
  await p.tick(1000);
  assert.equal(p.posts.length, 1);
});

test('an edited final reply arriving after completion wins once, including structured text blocks', async () => {
  const p = plugin({ completed: true });
  p.host.locale = 'en';
  await p.activity('one', 'running');
  await p.activity('one', 'completed');
  await p.tick(300);
  const revision = { messageId: 'final', createdAt: new Date(start + 10).toISOString() };
  await p.message('one', 'Draft', revision);
  await p.message('one', JSON.stringify([
    { type: 'thinking', text: 'private' }, { type: 'text', text: 'All checks passed.' },
    { type: 'tool_use', text: 'command' }, { type: 'image', name: 'secret' }
  ]), revision);
  await p.message('one', 'Out of order', { createdAt: start });
  await p.tick(200);
  await p.message('one', 'Too late');
  await p.activity('one', 'completed');
  await p.tick(1000);
  assert.deepEqual(p.posts.map(x => x.body), ['All checks passed.']);
});

test('waiting and error alerts select relevant sentences in their own task and survive long delays', async () => {
  const p = plugin({ delaySeconds: 180 });
  for (const kind of kinds) {
    await p.activity(kind, 'running');
    await p.message(kind, '已经检查过设置。是否要同步到其他电脑？');
    await p.wait(kind, kind);
  }
  await p.activity('failed', 'running');
  await p.message('failed', '已收到变更。GitHub Actions 构建失败，请检查依赖。');
  await p.activity('failed', 'error', { attention: true });
  await p.tick(500);
  assert.deepEqual(p.posts.map(x => x.body), ['GitHub Actions 构建失败，请检查依赖。']);
  await p.tick(179500);
  assert.deepEqual(p.posts.slice(1).map(x => x.body), kinds.map(() => '是否要同步到其他电脑？'));
  assert.deepEqual(p.posts.slice(1).map(x => x.url), kinds.map(k => 'cindycn://session/' + k));
});

test('disabling summaries hides previews without cancelling notifications or changing manual pushes', async () => {
  const p = plugin({ completed: true });
  await p.activity('a', 'running');
  await p.message('a', 'Please approve the deployment.');
  await p.wait('a');
  p.host.config.alerts.includeSummary = false;
  await p.tick(15000);
  await p.activity('b', 'running');
  await p.message('b', 'Private project completed.');
  await p.activity('b', 'completed');
  await p.tick(500);
  assert.equal((await p.tool('Private report failed')).result.accepted, true);
  assert.deepEqual(p.posts.map(x => x.body), ['有一项操作需要你批准。', '本轮任务已完成。', '有一项重要情况需要你查看。']);
  assert.doesNotMatch(JSON.stringify(p.calls), /Private|deployment/);
  assert.equal((await p.tool('Requested', 'task', {}, 'bark_send')).result.accepted, true);
  assert.equal(p.posts.at(-1).body, 'Requested');
  p.host.config.alerts.includeSummary = true;
  await p.activity('c', 'running');
  await p.message('c', 'Should we deploy?');
  await p.wait('c', 'ask_user_question');
  await p.cancel('includeSummary');
  await p.tick(15000);
  assert.equal(p.posts.at(-1).body, 'Cindy 有一个问题需要你回答。');
});

test('old turns, user input, discarded state and stale events cannot supply a summary', async () => {
  const p = plugin({ completed: true });
  for (const reason of ['user', 'turn', 'expired', 'gap', 'archived', 'key', 'answered', 'disabled']) {
    await p.activity(reason, 'running');
    p.host.config.alerts.includeSummary = reason !== 'disabled';
    await p.message(reason, 'An old reply.');
    p.host.config.alerts.includeSummary = true;
    if (reason === 'user') await p.message(reason, 'A user secret', { role: 'user' });
    if (reason === 'turn') await p.activity(reason, 'running', { turnGeneration: 2 });
    if (reason === 'expired') await p.tick(61000);
    if (reason === 'key') await p.cancel();
    if (reason === 'gap') await p.message('other', 'Wrong task', {}, { dropped: 1 });
    if (reason === 'archived') await p.event(reason, { status: 'archived' });
    if (reason === 'answered') await p.wait(reason);
    await p.activity(reason, 'running');
    await p.message(reason, 'Pre-turn', { createdAt: start - 100 });
    await p.activity(reason, 'completed');
    await p.tick(500);
  }
  assert.equal(p.posts.length, 8);
  for (const item of p.posts) assert.equal(item.body, '本轮任务已完成。');
});

test('an older settings read cannot replace the latest reply or undo a privacy change', async () => {
  const p = plugin({ completed: true });
  await p.activity('race', 'running');
  let resume;
  p.host.block = () => new Promise(resolve => { resume = resolve; });
  const pending = p.message('race', 'First reply.');
  delete p.host.block;
  await p.message('race', 'New reply.');
  await p.activity('race', 'completed');
  resume();
  await pending;
  await p.tick(500);
  assert.equal(p.posts[0].body, 'New reply.');
  await p.activity('race', 'running');
  p.host.block = () => new Promise(resolve => { resume = resolve; });
  const cancelled = p.message('race', 'Should never appear.');
  delete p.host.block;
  await p.cancel('includeSummary');
  resume();
  await cancelled;
  await p.activity('race', 'completed');
  await p.tick(500);
  assert.equal(p.posts[1].body, '本轮任务已完成。');
});

test('switching summaries off during the credential check keeps the AI alert generic', async () => {
  const p = plugin();
  let resume, reached;
  const checking = new Promise(resolve => { reached = resolve; });
  p.host.block = path => {
    if (path === '/secrets') {
      reached();
      return new Promise(resolve => { resume = resolve; });
    }
  };
  const pending = p.tool('Deployment failed.');
  await checking;
  p.host.config = { alerts: { includeSummary: false } };
  await p.cancel('includeSummary');
  resume();
  assert.equal((await pending).result.accepted, true);
  assert.equal(p.posts[0].body, '有一项重要情况需要你查看。');
});

test('unrelated progress, late messages from before user input and cancelled turns stay private', async () => {
  const p = plugin({ completed: true, delaySeconds: 0 });
  await p.activity('q', 'running');
  await p.message('q', 'A release is in progress.');
  await p.wait('q', 'ask_user_question');
  await p.activity('err', 'running');
  await p.message('err', 'All tests passed.');
  await p.activity('err', 'error', { attention: true });
  await p.activity('changed', 'running');
  await p.tick(20);
  await p.message('changed', 'New direction', { role: 'user' });
  await p.message('changed', 'Earlier result', { createdAt: start });
  await p.activity('changed', 'completed');
  await p.activity('cancel', 'running');
  await p.activity('cancel', 'completed');
  await p.message('cancel', 'Should be cancelled.');
  await p.event('cancel', { status: 'deleted' });
  await p.tick(500);
  assert.deepEqual(p.posts.map(x => x.body), ['Cindy 有一个问题需要你回答。', '一项任务运行出错，请查看。', '本轮任务已完成。']);
});

test('sensitive or non-text replies fall back, and summaries truncate by Unicode code point', async () => {
  const p = plugin({ completed: true });
  const unsafe = [
    'token: example', '密钥是 abc', 'Visit https://example.org/private', 'test@example.org',
    '日志在 /tmp/private.log', '请使用验证码 123456', 'Bearer example', 'sk-' + 'a'.repeat(42),
    '已完成。'.repeat(40) + '密码为 abc', 'curl -H example', '~~~sh\ncat private\n~~~',
    '<think>private thoughts</think>', '> quoted user content', { attachments: [{ name: 'private' }] },
    { type: 'tool_use', text: 'sensitive command' }, [{ type: 'thinking', text: 'private' }]
  ];
  for (const input of unsafe) {
    await p.activity('a', 'running');
    await p.message('a', 'Earlier text');
    await p.message('a', input);
    await p.activity('a', 'completed');
    await p.tick(500);
    assert.equal(p.posts.at(-1).body, '本轮任务已完成。');
  }
  await p.activity('a', 'running');
  await p.message('a', '完成 ' + '🚀'.repeat(130));
  await p.activity('a', 'completed');
  await p.tick(500);
  assert.equal(p.posts.at(-1).body, '完成 ' + '🚀'.repeat(116) + '…');
});

test('AI alerts carry only a safe summary and session link and deduplicate per task for one minute', async () => {
  const p = plugin();
  p.host.region = 'global';
  p.host.locale = 'en';
  const summary = 'Deployment failed. Please review the rollback.';
  const first = await p.tool(summary);
  assert.equal(first.result.accepted, true);
  assert.equal(first.result.navigation, 'session');
  assert.equal(p.calls[0].callId, first.callId);
  assert.equal(p.calls[0].cancelWithCall, true);
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls[0].params)), {
    title: 'Cindy · Important', body: summary, url: 'cindycn://session/task'
  });
  assert.equal((await p.tool(' ' + summary)).result.skipped, 'duplicate');
  assert.equal((await p.tool(summary, 'task-2')).result.accepted, true);
  await p.tick(60000);
  assert.equal((await p.tool(summary)).result.accepted, true);
  p.host.timeout = true;
  assert.equal((await p.tool('Another issue')).errorCode, 'OUTCOME_UNKNOWN');
  assert.equal((await p.tool('Another issue')).result.skipped, 'duplicate');
  assert.equal(p.posts.length, 4);
});

test('a scheduler can link to the session needing input, keeping the device and chosen app', async () => {
  const p = plugin({ includeSummary: false });
  const device = 'ab'.repeat(32);
  const url = 'cindy://session/review%3A1.2?device=' + device;
  const session_context = { session_id: 'monitor', task_kind: 'scheduler', workdir: '/private/monitor' };
  const args = { url, session_context, category: 'risk' };
  const summary = 'Review the release.';
  const receipt = await p.tool(summary, 'monitor', args);
  assert.equal(receipt.result?.navigation, 'session');
  assert.equal(receipt.result?.appScheme, 'cindycn');
  assert.equal(p.posts[0].url, 'cindycn://session/review%3A1%2E2?device=' + device);
  assert.equal(p.posts[0].level, 'timeSensitive');
  assert.equal(p.posts[0].body.includes(summary), false);
  assert.deepEqual(Object.keys(p.calls[0].params).sort(), ['body', 'level', 'title', 'url']);
  await p.flush();
  assert.equal(p.history()[0].sessionId, 'monitor');
  assert.equal(p.history()[0].url, p.posts[0].url);
  assert.equal((await p.tool(summary, 'monitor', args)).result.skipped, 'duplicate');
  assert.equal((await p.tool(summary, 'monitor', { ...args, url: 'CINDYCN://session/other' })).result.accepted, true);
  assert.equal(p.posts[1].url, 'cindycn://session/other');
  // Failed/blocked alerts with a valid device sessionUrl still preserve the rewritten safe URL in history.
  const badSummary = await p.tool('token: secret-in-summary', 'monitor', args);
  assert.equal(badSummary.errorCode, 'INVALID_FIELD');
  await p.flush();
  assert.equal(p.history()[0].url, 'cindycn://session/review%3A1%2E2?device=' + device);
  assert.equal(p.history()[0].body.includes('secret-in-summary'), false);
  p.host.config.alerts.risk = false;
  assert.equal((await p.tool('Another risk', 'monitor', args)).result.skipped, 'disabled');
  assert.equal((await p.tool(summary, null, { url })).result.skipped, 'no_session');
  assert.equal(p.posts.length, 2);
});

test('invalid AI destinations never dispatch, fall back to the caller or enter history', async () => {
  const p = plugin();
  for (const url of [null, 42, '', 'https://example.org', 'shortcuts://run', 'cindy://plugins/bark-push',
    'cindy://session/', 'cindy://session/../task', 'cindy://session/a%2Fb', 'cindy://session/%ZZ',
    'cindy://session/token%3Aprivate', 'cindy://session/task#private', 'cindy://session/task?device=bad',
    'cindy://session/task?device=' + 'a'.repeat(64) + '&token=private', 'cindy://session/a%253Fb']) {
    const result = await p.tool('Review the release.', 'monitor', { url });
    assert.equal(result.errorCode, 'INVALID_FIELD');
    assert.match(result.message, /url/);
  }
  await p.flush();
  assert.equal(p.calls.length, 0);
  assert.ok(p.history().length > 0);
  assert.ok(p.history().every(row => row.errorReason === 'url' && !row.url));
  assert.equal(JSON.stringify(p.history()).includes('token=private'), false);
});

test('invalid or disabled AI alerts never dispatch and explicit manual requests still work', async () => {
  const p = plugin();
  assert.equal((await p.tool('Issue', null)).result.skipped, 'no_session');
  for (const input of [null, '   ', '🙀'.repeat(121), 'line\nbreak', 'https://example.org', 'token=fake-key',
    'Try /private/file', 'Bearer example', '密钥：example', 'test@example.org']) {
    assert.equal((await p.tool(input)).errorCode, 'INVALID_FIELD');
  }
  assert.equal((await p.tool('Issue', 'task', { level: 'critical' })).errorCode, 'INVALID_FIELD');
  p.host.config.alerts = { important: false };
  const receipt = await p.tool('Service down');
  assert.equal(receipt.result.accepted, false);
  assert.equal(receipt.result.skipped, 'disabled');
  assert.equal(p.calls.length, 0);
  assert.equal((await p.tool('Requested', 'task', {}, 'bark_send')).result.accepted, true);
  assert.equal(p.posts[0].body, 'Requested');
});

test('risk category uses independent switch, timeSensitive priority and risk history source', async () => {
  const p = plugin();
  p.host.sessions = [{ id: 'task-r', title: 'Production release', workingDir: '/Users/dev/edge-gateway' }];
  const sent = await p.tool('Force push detected on main branch.', 'task-r', { category: 'risk' });
  assert.equal(sent.result.accepted, true);
  assert.equal(p.posts[0].title, 'Cindy · 风险提示');
  assert.equal(p.posts[0].level, 'timeSensitive');
  assert.equal(JSON.stringify(p.posts).includes('edge-gateway'), false);
  assert.equal(JSON.stringify(p.posts).includes('Production release'), false);
  await p.flush();
  const [rec] = p.history();
  assert.equal(rec.source, 'risk');
  assert.equal(rec.alertKind, 'risk');
  assert.equal(rec.projectName, 'edge-gateway');
  assert.equal(rec.sessionTitle, 'Production release');
  assert.equal(JSON.stringify(rec).includes('fake-device-key'), false);

  // Invalid category fails before worker dispatch
  assert.equal((await p.tool('Bad category', 'task-r', { category: 'urgent' })).errorCode, 'INVALID_FIELD');
  assert.equal(p.posts.length, 1);

  // Turning off riskTimeSensitive falls back to default active level
  p.host.config.alerts = { riskTimeSensitive: false };
  const sentActive = await p.tool('Schema drift found.', 'task-r', { category: 'risk' });
  assert.equal(sentActive.result.accepted, true);
  assert.equal(p.posts[1].level, 'active');

  // Disabling risk does not disable important (issue)
  p.host.config.alerts = { risk: false, important: true };
  assert.equal((await p.tool('Another risk', 'task-r', { category: 'risk' })).result.skipped, 'disabled');
  assert.equal((await p.tool('General blocker', 'task-r')).result.accepted, true);
});

test('recordSkipped debug flag controls whether skipped triggers enter local history', async () => {
  const p = plugin({ completed: false, delaySeconds: 15 }, { history: { recordSkipped: false } });
  await p.activity('s1', 'running');
  await p.activity('s1', 'completed');
  await p.wait('s2', 'permission');
  await p.tick(4000);
  await p.activity('s2', 'running');
  await p.flush();
  assert.equal(p.history().length, 0);

  // Enable recordSkipped via config and BroadcastChannel
  p.host.config.history = { recordSkipped: true };
  p.setRecordSkipped(true);
  await p.activity('s1', 'running');
  await p.activity('s1', 'completed');
  await p.wait('s3', 'ask_user_question');
  await p.tick(3500);
  await p.activity('s3', 'running');
  assert.equal((await p.tool('Dup risk', 's3', { category: 'risk' })).result.accepted, true);
  assert.equal((await p.tool('Dup risk', 's3', { category: 'risk' })).result.skipped, 'duplicate');
  await p.flush();

  const records = p.history();
  const skippedReasons = records.filter(r => r.status === 'skipped').map(r => r.skipReason).sort();
  assert.deepEqual(skippedReasons, ['cancelled_in_delay', 'disabled', 'duplicate']);
  assert.equal(records.some(r => r.status === 'delivered' && r.source === 'risk'), true);
});

test('host list_sessions failure degrades gracefully to session_context workdir and sessionId', async () => {
  const p = plugin();
  p.host.hostCallError = true;
  assert.equal((await p.tool('Manual push', 'fallback-task', { group: 'Ops' }, 'bark_send')).result.accepted, true);
  await p.flush();
  const [rec] = p.history();
  assert.equal(rec.sessionId, 'fallback-task');
  assert.equal(rec.projectName, 'workdir');
  assert.equal(rec.sessionTitle, null);
  assert.equal(rec.group, 'Ops');
});

test('blocked and failed notifications sanitize or withhold rejected inputs from local history', async () => {
  const p = plugin({ includeSummary: false, risk: false }, { history: { recordSkipped: true } });

  // 1. no_session with sensitive summary must never persist raw summary
  assert.equal((await p.tool('token: secret-nosess /private/key https://evil.example', null)).result.skipped, 'no_session');

  // 2. bark_alert INVALID_FIELD must never persist rejected summary or bad category input
  assert.equal((await p.tool('token: secret-invalid https://leak.example', 'task-sec')).errorCode, 'INVALID_FIELD');
  assert.equal((await p.tool('Try /etc/passwd', 'task-sec')).errorCode, 'INVALID_FIELD');
  assert.equal((await p.tool('Bad cat', 'task-sec', { category: 'secret-cat' })).errorCode, 'INVALID_FIELD');

  // 3. bark_alert disabled with includeSummary=false must log fallback copy, not raw summary
  assert.equal((await p.tool('Private outage details', 'task-sec', { category: 'risk' })).result.skipped, 'disabled');

  // 4. bark_send INVALID_FIELD must drop raw body, markdown, copy and url
  assert.equal((await p.tool('token: secret-manual', 'task-sec', {
    level: 'loud', copy: 'password=999', url: 'https://user:pass@secret.example/x'
  }, 'bark_send')).errorCode, 'INVALID_FIELD');

  // 5. bark_send BARK_REJECTED redacts sensitive markdown/url while keeping safe troubleshooting text
  p.host.barkResponse = { ok: true, status: 400, body: '{"code":400,"message":"bad request"}' };
  assert.equal((await p.tool(undefined, 'task-sec', {
    markdown: 'Bearer secret-md-token', url: 'https://secret.example/reset?k=1'
  }, 'bark_send')).errorCode, 'BARK_REJECTED');
  assert.equal((await p.tool('Build notification rejected', 'task-sec', {}, 'bark_send')).errorCode, 'BARK_REJECTED');

  // 6. bark_send TOKEN_REQUIRED withholds unvalidated body
  p.host.saved = false;
  assert.equal((await p.tool('api_key=unvalidated-secret', 'task-sec', {}, 'bark_send')).errorCode, 'TOKEN_REQUIRED');

  const dump = JSON.stringify(p.history());
  for (const leak of [
    'secret-nosess', '/private/key', 'evil.example', 'secret-invalid', 'leak.example',
    '/etc/passwd', 'secret-cat', 'Private outage details', 'secret-manual', 'password=999',
    'secret.example', 'secret-md-token', 'unvalidated-secret'
  ]) {
    assert.equal(dump.includes(leak), false, 'unexpected leak in history: ' + leak);
  }
  assert.equal(dump.includes('Build notification rejected'), true);
});

test('first skipped event after resident startup loads recordSkipped from /kv before logging', async () => {
  // Fresh resident instance with recordSkipped=true in /kv; no prior alertSettings() or broadcast.
  const p = plugin({}, { history: { recordSkipped: true } });
  const res = await p.tool('token: must-not-leak', null);
  assert.equal(res.result.skipped, 'no_session');
  const records = p.history();
  assert.equal(records.length, 1);
  assert.equal(records[0].status, 'skipped');
  assert.equal(records[0].skipReason, 'no_session');
  assert.equal(records[0].body.includes('must-not-leak'), false);

  // Invalid summary on fresh resident also logs sanitized failed record immediately.
  const p2 = plugin({}, { history: { recordSkipped: true } });
  assert.equal((await p2.tool('https://blocked.example', 'fresh-s')).errorCode, 'INVALID_FIELD');
  assert.equal(p2.history().length, 1);
  assert.equal(p2.history()[0].status, 'failed');
  assert.equal(p2.history()[0].body.includes('blocked.example'), false);
});

test('deliver awaits IndexedDB commit before returning tool-result', async () => {
  const p = plugin();
  let releaseDb;
  p.host.delayDbCommit = () => new Promise((resolve) => { releaseDb = resolve; });
  let settled = false;
  const pending = p.tool('Persist before return', 'commit-task', {}, 'bark_send').then((res) => {
    settled = true;
    return res;
  });
  await new Promise((r) => setImmediate(() => setImmediate(r)));
  assert.equal(settled, false, 'tool-result should wait for IndexedDB commit');
  assert.equal(typeof releaseDb, 'function');
  releaseDb();
  const receipt = await pending;
  assert.equal(receipt.result.accepted, true);
  // Immediately available without calling p.flush()
  assert.equal(p.history().length, 1);
  assert.equal(p.history()[0].body, 'Persist before return');
});

test('PERMISSION_DENIED from host list_sessions is cached and not retried on subsequent notifications', async () => {
  const p = plugin();
  p.host.hostCallResponse = { isError: true, content: [{ type: 'text', text: 'PERMISSION_DENIED: history not granted' }] };
  for (const sid of ['perm-1', 'perm-2', 'perm-3']) {
    assert.equal((await p.tool('Msg ' + sid, sid, {}, 'bark_send')).result.accepted, true);
  }
  await p.flush();
  assert.equal(p.host.hostCalls, 1);
  assert.equal(p.history().length, 3);
  for (const rec of p.history()) {
    assert.equal(rec.projectName, 'workdir');
    assert.equal(rec.sessionTitle, null);
  }

  // Also cache thrown PERMISSION_DENIED errors
  const p2 = plugin();
  p2.host.hostCallThrow = Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' });
  assert.equal((await p2.tool('Throw 1', 't-1', {}, 'bark_send')).result.accepted, true);
  assert.equal((await p2.tool('Throw 2', 't-2', {}, 'bark_send')).result.accepted, true);
  await p2.flush();
  assert.equal(p2.host.hostCalls, 1);
});

test('disabling risk or important during async alertSettings read blocks bark_alert delivery', async () => {
  const p = plugin({ risk: true, important: true }, { history: { recordSkipped: true } });
  let resume, reached;
  const checking = new Promise((resolve) => { reached = resolve; });
  p.host.block = (path) => {
    if (path === '/secrets') {
      reached();
      return new Promise((resolve) => { resume = resolve; });
    }
  };
  const pendingRisk = p.tool('Database migration risk', 'race-r', { category: 'risk' });
  await checking;
  p.host.config.alerts.risk = false;
  await p.cancel('risk');
  delete p.host.block;
  resume();
  const receipt = await pendingRisk;
  assert.equal(receipt.result.accepted, false);
  assert.equal(receipt.result.skipped, 'disabled');
  assert.equal(p.calls.length, 0);
  assert.equal(p.history().some(r => r.status === 'skipped' && r.skipReason === 'disabled' && r.source === 'risk'), true);

  // Also test alerts-config-changed disabling important while /kv is blocked
  let resumeKv, reachedKv;
  const checkingKv = new Promise((resolve) => { reachedKv = resolve; });
  p.host.block = (path) => {
    if (path === '/kv') {
      reachedKv();
      return new Promise((resolve) => { resumeKv = resolve; });
    }
  };
  const pendingImportant = p.tool('Production outage', 'race-i');
  await checkingKv;
  p.host.config.alerts.important = false;
  await p.broadcastAlerts({ ...p.host.config.alerts }, 'important');
  delete p.host.block;
  resumeKv();
  const receipt2 = await pendingImportant;
  assert.equal(receipt2.result.accepted, false);
  assert.equal(receipt2.result.skipped, 'disabled');
  assert.equal(p.calls.length, 0);
});

test('cancelling a waiting reminder during async onTaskState or notifyTask reads still logs cancelled_in_delay', async () => {
  const p = plugin({ delaySeconds: 15 }, { history: { recordSkipped: true } });

  // Window A: cancelled while onTaskState is awaiting initial alertSettings(/kv)
  let resumeKv, reachedKv;
  const waitingKv = new Promise((resolve) => { reachedKv = resolve; });
  p.host.block = (path) => {
    if (path === '/kv') {
      reachedKv();
      return new Promise((resolve) => { resumeKv = resolve; });
    }
  };
  const pendingWaitA = p.wait('win-a', 'permission');
  await waitingKv;
  await p.activity('win-a', 'running');
  delete p.host.block;
  resumeKv();
  await pendingWaitA;
  await p.flush();
  assert.equal(p.calls.length, 0);
  assert.equal(p.history().some(r => r.sessionId === 'win-a' && r.skipReason === 'cancelled_in_delay'), true);

  // Window B: cancelled while notifyTask is awaiting /secrets after timer cleared entry.timer
  await p.wait('win-b', 'ask_user_question');
  let resumeSec, reachedSec;
  const waitingSec = new Promise((resolve) => { reachedSec = resolve; });
  p.host.block = (path) => {
    if (path === '/secrets') {
      reachedSec();
      return new Promise((resolve) => { resumeSec = resolve; });
    }
  };
  const pendingTick = p.tick(15000);
  await waitingSec;
  await p.activity('win-b', 'running');
  delete p.host.block;
  resumeSec();
  await pendingTick;
  await p.flush();
  assert.equal(p.calls.length, 0);
  assert.equal(p.history().some(r => r.sessionId === 'win-b' && r.skipReason === 'cancelled_in_delay'), true);
});

test('session metadata cache behaves as true LRU and transient UNAVAILABLE retries after backoff', async () => {
  // 1. Transient UNAVAILABLE backs off, then recovers when host becomes healthy
  const p = plugin();
  p.host.hostCallResponse = { isError: true, content: [{ type: 'text', text: 'UNAVAILABLE: temporary restart' }] };
  assert.equal((await p.tool('First', 'rec-1', {}, 'bark_send')).result.accepted, true);
  assert.equal(p.host.hostCalls, 1);

  await p.tick(5000); // Still inside 15s backoff window
  assert.equal((await p.tool('Second', 'rec-2', {}, 'bark_send')).result.accepted, true);
  assert.equal(p.host.hostCalls, 1);

  await p.tick(15000); // Backoff expired, host recovered
  p.host.hostCallResponse = null;
  p.host.sessions = [{ id: 'rec-3', title: 'Recovered Chat', workingDir: '/repo/recovered-app' }];
  assert.equal((await p.tool('Third', 'rec-3', {}, 'bark_send')).result.accepted, true);
  await p.flush();
  assert.equal(p.host.hostCalls, 2);
  const rec3 = p.history().find(r => r.sessionId === 'rec-3');
  assert.equal(rec3.sessionTitle, 'Recovered Chat');
  assert.equal(rec3.projectName, 'recovered-app');

  // 2. True LRU: hitting the oldest entry refreshes recency so entry #1 is evicted instead of #0
  const lru = plugin();
  const sessions = [];
  for (let i = 0; i < 256; i++) {
    sessions.push({ id: 'lru-' + i, title: 'Chat #' + i, workingDir: '/repo/proj-' + i });
  }
  lru.host.sessions = sessions;
  // Populate all 256 entries via first lookup
  assert.equal((await lru.tool('Seed', 'lru-0', {}, 'bark_send')).result.accepted, true);
  assert.equal(lru.host.hostCalls, 1);
  // Touch lru-0 again to confirm cache hit moves it to MRU (behind lru-1..255)
  assert.equal((await lru.tool('Touch 0', 'lru-0', {}, 'bark_send')).result.accepted, true);
  assert.equal(lru.host.hostCalls, 1);
  // Insert a 257th session (lru-256) to evict true LRU (lru-1), keeping lru-0
  lru.host.sessions = [{ id: 'lru-256', title: 'Chat #256', workingDir: '/repo/proj-256' }];
  assert.equal((await lru.tool('Add 256', 'lru-256', {}, 'bark_send')).result.accepted, true);
  assert.equal(lru.host.hostCalls, 2);
  // Accessing lru-0 must still be a cache hit (no new list_sessions call!)
  assert.equal((await lru.tool('Check 0', 'lru-0', {}, 'bark_send')).result.accepted, true);
  assert.equal(lru.host.hostCalls, 2);
  const check0 = lru.history()[0];
  assert.equal(check0.sessionTitle, 'Chat #0');
});

test('history records bound long fields and maintain strict FIFO order on same-millisecond bursts', async () => {
  const p = plugin();
  p.host.sessions = [{
    id: 'bound-s',
    title: 'T'.repeat(500),
    workingDir: '/' + 'd'.repeat(700) + '/' + 'p'.repeat(300)
  }];
  assert.equal((await p.tool('B'.repeat(2500), 'bound-s', {
    title: 'H'.repeat(400),
    subtitle: 'S'.repeat(400),
    group: 'G'.repeat(300),
    sound: 'M'.repeat(250),
    copy: 'C'.repeat(900),
    id: 'I'.repeat(250)
  }, 'bark_send')).result.accepted, true);
  await p.flush();
  const [bounded] = p.history();
  assert.ok([...bounded.title].length <= 200);
  assert.ok([...bounded.subtitle].length <= 200);
  assert.ok([...bounded.body].length <= 2000);
  assert.ok([...bounded.group].length <= 128);
  assert.ok([...bounded.sessionTitle].length <= 200);
  assert.ok([...bounded.projectName].length <= 128);
  assert.ok([...bounded.workdir].length <= 512);
  assert.ok([...bounded.meta.sound].length <= 128);
  assert.ok([...bounded.meta.copy].length <= 512);
  assert.ok([...bounded.meta.notifyId].length <= 128);

  // Strict FIFO across >1000 notifications sharing the exact same millisecond
  const burst = plugin();
  for (let i = 1; i <= 1005; i++) {
    await burst.tool('Burst #' + i, 'burst-s', {}, 'bark_send');
  }
  const all = burst.history();
  assert.equal(all.length, 1000);
  assert.equal(all[0].body, 'Burst #1005');
  assert.equal(all[all.length - 1].body, 'Burst #6');
});

test('stored URLs and meta.copy redact sensitive tokens at storage time and seq persists across restarts', async () => {
  const sharedDb = createFakeIndexedDB();
  const p1 = plugin(null, {}, sharedDb);
  const res = await p1.tool('Open https://example.org/p?auth=SECRET_INLINE&ok=2 and https://example.org/#%74oken%3DENC_BODY_HASH', 's-url', {
    url: 'https://api.day.app/push?token=SECRET_Q&ok=1#%74oken%3DENC_URL_HASH',
    soundUrl: 'https://example.org/s.caf?device_key=SECRET_S',
    copy: 'Bearer SECRET_COPY'
  }, 'bark_send');
  assert.equal(res.result.accepted, true);
  const [stored] = p1.history();
  const dump = JSON.stringify(stored);
  for (const leak of ['SECRET_Q', 'SECRET_S', 'SECRET_COPY', 'SECRET_INLINE', 'ENC_BODY_HASH', 'ENC_URL_HASH']) {
    assert.equal(dump.includes(leak), false, 'unexpected storage leak: ' + leak);
  }
  assert.equal(stored.url.includes('ok=1'), true);
  assert.equal(stored.body.includes('ok=2'), true);
  assert.equal(stored.meta.copy, '[REDACTED]');
  assert.equal(stored.seq, 1);

  // Encoded delimiters/credentials inside Cindy App URLs must never bypass storage redaction
  await p1.tool('App link Q', 's-url', { url: 'cindy://session/foo%3Ftoken%3DSECRET_APP_MAIN' }, 'bark_send');
  await p1.tool('App link H', 's-url', { url: 'cindy://session/foo%23access_token%3DSECRET_HASH_MAIN' }, 'bark_send');
  const appDump = JSON.stringify(p1.history());
  assert.equal(appDump.includes('SECRET_APP_MAIN'), false);
  assert.equal(appDump.includes('SECRET_HASH_MAIN'), false);

  // Write 2 more records on p1 at the same timestamp (seq 4..5)
  for (let i = 4; i <= 5; i++) {
    await p1.tool('Before restart #' + i, 's-url', {}, 'bark_send');
  }
  // Simulate resident restart sharing the same IndexedDB at the exact same millisecond
  const p2 = plugin(null, {}, sharedDb);
  await p2.tool('After restart #6', 's-url', {}, 'bark_send');
  await p2.tool('After restart #7', 's-url', {}, 'bark_send');
  const after = p2.history();
  assert.equal(after[0].body, 'After restart #7');
  assert.equal(after[0].seq, 7);
  assert.equal(after[1].body, 'After restart #6');
  assert.equal(after[1].seq, 6);
});
