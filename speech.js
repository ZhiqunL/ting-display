/* 語音展示模塊。進入畫面的文字保持固定，僅修正畫面外的暫定尾端。 */
(() => {
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-TW', { granularity: 'grapheme' }) : null;
  const characters = text => segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text);
  class SpeechStream {
    constructor() { this.reset(); }
    reset(width = 0, measure = () => 1) {
      this.chars = []; this.finalCount = 0; this.locked = 0; this.widths = [0];
      // 右側保留一屏寬，讓辨識修正在文字進場前完成。
      this.origin = width; this.offset = width * 2; this.speed = 0; this.setMeasure(measure);
    }
    setMeasure(measure) { this.measure = measure; this.widthCache = new Map(); }
    measureChars() {
      this.widths = [0];
      for (const char of this.chars) {
        if (!this.widthCache.has(char)) this.widthCache.set(char, Math.max(0, this.measure(char)));
        this.widths.push(this.widths.at(-1) + this.widthCache.get(char));
      }
    }
    resize(width, measure, ratio = 1) {
      this.offset = width + (this.offset - this.origin) * ratio;
      this.origin = width; this.setMeasure(measure); this.measureChars(); this.lockEntered();
    }
    update(finals, interim) {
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
      this.measureChars(); this.lockEntered();
    }
    lockEntered() {
      while (this.locked < this.chars.length && this.widths[this.locked] + this.offset < this.origin) this.locked++;
    }
    tick(seconds, font, min, max) {
      const dt = Math.max(0, Math.min(.1, seconds));
      const width = this.widths.at(-1);
      if (!width) return;
      const travelled = Math.max(0, this.origin * 2 - this.offset);
      const backlog = Math.max(0, width - travelled) / Math.max(1, font);
      const target = min + (max - min) * Math.min(1, backlog / 4);
      this.speed = this.speed ? this.speed + (target - this.speed) * (1 - Math.exp(-dt / .25)) : min;
      this.speed = Math.max(min, Math.min(max, this.speed));
      this.offset = Math.max(-width, Math.min(this.origin * 2, this.offset - dt * font * this.speed));
      this.lockEntered();
    }
    get confirmed() { return this.chars.slice(0, this.finalCount).join(''); }
    get interimText() { return this.chars.slice(this.finalCount).join(''); }
    get text() { return this.chars.join(''); }
  }

  // 連續辨識結束時依使用者意圖重啟，錯誤與停止會取消重啟。
  function createSpeechController({ Recognition, onResult, onStatus, onError, schedule = setTimeout, cancel = clearTimeout }) {
    let recognizer = null, wanted = false, restart = 0, generation = 0;
    function stop() {
      wanted = false; ++generation; cancel(restart);
      const old = recognizer; recognizer = null;
      if (old) { try { old.abort(); } catch {} }
      onStatus(false);
    }
    function begin() {
      const id = ++generation;
      try {
        const r = new Recognition(); recognizer = r;
        r.lang = 'zh-TW'; r.continuous = true; r.interimResults = true;
        if ('processLocally' in r) r.processLocally = false;
        const finals = new Set();
        r.onstart = () => { if (id === generation) onStatus(true); };
        r.onresult = event => {
          if (id !== generation) return;
          const confirmed = []; let interim = '';
          for (let i = 0; i < event.results.length; i++) {
            const result = event.results[i], text = result[0]?.transcript ?? '';
            if (result.isFinal) {
              if (!finals.has(i)) { finals.add(i); confirmed.push(text); }
            } else interim += text;
          }
          onResult(confirmed, interim);
        };
        r.onerror = event => {
          if (id !== generation) return;
          if (event.error === 'no-speech') return;
          stop(); onError('語音辨識失敗，請改用打字展示。');
        };
        r.onend = () => {
          if (id !== generation) return;
          recognizer = null; onStatus(false);
          if (wanted) restart = schedule(() => { if (wanted && id === generation) begin(); }, 250);
        };
        r.start();
      } catch {
        stop(); onError('無法啟動語音辨識，請改用打字展示。');
      }
    }
    return {
      start() { if (!Recognition || wanted) return; wanted = true; begin(); },
      stop, get wanted() { return wanted; }, get supported() { return !!Recognition; }
    };
  }
  globalThis.SpeechTools = Object.freeze({ SpeechStream, createSpeechController });
})();
