'use strict';

const readline = require('node:readline');
const { push } = require('./push.cjs');

function reply(id, data) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...data }) + '\n');
}

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', async (line) => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return reply(null, { error: { code: -32700, message: 'Parse error' } });
  }
  if (!request || request.jsonrpc !== '2.0' || !['number', 'string'].includes(typeof request.id)) {
    return reply(null, { error: { code: -32600, message: 'Invalid request' } });
  }
  if (request.method !== 'bark/push') {
    return reply(request.id, { error: { code: -32601, message: 'Method not found' } });
  }
  try {
    const result = await push(request.params, request.cindy?.secrets?.bark_token,
      (options) => globalThis.cindy.fetch(options));
    reply(request.id, { result });
  } catch {
    reply(request.id, { result: { ok: false, errorCode: 'OUTCOME_UNKNOWN' } });
  }
});
