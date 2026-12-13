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
    cindy, BroadcastChannel, Date: { now: () => now, parse: Date.parse },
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
    message: (id, content, fields = {}, extra = {}) => dispatch({
      type: 'event', topic: 'message', name: 'did-message-created', ts: now,
      data: { sessionId: id, messageId: 'message-' + ++nextId, role: 'assistant', content,
        createdAt: new Date(now).toISOString(), ...fields }, ...extra
    }),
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

test('status summaries use only task state and message events, without history or tool access', () => {
  assert.equal(manifest.launch, 'resident');
  assert.deepEqual(manifest.subscribe, { topics: ['task-state', 'message'] });
  assert.equal(manifest.hostTools, undefined);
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
