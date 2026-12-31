(() => {
/*
 * 訊息資料模塊
 * 職責：建立展示訊息。輸入：文字與來源。輸出：訊息物件或 null。
 * 注意：保留換行與空白，拒絕只有空白的文字。
 */
const MAX_TEXT = 50000;
function createMessage(text, source = 'typed', now = Date.now()) {
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return null;
  return { text, source, createdAt: now };
}

/*
 * 常用句資料模塊
 * 職責：管理本機句子與備份格式。輸入：句子、索引或 JSON。
 * 輸出：新的資料陣列或驗證錯誤。注意：操作不直接修改原陣列。
 */
const FONT_LEVELS = Object.freeze([4, 5, 6, 8, 10]);
const SPEED_LEVELS = Object.freeze([1, 2, 3, 4, 5]);
const DEFAULT_SETTINGS = Object.freeze({ mode: 'roll', size: 6, speed: 2, theme: 'light', idleMinutes: 15, railSide: 'right', visibleLines: 3, testFastMode: false, orientation: 'landscape', engine: 'tinyasr' });
const SETTINGS_REVISION = 8;
const STORAGE_KEY = 'ting-display-v1';
function defaultData() {
  return { version: 4, settingsRevision: SETTINGS_REVISION, phrases: ['請再說一次', '請稍等一下', '謝謝'], settings: { ...DEFAULT_SETTINGS } };
}
function validPhrase(s) {
  return typeof s === 'string' && !!s.trim() && s.length <= MAX_TEXT;
}
// 快速新增保留原始輸入，回傳結果供畫面顯示提示。
function addUniquePhrase(phrases, text) {
  if (!validPhrase(text)) return { status: 'empty', phrases };
  if (phrases.includes(text)) return { status: 'duplicate', phrases };
  if (phrases.length >= 200) return { status: 'full', phrases };
  return { status: 'added', phrases: [...phrases, text] };
}
function changePhrases(phrases, action, index, value) {
  const next = [...phrases];
  if (action === 'add' && validPhrase(value) && next.length < 200) next.push(value);
  if (action === 'edit' && index >= 0 && index < next.length && validPhrase(value)) next[index] = value;
  if (action === 'delete' && index >= 0 && index < next.length) next.splice(index, 1);
  if (action === 'move' && index >= 0 && index < next.length && Number.isInteger(value) && value >= 0 && value < next.length) {
    next.splice(value, 0, next.splice(index, 1)[0]);
  }
  return next;
}
function validateData(data) {
  if (!data || ![1, 2, 3, 4].includes(data.version) || !Array.isArray(data.phrases) ||
      data.phrases.length > 200 || !data.phrases.every(validPhrase) || !data.settings) {
    throw new Error('備份格式不正確。');
  }
  const s = data.settings;
  const modes = data.version === 4 ? ['roll', 'pop', 'marquee']
    : data.version === 3 ? ['large', 'marquee'] : ['auto', 'static', 'marquee', 'segments'];
  if (!modes.includes(s.mode) ||
      !['dark', 'light', 'yellow'].includes(s.theme) || !Number.isFinite(s.size) || !Number.isFinite(s.speed)) {
    throw new Error('設定格式不正確。');
  }
  if (data.version === 1 && (s.size < 50 || s.size > 150 || s.speed < 20 || s.speed > 200)) {
    throw new Error('舊版設定格式不正確。');
  }
  if (data.version >= 2 && (!FONT_LEVELS.includes(s.size) || s.speed < 1 || s.speed > 5 || s.speed * 2 % 1 !== 0)) {
    throw new Error('設定格式不正確。');
  }
  // 舊字體比例以 100% 對應每行 6 字，換算最接近的固定檔位。
  const size = data.version === 1
    ? FONT_LEVELS.reduce((best, n) => Math.abs(n - 600 / s.size) < Math.abs(best - 600 / s.size) ? n : best)
    : s.size;
  const speed = data.version === 1 ? Math.max(1, Math.min(5, Math.round(s.speed / 62 * 2) / 2)) : s.speed;
  const idleMinutes = [0, 5, 15, 30].includes(s.idleMinutes) ? s.idleMinutes
    : [1, 3].includes(s.idleMinutes) ? 5 : 15;
  return { version: 4, settingsRevision: SETTINGS_REVISION, phrases: [...data.phrases], settings: {
    mode: data.version === 4 ? s.mode : s.mode === 'marquee' ? 'marquee' : 'roll',
    size, speed: Math.round(speed), theme: s.theme, idleMinutes,
    railSide: s.railSide === 'left' ? 'left' : 'right',
    visibleLines: [2, 3, 4].includes(s.visibleLines) ? s.visibleLines : 3,
    testFastMode: s.testFastMode === true,
    orientation: s.orientation === 'portrait' ? 'portrait' : 'landscape',
    engine: s.engine === 'tinyasr' ? 'tinyasr' : 'cloud'
  } };
}
function loadData(storage) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = defaultData();
      // A previous local activity log identifies an existing installation whose settings were never saved.
      // Preserve its former effective defaults before the new-install defaults take effect.
      if (storage.getItem('ting-display-log-v1')) {
        fresh.settings.size = 10; fresh.settings.engine = 'cloud';
        storage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      }
      return fresh;
    }
    const parsed = JSON.parse(raw), current = validateData(parsed);
    // 搬移時保留既有設定，僅補上新版選項並寫回格式。
    if (parsed.version !== current.version || parsed.settingsRevision !== SETTINGS_REVISION) {
      try { storage.setItem(STORAGE_KEY, JSON.stringify(current)); } catch {}
    }
    return current;
  } catch { return defaultData(); }
}

// 跑馬燈完整捲出後等待兩秒，暫停時由呈現模塊停止推進。
function advanceMarquee(state, elapsed, areaWidth, textWidth, font, speed) {
  if (state.remaining > 0) {
    const remaining = Math.max(0, state.remaining - elapsed);
    return remaining ? { ...state, remaining } : { offset: areaWidth, remaining: 0 };
  }
  const offset = state.offset - elapsed * font * speed / 1000;
  return offset <= -textWidth ? { offset: -textWidth, remaining: 2000 } : { offset, remaining: 0 };
}
function screenTapAction(mode, x, width) {
  if (mode === 'marquee') return 'none';
  return x < width / 2 ? 'previous' : 'next';
}
// 直向裝置使用橫向邏輯尺寸，畫面呈現時再旋轉展示區。
function landscapeSize(width, height) {
  return { width: Math.max(width, height), height: Math.min(width, height), rotated: height > width };
}
function saveData(storage, data) {
  storage.setItem(STORAGE_KEY, JSON.stringify(validateData(data)));
}

/*
 * 展示計算模塊
 * 職責：依文字與尺寸選擇模式、切段及計算字級。
 * 輸入：文字、尺寸、設定。輸出：純資料，不操作畫面。
 * 注意：切段保留所有字元，優先在標點或空白後切開。
 */
function layoutMetrics(width, height, size = 6, rotation = 0) {
  const perLine = FONT_LEVELS.includes(size) ? size : 6;
  const turned = rotation % 180 !== 0;
  const areaWidth = Math.max(1, turned ? height : width);
  const areaHeight = Math.max(1, turned ? width : height);
  const contentWidth = Math.max(1, areaWidth * .92);
  const contentHeight = Math.max(1, areaHeight * .92);
  const font = Math.max(1, Math.floor(contentWidth / perLine));
  const lines = Math.max(1, Math.floor(contentHeight / (font * 1.3)));
  return { font, perLine, areaWidth, areaHeight, contentWidth, contentHeight,
    segmentHeight: contentHeight, lines, capacity: perLine * lines };
}
// 將每個原始行平均分配到最少的展示行，避免最後一行只有少數字。
function balancedLines(text, perLine) {
  const limit = Math.max(1, Math.floor(perLine));
  return text.split(/\r\n|\r|\n/u).flatMap(paragraph => {
    const chars = Array.from(paragraph);
    if (!chars.length) return [''];
    const count = Math.ceil(chars.length / limit), base = Math.floor(chars.length / count);
    const extra = chars.length % count, rows = [];
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const length = base + (i < extra ? 1 : 0);
      rows.push(chars.slice(offset, offset + length).join('')); offset += length;
    }
    return rows;
  });
}
// 依固定每行字數與原始換行計算容量，避免橫向沿用直向尺寸。
function lineCount(text, width, font) {
  const columns = Math.max(1, width / font);
  let lines = 1, used = 0;
  for (const char of Array.from(text.replace(/\r\n/g, '\n'))) {
    if (char === '\n' || char === '\r') { lines++; used = 0; continue; }
    const weight = (char.codePointAt(0) <= 0x7f ? .58 : 1) + .02;
    if (used && used + weight > columns) { lines++; used = 0; }
    used += weight;
  }
  return lines;
}
function fitsText(text, metrics, segmented = false) {
  return balancedLines(text, metrics.perLine).length <= metrics.lines;
}
const sentenceEnd = /[。！？.!?]/u;
const clauseEnd = /[，、；,;；]/u;
const whitespace = /\s/u;
function boundary(chars, start, end) {
  for (const pattern of [sentenceEnd, clauseEnd, whitespace]) {
    for (let i = end - 1; i >= start; i--) {
      if (!pattern.test(chars[i])) continue;
      // 同一容量內的相鄰短子句合併，保留最後可用的完整邊界。
      let cut = i + 1;
      for (let j = cut; j < end; j++) {
        if (sentenceEnd.test(chars[j]) || clauseEnd.test(chars[j]) || whitespace.test(chars[j])) cut = j + 1;
      }
      return cut;
    }
  }
  return end;
}
function splitText(text, limit = 24, metrics = null) {
  if (!text) return [];
  const chars = Array.from(text), max = Math.max(1, Math.floor(limit) || 1);
  const parts = [];
  for (let start = 0; start < chars.length;) {
    let end = Math.min(start + max, chars.length);
    // 明確換行或安全邊距可能提早用完畫面空間。
    if (metrics) {
      while (end > start + 1 && !fitsText(chars.slice(start, end).join(''), metrics, true)) end--;
    }
    if (end < chars.length) end = boundary(chars, start, end);
    parts.push(chars.slice(start, end).join(''));
    start = end;
  }
  if (parts.length > 1 && max >= 3 && Array.from(parts.at(-1)).length <= 2) {
    const previous = Array.from(parts.at(-2)), last = Array.from(parts.at(-1));
    // 先移動前段最後一個子句，沒有可用子句時平衡硬切的尾端。
    let cut = previous.length - 1;
    while (cut > 0 && !/[。！？.!?，、；,;\s]/u.test(previous[cut - 1])) cut--;
    const candidates = cut > 0 ? [cut] : [];
    candidates.push(Math.max(1, previous.length - Math.max(3 - last.length, Math.floor(previous.length / 3))));
    for (const index of candidates) {
      const tail = previous.slice(index).concat(last).join('');
      if (index > 0 && Array.from(tail).length >= 3 && Array.from(tail).length <= max &&
          (!metrics || fitsText(tail, metrics, true))) {
        parts[parts.length - 2] = previous.slice(0, index).join('');
        parts[parts.length - 1] = tail;
        break;
      }
    }
  }
  return parts;
}
function resolveMode(text, mode, metrics = layoutMetrics(400, 800)) {
  if (mode === 'marquee') return mode;
  return fitsText(text, metrics) ? 'static' : 'segments';
}
function stepIndex(index, delta, count) {
  return Math.max(0, Math.min(Math.max(0, count - 1), index + delta));
}

/*
 * 狀態管理模塊
 * 職責：控制展示生命週期與重複開啟。輸入：訊息與模式事件。
 * 輸出：展示狀態。注意：計時與畫面由呈現模塊處理。
 */
function createDisplayState() {
  return { message: null, mode: 'static', parts: [], index: 0, position: 0, paused: false, rotation: 0 };
}
function openDisplay(state, message, settings, width, height, rotation = 0) {
  if (state.message || !message) return state;
  const metrics = layoutMetrics(width, height, settings.size, rotation);
  const mode = resolveMode(message.text, settings.mode, metrics);
  return { ...createDisplayState(), message, mode, metrics, rotation,
    parts: mode === 'segments' ? splitText(message.text, metrics.capacity, metrics) : [message.text] };
}
function reflowDisplay(state, settings, width, height, rotation = state.rotation) {
  if (!state.message) return state;
  const position = state.position;
  const next = openDisplay(createDisplayState(), state.message, settings, width, height, rotation);
  let consumed = 0;
  for (let i = 0; i < next.parts.length; i++) {
    if (consumed + Array.from(next.parts[i]).length > position) { next.index = i; break; }
    consumed += Array.from(next.parts[i]).length;
  }
  return { ...next, position, paused: state.paused };
}
function goToSegment(state, delta) {
  if (state.mode !== 'segments') return state;
  const index = stepIndex(state.index, delta, state.parts.length);
  return { ...state, index, position: state.parts.slice(0, index).reduce((n, part) => n + Array.from(part).length, 0) };
}

/*
 * 未來傳輸介面
 * 職責：描述未來傳遞訊息的邊界。輸入：訊息物件。輸出：傳送結果。
 * 注意：第一版僅在本機展示，沒有網路傳輸實作。
 */
const localTransport = Object.freeze({
  async send(message) {
    return message ? { ok: true, message } : { ok: false, error: '缺少訊息' };
  }
});
globalThis.DisplayCore = Object.freeze({
  MAX_TEXT, FONT_LEVELS, SPEED_LEVELS, DEFAULT_SETTINGS, STORAGE_KEY, createMessage, defaultData, validPhrase,
  changePhrases, addUniquePhrase, validateData, loadData, saveData, advanceMarquee, screenTapAction, landscapeSize, layoutMetrics, lineCount, balancedLines, fitsText, splitText,
  resolveMode, stepIndex, createDisplayState, openDisplay, reflowDisplay, goToSegment, localTransport
});
})();
