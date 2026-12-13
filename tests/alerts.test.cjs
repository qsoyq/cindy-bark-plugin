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

// Feed the real logic page a host clock, preferences and credential status. Only
// the transport is stubbed after the worker builds the actual Bark POST body.
function plugin(alerts) {
  let dispatch, channel, now = start, nextId = 0;
  const calls = [], posts = [], receipts = new Map(), timers = new Map();
  const host = { config: alerts ? { alerts } : {}, saved: true, region: 'cn', locale: 'zh-CN' };
  class BroadcastChannel {
    constructor() { channel = this; }
  }
  const cindy = {
    onHostMessage(handler) { dispatch = handler; },
    request: () => ({ ok: true, context: { region: host.region, uiLocale: host.locale } }),
    node: {
      async request(options) {
        calls.push(options);
        const result = await push(options.params, 'fake-device-key', async ({ body }) => {
          posts.push(JSON.parse(body));
          if (host.timeout) throw new Error('network unavailable');
          return { ok: true, status: 200, body: '{"code":200}' };
        });
        return { ok: true, result };
      }
    },
    send(message) { receipts.set(message.callId, message); }
  };
  vm.runInNewContext(script, {
    cindy, BroadcastChannel, Date: { now: () => now },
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
    host, calls, posts, event, activity,
    wait: (id, kind = 'permission', changes) => activity(id, 'needs-interaction', { interactionKind: kind, ...changes }),
    cancel: kind => channel.onmessage({ data: { type: 'cancel-reminders', kind } }),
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
      const args = tool === 'bark_alert' ? { summary, session_context, ...other } : { body: summary, session_context };
      await dispatch({ type: 'tool-call', callId, tool, args });
      return receipts.get(callId);
    }
  };
}

test('the resident plugin subscribes only to task state and exposes a summary-only AI tool', () => {
  assert.equal(manifest.launch, 'resident');
  assert.deepEqual(manifest.subscribe, { topics: ['task-state'] });
  assert.deepEqual(manifest.tools.map(t => t.name), ['bark_send', 'bark_alert']);
  const schema = manifest.tools[1].parameters;
  assert.deepEqual(Object.keys(schema.properties), ['summary']);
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
  assert.deepEqual(p.posts.map(item => item.title), ['Cindy · 任务异常']);
  p.host.config.alerts = { completed: true, error: false };
  await p.activity('c', 'error', { attention: true });
  await p.activity('unread', 'completed', { attention: true });
  await p.activity('d', 'running');
  await p.activity('d', 'completed', { attention: false });
  await p.activity('d', 'completed', { attention: true });
  assert.deepEqual(p.posts.map(item => item.title), ['Cindy · 任务异常', 'Cindy · 任务完成']);
});

test('AI alerts carry only a safe summary and session link and deduplicate per task for one minute', async () => {
  const p = plugin();
  p.host.region = 'global';
  p.host.locale = 'en';
  const summary = 'Deployment failed. Please review the rollback.';
  const first = await p.tool(summary);
  assert.equal(first.result.accepted, true);
  assert.equal(p.calls[0].callId, first.callId);
  assert.equal(p.calls[0].cancelWithCall, true);
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls[0].params)), {
    title: 'Cindy · Important', body: summary, url: 'cindy://session/task'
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
