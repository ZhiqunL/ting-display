/* 語音展示模塊。暫定與確定文字共用連續捲動位置，結果只留在記憶體。 */
(() => {
  class SpeechStream {
    constructor() { this.reset(); }
    reset() {
      this.confirmed = ''; this.interim = ''; this.offset = 0; this.speed = 0;
    }
    update(finals, interim) {
      for (const text of finals) {
        const part = text.trim();
        if (part) this.confirmed += (this.confirmed ? '\u3000' : '') + part;
      }
      this.interim = interim.trim();
    }
    tick(seconds, font, width, min, max) {
      const dt = Math.max(0, Math.min(.1, seconds));
      const backlog = Math.max(0, width + this.offset) / Math.max(1, font);
      const target = min + (max - min) * Math.min(1, backlog / 4);
      this.speed = this.speed ? this.speed + (target - this.speed) * (1 - Math.exp(-dt / .25)) : min;
      // 文字尚未到達時停在尾端，新文字出現後延續原位置。
      this.offset = Math.max(-width, Math.min(0, this.offset - dt * font * this.speed));
    }
    get interimText() { return (this.confirmed && this.interim ? '\u3000' : '') + this.interim; }
    get text() { return this.confirmed + this.interimText; }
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
