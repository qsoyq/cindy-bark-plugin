/* global cindy */
(() => {
  'use strict';

  async function isChinese() {
    try {
      const { context } = await cindy.request({ kind: 'app-context' });
      return (context.uiLocale ?? context.locale) === 'zh-CN';
    } catch {
      return false;
    }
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
    const zh = await isChinese();
    const args = msg.args ?? {};
    const params = typeof args === 'object' && !Array.isArray(args) &&
      !Object.hasOwn(args, 'body') && !Object.hasOwn(args, 'markdown')
      ? { ...args, body: zh ? '你有一条来自 Cindy 的新通知。' : 'You have a new notification from Cindy.' }
      : args;
    const outcome = await deliver(params, zh, msg.callId);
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
    const zh = await isChinese();
    const outcome = await deliver({
      title: zh ? 'Cindy · Bark 测试' : 'Cindy · Bark test',
      body: zh ? '这是一条来自 cindy-bark 的测试通知。' : 'This is a test notification from cindy-bark.'
    }, zh);
    channel.postMessage({ type: 'result', id, ...outcome });
  };
})();
