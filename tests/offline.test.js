import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { get } from 'node:http';
import vm from 'node:vm';

const files = ['./', './index.html', './style.css', './version.js', './app.js', './core.js', './conversation.js', './modes.js', './log.js', './display-tools.js', './speech.js', './tinyasr-engine.js', './tinyasr-worker.js', './assets/tinyasr/tinyasr.wasm', './assets/tinyasr/TINYASR-LICENSE.txt', './assets/tinyasr/SILERO-VAD-LICENSE.txt', './assets/tinyasr/CC-BY-3.0.html', './ASSET-LICENSES.md', './test-mode.js',
  './manifest.webmanifest', './install-qr.svg', './icon-192.svg', './icon-512.svg', './icon-maskable-192.svg', './icon-maskable-512.svg'];
const modelFiles = ['./assets/tinyasr/zh.tzf.gz', './assets/tinyasr/silero_vad.onnx.gz'];

// 本機測試伺服器使用隨機埠，直接透過 HTTP 讀取以避免 fetch 的埠限制。
function readLocalResource(url) {
  return new Promise((resolve, reject) => {
    get(url, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const body = Buffer.concat(chunks);
        resolve({ status: response.statusCode, arrayBuffer: async () => body, json: async () => JSON.parse(body.toString()) });
      });
    }).on('error', reject);
  });
}

test('子路徑靜態伺服器提供所有 PWA 資源', async () => {
  const server = spawn('python', ['tools/serve.py', '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const [chunk] = await once(server.stdout, 'data');
    const base = chunk.toString().trim();
    assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/ting-display\/$/);
    for (const file of [...files, ...modelFiles, './sw.js']) {
      const response = await readLocalResource(new URL(file, base));
      assert.equal(response.status, 200, file);
      assert.ok((await response.arrayBuffer()).byteLength > 0, file);
    }
    const manifest = await (await readLocalResource(new URL('./manifest.webmanifest', base))).json();
    assert.equal(new URL(manifest.start_url, base).href, base);
    assert.equal(new URL(manifest.scope, base).href, base);
    for (const icon of manifest.icons) assert.equal((await readLocalResource(new URL(icon.src, base))).status, 200);
    assert.equal((await readLocalResource(new URL('/index.html', base))).status, 404);
  } finally { server.kill(); }
});

test('服務工作者安裝、更新與離線讀取流程模擬', async () => {
  const scope = 'http://localhost:8000/ting-display/';
  const handlers = {}, stores = new Map(), requests = [];
  let claimed = false, skipped = false, online = true;
  const normalize = request => new URL(typeof request === 'string' ? request : request.url, scope).href;
  class RequestMock { constructor(url) { this.url = String(url); this.method = 'GET'; } }
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async addAll(list) { for (const request of list) { requests.push(normalize(request)); store.set(normalize(request), 'cached:' + normalize(request)); } },
        async match(request) { return store.get(normalize(request)); }
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); }
  };
  const self = {
    registration: { scope }, addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: async () => { skipped = true; }, clients: { claim: async () => { claimed = true; } }
  };
  const fetchMock = async () => { if (!online) throw Error('offline'); return 'network'; };
  const versionSource = await readFile('version.js', 'utf8');
  const context = vm.createContext({ self, caches, URL, Request: RequestMock, fetch: fetchMock });
  context.importScripts = path => {
    assert.equal(path, './version.js');
    vm.runInContext(versionSource, context);
  };
  vm.runInContext(await readFile('sw.js', 'utf8'), context);
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  assert.equal(context.APP_VERSION, pkg.version);
  async function lifecycle(name) {
    let promise;
    handlers[name]({ waitUntil(p) { promise = p; } });
    await promise;
  }
  await caches.open('ting-display-v0-' + scope);
  await caches.open('other-app');
  await caches.open('ting-model-' + scope);
  await lifecycle('install');
  assert.equal(skipped, false);
  let activation;
  handlers.message({ data: { type: 'ACTIVATE_UPDATE' }, waitUntil(p) { activation = p; } });
  await activation;
  assert.ok(skipped);
  assert.ok(stores.has('ting-display-' + pkg.version + '-' + scope));
  assert.deepEqual(requests.sort(), files.map(f => new URL(f, scope).href).sort());
  await lifecycle('activate');
  assert.ok(claimed);
  assert.ok(!stores.has('ting-display-v0-' + scope));
  assert.ok(stores.has('ting-model-' + scope), 'app update must keep the separately prefixed offline model cache');
  assert.ok(stores.has('other-app'));
  online = false;
  for (const file of files) {
    let result;
    handlers.fetch({ request: { url: new URL(file, scope).href, method: 'GET' }, respondWith(p) { result = p; } });
    assert.match(await result, /^cached:/);
  }
  let intercepted = false;
  handlers.fetch({ request: { url: 'https://example.org/', method: 'GET' }, respondWith() { intercepted = true; } });
  assert.equal(intercepted, false);
  assert.equal(requests.includes(new URL(modelFiles[0], scope).href), false, 'model bytes must stay out of the service worker FILES cache');
});
