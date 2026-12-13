import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import test from 'node:test';
import { snapshotAccess } from '../service/authorization.mjs';

const key = randomBytes(32).toString('hex');
const sign = (nonce, secret = key) => nonce + '.' + createHmac('sha256', secret)
  .update('POST\n/api/refresh\n' + nonce).digest('hex');

test('only a fresh signature for this instance, action and method authorizes a request', () => {
  const service = snapshotAccess(key);
  const nonce = service.issue();
  const proof = sign(nonce);
  const refresh = value => service.accept('POST', '/api/refresh', value);
  for (const value of [null, key, nonce, sign(nonce, 'wrong'), proof + '.', proof.slice(1)]) {
    assert.equal(refresh(value), false);
  }
  assert.equal(snapshotAccess(key).accept('POST', '/api/refresh', proof), false);
  assert.equal(service.accept('GET', '/api/refresh', proof), false);
  assert.equal(service.accept('POST', '/api/clear', proof), false);
  assert.equal(refresh(proof), true);
  assert.equal(refresh(proof), false);
});

test('missing or malformed credentials fail closed', () => {
  for (const value of [undefined, '', 'x'.repeat(64), [key]]) {
    const service = snapshotAccess(value);
    assert.equal(service.issue(), null);
    assert.equal(service.accept('POST', '/api/refresh', sign('0'.repeat(64))), false);
  }
});

test('expired challenges fail even with an unused signature', t => {
  const service = snapshotAccess(key);
  const proof = sign(service.issue());
  const now = performance.now();
  t.mock.method(performance, 'now', () => now + 31000);
  assert.equal(service.accept('POST', '/api/refresh', proof), false);
});

for (const name of ['MAGPIE_WEB_KEY', 'MAGPIE_ROUTING_MAP_ADMIN_KEY']) {
  test('the page credential cannot reuse ' + name, () => {
    const previous = process.env[name];
    try {
      process.env[name] = key;
      assert.equal(snapshotAccess(key).issue(), null);
    } finally {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    }
  });
}

test('the page service checks Host and requires the sandbox Origin on both API routes', async t => {
  const { default: start } = await import('../service/index.mjs');
  const previous = globalThis.Bun;
  let handle;
  globalThis.Bun = { serve({ fetch }) { handle = fetch; return {}; } };
  t.after(() => {
    if (previous === undefined) delete globalThis.Bun;
    else globalThis.Bun = previous;
  });
  const host = '127.0.0.1:18765';
  await start({}, { routingMapPort: 18765, routingMapSecret: key });
  const request = (route, headers) => handle(new Request('http://' + host + '/api/' + route, { headers }));
  for (const route of ['challenge', 'snapshot']) {
    for (const headers of [
      { Host: 'rebound.example:18765', Origin: 'null' },
      { Host: 'localhost:18765', Origin: 'null' },
      { Host: host, Origin: 'https://foreign.example' },
      { Host: host },
    ]) {
      assert.equal((await request(route, headers)).status, 403);
    }
  }
  const headers = { Host: host, Origin: 'null' };
  assert.equal((await request('challenge', headers)).status, 200);
  assert.equal((await request('snapshot', headers)).status, 401);
});
