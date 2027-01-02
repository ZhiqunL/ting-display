/* 語音展示模塊。進入畫面的文字保持固定，僅修正畫面外的暫定尾端。 */
(() => {
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-TW', { granularity: 'grapheme' }) : null;
  const characters = text => segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text);
  class SpeechStream {
    constructor() { this.reset(); }
    reset(width = 0, measure = () => 1) {
      this.chars = []; this.finalCount = 0; this.locked = 0; this.widths = [0];
      this.gaps = new Map(); this.spacers = new Map(); this.quiet = 0;
      this.paused = false; this.latest = 0;
      // 右側保留一屏寬，讓辨識修正在文字進場前完成。
      this.origin = width; this.offset = width * 2; this.setMeasure(measure);
    }
    setMeasure(measure) { this.measure = measure; this.widthCache = new Map(); }
    measureChars() {
      this.widths = [0];
      for (const [index, char] of this.chars.entries()) {
        this.widths[index] += this.spacers.get(index) ?? 0;
        if (!this.widthCache.has(char)) this.widthCache.set(char, Math.max(0, this.measure(char)));
        this.widths.push(this.widths.at(-1) + (this.gaps.get(index) ?? this.widthCache.get(char)));
      }
    }
    resize(width, measure, ratio = 1) {
      this.offset = width + (this.offset - this.origin) * ratio;
      for (const [index, gap] of this.gaps) this.gaps.set(index, gap * ratio);
      for (const [index, gap] of this.spacers) this.spacers.set(index, gap * ratio);
      this.origin = width; this.setMeasure(measure); this.measureChars(); this.lockEntered();
      if (this.paused) this.pause();
    }
    update(finals, interim) {
      const previous = [...this.chars], previousTail = this.offset + this.widths.at(-1);
      // 已進場字元沿用原文，辨識修正僅套用至尚未進場的尾端。
      const fixed = this.chars.slice(0, this.locked);
      let confirmed = this.chars.slice(0, this.finalCount);
      for (const text of finals) {
        const part = characters(text.trim());
        if (part.length) confirmed = confirmed.concat(confirmed.length ? ['\u3000'] : [], part);
      }
      if (finals.length) {
        confirmed = fixed.concat(confirmed.slice(fixed.length));
        this.finalCount = confirmed.length;
      }
      const draft = characters(interim.trim());
      const target = confirmed.concat(confirmed.length && draft.length ? ['\u3000'] : [], draft);
      this.chars = fixed.concat(target.slice(fixed.length));
      // 新語句從右側預留一屏距離進場，保留先前文字供回看。
      for (const index of this.gaps.keys()) if (index >= this.chars.length) this.gaps.delete(index);
      for (const index of this.spacers.keys()) if (index >= this.chars.length) this.spacers.delete(index);
      this.measureChars();
      const gapIndex = this.chars.lastIndexOf('\u3000');
      if (gapIndex >= this.locked && gapIndex >= 0 && !this.gaps.has(gapIndex)) {
        const left = this.offset + this.widths[gapIndex];
        this.gaps.set(gapIndex, Math.max(this.measure('\u3000'), this.origin * 2 - left));
        this.measureChars();
      }
      if (this.quiet >= 1.5 && previous.length && this.chars.length > previous.length &&
          previous.every((char, index) => this.chars[index] === char) &&
          this.chars[previous.length] !== '\u3000') {
        this.spacers.set(previous.length, Math.max(0, this.origin * 2 - previousTail));
        this.measureChars();
      }
      if (this.chars.join('') !== previous.join('')) this.quiet = 0;
      this.lockEntered();
    }
    lockEntered() {
      while (this.locked < this.chars.length && this.widths[this.locked] + this.offset < this.origin) this.locked++;
    }
    freezeInterim() {
      this.finalCount = this.chars.length;
      this.locked = this.chars.length;
    }
    tick(seconds, font, speed) {
      if (this.paused) return;
      const dt = Math.max(0, Math.min(.1, seconds));
      this.quiet += dt;
      const width = this.widths.at(-1);
      if (!width) return;
      this.offset = Math.max(-width, this.offset - dt * font * speed);
      this.lockEntered();
    }
    pause() {
      this.paused = true;
      // 回看時縮去進場用的空白，讓先前語句連續可讀。
      this.gaps.clear(); this.spacers.clear(); this.measureChars();
      const width = this.widths.at(-1);
      this.latest = width <= this.origin ? (this.origin - width) / 2 : this.origin - width;
      this.offset = this.latest;
    }
    pan(delta) {
      if (!this.paused) return;
      if (this.widths.at(-1) <= this.origin) return;
      this.offset = Math.max(this.latest, Math.min(0, this.offset + delta));
    }
    goLatest() { if (this.paused) this.offset = this.latest; }
    get atLatest() { return Math.abs(this.offset - this.latest) < 1; }
    get confirmed() { return this.chars.slice(0, this.finalCount).join(''); }
    get interimText() { return this.chars.slice(this.finalCount).join(''); }
    get text() { return this.chars.join(''); }
  }

  // 連續辨識結束時依使用者意圖重啟，錯誤與停止會取消重啟。
  function createSpeechController({ Recognition, onResult, onStatus, onError, onSessionStart = () => {}, onSessionEnd = () => {},
    schedule = setTimeout, cancel = clearTimeout, now = () => Date.now() }) {
    let recognizer = null, wanted = false, restart = 0, generation = 0, lastEndAt = null, lastEndReason = null, retryCount = 0;
    function stop(reason = 'manual', keepWanted = false) {
      const oldId = generation, old = recognizer;
      wanted = keepWanted; ++generation; cancel(restart); restart = 0;
      recognizer = null;
      if (old) {
        lastEndAt = now(); lastEndReason = reason;
        onSessionEnd({ sessionId: oldId, reason });
        try { old.abort(); } catch {}
      }
      onStatus(false);
    }
    function begin() {
      const id = ++generation;
      try {
        const r = new Recognition(); recognizer = r;
        r.lang = 'zh-TW'; r.continuous = true; r.interimResults = true;
        if ('processLocally' in r) r.processLocally = false;
        const finals = new Set();
        r.onstart = () => {
          if (id !== generation) return;
          const gapMs = lastEndAt === null ? 0 : Math.max(0, now() - lastEndAt);
          onSessionStart(id, { gapMs, previousEndReason: lastEndReason }); onStatus(true);
        };
        r.onresult = event => {
          if (id !== generation) return;
          retryCount = 0;
          const confirmed = []; let interim = '';
          for (let i = 0; i < event.results.length; i++) {
            const result = event.results[i], text = result[0]?.transcript ?? '';
            if (result.isFinal) {
              if (!finals.has(i)) { finals.add(i); confirmed.push(text); }
            } else interim += text;
          }
          onResult(confirmed, interim, id);
        };
        r.onerror = event => {
          if (id !== generation) return;
          if (event.error === 'no-speech') return;
          const code = event.error || 'unknown';
          if (code === 'network') {
            stop('offline', false); onError('網路中斷，等待連線後再開始辨識。', 'network'); return;
          }
          const fatal = ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(code);
          stop('error', !fatal); onError('語音辨識失敗，請改用打字展示。', code);
          if (!fatal) {
            retryCount++;
            if (retryCount <= 3 && wanted) restart = schedule(() => { if (wanted) begin(); }, 1000 * (2 ** (retryCount - 1)));
            else { wanted = false; onError('語音辨識重試失敗，請檢查收音權限或改用打字展示。', 'retry-exhausted'); }
          }
        };
        r.onend = () => {
          if (id !== generation) return;
          recognizer = null; ++generation;
          const endedGeneration = generation;
          lastEndAt = now(); lastEndReason = 'restart';
          onSessionEnd({ sessionId: id, reason: 'restart' }); onStatus(false);
          if (wanted) restart = schedule(() => { if (wanted && endedGeneration === generation) begin(); }, 250);
        };
        r.start();
      } catch {
        stop('error', true); onError('無法啟動語音辨識，請改用打字展示。', 'start-failed');
        retryCount++;
        if (retryCount <= 3 && wanted) restart = schedule(() => { if (wanted) begin(); }, 1000 * (2 ** (retryCount - 1)));
        else { wanted = false; onError('語音辨識重試失敗，請檢查收音權限或改用打字展示。', 'retry-exhausted'); }
      }
    }
    return {
      start() { if (!Recognition || wanted) return; wanted = true; retryCount = 0; begin(); },
      stop, get wanted() { return wanted; }, get supported() { return !!Recognition; },
      restart(reason = 'watchdog') {
        if (!wanted) return false;
        const old = recognizer, oldId = generation;
        ++generation; cancel(restart); restart = 0; recognizer = null;
        lastEndAt = now(); lastEndReason = reason;
        if (old) { onSessionEnd({ sessionId: oldId, reason }); try { old.abort(); } catch {} }
        onStatus(false);
        restart = schedule(() => { if (wanted) begin(); }, 0);
        return true;
      }
    };
  }
  globalThis.SpeechTools = Object.freeze({ SpeechStream, createSpeechController });
})();
