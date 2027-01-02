/* 僅在 ?test=1 啟用的辨識注入器；正式網址不會建立假辨識器。 */
(() => {
  if (!new URLSearchParams(globalThis.location?.search || '').has('test')) return;
  const instances = [];
  class InjectedRecognition {
    constructor() { instances.push(this); this.results = []; }
    start() { this.started = true; this.onstart?.(); }
    abort() { this.aborted = true; this.onend?.(); }
    emit(finals = [], interim = '') {
      for (const text of finals) { const row = [{ transcript: text }]; row.isFinal = true; this.results.push(row); }
      const pending = this.results.findIndex(result => !result.isFinal);
      if (interim) {
        const row = [{ transcript: interim }]; row.isFinal = false;
        if (pending >= 0) this.results[pending] = row; else this.results.push(row);
      } else if (pending >= 0) this.results.splice(pending, 1);
      this.onresult?.({ results: this.results });
    }
    end() { this.onend?.(); }
    fail(code = 'network') { this.onerror?.({ error: code }); }
  }
  globalThis.__TING_TEST_RECOGNITION__ = InjectedRecognition;
  globalThis.__TING_TEST__ = Object.freeze({ instances, latest: () => instances.at(-1) || null });
})();
