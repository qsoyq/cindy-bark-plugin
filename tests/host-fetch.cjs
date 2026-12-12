'use strict';

// Test-only replacement for the Node worker's host network bridge.
// A live run permits exactly one fixed test notification, never chat content.
let sent = false;
globalThis.cindy = {
  async fetch({ url, method, headers, body, timeoutMs }) {
    if (sent || url !== 'https://api.day.app/push' || method !== 'POST') throw new Error();
    sent = true;
    const payload = JSON.parse(body);
    if (process.argv[2] !== '--live') {
      if (payload.device_key !== 'fake-device-key') throw new Error();
      return { ok: true, status: 200, body: '{"code":200}' };
    }
    if (payload.title !== 'Cindy · Bark 测试' || payload.body !== '这是一条来自 cindy-bark 的测试通知。'
        || !['cindy://', 'cindycn://', 'cindy://plugins/cindy-bark', 'cindycn://plugins/cindy-bark'].includes(payload.url)
        || payload.level !== 'active' || payload.group !== 'Cindy') throw new Error();
    try {
      const response = await globalThis.fetch(url, {
        method, headers, body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs)
      });
      return { ok: true, status: response.status, body: await response.text() };
    } catch (error) {
      const codes = new Map([
        ['ENOTFOUND', 'DNS_FAILED'], ['ECONNRESET', 'CONNECTION_RESET'],
        ['ECONNREFUSED', 'CONNECTION_REFUSED'], ['ETIMEDOUT', 'NETWORK_TIMEOUT'],
        ['UND_ERR_CONNECT_TIMEOUT', 'NETWORK_TIMEOUT'], ['ENETUNREACH', 'NETWORK_UNREACHABLE']
      ]);
      const errorCode = error.name === 'TimeoutError' ? 'NETWORK_TIMEOUT' : codes.get(error.cause?.code);
      return { ok: false, errorCode: errorCode || 'NETWORK_ERROR' };
    }
  }
};
