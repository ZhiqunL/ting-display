/* 語音展示模塊。辨識結果只留在記憶體，暫定與確定文字分開呈現。 */
(() => {
  class SpeechStream {
    constructor() { this.reset(); }
    reset() {
      this.queue = []; this.interim = ''; this.offset = 0; this.gap = 0;
      this.speed = 0; this.changedAt = 0; this.boundaries = [];
    }
    setInterim(text, now) {
      if (text !== this.interim) { this.interim = text; this.changedAt = now; }
    }
    markPause(now) {
      if (this.interim && now - this.changedAt >= 800 && !this.boundaries.includes(this.interim)) this.boundaries.push(this.interim);
    }
    addFinal(text, now) {
      let rest = text.trim(), consumed = '';
      for (const boundary of this.boundaries) {
        if (!boundary.startsWith(consumed)) continue;
        const part = boundary.slice(consumed.length).trim();
        if (!part || !rest.startsWith(part)) continue;
        this.queue.push({ text: part, pause: 600 }); rest = rest.slice(part.length).trim(); consumed = boundary;
      }
      if (rest) this.queue.push({ text: rest, pause: now - this.changedAt >= 800 ? 600 : 450 });
      this.boundaries = [];
    }
    tick(seconds, font, measure, min, max) {
      const dt = Math.max(0, Math.min(.1, seconds));
      const backlog = this.queue.reduce((n, item) => n + Array.from(item.text).length, 0);
      const target = min + (max - min) * Math.min(1, backlog / 16);
      this.speed = this.speed ? this.speed + (target - this.speed) * (1 - Math.exp(-dt / .25)) : min;
      if (this.gap > 0) { this.gap = Math.max(0, this.gap - dt); return; }
      if (!this.queue.length) { this.offset = 0; return; }
      this.offset -= dt * font * this.speed;
      if (-this.offset >= measure(this.queue[0].text)) {
        this.gap = this.queue.shift().pause / 1000; this.offset = 0;
      }
    }
    get current() { return this.gap > 0 ? '' : this.queue[0]?.text ?? ''; }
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
