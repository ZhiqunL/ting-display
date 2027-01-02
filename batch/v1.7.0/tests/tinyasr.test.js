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

test('TinyASR commit is final without eou; partial is interim with a 600-character cap', () => {
  const events = [], engine = new TinyAsrEngine({ onEvent: item => events.push(item), cacheApi: null, fetcher: async () => { throw new Error('unused'); } });
  engine.sessionId = 8;
  engine.consume([{ type: 'commit', words: [{ text: '你', join: true }] }]);
  engine.consume([{ type: 'partial', open: [{ text: '好', join: true }], tail: [] }]);
  engine.consume([{ type: 'commit', words: [{ text: '嗎', join: true }] }]);
  assert.deepEqual(events.map(item => [item.sequence, item.finals, item.interim, item.appendOnly]), [
    [1, ['你'], '', true], [2, [], '好', true], [3, ['嗎'], '', true]
  ]);
  engine.consume([{ type: 'partial', open: [{ text: '字'.repeat(700), join: true }], tail: [] }]);
  assert.equal(events.at(-1).interim.length, 600);
  assert.equal(events.at(-1).finals.length, 0, 'a long partial is capped without committing text that may be revised');
});

test('default fetch wrapper calls browser fetch with its global receiver', async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = function (url, options) { called = this === globalThis && url === './assets/tinyasr/tinyasr.wasm' && !options; return Promise.resolve(new Response('ok')); };
  try {
    const engine = new TinyAsrEngine({ cacheApi: null });
    assert.equal(await (await engine.fetcher('./assets/tinyasr/tinyasr.wasm')).text(), 'ok');
    assert.equal(called, true);
  } finally { globalThis.fetch = original; }
});

test('concurrent readiness and listen loads share one runtime load attempt', async () => {
  let calls = 0, rejectFetch;
  const engine = new TinyAsrEngine({ cacheApi: null, fetcher: () => { calls++; return new Promise((_, reject) => { rejectFetch = reject; }); } });
  engine.isInstalled = async () => true;
  const first = engine.load(), second = engine.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  rejectFetch(new Error('offline fixture'));
  const results = await Promise.allSettled([first, second]);
  assert.ok(results.every(result => result.status === 'rejected'));
});

test('TinyASR stop during getUserMedia cancels the start and ends the returned track', async () => {
  let resolveMedia, trackStopped = false;
  const mediaDevices = { getUserMedia: () => new Promise(resolve => { resolveMedia = resolve; }) };
  class AudioContextMock {
    constructor() { this.sampleRate = 16000; this.destination = {}; }
    async resume() {}
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor() { return { connect() {}, disconnect() {}, onaudioprocess: null }; }
    createGain() { return { gain: {}, connect() {}, disconnect() {} }; }
  }
  const worker = { postMessage(message) { queueMicrotask(() => this.onmessage({ data: { type: message.type === 'start' ? 'started' : 'stopped' } })); }, terminate() {} };
  const engine = new TinyAsrEngine({ cacheApi: null, mediaDevices, AudioContextClass: AudioContextMock, workerFactory: () => worker });
  engine.ready = true; engine.worker = worker; worker.onmessage = event => engine.onMessage(event);
  const starting = engine.start(9);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof resolveMedia, 'function');
  await engine.stop();
  resolveMedia({ getTracks: () => [{ stop() { trackStopped = true; } }] });
  await assert.rejects(starting, { name: 'AbortError' });
  assert.equal(trackStopped, true);
  assert.equal(engine.active, false);
  assert.equal(engine.stream, null);
});

test('TinyASR manual stop ends an active microphone track', async () => {
  let trackStopped = false;
  const stream = { getTracks: () => [{ stop() { trackStopped = true; } }] };
  const mediaDevices = { async getUserMedia() { return stream; } };
  class AudioContextMock {
    constructor() { this.sampleRate = 16000; this.destination = {}; }
    async resume() {}
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor() { return { connect() {}, disconnect() {}, onaudioprocess: null }; }
    createGain() { return { gain: {}, connect() {}, disconnect() {} }; }
  }
  const worker = { postMessage(message) { queueMicrotask(() => {
    if (message.type === 'start') this.onmessage({ data: { type: 'started' } });
    if (message.type === 'stop') this.onmessage({ data: { type: 'stopped' } });
  }); }, terminate() {} };
  const engine = new TinyAsrEngine({ cacheApi: null, mediaDevices, AudioContextClass: AudioContextMock });
  engine.ready = true; engine.worker = worker; worker.onmessage = event => engine.onMessage(event);
  await engine.start(10);
  assert.equal(engine.active, true);
  await engine.stop();
  assert.equal(trackStopped, true);
  assert.equal(engine.active, false);
});

test('TinyASR finish commit is delivered before stopped resolves', async () => {
  const events = [];
  const worker = { postMessage(message) {
    if (message.type === 'stop') queueMicrotask(() => {
      this.onmessage({ data: { type: 'events', ev: [{ type: 'commit', words: [{ text: '尾段', join: true }] }] } });
      this.onmessage({ data: { type: 'stopped' } });
    });
  }, terminate() {} };
  const engine = new TinyAsrEngine({ cacheApi: null, onEvent: item => events.push(item) });
  engine.worker = worker; engine.workerHasSession = true; engine.sessionId = 3; worker.onmessage = event => engine.onMessage(event);
  await engine.stop();
  assert.deepEqual(events.map(event => event.finals), [['尾段']]);
});

test('concurrent TinyASR stops share one worker stop and settle together', async () => {
  let stopMessages = 0;
  const worker = { postMessage(message) {
    if (message.type === 'stop') { stopMessages++; setImmediate(() => this.onmessage({ data: { type: 'stopped' } })); }
  }, terminate() {} };
  const engine = new TinyAsrEngine({ cacheApi: null });
  engine.worker = worker; engine.workerHasSession = true; engine.sessionId = 4; worker.onmessage = event => engine.onMessage(event);
  const first = engine.stop(), second = engine.stop();
  assert.equal(first, second, 'concurrent callers receive the shared stop promise');
  await Promise.all([first, second]);
  assert.equal(stopMessages, 1, 'only one worker stop is posted');
  assert.equal(engine.workerHasSession, false);
  assert.equal(engine.stopPromise, null);
});

test('repeated stop cancels a start pending behind stop at 150, 300, and 500 ms', async () => {
  for (const interval of [150, 300, 500]) {
    let stopMessages = 0, mediaCalls = 0, trackStops = 0;
    const stream = { getTracks: () => [{ stop() { trackStops++; } }] };
    const mediaDevices = { async getUserMedia() { mediaCalls++; return stream; } };
    class AudioContextMock {
      constructor() { this.sampleRate = 16000; this.destination = {}; }
      async resume() {}
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
      createScriptProcessor() { return { connect() {}, disconnect() {}, onaudioprocess: null }; }
      createGain() { return { gain: {}, connect() {}, disconnect() {} }; }
    }
    const worker = { postMessage(message) {
      if (message.type === 'start') queueMicrotask(() => this.onmessage({ data: { type: 'started' } }));
      if (message.type === 'stop') { stopMessages++; setTimeout(() => this.onmessage({ data: { type: 'stopped' } }), 700); }
    }, terminate() {} };
    const engine = new TinyAsrEngine({ cacheApi: null, mediaDevices, AudioContextClass: AudioContextMock });
    engine.ready = true; engine.worker = worker; worker.onmessage = event => engine.onMessage(event);
    await engine.start(20);
    const firstStop = engine.stop();
    const starting = engine.start(21);
    await new Promise(resolve => setTimeout(resolve, interval));
    const secondStop = engine.stop();
    assert.equal(firstStop, secondStop, `${interval} ms: stops share the in-flight worker wait`);
    assert.ok(trackStops >= 1, `${interval} ms: every stop closes the current microphone track`);
    await assert.rejects(starting, { name: 'AbortError' });
    await Promise.all([firstStop, secondStop]);
    assert.equal(mediaCalls, 1, `${interval} ms: cancelled start never acquires another microphone`);
    assert.equal(engine.active, false);
    assert.equal(stopMessages, 1);
  }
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
