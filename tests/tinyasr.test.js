import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import '../tinyasr-engine.js';

const { MANIFEST, CACHE_PREFIX, cacheName, cacheAssetKey, verify, TinyAsrEngine } = globalThis.TinyAsrTools;
function exactBuffer(buffer) { return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength); }

test('TinyASR manifest pins revision, exact asset bytes, and hashes', async () => {
  assert.equal(MANIFEST.revision, 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84');
  for (const asset of [MANIFEST.wasm, MANIFEST.model, MANIFEST.vad]) {
    const buffer = exactBuffer(await readFile(asset.url.slice(2)));
    assert.equal(buffer.byteLength, asset.bytes);
    await assert.doesNotReject(verify(buffer, asset));
  }
});

test('model cache has a project prefix outside service worker app cleanup', () => {
  assert.ok(cacheName('/ting-display/').startsWith(CACHE_PREFIX));
  assert.equal(CACHE_PREFIX, 'ting-model-');
  assert.equal(cacheName('/ting-display/').startsWith('ting-display-'), false);
  assert.match(cacheAssetKey(MANIFEST.model), new RegExp(MANIFEST.revision));
});

test('TinyASR commit 與 partial 累積為 interim，eou 只提交一次 final 並帶遞增序號', () => {
  const events = [], engine = new TinyAsrEngine({ onEvent: item => events.push(item), cacheApi: null, fetcher: async () => { throw new Error('unused'); } });
  engine.sessionId = 8;
  engine.consume([{ type: 'commit', words: [{ text: '你', join: true }] }]);
  engine.consume([{ type: 'partial', open: [{ text: '好', join: true }], tail: [] }]);
  engine.consume([{ type: 'eou' }]);
  assert.deepEqual(events.map(item => [item.sequence, item.finals, item.interim, item.appendOnly]), [
    [1, [], '你', true], [2, [], '你好', true], [3, ['你好'], '', true]
  ]);
});

test('model installation validates bytes before cache commit and reuses verified assets', async () => {
  const stores = new Map(), fetches = [];
  const cacheApi = {
    async open(key) {
      if (!stores.has(key)) stores.set(key, new Map());
      const store = stores.get(key);
      return { async match(url) { return store.get(url) || null; }, async put(url, response) { store.set(url, response); }, async delete(url) { return store.delete(url); } };
    },
    async delete(key) { return stores.delete(key); }
  };
  const fetcher = async url => {
    fetches.push(url);
    const asset = [MANIFEST.model, MANIFEST.vad].find(item => item.url === url);
    assert.ok(asset, `unexpected model request ${url}`);
    return new Response(exactBuffer(await readFile(url.slice(2))), { status: 200, headers: { 'content-length': String(asset.bytes) } });
  };
  const engine = new TinyAsrEngine({ cacheApi, fetcher, workerFactory: () => { throw new Error('worker should not start for download-only install'); } });
  const updates = [];
  await engine.install({ onProgress: update => updates.push(update) });
  assert.equal(await engine.isInstalled(), true);
  assert.equal(fetches.length, 2);
  assert.ok(updates.length > 0);
  const damaged = await readFile(MANIFEST.model.url.slice(2)); damaged[0] ^= 1;
  await assert.rejects(verify(exactBuffer(damaged), MANIFEST.model), /SHA-256 mismatch/);
  await engine.install();
  assert.equal(fetches.length, 2, 'verified cache entries should not be downloaded again');
  await engine.remove();
  assert.equal(await engine.isInstalled(), false);
});

