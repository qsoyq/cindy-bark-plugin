/* global cindy */
(() => {
  'use strict';

  async function appContext() {
    let context;
    try {
      const response = await cindy.request({ kind: 'app-context' });
      if (response?.ok) context = response.context;
    } catch { /* Fall back to the global app and English. */ }
    const appUrl = context?.region === 'cn' ? 'cindycn://' : 'cindy://';
    return {
      zh: (context?.uiLocale ?? context?.locale) === 'zh-CN',
      appUrl,
      settingsUrl: ['cn', 'global'].includes(context?.region) ? appUrl + 'plugins/cindy-bark' : null
    };
  }

  function validSession(id) {
    return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id);
  }

  function chatParams(args, { zh, appUrl }) {
    if (typeof args !== 'object' || !args || Array.isArray(args)) return args;
    // Session context is supplied by Cindy. Never forward the snapshot or
    // workdir to the worker, even when the caller supplies a custom URL.
    const { session_context: session, ...params } = args;
    if (!Object.hasOwn(params, 'body') && !Object.hasOwn(params, 'markdown')) {
      params.body = zh ? '你有一条来自 Cindy 的新通知。' : 'You have a new notification from Cindy.';
    }
    // Bark gives url precedence over action, so leave explicit actions alone.
    if (!Object.hasOwn(params, 'url') && !Object.hasOwn(params, 'action')) {
      const id = session?.session_id;
      // Match the iOS native intent parser's accepted session ID format.
      params.url = validSession(id)
        ? appUrl + 'session/' + encodeURIComponent(id).replaceAll('.', '%2E')
        : appUrl;
    }
    return params;
  }

  const messages = {
    TOKEN_REQUIRED: [
      'Save the device key from Bark in the plugin settings. Paste the key alone.',
      '请在插件设置里保存 Bark 设备密钥，只填密钥本身。'
    ],
    TOKEN_REJECTED: [
      'Open Bark on the iPhone, check the api.day.app device key and save it again.',
      '设备密钥不可用。请在 iPhone 上打开 Bark，核对 api.day.app 的设备密钥并重新保存。'
    ],
    BARK_REJECTED: [
      'Bark rejected the request. Check the device key and notification fields.',
      'Bark 拒绝了请求，请检查设备密钥和推送参数。'
    ],
    INVALID_FIELD: [
      'Check the indicated field against the tool schema. Use either body or markdown.',
      '请按工具参数说明检查该字段。正文和 markdown 只能选一项。'
    ],
    OUTCOME_UNKNOWN: [
      'Delivery is uncertain. Check your iPhone before resending.',
      '暂时无法确认发送结果，请先查看 iPhone，避免重复推送。'
    ]
  };

  async function deliver(args, zh, callId) {
    let result;
    try {
      const rpc = await cindy.node.request({
        method: 'bark/push',
        params: args,
        timeoutMs: 20000,
        ...(callId ? { callId, cancelWithCall: true } : {})
      });
      if (rpc.ok) result = rpc.result;
      else if (rpc.errorCode === 'PERMISSION_DENIED') result = { errorCode: 'TOKEN_REQUIRED' };
    } catch {
      // A lost RPC response cannot establish whether Bark received the POST.
    }
    if (result?.ok && result.code === 200) {
      return { ok: true, result: { accepted: true, status: result.status, code: result.code } };
    }
    const errorCode = Object.hasOwn(messages, result?.errorCode) ? result.errorCode : 'OUTCOME_UNKNOWN';
    let message = messages[errorCode][zh ? 1 : 0];
    if (errorCode === 'INVALID_FIELD') message = result.field + ' · ' + message;
    if (result?.status) message += ' (HTTP ' + result.status + (result.code ? ', Bark ' + result.code : '') + ')';
    else if (result?.reason) message += ' (' + result.reason + ')';
    return { ok: false, errorCode, message };
  }

  // Only fixed text and the validated task link may leave a task-state event.
  const waiting = {
    permission: ['Approval needed', 'An action needs your permission.', '等待授权', '有一项操作需要你批准。'],
    plan_review: ['Review a plan', 'The plan is ready for your review.', '计划确认', '执行计划已准备好，请确认。'],
    ask_user_question: ['Reply needed', 'Cindy has a question for you.', '等待回答', 'Cindy 有一个问题需要你回答。'],
    plugin_setup: ['Plugin setup', 'Finish setting up a plugin to continue.', '插件配置', '请完成插件配置以继续任务。'],
    input_handoff: ['Your input needed', 'Return to Cindy to take over.', '人工接管', '请返回 Cindy 完成人工操作。']
  };
  const notifications = {
    ...waiting,
    error: ['Task error', 'A task needs your attention.', '任务异常', '一项任务运行出错，请查看。'],
    completed: ['Task complete', 'This turn has finished.', '任务完成', '本轮任务已完成。']
  };

  // The host exposes a saved flag here. The device key stays with the worker.
  async function alertSettings(kind) {
    try {
      const response = await fetch('/kv');
      if (!response.ok) return null;
      const config = await response.json();
      if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
      const { alerts = {} } = config;
      if (!alerts || typeof alerts !== 'object' || Array.isArray(alerts)) return null;
      const enabled = Object.hasOwn(alerts, kind) ? alerts[kind] : kind !== 'completed';
      if (enabled !== true) return { skip: 'disabled' };
      const keys = await fetch('/secrets');
      if (!keys.ok) return null;
      if (!(await keys.json()).some(item => item.key === 'bark_token' && item.saved === true)) {
        return { skip: 'not_configured' };
      }
      const seconds = [0, 15, 30, 60, 180].includes(alerts.delaySeconds) ? alerts.delaySeconds : 15;
      return { delay: seconds * 1000 };
    } catch { return null; }
  }

  const tasks = new Map();
  const maxAge = 60000;

  function cancel(entry) {
    if (entry.timer != null) clearTimeout(entry.timer);
    entry.cancelled = true;
  }

  function forget(id) {
    const entry = tasks.get(id);
    if (entry) cancel(entry);
    tasks.delete(id);
  }

  async function notifyTask(id, entry, due) {
    const [options, context] = await Promise.all([alertSettings(entry.kind), appContext()]);
    // A reply, new turn or settings change may have arrived during either read.
    if (!options || options.skip || entry.cancelled || Date.now() - due > maxAge) return;
    const offset = context.zh ? 2 : 0;
    const copy = notifications[entry.kind];
    await deliver(chatParams({
      title: 'Cindy · ' + copy[offset], body: copy[offset + 1], session_context: { session_id: id }
    }, context), context.zh);
  }

  async function onTaskState(msg) {
    if (msg.dropped > 0) for (const id of tasks.keys()) forget(id);
    const { sessionId: id, state } = msg.data ?? {};
    if (!validSession(id) || !state) return;
    const a = state.activity;
    if (state.status === 'archived' || state.status === 'deleted' || a === null) return forget(id);
    if (!a) return;
    if ((a.sessionId && a.sessionId !== id) || (a.recordStatus && a.recordStatus !== 'active') ||
        (a.gracefulStopState && a.gracefulStopState !== 'none')) return forget(id);

    const previous = tasks.get(id);
    const now = Date.now();
    const changed = state.changedAtMs ?? msg.ts ?? now;
    if (!Number.isFinite(changed) || (previous && changed < previous.changed)) return;
    const phase = a.phase;
    const kind = phase === 'needs-interaction' ? a.interactionKind : phase;
    const turn = a.turnGeneration ?? a.startedAtMs;
    if (previous && previous.phase === phase && previous.kind === kind && previous.turn === turn) {
      if (phase === 'error' && a.attention !== true) cancel(previous);
      return;
    }
    forget(id);
    if (phase !== 'running' && phase !== 'completed' && phase !== 'error' &&
        !(phase === 'needs-interaction' && typeof kind === 'string' && Object.hasOwn(waiting, kind))) return;
    if (phase === 'error' && a.attention !== true) return;
    // Unread snapshots on startup and group chat updates can also be completed.
    if (phase === 'completed' && !['running', 'needs-interaction'].includes(previous?.phase)) return;
    if (phase !== 'running' && (now - changed > maxAge ||
        (a.lastActivityAtMs > 0 && now - a.lastActivityAtMs > maxAge))) return;
    // Do not retain an unbounded history of closed tasks in the resident page.
    if (tasks.size >= 256) {
      const closed = [...tasks].find(([, task]) => task.phase === 'completed' || task.phase === 'error');
      forget(closed?.[0] ?? tasks.keys().next().value);
    }
    const entry = { phase, kind, turn, changed };
    tasks.set(id, entry);
    if (phase === 'running') return;
    if (phase !== 'needs-interaction') return notifyTask(id, entry, now);
    const options = await alertSettings(kind);
    if (!options || options.skip || entry.cancelled) return;
    const due = Math.min(changed, now) + options.delay;
    if (due <= Date.now()) return notifyTask(id, entry, due);
    entry.timer = setTimeout(() => notifyTask(id, entry, due), due - Date.now());
  }

  // AI summaries cannot override the destination, level or deep link.
  const recent = new Set();
  // Reject common accidental disclosures. The caller must still use a safe summary.
  const unsafeText = /[\u0000-\u001f\u007f\u2028\u2029]|:\/\/|\bwww\.|(?:^|\s)(?:~?\/|[A-Z]:\\)|\S+@\S+\.\S+/i;
  const credentials = /\b(?:bearer\s+|gh[pousr]_|github_pat_)|(?:api[_-]?key|token|password|secret|密钥|密码)\s*[:：=]/i;
  async function alertUser(args, context, callId) {
    const skip = reason => ({ ok: true, result: { accepted: false, skipped: reason } });
    const id = args?.session_context?.session_id;
    if (!validSession(id)) return skip('no_session');
    const summary = typeof args.summary === 'string' ? args.summary.trim() : '';
    if (!summary || [...summary].length > 120 || unsafeText.test(summary) || credentials.test(summary) ||
        Object.keys(args).some(key => key !== 'summary' && key !== 'session_context')) {
      return { ok: false, errorCode: 'INVALID_FIELD', message: context.zh
        ? '请提供 120 字以内、不含链接和敏感信息的单行摘要。'
        : 'Provide one line of up to 120 characters, without links or sensitive data.' };
    }
    const options = await alertSettings('important');
    if (!options || options.skip) return skip(options?.skip ?? 'settings_unavailable');
    const key = JSON.stringify([id, summary]);
    if (recent.has(key)) return skip('duplicate');
    recent.add(key);
    setTimeout(() => recent.delete(key), maxAge);
    return deliver(chatParams({
      title: context.zh ? 'Cindy · 重要提醒' : 'Cindy · Important',
      body: summary, session_context: { session_id: id }
    }, context), context.zh, callId);
  }

  cindy.onHostMessage(async (msg) => {
    if (msg.type === 'event' && msg.topic === 'task-state' && msg.name === 'did-task-state-changed') {
      return onTaskState(msg);
    }
    if (msg.type !== 'tool-call' || !['bark_send', 'bark_alert'].includes(msg.tool)) return;
    const context = await appContext();
    const outcome = msg.tool === 'bark_alert'
      ? await alertUser(msg.args, context, msg.callId)
      : await deliver(chatParams(msg.args ?? {}, context), context.zh, msg.callId);
    await cindy.send({ type: 'tool-result', callId: msg.callId, ...outcome });
  });

  // Only the readiness probe is repeated during a cold start. The settings
  // channel accepts no credentials, call IDs or user-specified message data.
  const channel = new BroadcastChannel('cindy-bark.settings');
  const seen = new Set();
  channel.onmessage = async ({ data }) => {
    if (data?.type === 'cancel-reminders') {
      for (const entry of tasks.values()) {
        if (!data.kind || data.kind === entry.kind) cancel(entry);
      }
      return;
    }
    if (!data || typeof data.id !== 'string' || data.id.length > 80) return;
    const { type, id } = data;
    if (type === 'probe') {
      channel.postMessage({ type: 'ready', id });
      return;
    }
    if (type !== 'test' || seen.has(id)) return;
    seen.add(id);
    setTimeout(() => seen.delete(id), 60000);
    const { zh, appUrl, settingsUrl } = await appContext();
    // A desktop route does not imply an iOS route. Only use this plugin's
    // exact destination if the settings page declares it for iOS.
    const opensSettings = settingsUrl !== null && Array.isArray(data.settingsLinks)
      && data.settingsLinks.includes(settingsUrl);
    const outcome = await deliver({
      url: opensSettings ? settingsUrl : appUrl,
      title: zh ? 'Cindy · Bark 测试' : 'Cindy · Bark test',
      body: zh ? '这是一条来自 cindy-bark 的测试通知。' : 'This is a test notification from cindy-bark.'
    }, zh);
    channel.postMessage({ type: 'result', id, opensSettings, ...outcome });
  };
})();
