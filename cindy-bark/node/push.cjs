'use strict';

const { properties } = require('../ghost.json').tools[0].parameters;
const endpoint = 'https://api.day.app/push';
const networkErrors = new Set([
  'NETWORK_TIMEOUT', 'TLS_ERROR', 'DNS_FAILED', 'CONNECTION_REFUSED',
  'CONNECTION_RESET', 'NETWORK_UNREACHABLE', 'NETWORK_ERROR'
]);

function validValue(key, value, rule) {
  if (rule.enum) return rule.enum.includes(value);
  if (rule.type === 'integer') {
    return Number.isSafeInteger(value) && value >= rule.minimum && value <= (rule.maximum ?? Infinity);
  }
  if (typeof value !== 'string' || !value.trim()) return false;
  if (!['icon', 'image', 'soundUrl', 'url'].includes(key)) return true;

  try {
    const link = new URL(value);
    if (link.username || link.password || /[\u0000-\u001f]/.test(value)) return false;
    if (link.protocol === 'https:' || link.protocol === 'http:') return true;
    // A tap can open an installed app via a custom iOS URL scheme.
    return key === 'url' && !['javascript:', 'data:', 'file:', 'vbscript:', 'blob:'].includes(link.protocol);
  } catch {
    return false;
  }
}

function invalid(field) {
  return { ok: false, errorCode: 'INVALID_FIELD', field };
}

async function push(args, token, send) {
  if (typeof token !== 'string' || !token.trim() || /[\s/?#]/.test(token.trim())) {
    return { ok: false, errorCode: 'TOKEN_REQUIRED' };
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return invalid('parameters');
  if (Object.hasOwn(args, 'body') && Object.hasOwn(args, 'markdown')) return invalid('body / markdown');

  // Only manifest fields enter the payload. A tool call cannot supply a second
  // device, change the destination, or turn this into a delete operation.
  const payload = {};
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key)) return invalid('parameters');
    if (!validValue(key, value, properties[key])) return invalid(key);
    payload[key] = key === 'call' || key === 'isArchive' ? String(value) : value;
  }
  for (const [key, rule] of Object.entries(properties)) {
    if (rule.default !== undefined) payload[key] ??= rule.default;
  }
  if (!payload.body && !payload.markdown) return invalid('body');
  payload.device_key = token.trim();

  // Never forward raw upstream messages, response bodies or transport errors.
  // They may contain credentials. Never repeat a non-idempotent request.
  const unknown = { ok: false, errorCode: 'OUTCOME_UNKNOWN' };
  let response;
  try {
    response = await send({
      url: endpoint,
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: 15000
    });
  } catch {
    return { ...unknown, reason: 'TRANSPORT_ERROR' };
  }
  if (!response?.ok) {
    const reason = networkErrors.has(response?.errorCode) ? response.errorCode : 'NETWORK_ERROR';
    return { ...unknown, reason };
  }
  const { status } = response;
  if (!Number.isInteger(status) || status < 100 || status > 599) return unknown;
  let data;
  try {
    if (!response.truncated) data = JSON.parse(response.body);
  } catch { /* Classify a non-JSON response by its HTTP status. */ }
  const code = data?.code;
  if (status >= 200 && status < 300 && code === 200) return { ok: true, status, code };
  if ((status === 400 || status === 500) && typeof data?.message === 'string'
      && /failed to get device token|BadDeviceToken|Unregistered|DeviceTokenNotForTopic/i.test(data.message)) {
    return { ok: false, errorCode: 'TOKEN_REJECTED', status };
  }
  if (status >= 400 && status < 500 && status !== 408) {
    return { ok: false, errorCode: 'BARK_REJECTED', status };
  }
  if (status >= 200 && status < 300 && Number.isInteger(code) && code >= 400 && code < 500 && code !== 408) {
    return { ok: false, errorCode: 'BARK_REJECTED', status, code };
  }
  return { ...unknown, status, reason: status >= 500 ? 'SERVER_ERROR' : 'UNEXPECTED_RESPONSE' };
}

module.exports = { push };
