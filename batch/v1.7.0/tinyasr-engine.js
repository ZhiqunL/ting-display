/* TinyASR offline asset manager and streaming adapter. */
(() => {
  const MANIFEST = Object.freeze({
    revision: 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84',
    runtimeMemoryEstimateMiB: 120,
    model: { name: 'zh.tzf.gz', quantization: 'INT4', bytes: 37248441, sha256: '5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea', url: './assets/tinyasr/zh.tzf.gz', source: 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/zh.tzf.gz', license: 'Apache-2.0', language: 'zh-Hant' },
    vad: { name: 'silero_vad.onnx.gz', bytes: 1936861, sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13', url: './assets/tinyasr/silero_vad.onnx.gz', source: 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/silero_vad.onnx.gz', license: 'MIT' },
    wasm: { name: 'tinyasr.wasm', bytes: 885977, sha256: 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7', url: './assets/tinyasr/tinyasr.wasm', source: 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/web/tinyasr.wasm', license: 'Apache-2.0' }
  });
  const CACHE_PREFIX = 'ting-model-';
  const LIMIT_BYTES = 256 * 1024 * 1024;
  const INSTALLED_KEY = 'ting-model-install-v1';

  const hex = bytes => [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('');
  async function verify(buffer, asset) {
    if (buffer.byteLength !== asset.bytes) throw new Error(`${asset.name}: size mismatch`);
    const digest = hex(await crypto.subtle.digest('SHA-256', buffer));
    if (digest !== asset.sha256) throw new Error(`${asset.name}: SHA-256 mismatch`);
    return buffer;
  }
  async function inflate(buffer) {
    if (typeof DecompressionStream !== 'function') throw new Error('此瀏覽器不支援 gzip 解壓縮。');
    return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  function cacheName(scope = globalThis.location?.pathname || '/') { return `${CACHE_PREFIX}${scope}`; }
  function cacheAssetKey(asset) { return `${asset.url}?tinyasr_revision=${MANIFEST.revision}`; }

  class TinyAsrEngine {
    constructor({ onState = () => {}, onEvent = () => {}, fetcher = (...args) => globalThis.fetch(...args), cacheApi = globalThis.caches || null, workerFactory = url => new Worker(url), mediaDevices = globalThis.navigator?.mediaDevices, AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext } = {}) {
      this.onState = onState; this.onEvent = onEvent; this.fetcher = fetcher; this.cacheApi = cacheApi; this.workerFactory = workerFactory; this.mediaDevices = mediaDevices; this.AudioContextClass = AudioContextClass;
      this.capabilities = Object.freeze({ id: 'tinyasr', revisableInterim: true, finalRevisions: false, audioFormat: '16kHz mono Float32', language: 'zh-Hant' });
      this.worker = null; this.pending = new Map(); this.ready = false; this.installed = false; this.loading = null; this.loadPromise = null; this.stopPromise = null; this.cancelDownload = null;
      this.stream = null; this.audioContext = null; this.processor = null; this.source = null; this.silence = null;
      this.active = false; this.startToken = 0; this.workerHasSession = false; this.seq = 0; this.sessionId = null; this.committed = ''; this.open = ''; this.tail = ''; this.charCount = 0; this.lastOutputAt = 0;
    }
    get manifest() { return MANIFEST; }
    get cacheKey() { return cacheName(); }
    async cachedAsset(asset) {
      if (!this.cacheApi) return null;
      const cache = await this.cacheApi.open(this.cacheKey);
      const response = await cache.match(cacheAssetKey(asset));
      if (!response) return null;
      const body = await (response.clone?.() || response).arrayBuffer();
      try { await verify(body, asset); return body; } catch { await cache.delete(cacheAssetKey(asset)); return null; }
    }
    async install({ signal, onProgress = () => {} } = {}) {
      if (this.loading) return this.loading;
      const ctl = new AbortController(); this.cancelDownload = () => ctl.abort();
      if (signal) signal.addEventListener('abort', () => ctl.abort(), { once: true });
      this.loading = (async () => {
        if (!this.cacheApi) throw new Error('此瀏覽器無法保存離線模型。');
        const assets = [MANIFEST.model, MANIFEST.vad];
        const requiredBytes = assets.reduce((n, asset) => n + asset.bytes, 0);
        if (requiredBytes > LIMIT_BYTES) throw new Error('模型安裝量超過本 App 容量上限。');
        const cache = await this.cacheApi.open(this.cacheKey);
        let estimate = null;
        try { estimate = await globalThis.navigator?.storage?.estimate?.(); } catch {}
        const already = await this.isInstalled();
        const free = estimate && Number.isFinite(estimate.quota) ? estimate.quota - (estimate.usage || 0) + (already ? requiredBytes : 0) : Infinity;
        if (free < assets.reduce((n, asset) => n + asset.bytes, 0)) throw new Error('裝置剩餘空間不足，未安裝模型。');
        let done = 0;
        for (const asset of assets) {
          let buffer = await this.cachedAsset(asset);
          if (!buffer) {
            const response = await this.fetcher(asset.url, { signal: ctl.signal, cache: 'no-store' });
            if (!response.ok) throw new Error(`${asset.name}: HTTP ${response.status}`);
            const expected = response.headers?.get?.('content-length') || asset.bytes;
            if (response.body?.getReader) {
              const reader = response.body.getReader(), parts = []; let received = 0;
              for (;;) {
                const item = await reader.read(); if (item.done) break;
                parts.push(item.value); received += item.value.byteLength; onProgress({ name: asset.name, loaded: received, total: Number(expected), overall: done + received, overallTotal: assets.reduce((n, a) => n + a.bytes, 0) });
              }
              buffer = new Uint8Array(received); let offset = 0; for (const part of parts) { buffer.set(part, offset); offset += part.byteLength; }
              buffer = buffer.buffer;
            } else buffer = await response.arrayBuffer();
            await verify(buffer, asset);
            await cache.put(cacheAssetKey(asset), new Response(buffer.slice(0), { headers: { 'content-type': 'application/octet-stream', 'x-asset-revision': MANIFEST.revision } }));
          }
          done += buffer.byteLength;
        }
        this.installed = true;
        try { localStorage.setItem(INSTALLED_KEY, MANIFEST.revision); } catch {}
        this.onState({ state: 'installed' }); return true;
      })().finally(() => { this.loading = null; this.cancelDownload = null; });
      return this.loading;
    }
    cancel() { this.cancelDownload?.(); }
    async prepareAudioContext() {
      if (!this.AudioContextClass) throw new Error('此瀏覽器不支援離線音訊。');
      this.audioContext ||= new this.AudioContextClass({ sampleRate: 16000 });
      await this.audioContext.resume();
      return this.audioContext;
    }
    async remove() {
      await this.close(); await this.cacheApi.delete(this.cacheKey); this.installed = false;
      try { localStorage.removeItem(INSTALLED_KEY); } catch {}
      this.onState({ state: 'missing' });
    }
    async isInstalled() { return !!(await this.cachedAsset(MANIFEST.model) && await this.cachedAsset(MANIFEST.vad)); }
    wasInstalled() { try { return localStorage.getItem(INSTALLED_KEY) === MANIFEST.revision; } catch { return false; } }
    waitFor(type) {
      return new Promise((resolve, reject) => this.pending.set(type, { resolve, reject }));
    }
    onMessage(event) {
      const message = event.data || {};
      if (message.type === 'error') {
        const error = new Error(message.text || 'TinyASR worker error');
        for (const [key, pending] of this.pending) { pending.reject(error); this.pending.delete(key); }
        if (this.active || !this.pending.size) { this.active = false; this.cleanupAudio(); this.onState({ state: 'error', message: '離線辨識執行失敗，已暫停收音。' }); }
        return;
      }
      const pending = this.pending.get(message.type); if (pending) { this.pending.delete(message.type); pending.resolve(message); }
      if (message.type === 'events') this.consume(message.ev || []);
    }
    async load() {
      if (this.ready) return true;
      if (this.loadPromise) return this.loadPromise;
      this.loadPromise = this.loadOnce().finally(() => { this.loadPromise = null; });
      return this.loadPromise;
    }
    async loadOnce() {
      if (this.ready) return true;
      if (!await this.isInstalled()) throw new Error('離線模型尚未安裝。');
      const wasm = await verify(await (await this.fetcher(MANIFEST.wasm.url)).arrayBuffer(), MANIFEST.wasm);
      const modelGzip = await this.cachedAsset(MANIFEST.model), vadGzip = await this.cachedAsset(MANIFEST.vad);
      this.onState({ state: 'loading' });
      const [model, vad] = await Promise.all([inflate(modelGzip), inflate(vadGzip)]);
      this.worker = this.workerFactory('./tinyasr-worker.js'); this.worker.onmessage = event => this.onMessage(event); this.worker.onerror = () => this.onMessage({ data: { type: 'error', text: 'TinyASR worker 啟動失敗。' } });
      const ready = this.waitFor('ready'); this.worker.postMessage({ type: 'init', wasm, vad, para: null, mt: null, threads: 1, helper: '' }, [wasm, vad]); await ready;
      const loaded = this.waitFor('loaded'); this.worker.postMessage({ type: 'model', file: MANIFEST.model.name.replace(/\.gz$/, ''), buf: model }, [model]); await loaded;
      this.ready = true; this.installed = true; this.onState({ state: 'ready' }); return true;
    }
    async start(sessionId) {
      if (this.active) await this.stop();
      else if (this.stopPromise) {
        const stopToken = this.startToken;
        await this.stopPromise;
        if (stopToken !== this.startToken) throw new DOMException('離線聆聽已取消。', 'AbortError');
      }
      const token = ++this.startToken;
      const ensureCurrent = () => { if (token !== this.startToken) throw new DOMException('離線聆聽已取消。', 'AbortError'); };
      await this.load();
      ensureCurrent();
      if (!this.AudioContextClass || !this.mediaDevices?.getUserMedia) throw new Error('此裝置無法使用離線收音。');
      this.sessionId = sessionId; this.seq = 0; this.committed = ''; this.open = ''; this.tail = ''; this.charCount = 0;
      this.workerHasSession = true;
      const started = this.waitFor('started'); this.worker.postMessage({ type: 'start', file: MANIFEST.model.name.replace(/\.gz$/, ''), lang: MANIFEST.model.language }); await started;
      let stream = null, source = null, processor = null, silence = null;
      try {
        ensureCurrent();
        stream = await this.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (token !== this.startToken) { stream.getTracks?.().forEach(track => track.stop()); ensureCurrent(); }
        await this.prepareAudioContext();
        ensureCurrent();
        source = this.audioContext.createMediaStreamSource(stream); processor = this.audioContext.createScriptProcessor(4096, 1, 1); silence = this.audioContext.createGain(); silence.gain.value = 0;
        processor.onaudioprocess = event => {
          if (!this.active) return;
          const input = event.inputBuffer.getChannelData(0), output = this.resample(input, this.audioContext.sampleRate, 16000);
          if (output.length) this.worker.postMessage({ type: 'audio', x: output }, [output.buffer]);
        };
        source.connect(processor); processor.connect(silence); silence.connect(this.audioContext.destination);
        ensureCurrent();
        this.stream = stream; this.source = source; this.processor = processor; this.silence = silence;
        this.active = true; this.onState({ state: 'listening' }); return true;
      } catch (error) {
        if (token === this.startToken && this.workerHasSession) { this.worker.postMessage({ type: 'stop' }); this.workerHasSession = false; }
        if (processor) { processor.onaudioprocess = null; try { processor.disconnect(); } catch {} }
        try { source?.disconnect(); silence?.disconnect(); } catch {}
        stream?.getTracks?.().forEach(track => track.stop()); throw error;
      }
    }
    resample(input, sourceRate, targetRate) {
      if (sourceRate === targetRate) return new Float32Array(input);
      const ratio = sourceRate / targetRate, length = Math.floor(input.length / ratio), out = new Float32Array(length);
      for (let i = 0; i < length; i++) { const pos = i * ratio, left = Math.floor(pos), t = pos - left; out[i] = input[left] * (1 - t) + (input[Math.min(left + 1, input.length - 1)] || 0) * t; }
      return out;
    }
    consume(events) {
      const wordsText = (words, previous = '') => (words || []).map((word, index) => {
        if (typeof word === 'string') return word;
        const text = word?.text || '';
        return (index > 0 || previous ? (word?.join ? '' : ' ') : '') + text;
      }).join('');
      for (const item of events) {
        if (item.type === 'commit') {
          const text = wordsText(item.words).trim(); this.open = ''; this.tail = ''; this.charCount = 0;
          const chars = Array.from(text);
          for (let offset = 0; offset < chars.length; offset += 600) {
            const final = chars.slice(offset, offset + 600).join('');
            if (final) this.onEvent({ sessionId: this.sessionId, sequence: ++this.seq, finals: [final], interim: '', appendOnly: true });
          }
          if (text) this.lastOutputAt = Date.now();
          continue;
        }
        else if (item.type === 'partial') { this.open = wordsText(item.open); this.tail = wordsText(item.tail, this.open); }
        else if (item.type === 'eou') {
          this.open = ''; this.tail = ''; this.charCount = 0; continue;
        }
        const draft = (this.open + this.tail).trim(); this.charCount = Array.from(draft).length;
        if (draft) this.onEvent({ sessionId: this.sessionId, sequence: ++this.seq, finals: [], interim: Array.from(draft).slice(0, 600).join(''), appendOnly: true });
        if (draft) this.lastOutputAt = Date.now();
      }
    }
    cleanupAudio() {
      if (this.processor) { this.processor.onaudioprocess = null; try { this.processor.disconnect(); } catch {} }
      try { this.source?.disconnect(); this.silence?.disconnect(); } catch {}
      this.stream?.getTracks?.().forEach(track => track.stop()); this.stream = this.source = this.processor = this.silence = null;
    }
    stop() {
      ++this.startToken; this.active = false; this.cleanupAudio();
      if (this.stopPromise) return this.stopPromise;
      this.stopPromise = (async () => {
        if (this.worker && this.workerHasSession) { const stopped = this.waitFor('stopped'); this.worker.postMessage({ type: 'stop' }); await stopped.catch(() => {}); this.workerHasSession = false; }
        this.onState({ state: 'stopped' });
      })().finally(() => { this.stopPromise = null; });
      return this.stopPromise;
    }
    async close() { await this.stop(); this.worker?.terminate(); this.worker = null; this.ready = false; }
  }

  globalThis.TinyAsrTools = Object.freeze({ MANIFEST, CACHE_PREFIX, LIMIT_BYTES, cacheName, cacheAssetKey, verify, inflate, TinyAsrEngine });
})();
