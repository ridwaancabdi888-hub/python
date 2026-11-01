const test = require('node:test');
const assert = require('node:assert/strict');

const { consumeRuntimeResult, createRetryableLoader } = require('../js/runtime-loader.js');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

test('concurrent callers share one in-flight runtime load', async () => {
  const request = deferred();
  let calls = 0;
  const load = createRetryableLoader(() => {
    calls += 1;
    return request.promise;
  });

  const first = load();
  const second = load();
  request.resolve({ ready: true });

  assert.strictEqual(await first, await second);
  assert.equal(calls, 1);
});

test('a failed load can be retried successfully', async () => {
  let calls = 0;
  const runtime = { ready: true };
  const load = createRetryableLoader(async () => {
    calls += 1;
    if (calls === 1) throw new Error('temporary CDN failure');
    return runtime;
  });

  await assert.rejects(load(), /temporary CDN failure/);
  assert.strictEqual(await load(), runtime);
  assert.equal(calls, 2);
});

test('a successful runtime is cached for later calls', async () => {
  let calls = 0;
  const runtime = { ready: true };
  const load = createRetryableLoader(async () => {
    calls += 1;
    return runtime;
  });

  assert.strictEqual(await load(), runtime);
  assert.strictEqual(await load(), runtime);
  assert.equal(calls, 1);
});

test('undefined is still treated as a successfully cached value', async () => {
  let calls = 0;
  const load = createRetryableLoader(async () => {
    calls += 1;
    return undefined;
  });

  assert.equal(await load(), undefined);
  assert.equal(await load(), undefined);
  assert.equal(calls, 1);
});

test('runtime results are converted to text and disposable proxies are released', () => {
  let destroyCalls = 0;
  const proxy = {
    toString: () => '[1, 2, 3]',
    destroy: () => { destroyCalls += 1; }
  };

  assert.equal(consumeRuntimeResult(proxy), '[1, 2, 3]');
  assert.equal(destroyCalls, 1);
  assert.equal(consumeRuntimeResult(42), '42');
  assert.equal(consumeRuntimeResult(undefined), null);
});

test('proxy cleanup runs even when result conversion fails', () => {
  let destroyed = false;
  const proxy = {
    toString() { throw new Error('conversion failed'); },
    destroy() { destroyed = true; }
  };

  assert.throws(() => consumeRuntimeResult(proxy), /conversion failed/);
  assert.equal(destroyed, true);
});

test('cleanup failures do not hide a valid runtime result', () => {
  const proxy = {
    toString: () => 'result',
    destroy() { throw new Error('already released'); }
  };

  assert.equal(consumeRuntimeResult(proxy), 'result');
});
