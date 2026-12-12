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
      params.url = typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id)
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

  cindy.onHostMessage(async (msg) => {
    if (msg.type !== 'tool-call' || msg.tool !== 'bark_send') return;
    const context = await appContext();
    const outcome = await deliver(chatParams(msg.args ?? {}, context), context.zh, msg.callId);
    await cindy.send({ type: 'tool-result', callId: msg.callId, ...outcome });
  });

  // Only the readiness probe is repeated during a cold start. The settings
  // channel accepts no credentials, call IDs or user-specified message data.
  const channel = new BroadcastChannel('cindy-bark.settings');
  const seen = new Set();
  channel.onmessage = async ({ data }) => {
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
